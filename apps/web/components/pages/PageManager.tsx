"use client";

import { useState } from "react";
import {
  addPageToWebsite,
  applyIRPatches,
  createDefaultSharedLayout,
  normalizeRoute,
  type WebsiteIR
} from "@visualbliss/shared";

interface PageManagerProps {
  website: WebsiteIR;
  onChange(website: WebsiteIR, notice?: string): void;
}

export default function PageManager({ website, onChange }: PageManagerProps) {
  const [newTitle, setNewTitle] = useState("");
  const [newRoute, setNewRoute] = useState("");
  const [error, setError] = useState("");
  const activePage = website.pages.find((p) => p.id === website.activePageId) ?? website.pages[0];

  function handleCreatePage() {
    const title = newTitle.trim();
    if (!title) {
      setError("Enter a page title");
      return;
    }
    const route = newRoute.trim() ? normalizeRoute(newRoute) : undefined;
    if (route && website.pages.some((p) => normalizeRoute(p.route) === route)) {
      setError(`Route "${route}" already exists`);
      return;
    }
    try {
      const created = addPageToWebsite(website, { title, route });
      setNewTitle("");
      setNewRoute("");
      setError("");
      onChange(created.website, `Added page ${created.page.route}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add page");
    }
  }

  function handleSelectPage(pageId: string) {
    try {
      const updated = applyIRPatches(website, [{ op: "selectPage", pageId }]);
      setError("");
      onChange(updated.website);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not switch page");
    }
  }

  function handleDeletePage(pageId: string) {
    try {
      const updated = applyIRPatches(website, [{ op: "deletePage", pageId }]);
      setError("");
      onChange(updated.website, "Page deleted");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete page");
    }
  }

  function handleUpdateSeo(field: "title" | "description" | "canonicalUrl", value: string) {
    if (!activePage) return;
    try {
      const updated = applyIRPatches(website, [
        { op: "updatePageSeo", pageId: activePage.id, seo: { [field]: value || undefined } }
      ]);
      onChange(updated.website);
    } catch (err) {
      setError(err instanceof Error ? err.message : "SEO update failed");
    }
  }

  function handleToggleSharedLayout() {
    if (!activePage) return;
    try {
      if (website.sharedLayouts.length === 0) {
        const layout = createDefaultSharedLayout(website, "Site Header & Footer");
        const updated = applyIRPatches(website, [
          { op: "upsertLayout", layout },
          ...website.pages.map((p) => ({ op: "updatePageMeta" as const, pageId: p.id, layoutId: layout.id }))
        ]);
        onChange(updated.website, "Shared site header & footer layout attached to all pages");
      } else {
        const firstLayout = website.sharedLayouts[0];
        const nextLayoutId = activePage.layoutId ? null : firstLayout.id;
        const updated = applyIRPatches(website, [
          { op: "updatePageMeta", pageId: activePage.id, layoutId: nextLayoutId }
        ]);
        onChange(updated.website, nextLayoutId ? "Shared layout applied to page" : "Shared layout detached from page");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Layout update failed");
    }
  }

  return (
    <div className="page-manager" aria-label="Pages and SEO">
      <p className="sidebar-label">PAGES ({website.pages.length})</p>
      <div className="page-list">
        {website.pages.map((page) => (
          <div className={`page-row ${page.id === activePage?.id ? "active" : ""}`} key={page.id}>
            <button
              type="button"
              className="page-select-btn"
              onClick={() => handleSelectPage(page.id)}
              aria-current={page.id === activePage?.id ? "page" : undefined}
            >
              <span>{page.title}</span>
              <small>{page.route}</small>
            </button>
            {website.pages.length > 1 && (
              <button
                type="button"
                className="page-delete-btn"
                aria-label={`Delete ${page.title}`}
                onClick={() => handleDeletePage(page.id)}
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="page-add-form">
        <input
          aria-label="New page title"
          placeholder="Page title (e.g. Pricing)"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
        />
        <input
          aria-label="New page route"
          placeholder="Route (e.g. /pricing)"
          value={newRoute}
          onChange={(e) => setNewRoute(e.target.value)}
        />
        <button type="button" onClick={handleCreatePage}>Add page</button>
      </div>

      {activePage && (
        <div className="page-seo-box">
          <p className="sidebar-label">PAGE SEO & LAYOUT</p>
          <input
            aria-label="SEO Title"
            placeholder="SEO title"
            value={activePage.seo.title ?? ""}
            onChange={(e) => handleUpdateSeo("title", e.target.value)}
          />
          <input
            aria-label="SEO Description"
            placeholder="Meta description"
            value={activePage.seo.description ?? ""}
            onChange={(e) => handleUpdateSeo("description", e.target.value)}
          />
          <button type="button" onClick={handleToggleSharedLayout}>
            {activePage.layoutId ? "Detach shared layout" : "Attach shared layout"}
          </button>
        </div>
      )}

      {error && <p className="inline-error" role="alert">{error}</p>}
    </div>
  );
}
