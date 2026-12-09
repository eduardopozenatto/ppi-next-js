import { randomInt, randomUUID } from 'node:crypto';
import { Request, Response } from 'express';
import { prisma } from '../config/database';
import { AppError } from '../middlewares/errorHandler';
import { Prisma } from '../generated/prisma/client';
import { notifySessionChanged } from '../services/loan-notifications';
import { canAssignAccess, changeAdministrativeAccess, requireAssignableAccess } from '../services/access-administration';
import { sendPaginated, sendSuccess } from '../utils/response';
import { getParam } from '../utils/params';
import { searchUsersSchema, updateUserSchema, updateUserTagSchema, updatePermissionOverrideSchema, createUserSchema, confirmInstitutionalLinkSchema } from '../schemas/user.schema';
import { canonicalGrants, effectivePermissions } from '../utils/permissions';
import { hashPassword } from '../utils/crypto';
import { institutionalMatriculas, validCpf } from '../utils/cpf';
import { confirmInstitutionalLink } from '../services/institutional-link';
import { sendNewAccountEmail } from '../utils/email';

const directoryTag = { id: true, name: true, color: true } as const;
const directoryAccess = {
  id: true, name: true, email: true, tagId: true,
  tag: { select: { ...directoryTag, permissions: true } },
  permissionOverrides: { select: { userId: true, tagId: true, customOverrides: true } },
} as const;

function protectLegacyMatricula(user: { matricula?: string | null }) {
  return user.matricula && validCpf(user.matricula)
    ? { matricula: null, legacyCpfMatricula: true as const }
    : {};
}

export const getDirectoryTagOptions = async (req: Request, res: Response) => {
  try {
    const tags = await prisma.tag.findMany({
      select: { ...directoryTag, permissions: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    const grants = req.user?.userPermissions ?? {};
    sendSuccess(res, tags.map(({ id, name, color, permissions }) => ({
      id, name, color, assignable: canAssignAccess(grants, canonicalGrants(permissions, true)),
    })));
  } catch (error) {
    console.error('[getDirectoryTagOptions]', error);
    res.status(500).json({ success: false, message: 'Não foi possível carregar as opções de tag.' });
  }
};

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
        tag: req.user?.userPermissions.gerenciar_acessos === true ? true : { select: directoryTag },
        permissionOverrides: req.user?.userPermissions.gerenciar_acessos === true,
        sigaaIdentity: { select: { provider: true } },
      },
    });

    const total = await prisma.user.count({ where });

    // Omit passwords from the response
    const sanitizedUsers = users.map(({ password, ...user }) => ({ ...user, ...protectLegacyMatricula(user) }));

    return sendPaginated(res, sanitizedUsers, total, page, limit);
  } catch (error) {
    console.error('[getUsers]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao buscar usuários', errors: [String(error)] });
  }
};

export const searchUsers = async (req: Request, res: Response) => {
  const parsed = searchUsersSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: 'Filtros inválidos.' });

  const { search, tagId, tagIds, includeUntagged, origin, sort, page } = parsed.data;
  const canManageUsers = req.user?.userPermissions.gerenciar_usuarios === true;
  const canManageAccess = req.user?.userPermissions.gerenciar_acessos === true;
  const limit = 10;
  const filters: Prisma.Sql[] = [Prisma.sql`u."deletedAt" IS NULL`];
  if (search) {
    const pattern = '%' + search.replace(/[\\%_]/g, '\\$&') + '%';
    const matricula = canManageUsers ? Prisma.sql` OR u."matricula" ILIKE ${pattern}` : Prisma.empty;
    filters.push(Prisma.sql`(u."name" ILIKE ${pattern} OR u."email" ILIKE ${pattern}${matricula})`);
  }
  const tagFilters: Prisma.Sql[] = [];
  if (tagIds?.length) tagFilters.push(Prisma.sql`u."tagId" = ANY(${tagIds}::text[])`);
  if (tagId) tagFilters.push(Prisma.sql`u."tagId" = ${tagId}`);
  if (includeUntagged || tagId === null) tagFilters.push(Prisma.sql`u."tagId" IS NULL`);
  if (tagFilters.length) filters.push(Prisma.sql`(${Prisma.join(tagFilters, ' OR ')})`);

  if (origin && !canManageAccess) {
    return res.status(403).json({ success: false, message: 'O filtro por ajustes individuais requer gestão de acessos.' });
  }
  if (origin) {
    const hasCurrentOverrides = Prisma.sql`EXISTS (
      SELECT 1 FROM "user_permission_overrides" overrides
      WHERE overrides."userId" = u."id" AND overrides."tagId" = u."tagId"
        AND jsonb_typeof(overrides."customOverrides") = 'object'
        AND overrides."customOverrides" - 'gerenciar_permissoes' - 'gerenciar_itens' <> '{}'::jsonb
    )`;
    filters.push(origin === 'custom' ? hasCurrentOverrides : Prisma.sql`NOT ${hasCurrentOverrides}`);
  }

  const where = Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}`;
  const orderBy = {
    recent: Prisma.sql`"createdAt" DESC, "id" DESC`,
    'name-asc': Prisma.sql`lower("name" COLLATE "pt-BR-x-icu") ASC, "id" ASC`,
    'name-desc': Prisma.sql`lower("name" COLLATE "pt-BR-x-icu") DESC, "id" ASC`,
  }[sort];
  try {
    const { users, total } = await prisma.$transaction(async tx => {
      const [match] = await tx.$queryRaw<{ ids: string[]; total: number }[]>(Prisma.sql`
        WITH matches AS (
          SELECT u."id", u."createdAt", u."name" FROM "users" u ${where}
        )
        SELECT COUNT(*)::integer AS total,
          ARRAY(SELECT "id" FROM matches ORDER BY ${orderBy}
            LIMIT ${limit} OFFSET ${(page - 1) * limit}) AS ids
        FROM matches
      `);
      const query = {
        where: { id: { in: match.ids } },
      } satisfies Prisma.UserFindManyArgs;
      const users = canManageUsers
        ? await tx.user.findMany({
          ...query,
          include: {
            tag: canManageAccess ? directoryAccess.tag : { select: directoryTag },
            permissionOverrides: canManageAccess ? directoryAccess.permissionOverrides : false,
            sigaaIdentity: { select: { provider: true } },
          },
          omit: { password: true },
        })
        : await tx.user.findMany({ ...query, select: directoryAccess });
      const usersById = new Map(users.map(user => [user.id, user]));
      return {
        users: match.ids.flatMap(id => {
          const user = usersById.get(id);
          if (!user) return [];
          return [{
            ...user,
            ...('matricula' in user ? protectLegacyMatricula(user) : {}),
            ...('permissionOverrides' in user && {
              permissionOverrides: user.permissionOverrides
                .filter(override => override.tagId === user.tagId)
                .map(override => ({ ...override, customOverrides: canonicalGrants(override.customOverrides) })),
            }),
            tag: user.tag && ('permissions' in user.tag
              ? { ...user.tag, permissions: canonicalGrants(user.tag.permissions, true) }
              : user.tag),
          }];
        }),
        total: match.total,
      };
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
        tag: req.user?.userPermissions.gerenciar_acessos === true ? true : { select: directoryTag },
        permissionOverrides: req.user?.userPermissions.gerenciar_acessos === true,
        sigaaIdentity: { select: { provider: true } },
      },
    });

    if (!user) return res.status(404).json({ success: false, message: 'Usuário não encontrado' });

    const { password, ...sanitizedUser } = user;
    return res.json({ success: true, message: 'Usuário encontrado', data: { ...sanitizedUser, ...protectLegacyMatricula(sanitizedUser) } });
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

    const { email, phone, ...changes } = validatedData;
    const write = async (tx: Prisma.TransactionClient, permissions: Record<string, boolean>) => {
      if (changes.role || changes.tagId) {
        const current = await tx.user.findUniqueOrThrow({
          where: { id, deletedAt: null }, select: { tagId: true, permissionOverrides: true },
        });
        const tagId = changes.tagId;
        const tag = tagId && tagId !== current.tagId
          ? await tx.tag.findUnique({ where: { id: tagId }, select: { permissions: true } })
          : null;
        requireAssignableAccess(permissions, canonicalGrants(tag?.permissions, true), changes.role);
        if (tagId && tag) {
          const targetGrants = effectivePermissions({ ...current, tagId, tag });
          requireAssignableAccess(permissions, targetGrants);
        }
      }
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
      return tx.user.update({
        where: { id, deletedAt: null }, data: changes,
        include: { tag: permissions.gerenciar_acessos === true ? true : { select: directoryTag } },
      });
    };
    const changesAccess = changes.tagId !== undefined || changes.isActive !== undefined || changes.role !== undefined;
    const user = changesAccess
      ? await changeAdministrativeAccess(req.user?.id, 'gerenciar_usuarios', write)
      : await prisma.$transaction(tx => write(tx, req.user?.userPermissions ?? {}));

    const { password, ...sanitizedUser } = user;
    notifySessionChanged(id);
    return res.json({ success: true, message: 'Usuário atualizado com sucesso', data: { ...sanitizedUser, ...protectLegacyMatricula(sanitizedUser) } });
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

export const updateUserTag = async (req: Request, res: Response) => {
  const id = getParam(req.params.id);
  const result = updateUserTagSchema.safeParse(req.body);
  if (!id || !result.success) {
    return res.status(400).json({ success: false, message: 'Informe uma tag válida.' });
  }
  const { tagId } = result.data;
  try {
    await changeAdministrativeAccess(req.user?.id, 'gerenciar_acessos', async tx => {
      if (tagId && !await tx.tag.findUnique({ where: { id: tagId }, select: { id: true } })) {
        throw new AppError('Tag não encontrada.', 404);
      }
      await tx.user.update({ where: { id, deletedAt: null }, data: { tagId }, select: { id: true } });
    });
    notifySessionChanged(id);
    return res.status(204).end();
  } catch (error) {
    if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, message: error.message });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Usuário não encontrado.' });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      return res.status(404).json({ success: false, message: 'Tag não encontrada.' });
    }
    console.error('[updateUserTag]', error);
    return res.status(500).json({ success: false, message: 'Não foi possível alterar a tag.' });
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
    const requestedTag = await prisma.tag.findUnique({ where: { id: input.tagId }, select: { permissions: true } });
    if (!requestedTag) throw new AppError('Selecione uma tag válida.', 400, { tagId: ['Selecione uma tag válida.'] });
    requireAssignableAccess(req.user?.userPermissions ?? {}, canonicalGrants(requestedTag.permissions, true), input.role);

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
    const password = await hashPassword(tempPassword ?? randomUUID());
    const user = await changeAdministrativeAccess(req.user?.id, 'gerenciar_usuarios', async (tx, permissions) => {
      const tag = await tx.tag.findUnique({ where: { id: input.tagId }, select: { permissions: true } });
      if (!tag) throw new AppError('Selecione uma tag válida.', 400, { tagId: ['Selecione uma tag válida.'] });
      requireAssignableAccess(permissions, canonicalGrants(tag.permissions, true), input.role);
      return tx.user.create({
        data: {
          name: input.name, email, matricula, tagId: input.tagId, role: input.role ?? 'user',
          isActive: input.isActive ?? true, password,
          mustChangePassword: !provider, mustCompleteProfile: Boolean(provider),
          ...(cpf && provider && { sigaaIdentity: { create: { cpf, provider } } }),
        },
        omit: { password: true },
        include: { tag: permissions.gerenciar_acessos === true ? true : { select: directoryTag } },
      });
    });

    if (tempPassword) {
      sendNewAccountEmail(email, input.name, tempPassword).catch(() => {
        console.error('[createUser] Não foi possível enviar o e-mail de boas-vindas.');
      });
    }

    return res.status(201).json({
      success: true, message: 'Usuário criado com sucesso',
      data: { ...user, ...protectLegacyMatricula(user), accessType: provider ?? 'local', ...(tempPassword && { tempPassword }) },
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

export const confirmUserInstitutionalLink = async (req: Request, res: Response) => {
  const actorId = req.user?.id;
  const userId = getParam(req.params.id);
  if (!actorId) return res.status(401).json({ success: false, message: 'Usuário não autenticado.' });
  if (!userId) return res.status(400).json({ success: false, message: 'Usuário não informado.' });

  const parsed = confirmInstitutionalLinkSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: parsed.error.issues[0].message });
  }

  const { cpf, provider } = parsed.data;
  try {
    const result = await confirmInstitutionalLink(actorId, userId, cpf, provider);
    return sendSuccess(res, result, result.changed ? 'Vínculo institucional confirmado.' : 'Vínculo institucional já confirmado.');
  } catch (error) {
    const status = error instanceof AppError ? error.statusCode : 500;
    console.warn('[confirmUserInstitutionalLink]', { actorId, userId, provider, status });
    return res.status(status).json({
      success: false,
      message: error instanceof AppError ? error.message : 'Não foi possível confirmar o vínculo institucional.',
    });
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

    const retainedHistory = await changeAdministrativeAccess(req.user?.id, 'gerenciar_usuarios', async tx => {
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
      await tx.storedPhoto.deleteMany({ where: { userId: id } });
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

    const customOverrides = canonicalGrants(validatedData.customOverrides);
    const override = await changeAdministrativeAccess(req.user?.id, 'gerenciar_acessos', async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      await tx.user.findUniqueOrThrow({ where: { id: userId, deletedAt: null }, select: { id: true } });
      return tx.userPermissionOverride.upsert({
        where: { userId_tagId: { userId, tagId } },
        update: { customOverrides },
        create: { userId, tagId, customOverrides },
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
