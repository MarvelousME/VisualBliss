"use client";

import { useEffect, useMemo, useState } from "react";
import { getActivePage, renderPageHtml, type WebsiteIR } from "@visualbliss/shared";

interface FullPagePreviewModalProps {
  website: WebsiteIR;
  onClose(): void;
}

export default function FullPagePreviewModal({ website, onClose }: FullPagePreviewModalProps) {
  const [pageId, setPageId] = useState(website.activePageId);
  const [widthMode, setWidthMode] = useState<"full" | "desktop" | "tablet" | "mobile">("full");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const activePage = useMemo(
    () => website.pages.find((p) => p.id === pageId) ?? getActivePage(website),
    [website, pageId]
  );

  const html = useMemo(() => renderPageHtml(website, activePage.id), [website, activePage.id]);

  function openInNewTab() {
    const baseHref = typeof window !== "undefined" ? `${window.location.origin}/` : "/";
    const htmlWithBase = html.replace("<head>", `<head><base href="${baseHref}">`);
    const blob = new Blob([htmlWithBase], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener,noreferrer");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  return (
    <div className="fullpage-overlay" role="dialog" aria-label="Full Page Website Preview" aria-modal="true">
      <header className="fullpage-hud">
        <div className="fullpage-hud-left">
          <strong>{website.title}</strong>
          <select
            aria-label="Preview page"
            value={activePage.id}
            onChange={(e) => setPageId(e.target.value)}
          >
            {website.pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} ({p.route})
              </option>
            ))}
          </select>
        </div>

        <div className="fullpage-hud-center" role="group" aria-label="Full page viewport width">
          {(
            [
              ["full", "Full Width"],
              ["desktop", "1440px"],
              ["tablet", "768px"],
              ["mobile", "390px"]
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={widthMode === id ? "active" : ""}
              onClick={() => setWidthMode(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="fullpage-hud-right">
          <button type="button" onClick={openInNewTab}>
            Open in New Tab ↗
          </button>
          <button type="button" className="publish" onClick={onClose}>
            Exit Full Page (Esc)
          </button>
        </div>
      </header>

      <div className={`fullpage-stage ${widthMode}`}>
        <iframe
          className="fullpage-iframe"
          title={`${website.title} full page preview`}
          sandbox="allow-same-origin"
          srcDoc={html}
        />
      </div>
    </div>
  );
}
