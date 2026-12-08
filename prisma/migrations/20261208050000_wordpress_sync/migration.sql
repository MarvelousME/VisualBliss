-- Additive migration for VB-R18 WordPress bidirectional sync mappings

CREATE TABLE IF NOT EXISTS "WordPressSyncMapping" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "remotePostId" INTEGER NOT NULL,
    "remoteModifiedGmt" TEXT NOT NULL DEFAULT '',
    "remoteContentHash" TEXT NOT NULL,
    "localRevisionId" TEXT,
    "mediaMap" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "lastSyncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WordPressSyncMapping_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "WordPressSyncMapping_tenantId_projectId_pageId_key"
    ON "WordPressSyncMapping"("tenantId", "projectId", "pageId");
CREATE INDEX IF NOT EXISTS "WordPressSyncMapping_tenantId_remotePostId_idx"
    ON "WordPressSyncMapping"("tenantId", "remotePostId");

ALTER TABLE "WordPressSyncMapping"
    ADD CONSTRAINT "WordPressSyncMapping_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
