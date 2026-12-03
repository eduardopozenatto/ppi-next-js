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
    const { search, searchDescription, category, categoryId, availableOnly, page, limit, includeInactive } =
      inventoryQuerySchema.parse(req.query);

    const whereClause: Prisma.InventoryItemWhereInput = {};

    if (search) {
      if (searchDescription === 'true') {
        const literal = search.replace(/[\\%_]/g, '\\$&');
        whereClause.OR = [
          { name: { contains: literal, mode: 'insensitive' } },
          { description: { contains: literal, mode: 'insensitive' } },
        ];
      } else {
        whereClause.name = { contains: search, mode: 'insensitive' };
      }
    }

    if (categoryId) whereClause.categoryId = categoryId;
    if (category) {
      whereClause.category = {
        name: { equals: category, mode: 'insensitive' },
      };
    }

    if (availableOnly === 'true') whereClause.availableQuantity = { gt: 0 };
    if (includeInactive !== 'true') {
      whereClause.isActive = true;
    }

    const total = await prisma.inventoryItem.count({ where: whereClause });
    const items = await prisma.inventoryItem.findMany({
      where: whereClause,
      include: { category: true },
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });

    // Mapeamos para o formato esperado pelo frontend (LabInventoryListItem)
    const formattedItems = items.map((item) => ({
      id: item.id,
      name: item.name,
      isActive: item.isActive,
      quantity: item.quantity,
      availableQuantity: item.availableQuantity,
      loanedQuantity: item.loanedQuantity,
      ...(req.user?.userPermissions.manipular_estoque === true && { quarantinedQuantity: item.quarantinedQuantity }),
      image: item.image || '',
      category: item.category?.name || '',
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
      include: { category: true },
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
      category: item.category?.name || '',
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

    if (!data.categoryId) {
      throw new AppError('Categoria é obrigatória', 400);
    }

    const newItem = await prisma.inventoryItem.create({
      data: {
        name: data.name,
        description: data.description,
        isActive: data.isActive,
        quantity: data.quantity,
        availableQuantity: data.availableQuantity ?? data.quantity,
        image: data.image ?? undefined,
        category: { connect: { id: data.categoryId } },
      },
      include: { category: true },
    });

    sendSuccess(res, newItem, 'Item criado com sucesso', 201);
  } catch (err) {
    if (isDuplicateItemName(err)) {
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
    const data = updateInventorySchema.parse(req.body);

    const itemExists = await prisma.inventoryItem.findUnique({ where: { id } });
    if (!itemExists) {
      throw new AppError('Item não encontrado', 404);
    }

    // Convert null to undefined for Prisma compatibility
    const updateData: any = { ...data };
    if (updateData.categoryId === null) {
      updateData.categoryId = undefined;
    }
    if (updateData.image === null) {
      updateData.image = undefined;
    }

    const updatedItem = await prisma.inventoryItem.update({
      where: { id },
      data: updateData,
      include: { category: true },
    });

    sendSuccess(res, updatedItem, 'Item atualizado com sucesso');
  } catch (err) {
    if (isQuarantineBalanceConflict(err)) {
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
    // Verificar se existem empréstimos vinculados a esse item
    const loanItemCount = await prisma.loanItem.count({
      where: { inventoryItemId: id },
    });

    if (loanItemCount > 0) {
      throw new AppError(
        'Não é possível excluir: existem empréstimos vinculados a este item. Você pode desativá-lo.',
        400
      );
    }

    // Se não houver empréstimos vinculados, deleta fisicamente do banco
    const deletedItem = await prisma.inventoryItem.delete({
      where: { id, quarantinedQuantity: 0 },
    });

    sendSuccess(res, deletedItem, 'Item excluído com sucesso');
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
      const item = await prisma.inventoryItem.findUnique({ where: { id }, select: { id: true } });
      next(item ? new AppError('O item ainda tem unidades em quarentena.', 409) : new AppError('Item não encontrado.', 404));
    } else {
      next(err);
    }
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
    const imagePath = await storageService.uploadItemImage(req.file);

    const updatedItem = await prisma.inventoryItem.update({
      where: { id },
      data: { image: imagePath },
    });

    sendSuccess(res, updatedItem, 'Imagem atualizada com sucesso');
  } catch (err) {
    next(err);
  }
}
