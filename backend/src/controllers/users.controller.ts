import { Request, Response } from 'express';
import { prisma } from '../config/database';
import { Prisma } from '../generated/prisma/client';
import { notifySessionChanged } from '../services/loan-notifications';
import { sendPaginated } from '../utils/response';
import { getParam } from '../utils/params';
import { searchUsersSchema, updateUserSchema, updatePermissionOverrideSchema, createUserSchema } from '../schemas/user.schema';
import { hashPassword } from '../utils/crypto';
import { sendNewAccountEmail } from '../utils/email';

export const getUsers = async (req: Request, res: Response) => {
  try {
    const page = Number(getParam(req.query.page)) || 1;
    const limit = Number(getParam(req.query.limit)) || 10;
    const name = getParam(req.query.name);
    const email = getParam(req.query.email);

    const where: any = {};
    if (name) where.name = { contains: name, mode: 'insensitive' };
    if (email) where.email = { contains: email, mode: 'insensitive' };

    const users = await prisma.user.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        tag: true,
        permissionOverrides: true,
      },
    });

    const total = await prisma.user.count({ where });

    // Omit passwords from the response
    const sanitizedUsers = users.map(({ password, ...user }) => user);

    return sendPaginated(res, sanitizedUsers, total, page, limit);
  } catch (error) {
    console.error('[getUsers]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao buscar usuários', errors: [String(error)] });
  }
};

export const searchUsers = async (req: Request, res: Response) => {
  const parsed = searchUsersSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: 'Filtros inválidos.' });

  const { search, tagId, origin, page } = parsed.data;
  const limit = 10;
  const filters: Prisma.Sql[] = [];
  if (search) {
    const pattern = '%' + search.replace(/[\\%_]/g, '\\$&') + '%';
    filters.push(Prisma.sql`(u."name" ILIKE ${pattern} OR u."email" ILIKE ${pattern} OR u."matricula" ILIKE ${pattern})`);
  }
  if (tagId === null) filters.push(Prisma.sql`u."tagId" IS NULL`);
  else if (tagId !== undefined) filters.push(Prisma.sql`u."tagId" = ${tagId}`);

  if (origin) {
    const hasCurrentOverrides = Prisma.sql`EXISTS (
      SELECT 1 FROM "user_permission_overrides" overrides
      WHERE overrides."userId" = u."id" AND overrides."tagId" = u."tagId"
        AND jsonb_typeof(overrides."customOverrides") = 'object'
        AND overrides."customOverrides" <> '{}'::jsonb
    )`;
    filters.push(origin === 'custom' ? hasCurrentOverrides : Prisma.sql`NOT ${hasCurrentOverrides}`);
  }

  const where = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
  try {
    const { users, total } = await prisma.$transaction(async tx => {
      const [match] = await tx.$queryRaw<{ ids: string[]; total: number }[]>(Prisma.sql`
        WITH matches AS (
          SELECT u."id", u."createdAt" FROM "users" u ${where}
        )
        SELECT COUNT(*)::integer AS total,
          ARRAY(SELECT "id" FROM matches ORDER BY "createdAt" DESC, "id" DESC
            LIMIT ${limit} OFFSET ${(page - 1) * limit}) AS ids
        FROM matches
      `);
      const users = await tx.user.findMany({
        where: { id: { in: match.ids } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: { tag: true, permissionOverrides: true },
        omit: { password: true },
      });
      return { users, total: match.total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

    return sendPaginated(res, users, total, page, limit);
  } catch {
    return res.status(500).json({ success: false, message: 'Não foi possível buscar os usuários.' });
  }
};

export const getUserById = async (req: Request, res: Response) => {
  try {
    const id = getParam(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: 'ID não fornecido' });

    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        tag: true,
        permissionOverrides: true,
      },
    });

    if (!user) return res.status(404).json({ success: false, message: 'Usuário não encontrado' });

    const { password, ...sanitizedUser } = user;
    return res.json({ success: true, message: 'Usuário encontrado', data: sanitizedUser });
  } catch (error) {
    console.error('[getUserById]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao buscar usuário', errors: [String(error)] });
  }
};

export const updateUser = async (req: Request, res: Response) => {
  try {
    const id = getParam(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: 'ID não fornecido' });

    const validatedData = updateUserSchema.parse(req.body);

    // Usuários com papel admin ou com a permissão 'gerenciar_usuarios' podem alterar campos administrativos
    const canManageUsers = req.user?.role === 'admin' || req.user?.userPermissions?.['gerenciar_usuarios'] === true;
    if (!canManageUsers) {
      delete validatedData.email;
      delete validatedData.tagId;
      delete validatedData.role;
      delete validatedData.isActive;
    }

    if (validatedData.tagId === '' || validatedData.tagId === 'none') {
      validatedData.tagId = null;
    }

    if (validatedData.email) {
      const normalizedEmail = validatedData.email.trim().toLowerCase();
      const existingEmail = await prisma.user.findFirst({
        where: {
          email: { equals: normalizedEmail, mode: 'insensitive' },
          id: { not: id },
        },
      });
      if (existingEmail) {
        return res.status(400).json({ success: false, message: 'Este e-mail já está em uso por outro usuário' });
      }
      validatedData.email = normalizedEmail;
    }

    if (validatedData.matricula) {
      const normalizedMatricula = validatedData.matricula.trim();
      const existingMatricula = await prisma.user.findFirst({
        where: {
          matricula: { equals: normalizedMatricula, mode: 'insensitive' },
          id: { not: id },
        },
      });
      if (existingMatricula) {
        return res.status(400).json({ success: false, message: 'Matrícula já está em uso por outro usuário' });
      }
      validatedData.matricula = normalizedMatricula;
    }

    const { email, ...changes } = validatedData;
    const update = prisma.user.update({ where: { id }, data: changes, include: { tag: true } });
    const user = email
      ? (await prisma.$transaction([
          prisma.user.updateMany({
            where: { id, email: { not: email } },
            data: { email, emailVerifiedAt: null },
          }),
          update,
        ]))[1]
      : await update;

    const { password, ...sanitizedUser } = user;
    notifySessionChanged(id);
    return res.json({ success: true, message: 'Usuário atualizado com sucesso', data: sanitizedUser });
  } catch (error: any) {
    if (error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Usuário não encontrado' });
    }
    if (error.code === 'P2002') {
      return res.status(400).json({ success: false, message: 'Este e-mail ou matrícula já está em uso por outro usuário' });
    }
    if (error.name === 'ZodError') {
      return res.status(400).json({ success: false, message: 'Dados inválidos', errors: error.errors });
    }
    console.error('[updateUser]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao atualizar usuário', errors: [String(error)] });
  }
};

export const createUser = async (req: Request, res: Response) => {
  try {
    const validatedData = createUserSchema.parse(req.body);
    const normalizedEmail = validatedData.email.trim().toLowerCase();
    const normalizedMatricula = validatedData.matricula ? validatedData.matricula.trim() : '';

    // 1. Check if email is in use
    const existingEmail = await prisma.user.findFirst({
      where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
    });
    if (existingEmail) {
      return res.status(400).json({ success: false, message: 'Este e-mail já está em uso por outro usuário' });
    }

    // 2. Check if matricula is in use
    if (normalizedMatricula) {
      const existingMatricula = await prisma.user.findFirst({
        where: { matricula: { equals: normalizedMatricula, mode: 'insensitive' } },
      });
      if (existingMatricula) {
        return res.status(400).json({ success: false, message: 'Matrícula já está em uso por outro usuário' });
      }
    }

    // 3. Gerar senha provisória aleatória de 6 dígitos
    const tempPassword = Math.floor(100000 + Math.random() * 900000).toString();
    const hashedPassword = await hashPassword(tempPassword);

    // 4. Create user
    const user = await prisma.user.create({
      data: {
        name: validatedData.name,
        email: normalizedEmail,
        matricula: normalizedMatricula || null,
        tagId: validatedData.tagId,
        role: validatedData.role || 'user',
        isActive: validatedData.isActive !== undefined ? validatedData.isActive : true,
        password: hashedPassword,
        mustChangePassword: true,
      },
      include: { tag: true },
    });

    // Tenta enviar e-mail de boas-vindas em segundo plano
    sendNewAccountEmail(normalizedEmail, validatedData.name, tempPassword).catch((err) => {
      console.error('[sendNewAccountEmail error]', err);
    });

    const { password, ...sanitizedUser } = user;
    return res.status(201).json({
      success: true,
      message: 'Usuário criado com sucesso',
      data: {
        ...sanitizedUser,
        tempPassword,
      },
    });
  } catch (error: any) {
    if (error.code === 'P2002') {
      return res.status(400).json({ success: false, message: 'Este e-mail ou matrícula já está em uso por outro usuário' });
    }
    if (error.name === 'ZodError') {
      return res.status(400).json({ success: false, message: 'Dados inválidos', errors: error.errors });
    }
    console.error('[createUser]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao criar usuário', errors: [String(error)] });
  }
};

export const deleteUser = async (req: Request, res: Response) => {
  try {
    const id = getParam(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: 'ID não fornecido' });

    // Impedir exclusão do próprio usuário
    if (req.user?.id === id) {
      return res.status(400).json({ success: false, message: 'Você não pode excluir sua própria conta' });
    }

    // Deletar em transação para garantir atomicidade
    await prisma.$transaction(async (tx) => {
      // 1. Restabelecer estoque de empréstimos pendentes ou ativos do usuário
      const activeOrPendingLoans = await tx.loan.findMany({
        where: {
          borrowerId: id,
          status: { in: ['pending', 'in_review', 'active', 'overdue'] },
        },
        include: { items: true },
      });

      for (const loan of activeOrPendingLoans) {
        if (loan.status === 'pending' || loan.status === 'in_review') {
          for (const item of loan.items) {
            await tx.inventoryItem.update({
              where: { id: item.inventoryItemId },
              data: { availableQuantity: { increment: item.quantity } },
            });
          }
        } else if (loan.status === 'active' || loan.status === 'overdue') {
          for (const item of loan.items) {
            await tx.inventoryItem.update({
              where: { id: item.inventoryItemId },
              data: {
                availableQuantity: { increment: item.quantity },
                loanedQuantity: { decrement: item.quantity },
              },
            });
          }
        }
      }

      // 2. Buscar IDs de todos os empréstimos do usuário
      const allLoans = await tx.loan.findMany({
        where: {
          borrowerId: id,
        },
        select: { id: true },
      });

      const loanIds = allLoans.map((l) => l.id);

      // 3. Deletar LoanItems desses empréstimos (deleteMany não faz cascade)
      if (loanIds.length > 0) {
        await tx.loanItem.deleteMany({
          where: { loanId: { in: loanIds } },
        });

        // 4. Deletar os empréstimos
        await tx.loan.deleteMany({
          where: { id: { in: loanIds } },
        });
      }

      // 4. Hard delete do usuário — cascata em notifications, permissionOverrides, passwordResetCodes
      await tx.user.delete({
        where: { id },
      });
    });

    notifySessionChanged(id);
    return res.json({ success: true, message: 'Usuário excluído permanentemente' });
  } catch (error: any) {
    if (error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Usuário não encontrado' });
    }
    if (error.code === 'P2003') {
      return res.status(400).json({ success: false, message: 'Não é possível excluir: existem registros vinculados ao usuário. Verifique empréstimos e tente novamente.' });
    }
    console.error('[deleteUser]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao excluir usuário', errors: [String(error)] });
  }
};

export const updateUserPermissionOverride = async (req: Request, res: Response) => {
  try {
    const userId = getParam(req.params.id);
    const tagId = getParam(req.params.tagId);
    
    if (!userId || !tagId) return res.status(400).json({ success: false, message: 'User ID ou Tag ID não fornecido' });

    const validatedData = updatePermissionOverrideSchema.parse(req.body);

    const override = await prisma.userPermissionOverride.upsert({
      where: {
        userId_tagId: {
          userId,
          tagId,
        },
      },
      update: {
        customOverrides: validatedData.customOverrides as any,
      },
      create: {
        userId,
        tagId,
        customOverrides: validatedData.customOverrides as any,
      },
    });

    notifySessionChanged(userId);
    return res.json({ success: true, message: 'Override de permissões atualizado', data: override });
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return res.status(400).json({ success: false, message: 'Dados inválidos', errors: error.errors });
    }
    console.error('[updateUserPermissionOverride]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao atualizar override', errors: [String(error)] });
  }
};
