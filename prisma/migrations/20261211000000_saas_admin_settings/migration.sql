-- Additive migration: SaaS User Management fields + TenantSettings solution configuration

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "displayName" TEXT,
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "TenantSettings" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "brandConfig" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "aiConfig" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "integrationsConfig" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "securityConfig" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "complianceConfig" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "encryptedSecrets" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "updatedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TenantSettings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TenantSettings_tenantId_key" ON "TenantSettings"("tenantId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'TenantSettings_tenantId_fkey'
  ) THEN
    ALTER TABLE "TenantSettings"
      ADD CONSTRAINT "TenantSettings_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
