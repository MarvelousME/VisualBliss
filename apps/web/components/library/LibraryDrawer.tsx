"use client";

import { useEffect, useState } from "react";
import {
  BUILTIN_LIBRARY_ENTRIES,
  insertLibraryEntryIntoWebsite,
  searchLibraryEntries,
  type LibraryEntry,
  type LibraryItemKind
} from "@visualbliss/library";
import { findNodeById, getActivePage, type WebsiteIR } from "@visualbliss/shared";

interface LibraryDrawerProps {
  initialKind: LibraryItemKind;
  website: WebsiteIR;
  selectedNodeId: string;
  onWebsiteChange(next: WebsiteIR, message: string): void;
  onClose(): void;
}

export default function LibraryDrawer({
  initialKind,
  website,
  selectedNodeId,
  onWebsiteChange,
  onClose
}: LibraryDrawerProps) {
  const [kind, setKind] = useState<LibraryItemKind>(initialKind);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<LibraryEntry[]>(BUILTIN_LIBRARY_ENTRIES);
  const [saveName, setSaveName] = useState("");
  const [status, setStatus] = useState("");

  async function refresh(targetKind = kind, search = query) {
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      params.set("kind", targetKind);
      const res = await fetch(`/api/library?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setItems(data.items ?? []);
        return;
      }
    } catch {
      // Fall back to built-in catalog when offline
    }
    setItems(searchLibraryEntries(BUILTIN_LIBRARY_ENTRIES, { kind: targetKind, query: search }));
  }

  useEffect(() => {
    void refresh(kind, query);
  }, [kind]);

  async function saveSelectedAsComponent() {
    const activePage = getActivePage(website);
    const node = findNodeById(activePage.root, selectedNodeId);
    if (!node || !saveName.trim()) {
      setStatus("Select a node and enter a component name");
      return;
    }
    const res = await fetch("/api/library", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: "component",
        name: saveName.trim(),
        category: "Custom",
        root: node,
        assets: website.assets
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      setStatus(err?.error ?? "Could not save component");
      return;
    }
    setSaveName("");
    setStatus(`Saved "${saveName.trim()}" to library`);
    await refresh("component", "");
  }

  return (
    <div className="studio-modal-backdrop" role="dialog" aria-label="Template and Component Library">
      <div className="studio-modal">
        <div className="studio-modal-header">
          <strong>Template & Component Library</strong>
          <button type="button" onClick={onClose} aria-label="Close library">×</button>
        </div>
        <div className="vault-toolbar">
          {(["section", "component", "template"] as LibraryItemKind[]).map((k) => (
            <button key={k} type="button" className={kind === k ? "active" : ""} onClick={() => setKind(k)}>
              {k}s
            </button>
          ))}
          <input
            aria-label="Search library"
            placeholder="Search templates, sections, components..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void refresh(kind, query)}
          />
          <button type="button" onClick={() => void refresh(kind, query)}>Search</button>
        </div>

        <div className="vault-toolbar">
          <input
            aria-label="Save selected node as component name"
            placeholder={`Save selected (#${selectedNodeId}) as reusable component...`}
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
          />
          <button type="button" onClick={() => void saveSelectedAsComponent()}>Save component</button>
        </div>

        {status && <p className="inline-status" role="status">{status}</p>}

        <div className="vault-grid">
          {items.map((item) => (
            <div key={item.id} className="vault-card">
              <strong>{item.name}</strong>
              <small>{item.category} · {item.kind}</small>
              <p style={{ margin: 0, fontSize: "11px", color: "var(--muted)" }}>{item.description}</p>
              <div className="vault-card-actions">
                <button
                  type="button"
                  onClick={() => {
                    const inserted = insertLibraryEntryIntoWebsite(website, item);
                    onWebsiteChange(inserted.website, `Inserted ${item.name} (#${inserted.insertedRootId})`);
                    onClose();
                  }}
                >
                  Insert into page
                </button>
              </div>
            </div>
          ))}
          {items.length === 0 && <p className="motion-empty">No matching library entries.</p>}
        </div>
      </div>
    </div>
  );
}
