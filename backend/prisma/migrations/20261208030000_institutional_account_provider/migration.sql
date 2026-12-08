CREATE TYPE "InstitutionalProvider" AS ENUM ('sigaa', 'ldap');
ALTER TABLE "sigaa_identities" ADD COLUMN "provider" "InstitutionalProvider";
