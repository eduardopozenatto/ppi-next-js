ALTER TABLE "users"
    ADD COLUMN "deletedAt" TIMESTAMP(3),
    ADD CONSTRAINT "users_deleted_account_check" CHECK (
        "deletedAt" IS NULL OR (
            NOT "isActive" AND "name" = 'Conta excluída' AND "email" LIKE '%@conta-excluida.invalid'
            AND "password" = '' AND "matricula" IS NULL AND "phone" IS NULL AND "avatarUrl" IS NULL
            AND "emailVerifiedAt" IS NULL AND "phoneVerifiedAt" IS NULL AND "tagId" IS NULL
        )
    );
