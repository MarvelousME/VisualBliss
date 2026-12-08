-- Additive migration for VB-R20 POPIA Operational Workflows & Retention Audit Trail

CREATE TABLE IF NOT EXISTS "PrivacyRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "requestType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "retentionExceptions" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "summary" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "PrivacyRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PrivacyRequest_tenantId_createdAt_idx" ON "PrivacyRequest"("tenantId", "createdAt");

ALTER TABLE "PrivacyRequest"
    ADD CONSTRAINT "PrivacyRequest_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
