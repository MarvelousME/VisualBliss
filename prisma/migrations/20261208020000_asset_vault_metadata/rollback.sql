-- Rollback for 20261208020000_asset_vault_metadata
DROP TABLE IF EXISTS "ProjectAssetLink";
ALTER TABLE "Asset" DROP COLUMN IF EXISTS "provenance";
ALTER TABLE "Asset" DROP COLUMN IF EXISTS "tags";
ALTER TABLE "Asset" DROP COLUMN IF EXISTS "alt";
ALTER TABLE "Asset" DROP COLUMN IF EXISTS "filename";
