-- Additive migration for VB-R02 Isolated Playwright Capture Jobs

CREATE TABLE IF NOT EXISTS "CaptureJob" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'playwright',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "authorized" BOOLEAN NOT NULL DEFAULT false,
    "budget" JSONB NOT NULL,
    "progress" JSONB NOT NULL,
    "snapshots" JSONB,
    "projectId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CaptureJob_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "CaptureJob_tenantId_createdAt_idx" ON "CaptureJob"("tenantId", "createdAt");

ALTER TABLE "CaptureJob"
    ADD CONSTRAINT "CaptureJob_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
