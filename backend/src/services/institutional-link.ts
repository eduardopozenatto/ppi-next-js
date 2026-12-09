import { Prisma, type InstitutionalProvider } from '../generated/prisma/client';
import { AppError } from '../middlewares/errorHandler';
import { institutionalMatriculas } from '../utils/cpf';
import { effectivePermissions } from '../utils/permissions';
import { changeAdministrativeAccess } from './access-administration';

const borrowerPermissions = new Set(['ver_itens', 'pedir_emprestimos', 'ver_notificacoes']);
const linkConflict = 'Já existe um cadastro ou vínculo institucional para este CPF. Revise as contas antes de continuar.';

export async function confirmInstitutionalLink(actorId: string, userId: string, cpf: string, provider: InstitutionalProvider) {
  if (actorId === userId) throw new AppError('Peça a outro responsável para confirmar o vínculo da sua conta.', 403);

  try {
    return await changeAdministrativeAccess(actorId, 'gerenciar_usuarios', async (tx, actorGrants) => {
      if (actorGrants.gerenciar_acessos !== true) {
        throw new AppError('Esta ação exige gerenciamento de usuários e de acessos.', 403);
      }

      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      const account = await tx.user.findUnique({
        where: { id: userId, deletedAt: null },
        select: {
          isActive: true,
          role: true,
          tagId: true,
          tag: { select: { permissions: true } },
          permissionOverrides: { select: { tagId: true, customOverrides: true } },
          sigaaIdentity: { select: { cpf: true, provider: true } },
        },
      });
      if (!account) throw new AppError('Usuário não encontrado.', 404);
      if (!account.isActive) throw new AppError('A conta está desativada. Revise o cadastro antes de confirmar o vínculo.', 409);

      const targetGrants = effectivePermissions(account);
      const privileged = account.role === 'admin' || targetGrants.gerenciar_acessos || targetGrants.gerenciar_usuarios;
      const actor = privileged ? await tx.user.findUnique({ where: { id: actorId }, select: { role: true } }) : null;
      const exceedsOperatorAccess = Object.entries(targetGrants).some(([permission, enabled]) =>
        enabled && !borrowerPermissions.has(permission) && actorGrants[permission] !== true);
      if ((privileged && actor?.role !== 'admin') || exceedsOperatorAccess) {
        throw new AppError('O vínculo desta conta precisa ser confirmado por um administrador com acesso compatível.', 403);
      }

      const current = account.sigaaIdentity;
      if (current && current.cpf !== cpf) throw new AppError(linkConflict, 409);
      if (current?.provider && current.provider !== provider) {
        throw new AppError('Esta conta já usa outro provedor institucional. Encaminhe o caso para revisão.', 409);
      }
      if (current?.provider === provider) return { provider, changed: false };

      const identity = await tx.sigaaIdentity.findUnique({ where: { cpf }, select: { userId: true } });
      const legacy = await tx.user.findFirst({
        where: { deletedAt: null, id: { not: userId }, matricula: { in: institutionalMatriculas(cpf) } },
        select: { id: true },
      });
      if ((identity && identity.userId !== userId) || legacy) throw new AppError(linkConflict, 409);

      if (current) {
        await tx.sigaaIdentity.update({ where: { cpf }, data: { provider } });
      } else {
        await tx.sigaaIdentity.create({ data: { cpf, userId, provider } });
      }
      await tx.institutionalLinkAudit.create({
        data: { actorId, userId, provider, outcome: current ? 'provider_confirmed' : 'linked' },
      });
      return { provider, changed: true };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(linkConflict, 409);
    }
    throw error;
  }
}
