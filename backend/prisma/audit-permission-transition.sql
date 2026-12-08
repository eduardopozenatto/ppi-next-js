-- Execute before deploying the migration, using a read-only connection.
-- Report active accounts whose administrative capabilities change.
WITH layers AS (
  SELECT u."id", t."permissions" AS base, o."customOverrides" AS adjustment
  FROM "users" u
  LEFT JOIN "tags" t ON t."id" = u."tagId"
  LEFT JOIN "user_permission_overrides" o ON o."userId" = u."id" AND o."tagId" = u."tagId"
  WHERE u."isActive" AND u."deletedAt" IS NULL
), grants AS (
  SELECT "id",
    COALESCE(adjustment->'gerenciar_roles', base->'gerenciar_roles') = 'true'::jsonb AS old_access,
    COALESCE(adjustment->'gerenciar_usuarios', base->'gerenciar_usuarios') = 'true'::jsonb AS manage_users,
    COALESCE(adjustment->'gerenciar_acessos', adjustment->'gerenciar_roles',
      base->'gerenciar_acessos', base->'gerenciar_roles') = 'true'::jsonb AS new_access,
    COALESCE(adjustment->'aprovar_emprestimos', base->'aprovar_emprestimos') = 'true'::jsonb AS old_calendar,
    COALESCE(adjustment->'gerenciar_calendario', adjustment->'aprovar_emprestimos',
      base->'gerenciar_calendario', base->'aprovar_emprestimos') = 'true'::jsonb AS new_calendar
  FROM layers
)
SELECT COUNT(*) FILTER (WHERE old_access) AS previous_access_managers,
  COUNT(*) FILTER (WHERE new_access) AS future_access_managers,
  COUNT(*) FILTER (WHERE old_access AND manage_users) AS previous_override_managers,
  COUNT(*) FILTER (WHERE new_access AND (old_access AND manage_users) IS NOT TRUE) AS new_override_managers,
  ARRAY(SELECT "id" FROM grants WHERE new_access AND (old_access AND manage_users) IS NOT TRUE ORDER BY "id")
    AS new_override_manager_ids,
  COUNT(*) FILTER (WHERE old_access IS TRUE AND new_access IS NOT TRUE) AS access_managers_losing_access,
  COUNT(*) FILTER (WHERE old_calendar IS TRUE AND new_calendar IS NOT TRUE) AS calendar_managers_losing_access,
  COUNT(*) FILTER (WHERE new_calendar IS TRUE AND old_calendar IS NOT TRUE) AS calendar_managers_gaining_access
FROM grants;
