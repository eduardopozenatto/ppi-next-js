import type { Prisma } from '../generated/prisma/client';

export const permissionKeys = [
  'ver_itens', 'pedir_emprestimos', 'ver_notificacoes', 'manipular_estoque',
  'gerar_relatorios', 'consultar_dashboard_operacional', 'consultar_atrasos',
  'aprovar_emprestimos', 'gerenciar_calendario', 'gerenciar_usuarios',
  'gerenciar_acessos', 'gerenciar_categorias',
  'enviar_comunicados',
] as const;

interface PermissionSource {
  tagId: string | null;
  tag: { permissions: Prisma.JsonValue } | null;
  permissionOverrides: { tagId: string; customOverrides: Prisma.JsonValue }[];
}

export function canonicalGrants(value: unknown, tagDefaults = false): Record<string, boolean> {
  const input = (value ?? {}) as Record<string, unknown>;
  const grants: Record<string, boolean> = {};
  for (const key of permissionKeys) {
    if (typeof input[key] === 'boolean') grants[key] = input[key];
  }
  if (grants.gerenciar_acessos === undefined && typeof input.gerenciar_roles === 'boolean') {
    grants.gerenciar_acessos = input.gerenciar_roles;
  }
  if (tagDefaults && grants.gerenciar_calendario === undefined && typeof input.aprovar_emprestimos === 'boolean') {
    grants.gerenciar_calendario = input.aprovar_emprestimos;
  }
  return grants;
}

export function effectivePermissions(user: PermissionSource): Record<string, boolean> {
  if (!user.tag) return { consultar_dashboard_operacional: false };
  const override = user.permissionOverrides.find(entry => entry.tagId === user.tagId);
  const grants = {
    consultar_dashboard_operacional: false,
    ...canonicalGrants(user.tag.permissions, true),
    ...canonicalGrants(override?.customOverrides),
  } as Record<string, boolean>;
  if (grants.pedir_emprestimos === true) grants.ver_itens = true;
  return grants;
}
