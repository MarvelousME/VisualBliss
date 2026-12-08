import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AnyWebsiteIRSchema,
  WebsiteIRSchema,
  WebsiteIRV1Schema,
  applyIRPatch,
  applyIRPatches,
  craftjsToIR,
  demoWebsite,
  demoWebsiteV1,
  grapesjsToIR,
  irToCraftjs,
  irToGrapesJS,
  irToPuck,
  migrateIRv1ToV2,
  puckToIR,
  validateWebsiteIRIntegrity
} from "../packages/shared/src";
import { SqliteWebsiteRepository } from "../packages/shared/src/sqlite-repository.node";

describe("Website IR v2 canonical schema & migrations (VB-R01)", () => {
  it("creates a valid canonical v2.0 demo website that passes full integrity checks", () => {
    const website = demoWebsite();
    const parsed = WebsiteIRSchema.parse(website);
    expect(parsed.schemaVersion).toBe("2.0");
    expect(parsed.pages).toHaveLength(1);
    expect(parsed.pages[0].route).toBe("/");
    expect(parsed.motion.timelines).toHaveLength(1);
    expect(validateWebsiteIRIntegrity(parsed).valid).toBe(true);
  });

  it("rejects invalid IR payloads", () => {
    expect(() => WebsiteIRSchema.parse({ projectId: "x" })).toThrow();
  });

  it("migrates legacy v1.0 fixtures to v2.0 while preserving original revisions and deduplicating IDs", () => {
    const v1 = demoWebsiteV1();
    v1.revisions.push({ id: "rev-legacy-1", createdAt: "2026-12-01T00:00:00.000Z", label: "Legacy v1" });
    // Inject duplicate node ID in v1 fixture to verify migration deduplication
    v1.root.children[0].children.push({
      id: "cta",
      type: "button",
      tagName: "button",
      props: { text: "Secondary CTA" },
      styles: { base: {} },
      children: []
    });

    expect(WebsiteIRV1Schema.parse(v1).schemaVersion).toBe("1.0");
    const migrated = migrateIRv1ToV2(v1, { originalRevisionId: "rev-legacy-1" });

    expect(migrated.schemaVersion).toBe("2.0");
    expect(migrated.pages).toHaveLength(1);
    expect(migrated.pages[0].route).toBe("/");
    expect(migrated.provenance?.migratedFromVersion).toBe("1.0");
    expect(migrated.provenance?.originalRevisionId).toBe("rev-legacy-1");
    expect(migrated.revisions).toHaveLength(1);
    expect(migrated.revisions[0].id).toBe("rev-legacy-1");
    expect(migrated.revisions[0].schemaVersion).toBe("1.0");

    // Duplicate ID was deduplicated cleanly
    const childIds = migrated.pages[0].root.children[0].children.map((n) => n.id);
    expect(new Set(childIds).size).toBe(childIds.length);
    expect(validateWebsiteIRIntegrity(migrated).valid).toBe(true);

    // WebsiteIRSchema transparently accepts v1 inputs too
    const autoUpgraded = WebsiteIRSchema.parse(v1);
    expect(autoUpgraded.schemaVersion).toBe("2.0");
  });

  it("validates referential integrity and unique IDs across pages, assets, layouts, motion and navigation", () => {
    const website = demoWebsite();
    const broken = structuredClone(website);
    broken.pages.push({
      id: "page-about",
      slug: "about",
      route: "/", // duplicate route!
      title: "About",
      isHome: false,
      layoutId: "missing-layout",
      seo: { ogImageAssetId: "missing-og-asset" },
      root: {
        id: "heading", // duplicate node ID across pages!
        type: "root",
        props: {},
        styles: { base: {} },
        assetRefId: "missing-node-asset",
        componentRefId: "missing-component",
        children: []
      }
    });
    broken.navigation.push({ id: "nav-bad", label: "Broken", pageId: "missing-page", target: "_self", order: 1 });
    broken.motion.timelines.push({
      id: "tl-bad",
      name: "Broken Target",
      targetNodeId: "non-existent-node",
      trigger: { type: "scroll" },
      durationMs: 500,
      delayMs: 0,
      easing: "linear",
      iterations: 1,
      keyframes: [
        { offset: 0, properties: { opacity: 0 } },
        { offset: 1, properties: { opacity: 1 } }
      ],
      reducedMotionBehavior: "instantEnd"
    });

    const result = validateWebsiteIRIntegrity(broken);
    expect(result.valid).toBe(false);
    const codes = new Set(result.errors.map((e) => e.code));
    expect(codes.has("DUPLICATE_PAGE_ROUTE")).toBe(true);
    expect(codes.has("DUPLICATE_NODE_ID")).toBe(true);
    expect(codes.has("MISSING_LAYOUT_REF")).toBe(true);
    expect(codes.has("MISSING_ASSET_REF")).toBe(true);
    expect(codes.has("MISSING_COMPONENT_REF")).toBe(true);
    expect(codes.has("MISSING_PAGE_REF")).toBe(true);
    expect(codes.has("MISSING_TARGET_NODE")).toBe(true);
  });

  it("round-trips unknown/opaque nodes across GrapesJS, Puck and Craft.js without data loss", () => {
    const grapesDoc = {
      title: "Opaque Test",
      components: [
        { id: "hero-sec", tagName: "section", components: [] },
        { id: "custom-3d-widget", tagName: "custom-webgl-canvas", attributes: { "data-scene": "studio" }, components: [] }
      ]
    };

    const imported = grapesjsToIR(grapesDoc, "proj-opaque");
    expect(imported.report.unsupportedNodes).toContain("custom-3d-widget");
    expect(imported.report.opaqueNodes).toBe(1);
    const opaqueNode = imported.website.root.children.find((n) => n.id === "custom-3d-widget");
    expect(opaqueNode?.type).toBe("opaque");
    expect(opaqueNode?.opaque?.originalTag).toBe("custom-webgl-canvas");

    // Round-trip IR -> Puck -> IR -> Craft.js -> IR -> GrapesJS
    const toPuck = irToPuck(imported.website);
    const fromPuck = puckToIR({ title: imported.website.title, rootProps: toPuck.rootProps, content: toPuck.content }, "proj-opaque", imported.website);
    const opaqueAfterPuck = fromPuck.website.root.children.find((n) => n.id === "custom-3d-widget");
    expect(opaqueAfterPuck?.type).toBe("opaque");
    expect(opaqueAfterPuck?.opaque?.originalTag).toBe("custom-webgl-canvas");

    const toCraft = irToCraftjs(fromPuck.website);
    const fromCraft = craftjsToIR(toCraft, "proj-opaque", fromPuck.website);
    const opaqueAfterCraft = fromCraft.website.root.children.find((n) => n.id === "custom-3d-widget");
    expect(opaqueAfterCraft?.type).toBe("opaque");
    expect(opaqueAfterCraft?.opaque?.originalTag).toBe("custom-webgl-canvas");

    const backToGrapes = irToGrapesJS(fromCraft.website);
    const restoredWidget = backToGrapes.components.find((c) => c.id === "custom-3d-widget");
    expect(restoredWidget).toBeDefined();
    expect(restoredWidget?.tagName).toBe("custom-webgl-canvas");
  });

  it("applies validated atomic IR patches and rejects invalid mutations cleanly", () => {
    const initial = demoWebsite();
    const patched = applyIRPatches(initial, [
      {
        op: "updateNodeStyles",
        nodeId: "heading",
        breakpoint: "mobile",
        styles: { fontSize: "2rem", color: "#223322" },
        merge: true
      },
      {
        op: "upsertNodeInteraction",
        nodeId: "cta",
        interaction: {
          id: "int-cta-scroll",
          event: "click",
          action: "scrollTo",
          targetId: "hero"
        }
      }
    ]);
    expect(patched.appliedCount).toBe(2);
    const heading = patched.website.root.children[0].children[0];
    expect(heading.styles.mobile?.fontSize).toBe("2rem");
    expect(heading.styles.base.fontSize).toBe(initial.root.children[0].children[0].styles.base.fontSize);

    // Invalid patch rejected without mutating initial
    expect(() =>
      applyIRPatch(initial, { op: "deleteNode", nodeId: "root" })
    ).toThrow("Cannot delete the root node");
  });

  it("migrates v1->v2 and rolls back cleanly on a copied database without deleting original revisions", async () => {
    const dir = await mkdtemp(join(tmpdir(), "visualbliss-mig-"));
    const sourceDbPath = join(dir, "source.sqlite");
    const copyDbPath = join(dir, "copied.sqlite");
    try {
      const source = new SqliteWebsiteRepository(sourceDbPath);
      const v1 = demoWebsiteV1();
      await source.saveProject("tenant-a", "proj-1", v1);
      await source.createRevision("tenant-a", "proj-1", { id: "orig-v1-rev", ir: v1 });
      source.close();

      // Copy database to test migration + rollback safely
      await copyFile(sourceDbPath, copyDbPath);
      const copied = new SqliteWebsiteRepository(copyDbPath);
      const report = copied.migrateAllV1ToV2("20261208000000_ir_v2");
      expect(report.migratedProjects).toBe(1);

      const migratedStored = AnyWebsiteIRSchema.parse(await copied.getProject("tenant-a", "proj-1"));
      expect(migratedStored.schemaVersion).toBe("2.0");

      const revisionsAfterMig = await copied.listRevisions("tenant-a", "proj-1") as Array<{ id: string }>;
      expect(revisionsAfterMig.some((r) => r.id === "orig-v1-rev")).toBe(true);
      expect(revisionsAfterMig.length).toBe(2);

      // Rollback migration on copied database
      const rollback = copied.rollbackMigration("20261208000000_ir_v2");
      expect(rollback.restoredProjects).toBe(1);

      const restoredStored = AnyWebsiteIRSchema.parse(await copied.getProject("tenant-a", "proj-1"));
      expect(restoredStored.schemaVersion).toBe("1.0");
      expect(restoredStored).toEqual(v1);

      const revisionsAfterRollback = await copied.listRevisions("tenant-a", "proj-1") as Array<{ id: string }>;
      expect(revisionsAfterRollback).toHaveLength(1);
      expect(revisionsAfterRollback[0].id).toBe("orig-v1-rev");
      copied.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("includes additive Prisma migration and non-destructive rollback SQL scripts", async () => {
    const upSql = await readFile(join(process.cwd(), "prisma/migrations/20261208000000_ir_v2_and_migrations/migration.sql"), "utf8");
    const downSql = await readFile(join(process.cwd(), "prisma/migrations/20261208000000_ir_v2_and_migrations/rollback.sql"), "utf8");
    expect(upSql).toContain(`ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "irSchemaVersion"`);
    expect(upSql).toContain(`CREATE TABLE IF NOT EXISTS "ProjectMigrationLog"`);
    expect(upSql).not.toMatch(/DELETE\s+FROM\s+"Revision"/i);
    expect(downSql).toContain(`DROP TABLE IF EXISTS "ProjectMigrationLog"`);
    expect(downSql).not.toMatch(/DELETE\s+FROM\s+"Revision"/i);
  });
});
