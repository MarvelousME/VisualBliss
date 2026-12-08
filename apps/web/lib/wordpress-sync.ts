import { createHash } from "node:crypto";
import {
  WebsiteIRSchema,
  addPageToWebsite,
  htmlToWebsite,
  renderPageMarkup,
  withUpdatedActivePageRoot,
  type AssetReference,
  type WebsiteIR
} from "@visualbliss/shared";

export interface WordPressExportPage {
  id: number;
  post_type: string;
  slug: string;
  title: string;
  status: string;
  content: string;
  content_hash: string;
  modified_gmt: string;
  link: string;
  visualbliss_project_id: string;
  visualbliss_revision_id: string;
}

export interface WordPressExportMedia {
  id: number;
  title: string;
  mime_type: string;
  url: string;
  alt: string;
  asset_hash: string;
}

export interface WordPressExportPayload {
  site_name: string;
  site_url: string;
  pages: WordPressExportPage[];
  media: WordPressExportMedia[];
}

export interface SyncMappingSnapshot {
  pageId: string;
  remotePostId: number;
  remoteContentHash: string;
  remoteModifiedGmt: string;
  localRevisionId: string | null;
}

export interface PageSyncDiff {
  pageId: string;
  route: string;
  title: string;
  remotePostId: number | null;
  localHash: string;
  remoteHash: string | null;
  lastSyncedHash: string | null;
  state: "in_sync" | "local_ahead" | "remote_ahead" | "conflict" | "new_local" | "new_remote";
}

export function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

export function computeWordPressSyncDiff(
  website: WebsiteIR,
  remotePages: WordPressExportPage[],
  mappings: SyncMappingSnapshot[]
): PageSyncDiff[] {
  const mappingByPage = new Map(mappings.map((m) => [m.pageId, m]));
  const remoteById = new Map(remotePages.map((p) => [p.id, p]));
  const diffs: PageSyncDiff[] = [];

  for (const page of website.pages) {
    const localMarkup = renderPageMarkup(website, page.id);
    const localHash = sha256(localMarkup);
    const mapping = mappingByPage.get(page.id);

    if (!mapping) {
      diffs.push({
        pageId: page.id,
        route: page.route,
        title: page.title,
        remotePostId: null,
        localHash,
        remoteHash: null,
        lastSyncedHash: null,
        state: "new_local"
      });
      continue;
    }

    const remote = remoteById.get(mapping.remotePostId);
    if (!remote) {
      diffs.push({
        pageId: page.id,
        route: page.route,
        title: page.title,
        remotePostId: mapping.remotePostId,
        localHash,
        remoteHash: null,
        lastSyncedHash: mapping.remoteContentHash,
        state: "local_ahead"
      });
      continue;
    }

    const localChanged = localHash !== mapping.remoteContentHash;
    const remoteChanged = remote.content_hash !== mapping.remoteContentHash;
    let state: PageSyncDiff["state"] = "in_sync";
    if (localChanged && remoteChanged && localHash !== remote.content_hash) state = "conflict";
    else if (localChanged && !remoteChanged) state = "local_ahead";
    else if (!localChanged && remoteChanged) state = "remote_ahead";

    diffs.push({
      pageId: page.id,
      route: page.route,
      title: page.title,
      remotePostId: remote.id,
      localHash,
      remoteHash: remote.content_hash,
      lastSyncedHash: mapping.remoteContentHash,
      state
    });
  }

  return diffs;
}

/**
 * Merges imported WordPress pages and media into a canonical Website IR v2 cleanly,
 * preserving existing IDs/mappings when reimporting idempotently.
 */
export function mergeWordPressExportIntoIR(
  baseWebsite: WebsiteIR,
  exported: WordPressExportPayload,
  mappings: SyncMappingSnapshot[]
): {
  website: WebsiteIR;
  importedPageIds: Array<{ pageId: string; remotePostId: number; remoteContentHash: string; remoteModifiedGmt: string }>;
  importedMediaCount: number;
} {
  let current = WebsiteIRSchema.parse(structuredClone(baseWebsite));
  const mappingByRemoteId = new Map(mappings.map((m) => [m.remotePostId, m]));
  const importedPageIds: Array<{ pageId: string; remotePostId: number; remoteContentHash: string; remoteModifiedGmt: string }> = [];

  // Merge WordPress media items into IR assets idempotently
  const existingAssetKeys = new Set(current.assets.map((a) => a.originalUrl || a.contentHash || a.id));
  let importedMediaCount = 0;
  const nextAssets: AssetReference[] = [...current.assets];

  for (const media of exported.media) {
    const key = media.url || media.asset_hash;
    if (!key || existingAssetKeys.has(key)) continue;
    existingAssetKeys.add(key);
    importedMediaCount += 1;
    nextAssets.push({
      id: `asset-wp-${media.id}`,
      kind: media.mime_type.startsWith("image/") ? "image" : media.mime_type.startsWith("video/") ? "video" : "other",
      mimeType: media.mime_type || "application/octet-stream",
      filename: media.title || `wp-media-${media.id}`,
      originalUrl: media.url,
      contentHash: media.asset_hash || undefined,
      alt: media.alt || undefined,
      provenance: {
        sourceType: "wordpress",
        sourceRef: `attachment:${media.id}`,
        capturedAt: new Date().toISOString()
      }
    });
  }
  current = { ...current, assets: nextAssets };

  for (const wpPage of exported.pages) {
    const wrappedHtml = `<!doctype html><html><head><title>${wpPage.title}</title></head><body><main>${wpPage.content || `<section><h1>${wpPage.title}</h1></section>`}</main></body></html>`;
    let parsedIr: WebsiteIR;
    try {
      parsedIr = htmlToWebsite(wrappedHtml, current.projectId, wpPage.title);
    } catch {
      parsedIr = htmlToWebsite(
        `<!doctype html><html><head><title>${wpPage.title}</title></head><body><main><section><h1>${wpPage.title}</h1></section></main></body></html>`,
        current.projectId,
        wpPage.title
      );
    }

    const existingMapping = mappingByRemoteId.get(wpPage.id);
    const slug = wpPage.slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-") || `wp-${wpPage.id}`;
    const existingPage = existingMapping
      ? current.pages.find((p) => p.id === existingMapping.pageId)
      : current.pages.find((p) => p.slug === slug);

    if (existingPage) {
      const updatedRoot = {
        ...parsedIr.root,
        id: existingPage.root.id,
        children: parsedIr.root.children.map((c, idx) => ({
          ...c,
          id: `${existingPage.slug}-wp-${wpPage.id}-${idx + 1}`
        }))
      };
      current = {
        ...current,
        pages: current.pages.map((p) =>
          p.id === existingPage.id
            ? { ...p, title: wpPage.title, root: updatedRoot, updatedAt: new Date().toISOString() }
            : p
        )
      };
      if (current.activePageId === existingPage.id) {
        current = withUpdatedActivePageRoot(current, updatedRoot);
      }
      importedPageIds.push({
        pageId: existingPage.id,
        remotePostId: wpPage.id,
        remoteContentHash: wpPage.content_hash,
        remoteModifiedGmt: wpPage.modified_gmt
      });
    } else {
      const route = `/${slug}`;
      const added = addPageToWebsite(current, {
        title: wpPage.title,
        slug,
        route: current.pages.some((p) => p.route === route) ? `/${slug}-${wpPage.id}` : route,
        select: false
      });
      const updatedRoot = {
        ...parsedIr.root,
        id: added.page.root.id,
        children: parsedIr.root.children.map((c, idx) => ({
          ...c,
          id: `${added.page.slug}-wp-${wpPage.id}-${idx + 1}`
        }))
      };
      current = {
        ...added.website,
        pages: added.website.pages.map((p) => (p.id === added.page.id ? { ...p, root: updatedRoot } : p))
      };
      importedPageIds.push({
        pageId: added.page.id,
        remotePostId: wpPage.id,
        remoteContentHash: wpPage.content_hash,
        remoteModifiedGmt: wpPage.modified_gmt
      });
    }
  }

  return {
    website: WebsiteIRSchema.parse(current),
    importedPageIds,
    importedMediaCount
  };
}
