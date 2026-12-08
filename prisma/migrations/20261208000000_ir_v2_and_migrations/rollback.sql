-- Rollback script for 20261208000000_ir_v2_and_migrations
-- Restores schema to pre-IR-v2 migration state without deleting Project or Revision rows.

DROP TABLE IF EXISTS "ProjectMigrationLog";
ALTER TABLE "Revision" DROP COLUMN IF EXISTS "irSchemaVersion";
ALTER TABLE "Project" DROP COLUMN IF EXISTS "irSchemaVersion";
