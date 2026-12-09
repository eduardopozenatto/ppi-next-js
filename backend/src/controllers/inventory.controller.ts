import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database';
import { AppError } from '../middlewares/errorHandler';
import { sendPaginated, sendSuccess } from '../utils/response';
import {
  createInventorySchema,
  updateInventorySchema,
  inventoryQuerySchema,
  quarantineReleaseSchema,
} from '../schemas/inventory.schema';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client';
import { itemCategories, itemCategoryIdsCondition, itemCategoryRelations } from '../services/inventory-categories';
import { storageService } from '../services/storage.service';
import { isQuarantineBalanceConflict, releaseQuarantinedStock } from '../services/inventory-quarantine';

/**
 * Helper to safely extract a single string param from Express 5 params.
 * Express 5 params can be string | string[] | undefined.
 */
function getParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0];
  return value ?? '';
}

export async function listItems(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { search, searchDescription, category, categoryId, categoryIds, availableOnly, sort, page, limit, includeInactive } =
      inventoryQuerySchema.parse(req.query);

    const filters: Prisma.Sql[] = [];
    if (search) {
      const literal = searchDescription === 'true' ? search.replace(/[\\%_]/g, '\\$&') : search;
      const pattern = `%${literal}%`;
      filters.push(searchDescription === 'true'
        ? Prisma.sql`(i."name" ILIKE ${pattern} OR i."description" ILIKE ${pattern})`
        : Prisma.sql`i."name" ILIKE ${pattern}`);
    }
    if (categoryIds) filters.push(itemCategoryIdsCondition(categoryIds));
    else if (categoryId) filters.push(itemCategoryIdsCondition([categoryId]));
    if (category) filters.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "categories" c WHERE c."name" ILIKE ${category}
      AND (c.id = i."categoryId" OR EXISTS (
        SELECT 1 FROM "inventory_item_categories" ic WHERE ic."itemId" = i.id AND ic."categoryId" = c.id
      ))
    )`);
    if (availableOnly === 'true') filters.push(Prisma.sql`i."availableQuantity" > 0`);
    if (includeInactive !== 'true') filters.push(Prisma.sql`i."isActive" = true`);

    const where = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
    const byName = Prisma.sql`normalize(lower("name" COLLATE "pt-BR-x-icu")) COLLATE "pt-BR-x-icu"`;
    const order = sort ? Prisma.sql`${byName} ${sort === 'name-desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`}` : Prisma.sql`"name" ASC`;
    const canManageStock = req.user?.userPermissions.manipular_estoque === true;
    const { items, total } = await prisma.$transaction(async tx => {
      const [match] = await tx.$queryRaw<{ ids: string[]; total: number }[]>`
        WITH matches AS (SELECT i."id", i."name" FROM "inventory_items" i ${where})
        SELECT COUNT(*)::integer AS total,
          ARRAY(SELECT "id" FROM matches ORDER BY ${order}, "id" ASC
            LIMIT ${limit} OFFSET ${(page - 1) * limit}) AS ids
        FROM matches
      `;
      const records = await tx.inventoryItem.findMany({
        where: { id: { in: match.ids } },
        include: {
          ...itemCategoryRelations,
          loanItems: canManageStock ? {
            where: { loan: { status: { in: ['pending', 'in_review'] } } },
            select: { quantity: true },
          } : false,
        },
      });
      const itemsById = new Map(records.map(item => [item.id, item]));
      const items = match.ids.flatMap(id => {
        const item = itemsById.get(id);
        return item ? [item] : [];
      });
      return { items, total: match.total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

    // Mapeamos para o formato esperado pelo frontend (LabInventoryListItem)
    const formattedItems = items.map((item) => ({
      id: item.id,
      name: item.name,
      isActive: item.isActive,
      quantity: item.quantity,
      availableQuantity: item.availableQuantity,
      loanedQuantity: item.loanedQuantity,
      ...(canManageStock && {
        quarantinedQuantity: item.quarantinedQuantity,
        reservedQuantity: item.loanItems.reduce((total, line) => total + line.quantity, 0),
        updatedAt: item.updatedAt,
      }),
      image: item.image || '',
      category: item.category.name,
      categories: itemCategories(item),
      description: item.description,
    }));

    sendPaginated(res, formattedItems, total, page, limit);
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(
        new AppError(
          'Parâmetros de busca inválidos',
          400,
          err.flatten().fieldErrors as any
        )
      );
    } else {
      next(err);
    }
  }
}

export async function getItemById(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = getParam(req.params.id);
    const item = await prisma.inventoryItem.findUnique({
      where: { id },
      include: itemCategoryRelations,
    });

    if (!item) {
      throw new AppError('Item não encontrado', 404);
    }

    const formattedItem = {
      id: item.id,
      name: item.name,
      isActive: item.isActive,
      quantity: item.quantity,
      availableQuantity: item.availableQuantity,
      loanedQuantity: item.loanedQuantity,
      image: item.image || '',
      category: item.category.name,
      categories: itemCategories(item),
      description: item.description,
    };

    sendSuccess(res, formattedItem, 'Item recuperado');
  } catch (err) {
    next(err);
  }
}

function isDuplicateItemName(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return false;
  }
  const adapterError = error.meta?.driverAdapterError as {
    cause?: { constraint?: { index?: string } };
  } | undefined;
  return adapterError?.cause?.constraint?.index === 'inventory_items_normalized_name_key';
}

export async function createItem(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = createInventorySchema.parse(req.body);

    const [primary, ...additional] = data.categoryIds ?? (data.categoryId ? [data.categoryId] : []);
    if (!primary) {
      throw new AppError('Categoria é obrigatória', 400);
    }

    const newItem = await prisma.inventoryItem.create({
      data: {
        name: data.name,
        description: data.description,
        isActive: data.isActive,
        catalogPublished: data.isActive,
        catalogPublication: data.isActive ? { create: {} } : undefined,
        quantity: data.quantity,
        availableQuantity: data.availableQuantity ?? data.quantity,
        image: data.image ?? undefined,
        category: { connect: { id: primary } },
        additionalCategories: {
          create: additional.map((id, index) => ({ position: index + 1, category: { connect: { id } } })),
        },
      },
      include: itemCategoryRelations,
    });

    sendSuccess(res, { ...newItem, categories: itemCategories(newItem) }, 'Item criado com sucesso', 201);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && ['P2003', 'P2025'].includes(err.code)) {
      next(new AppError('Uma das categorias selecionadas não existe.', 400));
    } else if (isDuplicateItemName(err)) {
      next(new AppError('Já existe um item com esse nome.', 409));
    } else if (err instanceof z.ZodError) {
      next(
        new AppError('Dados inválidos', 400, err.flatten().fieldErrors as any)
      );
    } else {
      next(err);
    }
  }
}

export async function updateItem(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = getParam(req.params.id);
    const { expectedUpdatedAt, loanedQuantity, categoryId, categoryIds, image, ...data } =
      updateInventorySchema.parse(req.body);
    const update = {
      where: { id },
      data: { ...data, categoryId: categoryIds?.[0] ?? categoryId ?? undefined, image: image ?? undefined },
      include: itemCategoryRelations,
    };

    const changesStock = data.quantity !== undefined || data.availableQuantity !== undefined ||
      loanedQuantity !== undefined;

    const changesCategories = Boolean(categoryIds || categoryId);
    const updatedItem = changesStock || changesCategories || data.isActive === true ? await prisma.$transaction(async tx => {
      // As movimentações de empréstimo e quarentena também escrevem nesta linha.
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM inventory_items WHERE id = ${id} FOR UPDATE
      `;
      if (!rows.length) throw new AppError('Item não encontrado', 404);

      const current = await tx.inventoryItem.findUniqueOrThrow({ where: { id } });
      if (expectedUpdatedAt && current.updatedAt.toISOString() !== expectedUpdatedAt) {
        throw new AppError('O item mudou. Feche a edição e abra o item novamente.', 409);
      }
      if (changesStock) {
        if (loanedQuantity !== undefined && loanedQuantity !== current.loanedQuantity) {
          throw new AppError('A quantidade emprestada é atualizada pelos empréstimos e devoluções.', 409);
        }

        const reservations = await tx.loanItem.aggregate({
          where: { inventoryItemId: id, loan: { status: { in: ['pending', 'in_review'] } } },
          _sum: { quantity: true },
        });
        const reserved = reservations._sum.quantity ?? 0;
        const total = data.quantity ?? current.quantity;
        const available = data.availableQuantity ?? current.availableQuantity;
        const committed = reserved + current.loanedQuantity + current.quarantinedQuantity;

        if (available + committed > total) {
          throw new AppError('O total deve comportar as unidades disponíveis, reservadas, emprestadas e em quarentena.', 409);
        }

      }

      if (categoryIds) {
        await tx.inventoryItemCategory.deleteMany({ where: { itemId: id } });
        if (categoryIds.length > 1) {
          await tx.inventoryItemCategory.createMany({
            data: categoryIds.slice(1).map((categoryId, index) => ({ itemId: id, categoryId, position: index + 1 })),
          });
        }
      } else if (categoryId) {
        await tx.inventoryItemCategory.deleteMany({ where: { itemId: id, categoryId } });
      }
      const publishing = data.isActive === true && !current.catalogPublished;
      const write = publishing ? {
        ...update,
        data: { ...update.data, catalogPublished: true, catalogPublication: { create: {} } },
      } : update;
      return tx.inventoryItem.update(write);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }) : await prisma.inventoryItem.update(update);

    sendSuccess(res, { ...updatedItem, categories: itemCategories(updatedItem) }, 'Item atualizado com sucesso');
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
      next(new AppError('Item não encontrado', 404));
    } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
      next(new AppError('Uma das categorias selecionadas não existe.', 400));
    } else if (isQuarantineBalanceConflict(err)) {
      next(new AppError('O saldo informado não comporta as unidades em quarentena.', 409));
    } else if (isDuplicateItemName(err)) {
      next(new AppError('Já existe um item com esse nome.', 409));
    } else if (err instanceof z.ZodError) {
      next(
        new AppError('Dados inválidos', 400, err.flatten().fieldErrors as any)
      );
    } else {
      next(err);
    }
  }
}

export async function releaseQuarantine(req: Request, res: Response, next: NextFunction): Promise<void> {
  const parsed = quarantineReleaseSchema.safeParse(req.body);
  if (!parsed.success) {
    next(new AppError('Informe uma quantidade válida e o motivo da liberação.', 400, parsed.error.flatten().fieldErrors));
    return;
  }
  if (!req.user) {
    next(new AppError('Você não está autenticado.', 401));
    return;
  }

  try {
    const release = await releaseQuarantinedStock({
      id: parsed.data.requestId,
      inventoryItemId: getParam(req.params.id),
      releasedById: req.user.id,
      quantity: parsed.data.quantity,
      reason: parsed.data.reason,
    });
    sendSuccess(res, release, 'Liberação registrada.');
  } catch (error) {
    next(error);
  }
}

export async function deleteItem(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const id = getParam(req.params.id);
  try {
    const deletedItem = await prisma.$transaction(async tx => {
      // A mesma linha é bloqueada pelas reservas e demais movimentações de estoque.
      const [item] = await tx.$queryRaw<{ loanedQuantity: number; quarantinedQuantity: number }[]>`
        SELECT "loanedQuantity", "quarantinedQuantity" FROM inventory_items WHERE id = ${id} FOR UPDATE
      `;
      if (!item) throw new AppError('Item não encontrado.', 404);
      if (item.quarantinedQuantity > 0) throw new AppError('O item ainda tem unidades em quarentena.', 409);

      const openLoan = await tx.loanItem.findFirst({
        where: { inventoryItemId: id, loan: { status: { notIn: ['returned', 'cancelled'] } } },
        select: { id: true },
      });
      if (openLoan || item.loanedQuantity > 0) {
        throw new AppError('Finalize os empréstimos em aberto antes de excluir este item. Você pode desativá-lo enquanto isso.', 409);
      }

      return tx.inventoryItem.delete({ where: { id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

    sendSuccess(res, deletedItem, 'Item excluído do estoque. O histórico de empréstimos foi preservado.');
  } catch (err) {
    next(err);
  }
}

export async function uploadImage(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.file) {
      throw new AppError('Nenhum arquivo enviado', 400);
    }
    const id = getParam(req.params.id);
    const previous = await prisma.inventoryItem.findUnique({ where: { id }, select: { image: true } });
    if (!previous) throw new AppError('Item não encontrado.', 404);

    const photo = await storageService.preparePhoto(req.file, 'item');
    const imagePath = photo.url;
    let updatedItem;
    try {
      updatedItem = await prisma.$transaction(async tx => {
        const item = await tx.inventoryItem.update({
          where: { id, image: previous.image },
          data: { image: imagePath },
        });
        await storageService.persistPhoto(tx, photo, { itemId: id });
        return item;
      });
    } catch (error) {
      // Releia em caso de falha ambígua da conexão antes de remover o arquivo.
      const current = await prisma.inventoryItem.findUnique({ where: { id }, select: { image: true } })
        .catch(() => undefined);
      if (current !== undefined && current?.image !== imagePath) await storageService.discardPhoto(photo);
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        if (current === null) throw new AppError('Item não encontrado.', 404);
        throw new AppError('A foto do item foi alterada em outra sessão. Confira a foto atual antes de tentar novamente.', 409);
      }
      throw error;
    }

    sendSuccess(res, updatedItem, 'Imagem atualizada com sucesso');
  } catch (err) {
    next(err);
  }
}
