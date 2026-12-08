import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { BUILTIN_LIBRARY_ENTRIES, searchLibraryEntries, type LibraryEntry, type LibraryItemKind } from "@visualbliss/library";
import { WebsiteNodeSchema } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../lib/auth";
import { prisma } from "../../../lib/prisma";

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const q = request.nextUrl.searchParams.get("q") ?? "";
  const kindParam = request.nextUrl.searchParams.get("kind") ?? "";
  const kind = (["template", "section", "component"].includes(kindParam) ? kindParam : undefined) as LibraryItemKind | undefined;

  const stored = await prisma.libraryItem.findMany({
    where: { tenantId: principal.tenantId, ...(kind ? { kind } : {}) },
    orderBy: { updatedAt: "desc" },
    take: 200
  });

  const customEntries: LibraryEntry[] = stored.map((item) => {
    const payload = (item.payload && typeof item.payload === "object" ? item.payload : {}) as Record<string, unknown>;
    return {
      id: item.id,
      kind: item.kind as LibraryItemKind,
      name: item.name,
      category: item.category,
      description: item.description,
      tags: item.tags,
      root: payload.root as LibraryEntry["root"],
      variants: Array.isArray(payload.variants) ? (payload.variants as LibraryEntry["variants"]) : [],
      assets: Array.isArray(payload.assets) ? (payload.assets as LibraryEntry["assets"]) : []
    };
  });

  const all = searchLibraryEntries([...customEntries, ...BUILTIN_LIBRARY_ENTRIES], { query: q, kind });
  return NextResponse.json({ items: all });
}

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const body = await request.json().catch(() => null);
  const kind = body?.kind;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const category = typeof body?.category === "string" ? body.category.trim() : "General";
  if (!["template", "section", "component"].includes(kind) || !name || name.length > 120) {
    return NextResponse.json({ error: "Valid kind (template|section|component) and name are required" }, { status: 400 });
  }
  const parsedRoot = WebsiteNodeSchema.safeParse(body?.root);
  if (!parsedRoot.success) {
    return NextResponse.json({ error: "Valid root WebsiteNode is required" }, { status: 400 });
  }

  const saved = await prisma.libraryItem.create({
    data: {
      tenantId: principal.tenantId,
      kind,
      name,
      category: category.slice(0, 80) || "General",
      description: typeof body?.description === "string" ? body.description.trim().slice(0, 500) : "",
      tags: Array.isArray(body?.tags)
        ? body.tags.filter((t: unknown): t is string => typeof t === "string").map((t: string) => t.trim().toLowerCase()).slice(0, 20)
        : [],
      payload: JSON.parse(JSON.stringify({
        root: parsedRoot.data,
        variants: Array.isArray(body?.variants) ? body.variants : [],
        assets: Array.isArray(body?.assets) ? body.assets : []
      })) as Prisma.InputJsonValue
    }
  });

  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "library.item.created",
      metadata: { libraryItemId: saved.id, kind, name }
    }
  });

  return NextResponse.json({ id: saved.id, item: saved }, { status: 201 });
}
