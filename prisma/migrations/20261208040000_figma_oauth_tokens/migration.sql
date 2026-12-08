-- Additive migration for VB-R15 Scoped OAuth encrypted token lifecycle

CREATE TABLE IF NOT EXISTS "IntegrationToken" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "encryptedAccessToken" TEXT NOT NULL,
    "encryptedRefreshToken" TEXT,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "IntegrationToken_tenantId_provider_key" ON "IntegrationToken"("tenantId", "provider");
CREATE INDEX IF NOT EXISTS "IntegrationToken_tenantId_provider_idx" ON "IntegrationToken"("tenantId", "provider");

ALTER TABLE "IntegrationToken"
    ADD CONSTRAINT "IntegrationToken_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
