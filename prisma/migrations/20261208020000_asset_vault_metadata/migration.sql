-- Additive migration for VB-R10 Asset Vault metadata, provenance and project references

ALTER TABLE "Asset" ADD COLUMN IF NOT EXISTS "filename" TEXT NOT NULL DEFAULT 'asset';
ALTER TABLE "Asset" ADD COLUMN IF NOT EXISTS "alt" TEXT;
ALTER TABLE "Asset" ADD COLUMN IF NOT EXISTS "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Asset" ADD COLUMN IF NOT EXISTS "provenance" JSONB;

CREATE TABLE IF NOT EXISTS "ProjectAssetLink" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectAssetLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ProjectAssetLink_projectId_assetId_key" ON "ProjectAssetLink"("projectId", "assetId");
CREATE INDEX IF NOT EXISTS "ProjectAssetLink_tenantId_assetId_idx" ON "ProjectAssetLink"("tenantId", "assetId");

ALTER TABLE "ProjectAssetLink"
    ADD CONSTRAINT "ProjectAssetLink_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectAssetLink"
    ADD CONSTRAINT "ProjectAssetLink_assetId_fkey"
    FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
