import { randomInt, randomUUID } from 'node:crypto';
import { Request, Response } from 'express';
import { prisma } from '../config/database';
import { AppError } from '../middlewares/errorHandler';
import { Prisma } from '../generated/prisma/client';
import { notifySessionChanged } from '../services/loan-notifications';
import { sendPaginated } from '../utils/response';
import { getParam } from '../utils/params';
import { searchUsersSchema, updateUserSchema, updatePermissionOverrideSchema, createUserSchema } from '../schemas/user.schema';
import { hashPassword } from '../utils/crypto';
import { institutionalMatriculas } from '../utils/cpf';
import { sendNewAccountEmail } from '../utils/email';

function requireAssignableAccess(actor: Request['user'], grants: unknown, role?: string) {
  const permissions = actor?.userPermissions ?? {};
  if (permissions.gerenciar_roles === true) return;
  if (role === 'admin' || Object.entries((grants ?? {}) as Record<string, unknown>)
    .some(([permission, value]) => value === true && permissions[permission] !== true)) {
    throw new AppError('Você não tem permissão para atribuir esta tag, papel ou permissão.', 403);
  }
}

export const getUsers = async (req: Request, res: Response) => {
  try {
    const page = Number(getParam(req.query.page)) || 1;
    const limit = Number(getParam(req.query.limit)) || 10;
    const name = getParam(req.query.name);
    const email = getParam(req.query.email);

    const where: Prisma.UserWhereInput = { deletedAt: null };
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
        sigaaIdentity: { select: { provider: true } },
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
  const filters: Prisma.Sql[] = [Prisma.sql`u."deletedAt" IS NULL`];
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

  const where = Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}`;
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
      where: { id, deletedAt: null },
      include: {
        tag: true,
        permissionOverrides: true,
        sigaaIdentity: { select: { provider: true } },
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

    if (validatedData.role || validatedData.tagId) {
      const tag = validatedData.tagId && await prisma.tag.findUnique({
        where: { id: validatedData.tagId }, select: { permissions: true },
      });
      requireAssignableAccess(req.user, tag ? tag.permissions : null, validatedData.role);
    }

    const { email, phone, ...changes } = validatedData;
    const user = await prisma.$transaction(async tx => {
      if (email) {
        await tx.user.updateMany({
          where: { id, deletedAt: null, email: { not: email } },
          data: { email, emailVerifiedAt: null },
        });
      }
      if (phone !== undefined) {
        await tx.user.updateMany({
          where: { id, deletedAt: null, OR: [{ phone: null }, { phone: { not: phone } }] },
          data: { phone, phoneVerifiedAt: null },
        });
      }
      return tx.user.update({ where: { id, deletedAt: null }, data: changes, include: { tag: true } });
    });

    const { password, ...sanitizedUser } = user;
    notifySessionChanged(id);
    return res.json({ success: true, message: 'Usuário atualizado com sucesso', data: sanitizedUser });
  } catch (error: any) {
    if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, message: error.message });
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
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: parsed.error.issues[0].message, errors: parsed.error.flatten().fieldErrors });
  }

  const input = parsed.data;
  const provider = input.accessType === 'sigaa' || input.accessType === 'ldap' ? input.accessType : null;
  const cpf = provider && input.cpf ? input.cpf.replace(/[.-]/g, '') : undefined;
  const matricula = input.matricula || null;
  const email = input.email ?? `${randomUUID()}@primeiro-acesso.invalid`;
  const cpfConflict = 'Este CPF já está vinculado ou pertence a um cadastro legado. Revise a conta existente.';

  try {
    const tag = await prisma.tag.findUnique({ where: { id: input.tagId }, select: { permissions: true } });
    if (!tag) throw new AppError('Selecione uma tag válida.', 400, { tagId: ['Selecione uma tag válida.'] });

    requireAssignableAccess(req.user, tag.permissions, input.role);

    if (cpf) {
      const [identity, legacy] = await Promise.all([
        prisma.sigaaIdentity.findUnique({ where: { cpf }, select: { userId: true } }),
        prisma.user.findFirst({ where: { matricula: { in: institutionalMatriculas(cpf) } }, select: { id: true } }),
      ]);
      if (identity || legacy) throw new AppError(cpfConflict, 409, { cpf: [cpfConflict] });
    }
    if (input.email && await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true },
    })) throw new AppError('Este e-mail já está em uso por outro usuário.', 409, { email: ['Este e-mail já está em uso por outro usuário.'] });
    if (matricula && await prisma.user.findFirst({
      where: { matricula: { equals: matricula, mode: 'insensitive' } }, select: { id: true },
    })) throw new AppError('Matrícula já está em uso por outro usuário.', 409);

    const tempPassword = provider ? undefined : randomInt(100000, 1000000).toString();
    const user = await prisma.user.create({
      data: {
        name: input.name, email, matricula, tagId: input.tagId, role: input.role ?? 'user',
        isActive: input.isActive ?? true, password: await hashPassword(tempPassword ?? randomUUID()),
        mustChangePassword: !provider, mustCompleteProfile: Boolean(provider),
        ...(cpf && provider && { sigaaIdentity: { create: { cpf, provider } } }),
      },
      omit: { password: true },
      include: { tag: true },
    });

    if (tempPassword) {
      sendNewAccountEmail(email, input.name, tempPassword).catch(() => {
        console.error('[createUser] Não foi possível enviar o e-mail de boas-vindas.');
      });
    }

    return res.status(201).json({
      success: true, message: 'Usuário criado com sucesso',
      data: { ...user, accessType: provider ?? 'local', ...(tempPassword && { tempPassword }) },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({ success: false, message: error.message, ...(error.errors && { errors: error.errors }) });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const conflict = cpf && await prisma.sigaaIdentity.findUnique({ where: { cpf }, select: { userId: true } });
      return res.status(409).json({
        success: false, message: conflict ? cpfConflict : 'Este e-mail ou matrícula já está em uso por outro usuário.',
        ...(conflict && { errors: { cpf: [cpfConflict] } }),
      });
    }
    console.error('[createUser]', error instanceof Error ? error.name : 'Erro');
    return res.status(500).json({ success: false, message: 'Erro interno ao criar usuário.' });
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

    const retainedHistory = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${id} FOR UPDATE`;
      const account = await tx.user.findUnique({ where: { id, deletedAt: null }, select: { isActive: true } });
      if (!account) throw new AppError('Usuário não encontrado.', 404);

      const loan = await tx.loan.findFirst({ where: { borrowerId: id }, select: { id: true } });
      if (!loan) {
        await tx.user.delete({ where: { id } });
        return false;
      }

      const outstanding = await tx.loan.findFirst({
        where: { borrowerId: id, status: { notIn: ['returned', 'cancelled'] } }, select: { id: true },
      });
      if (outstanding) {
        throw new AppError('Finalize os empréstimos em aberto antes de excluir esta conta.', 409);
      }
      if (account.isActive) {
        throw new AppError('Desative a conta antes de excluir. Os empréstimos encerrados serão preservados sem identificação.', 409);
      }

      await tx.user.update({
        where: { id },
        data: {
          deletedAt: new Date(), isActive: false, name: 'Conta excluída',
          email: `${randomUUID()}@conta-excluida.invalid`, password: '', matricula: null,
          phone: null, avatarUrl: null, tagId: null, role: 'user',
          emailVerifiedAt: null, phoneVerifiedAt: null, mustChangePassword: false, mustCompleteProfile: false,
        },
      });
      await tx.sigaaIdentity.deleteMany({ where: { userId: id } });
      await tx.notification.deleteMany({ where: { userId: id } });
      await tx.userPermissionOverride.deleteMany({ where: { userId: id } });
      await tx.emailVerification.deleteMany({ where: { userId: id } });
      await tx.phoneVerification.deleteMany({ where: { userId: id } });
      await tx.passwordRecovery.deleteMany({ where: { userId: id } });
      await tx.passwordResetCode.deleteMany({ where: { userId: id } });
      return true;
    });

    notifySessionChanged(id);
    const message = retainedHistory ? 'Conta excluída. Os empréstimos encerrados foram preservados sem identificação.' : 'Usuário excluído permanentemente.';
    return res.json({ success: true, message });
  } catch (error: any) {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Usuário não encontrado' });
    }
    if (error.code === 'P2003') {
      return res.status(409).json({ success: false, message: 'Um registro vinculado impediu a exclusão. Atualize a lista e verifique os empréstimos da conta.' });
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

    const override = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      await tx.user.findUniqueOrThrow({ where: { id: userId, deletedAt: null }, select: { id: true } });
      requireAssignableAccess(req.user, validatedData.customOverrides);
      return tx.userPermissionOverride.upsert({
        where: { userId_tagId: { userId, tagId } },
        update: { customOverrides: validatedData.customOverrides },
        create: { userId, tagId, customOverrides: validatedData.customOverrides },
      });
    });

    notifySessionChanged(userId);
    return res.json({ success: true, message: 'Override de permissões atualizado', data: override });
  } catch (error: any) {
    if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, message: error.message });
    if (error.code === 'P2025') return res.status(404).json({ success: false, message: 'Usuário não encontrado' });
    if (error.name === 'ZodError') {
      return res.status(400).json({ success: false, message: 'Dados inválidos', errors: error.errors });
    }
    console.error('[updateUserPermissionOverride]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao atualizar override', errors: [String(error)] });
  }
};
