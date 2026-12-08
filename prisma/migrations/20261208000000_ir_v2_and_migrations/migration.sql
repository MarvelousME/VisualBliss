-- Additive, non-destructive migration for Canonical Website IR v2.0
-- Existing rows are preserved untouched and tagged with their detected schemaVersion (defaulting to '1.0' for pre-existing records).

ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "irSchemaVersion" TEXT NOT NULL DEFAULT '1.0';
ALTER TABLE "Revision" ADD COLUMN IF NOT EXISTS "irSchemaVersion" TEXT NOT NULL DEFAULT '1.0';

UPDATE "Project"
SET "irSchemaVersion" = COALESCE("ir"->>'schemaVersion', '1.0')
WHERE "ir" IS NOT NULL;

UPDATE "Revision"
SET "irSchemaVersion" = COALESCE("ir"->>'schemaVersion', '1.0')
WHERE "ir" IS NOT NULL;

ALTER TABLE "Project" ALTER COLUMN "irSchemaVersion" SET DEFAULT '2.0';
ALTER TABLE "Revision" ALTER COLUMN "irSchemaVersion" SET DEFAULT '2.0';

CREATE TABLE IF NOT EXISTS "ProjectMigrationLog" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fromVersion" TEXT NOT NULL,
    "toVersion" TEXT NOT NULL,
    "sourceRevisionId" TEXT,
    "migratedRevisionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectMigrationLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ProjectMigrationLog_projectId_createdAt_idx" ON "ProjectMigrationLog"("projectId", "createdAt");

ALTER TABLE "ProjectMigrationLog"
    ADD CONSTRAINT "ProjectMigrationLog_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
