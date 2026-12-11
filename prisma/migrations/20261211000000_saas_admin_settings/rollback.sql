-- Rollback for 20261211000000_saas_admin_settings
DROP TABLE IF EXISTS "TenantSettings";
ALTER TABLE "User"
  DROP COLUMN IF EXISTS "lastLoginAt",
  DROP COLUMN IF EXISTS "status",
  DROP COLUMN IF EXISTS "displayName";
