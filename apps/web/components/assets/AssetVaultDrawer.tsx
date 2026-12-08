"use client";

import { useEffect, useState } from "react";

interface VaultAsset {
  id: string;
  filename: string;
  mimeType: string;
  byteLength: number;
  contentHash: string;
  alt: string | null;
  tags: string[];
  referenceCount: number;
}

interface AssetVaultDrawerProps {
  projectId: string | null;
  onInsertAsset(asset: { id: string; filename: string; mimeType: string; alt?: string }): void;
  onClose(): void;
}

export default function AssetVaultDrawer({ projectId, onInsertAsset, onClose }: AssetVaultDrawerProps) {
  const [assets, setAssets] = useState<VaultAsset[]>([]);
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadAssets(search = query) {
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    const res = await fetch(`/api/assets?${params.toString()}`);
    if (!res.ok) {
      setStatus("Could not load Asset Vault");
      return;
    }
    const data = await res.json();
    setAssets(data.assets ?? []);
  }

  useEffect(() => {
    void loadAssets("");
  }, []);

  async function handleUpload(file: File | null) {
    if (!file) return;
    setBusy(true);
    setStatus("Uploading asset...");
    try {
      const form = new FormData();
      form.set("file", file);
      if (projectId) form.set("projectId", projectId);
      const res = await fetch("/api/assets", { method: "POST", body: form });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "Upload failed");
      setStatus(data.deduplicated ? `Deduplicated existing asset (${file.name})` : `Uploaded ${file.name}`);
      await loadAssets();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/assets/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "Delete failed");
      setSelectedIds((prev) => prev.filter((item) => item !== id));
      setStatus("Asset deleted");
      await loadAssets();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleExportZip(onlySelected: boolean) {
    setBusy(true);
    try {
      const res = await fetch("/api/assets/export", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(onlySelected ? { assetIds: selectedIds } : {})
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error ?? "Asset ZIP export failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "visualbliss-assets.zip";
      a.click();
      URL.revokeObjectURL(url);
      setStatus("Asset ZIP downloaded");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Export failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="studio-modal-backdrop" role="dialog" aria-label="Asset Vault">
      <div className="studio-modal">
        <div className="studio-modal-header">
          <strong>Asset Vault</strong>
          <button type="button" onClick={onClose} aria-label="Close Asset Vault">×</button>
        </div>
        <div className="vault-toolbar">
          <input
            aria-label="Search assets"
            placeholder="Search by filename, alt or tag..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void loadAssets(query)}
          />
          <button type="button" onClick={() => void loadAssets(query)} disabled={busy}>Search</button>
          <label className="upload-btn">
            Upload
            <input type="file" hidden onChange={(e) => void handleUpload(e.target.files?.[0] ?? null)} />
          </label>
          <button type="button" onClick={() => void handleExportZip(false)} disabled={busy || assets.length === 0}>Export All ZIP</button>
          <button type="button" onClick={() => void handleExportZip(true)} disabled={busy || selectedIds.length === 0}>Export Selected ({selectedIds.length})</button>
        </div>

        {status && <p className="inline-status" role="status">{status}</p>}

        <div className="vault-grid">
          {assets.map((asset) => {
            const checked = selectedIds.includes(asset.id);
            return (
              <div key={asset.id} className="vault-card">
                <div className="vault-card-top">
                  <input
                    type="checkbox"
                    aria-label={`Select ${asset.filename}`}
                    checked={checked}
                    onChange={(e) => setSelectedIds((prev) => e.target.checked ? [...prev, asset.id] : prev.filter((x) => x !== asset.id))}
                  />
                  <strong>{asset.filename}</strong>
                </div>
                <small>{asset.mimeType} · {(asset.byteLength / 1024).toFixed(1)} KB · {asset.referenceCount} ref(s)</small>
                <div className="vault-card-actions">
                  <button type="button" onClick={() => onInsertAsset({ id: asset.id, filename: asset.filename, mimeType: asset.mimeType, alt: asset.alt ?? undefined })}>Insert</button>
                  <button type="button" onClick={() => void handleDelete(asset.id)} disabled={busy}>Delete</button>
                </div>
              </div>
            );
          })}
          {assets.length === 0 && <p className="motion-empty">No assets in vault yet.</p>}
        </div>
      </div>
    </div>
  );
}
