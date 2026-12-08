-- Normalize each layer separately so individual denials survive the transition.
BEGIN;

SELECT pg_advisory_xact_lock(31907, 79);

UPDATE "tags"
SET "permissions" = "permissions" || jsonb_build_object('gerenciar_acessos', "permissions"->'gerenciar_roles')
WHERE NOT "permissions" ? 'gerenciar_acessos'
  AND jsonb_typeof("permissions"->'gerenciar_roles') = 'boolean';

UPDATE "tags"
SET "permissions" = "permissions" || jsonb_build_object('gerenciar_calendario', "permissions"->'aprovar_emprestimos')
WHERE NOT "permissions" ? 'gerenciar_calendario'
  AND jsonb_typeof("permissions"->'aprovar_emprestimos') = 'boolean';

UPDATE "user_permission_overrides"
SET "customOverrides" = "customOverrides" || jsonb_build_object('gerenciar_acessos', "customOverrides"->'gerenciar_roles')
WHERE NOT "customOverrides" ? 'gerenciar_acessos'
  AND jsonb_typeof("customOverrides"->'gerenciar_roles') = 'boolean';

UPDATE "user_permission_overrides"
SET "customOverrides" = "customOverrides" || jsonb_build_object('gerenciar_calendario', "customOverrides"->'aprovar_emprestimos')
WHERE NOT "customOverrides" ? 'gerenciar_calendario'
  AND jsonb_typeof("customOverrides"->'aprovar_emprestimos') = 'boolean';

COMMIT;
