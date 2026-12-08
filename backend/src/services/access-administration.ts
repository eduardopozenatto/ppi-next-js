import { prisma } from '../config/database';
import { Prisma } from '../generated/prisma/client';
import { AppError } from '../middlewares/errorHandler';
import { effectivePermissions } from '../utils/permissions';

type Grants = Record<string, boolean>;
type AccessPermission = 'gerenciar_usuarios' | 'gerenciar_acessos';

export function canAssignAccess(permissions: Grants, grants: Grants, role?: string) {
  if (permissions.gerenciar_acessos === true) return true;
  return role !== 'admin' && Object.entries(grants)
    .every(([key, value]) => value !== true || permissions[key] === true);
}

export function requireAssignableAccess(permissions: Grants, grants: Grants, role?: string) {
  if (!canAssignAccess(permissions, grants, role)) {
    throw new AppError('Você não tem permissão para atribuir esta tag, papel ou permissão.', 403);
  }
}

async function activeAccess(tx: Prisma.TransactionClient) {
  const users = await tx.user.findMany({
    where: {
      isActive: true, deletedAt: null, tagId: { not: null },
      OR: [
        { tag: { permissions: { path: ['gerenciar_acessos'], equals: true } } },
        { tag: { permissions: { path: ['gerenciar_roles'], equals: true } } },
        { tag: { permissions: { path: ['gerenciar_usuarios'], equals: true } } },
        { permissionOverrides: { some: { OR: [
          { customOverrides: { path: ['gerenciar_acessos'], equals: true } },
          { customOverrides: { path: ['gerenciar_roles'], equals: true } },
          { customOverrides: { path: ['gerenciar_usuarios'], equals: true } },
        ] } } },
      ],
    },
    select: {
      id: true, tagId: true, tag: { select: { permissions: true } },
      permissionOverrides: { select: { tagId: true, customOverrides: true } },
    },
  });
  return new Map(users.map(user => [user.id, effectivePermissions(user)]));
}

const managesAccess = (grants?: Grants) => grants?.gerenciar_acessos === true;

function lostAccess(before?: Grants, after?: Grants) {
  return managesAccess(before) && !managesAccess(after);
}

export async function changeAdministrativeAccess<T>(
  actorId: string | undefined,
  required: AccessPermission,
  change: (tx: Prisma.TransactionClient, permissions: Grants) => Promise<T>,
) {
  return prisma.$transaction(async tx => {
    // Serializa as escritas que podem revogar acesso, inclusive quando afetam usuários diferentes.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(31907, 79)`;
    const before = await activeAccess(tx);
    const actor = actorId ? before.get(actorId) : undefined;
    if (actor?.[required] !== true) throw new AppError('Seu acesso a esta operação foi revogado.', 403);

    const result = await change(tx, actor);
    const after = await activeAccess(tx);
    if (actorId && lostAccess(actor, after.get(actorId))) {
      throw new AppError('Esta alteração removeria seu próprio acesso à gestão de acessos.', 409);
    }

    if (!managesAccess(actor)) {
      const revoked = [...before].some(([id, grants]) => lostAccess(grants, after.get(id)));
      const granted = [...after].some(([id, grants]) => lostAccess(grants, before.get(id)));
      if (revoked || granted) {
        throw new AppError('Somente um gestor de acesso pode conceder ou revogar a gestão de acessos.', 403);
      }
    }
    if ([...before.values()].some(managesAccess) && ![...after.values()].some(managesAccess)) {
      throw new AppError('Mantenha pelo menos um gestor ativo com acesso à administração.', 409);
    }
    return result;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}
