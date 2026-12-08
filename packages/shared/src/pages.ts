import { randomUUID } from "node:crypto";
import { applyIRPatches, type IRPatchOperation } from "./ir-patches";
import {
  collectAllNodes,
  type NavigationItem,
  type PageSeo,
  type SharedLayout,
  type WebsiteIR,
  type WebsiteNode,
  type WebsitePage
} from "./website-ir";

export function normalizeRoute(rawRoute: string): string {
  const trimmed = rawRoute.trim().toLowerCase();
  if (!trimmed || trimmed === "/") return "/";
  const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const cleaned = withSlash.replace(/[^a-z0-9/_-]/g, "-").replace(/\/+/g, "/").replace(/\/$/, "");
  return cleaned || "/";
}

export function normalizeSlug(rawSlug: string): string {
  const cleaned = rawSlug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "page";
}

function collectProjectNodeIds(website: WebsiteIR): Set<string> {
  const ids = new Set<string>();
  for (const page of website.pages) {
    for (const node of collectAllNodes(page.root)) ids.add(node.id);
  }
  for (const layout of website.sharedLayouts) {
    if (layout.header) for (const n of collectAllNodes(layout.header)) ids.add(n.id);
    if (layout.footer) for (const n of collectAllNodes(layout.footer)) ids.add(n.id);
  }
  return ids;
}

function uniqueId(base: string, used: Set<string>): string {
  let candidate = base;
  let counter = 2;
  while (used.has(candidate)) {
    candidate = `${base}-${counter}`;
    counter += 1;
  }
  used.add(candidate);
  return candidate;
}

export function createBlankPage(
  website: WebsiteIR,
  input: {
    title: string;
    route?: string;
    slug?: string;
    layoutId?: string;
    seo?: PageSeo;
    isHome?: boolean;
  }
): WebsitePage {
  const slug = normalizeSlug(input.slug ?? input.title);
  const route = normalizeRoute(input.route ?? (slug === "home" ? "/" : `/${slug}`));
  const usedIds = collectProjectNodeIds(website);
  const pageId = `page-${slug}-${randomUUID().slice(0, 6)}`;
  const rootId = uniqueId(`root-${slug}`, usedIds);
  const sectionId = uniqueId(`section-${slug}`, usedIds);
  const headingId = uniqueId(`heading-${slug}`, usedIds);
  const textId = uniqueId(`text-${slug}`, usedIds);
  const now = new Date().toISOString();

  const root: WebsiteNode = {
    id: rootId,
    type: "root",
    tagName: "main",
    name: `${input.title} Root`,
    props: { lang: website.locale },
    styles: {
      base: {
        background: website.root.styles.base.background ?? "#F5F2EA",
        color: website.root.styles.base.color ?? "#18201B",
        minHeight: "100vh"
      }
    },
    source: { engine: "visualbliss", originMode: "authored", confidence: 1 },
    children: [
      {
        id: sectionId,
        type: "section",
        tagName: "section",
        name: "Main Section",
        props: { "aria-label": input.title },
        styles: { base: { display: "grid", gap: "16px", padding: "72px 8%" } },
        source: { engine: "visualbliss", originMode: "authored", confidence: 1 },
        children: [
          {
            id: headingId,
            type: "heading",
            tagName: "h1",
            name: "Page Heading",
            props: { text: input.title },
            styles: { base: { fontSize: "clamp(2.25rem, 5vw, 4rem)", lineHeight: "1.05" } },
            children: []
          },
          {
            id: textId,
            type: "text",
            tagName: "p",
            name: "Intro Copy",
            props: { text: `Content for ${input.title}.` },
            styles: { base: { maxWidth: "680px", lineHeight: "1.6" } },
            children: []
          }
        ]
      }
    ]
  };

  return {
    id: pageId,
    slug,
    route,
    title: input.title.trim().slice(0, 160),
    isHome: Boolean(input.isHome),
    layoutId: input.layoutId,
    seo: {
      title: input.seo?.title ?? input.title.trim().slice(0, 160),
      description: input.seo?.description,
      canonicalUrl: input.seo?.canonicalUrl,
      ogTitle: input.seo?.ogTitle,
      ogDescription: input.seo?.ogDescription,
      ogImageAssetId: input.seo?.ogImageAssetId,
      noIndex: input.seo?.noIndex
    },
    root,
    createdAt: now,
    updatedAt: now
  };
}

export function addPageToWebsite(
  website: WebsiteIR,
  input: {
    title: string;
    route?: string;
    slug?: string;
    layoutId?: string;
    seo?: PageSeo;
    addToNavigation?: boolean;
    select?: boolean;
  }
): { website: WebsiteIR; page: WebsitePage } {
  const page = createBlankPage(website, input);
  const ops: IRPatchOperation[] = [{ op: "upsertPage", page }];
  if (input.addToNavigation !== false) {
    const nextNav: NavigationItem[] = [
      ...website.navigation,
      {
        id: `nav-${page.id}`,
        label: page.title.slice(0, 80),
        pageId: page.id,
        href: page.route,
        target: "_self",
        order: website.navigation.length
      }
    ];
    ops.push({ op: "setNavigation", items: nextNav });
  }
  if (input.select !== false) {
    ops.push({ op: "selectPage", pageId: page.id });
  }
  const result = applyIRPatches(website, ops);
  return { website: result.website, page };
}

export function createDefaultSharedLayout(website: WebsiteIR, name = "Default Site Layout"): SharedLayout {
  const usedIds = collectProjectNodeIds(website);
  const layoutId = `layout-${randomUUID().slice(0, 8)}`;
  const headerId = uniqueId(`header-${layoutId}`, usedIds);
  const navId = uniqueId(`nav-${layoutId}`, usedIds);
  const footerId = uniqueId(`footer-${layoutId}`, usedIds);
  const footerCopyId = uniqueId(`footer-copy-${layoutId}`, usedIds);

  const navLinks: WebsiteNode[] = website.pages.map((p) => ({
    id: uniqueId(`nav-link-${p.slug}`, usedIds),
    type: "link",
    tagName: "a",
    name: p.title,
    props: { text: p.title, href: p.route },
    styles: { base: { color: "inherit", textDecoration: "none", fontWeight: "500" } },
    children: []
  }));

  return {
    id: layoutId,
    name,
    slots: ["main"],
    header: {
      id: headerId,
      type: "section",
      tagName: "header",
      name: "Site Header",
      props: { "aria-label": "Site Header" },
      styles: { base: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "20px 8%", borderBottom: "1px solid rgba(0,0,0,0.08)" } },
      children: [
        {
          id: navId,
          type: "nav",
          tagName: "nav",
          name: "Primary Navigation",
          props: { "aria-label": "Primary Navigation" },
          styles: { base: { display: "flex", gap: "20px", alignItems: "center" } },
          children: navLinks
        }
      ]
    },
    footer: {
      id: footerId,
      type: "section",
      tagName: "footer",
      name: "Site Footer",
      props: { "aria-label": "Site Footer" },
      styles: { base: { padding: "32px 8%", borderTop: "1px solid rgba(0,0,0,0.08)", fontSize: "0.875rem" } },
      children: [
        {
          id: footerCopyId,
          type: "text",
          tagName: "p",
          props: { text: `© ${new Date().getFullYear()} ${website.title}` },
          styles: { base: { margin: "0" } },
          children: []
        }
      ]
    }
  };
}

export function resolvePageByRoute(website: WebsiteIR, route: string): WebsitePage | undefined {
  const normalized = normalizeRoute(route);
  return website.pages.find((p) => normalizeRoute(p.route) === normalized);
}
