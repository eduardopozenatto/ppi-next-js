import type { Prisma } from '../generated/prisma/client';

interface PermissionSource {
  tagId: string | null;
  tag: { permissions: Prisma.JsonValue } | null;
  permissionOverrides: { tagId: string; customOverrides: Prisma.JsonValue }[];
}

export function effectivePermissions(user: PermissionSource): Record<string, boolean> {
  if (!user.tag) return { consultar_dashboard_operacional: false };
  const override = user.permissionOverrides.find(entry => entry.tagId === user.tagId);
  return {
    consultar_dashboard_operacional: false,
    ...user.tag.permissions as Record<string, boolean>,
    ...override?.customOverrides as Record<string, boolean>,
  };
}
