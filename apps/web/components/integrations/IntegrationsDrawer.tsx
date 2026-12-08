"use client";

import { useState } from "react";
import { defaultIntegrationRegistry } from "@visualbliss/integrations";
import type { WebsiteIR } from "@visualbliss/shared";

interface IntegrationsDrawerProps {
  website: WebsiteIR;
  onChange(next: WebsiteIR, message: string): void;
  onClose(): void;
}

export default function IntegrationsDrawer({ website, onChange, onClose }: IntegrationsDrawerProps) {
  const [error, setError] = useState("");
  const adapters = defaultIntegrationRegistry.list();
  const enabledIds = new Set(website.integrations.filter((i) => i.enabled).map((i) => i.id));

  function toggleAdapter(id: string) {
    setError("");
    try {
      if (enabledIds.has(id)) {
        const next = defaultIntegrationRegistry.disableOnWebsite(website, id);
        onChange(next, `Disabled integration ${id}`);
      } else {
        const next = defaultIntegrationRegistry.enableOnWebsite(website, id);
        onChange(next, `Enabled integration ${id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not toggle integration");
    }
  }

  return (
    <div className="studio-modal-backdrop" role="dialog" aria-label="Framework Integrations">
      <div className="studio-modal">
        <div className="studio-modal-header">
          <strong>Framework Integration Registry</strong>
          <button type="button" onClick={onClose} aria-label="Close integrations">×</button>
        </div>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="vault-grid">
          {adapters.map((adapter) => {
            const active = enabledIds.has(adapter.id);
            return (
              <div key={adapter.id} className="vault-card">
                <strong>{adapter.name} <small>v{adapter.version}</small></strong>
                <small>{adapter.category.toUpperCase()} · Formats: {adapter.supportedFormats.join(", ")}</small>
                <p style={{ margin: 0, fontSize: "11px", color: "var(--muted)" }}>{adapter.description}</p>
                {adapter.conflictsWith.length > 0 && (
                  <small style={{ color: "#e5d28a" }}>Conflicts with: {adapter.conflictsWith.join(", ")}</small>
                )}
                <div className="vault-card-actions">
                  <button type="button" onClick={() => toggleAdapter(adapter.id)}>
                    {active ? "Disable" : "Enable"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
