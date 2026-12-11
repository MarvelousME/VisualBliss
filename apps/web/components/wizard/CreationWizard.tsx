"use client";

import { useEffect, useRef, useState } from "react";
import { createBlankWebsite, type WebsiteIR } from "@visualbliss/shared";
import {
  WIZARD_STORAGE_KEY,
  createInitialWizardState,
  isBranchEnabled,
  restoreWizardState,
  serializeWizardState,
  type WizardBranch,
  type WizardDraftState
} from "./wizard-state";

interface CreationWizardProps {
  figmaEnabled?: boolean;
  freshStart?: boolean;
  onBeforeCreate?: () => Promise<void> | void;
  onProjectCreated(projectId: string, website: WebsiteIR, message: string): void;
  onClose(): void;
}

export default function CreationWizard({
  figmaEnabled = false,
  freshStart = false,
  onBeforeCreate,
  onProjectCreated,
  onClose
}: CreationWizardProps) {
  const [state, setState] = useState<WizardDraftState>(() => {
    if (freshStart) {
      if (typeof window !== "undefined") window.localStorage.removeItem(WIZARD_STORAGE_KEY);
      return createInitialWizardState();
    }
    if (typeof window === "undefined") return createInitialWizardState();
    return restoreWizardState(window.localStorage.getItem(WIZARD_STORAGE_KEY));
  });
  const [zipFile, setZipFile] = useState<File | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(WIZARD_STORAGE_KEY, serializeWizardState(state));
    }
  }, [state]);

  function update(patch: Partial<WizardDraftState>) {
    setState((prev) => ({ ...prev, ...patch, updatedAt: new Date().toISOString() }));
  }

  function clearDraft() {
    if (typeof window !== "undefined") window.localStorage.removeItem(WIZARD_STORAGE_KEY);
    setState(createInitialWizardState());
  }

  async function cancelActiveOperation() {
    abortRef.current?.abort();
    abortRef.current = null;
    if (state.urlJobId) {
      await fetch(`/api/import/url/${state.urlJobId}`, { method: "DELETE" }).catch(() => null);
    }
    update({ status: "cancelled", progressMessage: "Operation cancelled safely.", error: null, urlJobId: null });
  }

  async function executeBranch() {
    if (!isBranchEnabled(state.branch, figmaEnabled)) {
      update({ status: "error", error: "Design import branch requires Figma integration (VB-R15) configuration." });
      return;
    }

    // Validate branch inputs before archiving/clearing the current workspace
    if (state.branch === "ai" && !state.aiPrompt.trim()) {
      update({ status: "error", error: "Enter a prompt describing the website you want to build" });
      return;
    }
    if (state.branch === "url") {
      if (!state.sourceUrl.trim()) {
        update({ status: "error", error: "Enter a public HTTP(S) URL" });
        return;
      }
      if (!state.urlAuthorized) {
        update({ status: "error", error: "Confirm you are authorized to capture this website" });
        return;
      }
    }
    if (state.branch === "zip" && !zipFile) {
      update({ status: "error", error: "Select a .zip archive to import" });
      return;
    }
    if (state.branch === "design" && !state.figmaFileKey.trim()) {
      update({ status: "error", error: "Enter a Figma file key" });
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    update({ status: "running", error: null, progressMessage: "Archiving previous workspace to history and clearing canvas..." });

    try {
      await onBeforeCreate?.();
      update({ progressMessage: `Starting ${state.branch} workflow...` });

      if (state.branch === "manual") {
        const title = state.projectTitle.trim() || "Untitled Website";
        const site = createBlankWebsite(title, true);
        const res = await fetch("/api/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ website: site, name: title })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error ?? "Could not create manual project");
        clearDraft();
        onProjectCreated(data.id, data.project, `Created manual project "${title}"`);
        return;
      }

      if (state.branch === "ai") {
        if (!state.aiPrompt.trim()) throw new Error("Enter a prompt describing the website you want to build");
        update({ progressMessage: "Orchestrating AI website generation..." });
        const res = await fetch("/api/ai/generate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ prompt: state.aiPrompt.trim() })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error ?? "AI generation failed");
        clearDraft();
        onProjectCreated(data.id, data.website, "AI website created");
        return;
      }

      if (state.branch === "url") {
        if (!state.sourceUrl.trim()) throw new Error("Enter a public HTTP(S) URL");
        if (!state.urlAuthorized) throw new Error("Confirm you are authorized to capture this website");
        update({ progressMessage: "Capturing full page, CSS, inline styles, JS, media, fonts & design system..." });

        // Prefer full Playwright capture worker when available; fall back seamlessly to deep HTTP+Asset+Design-System import
        const pwRes = await fetch("/api/import/url", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ url: state.sourceUrl.trim(), authorized: true, mode: "playwright", budget: { maxPages: 1 } })
        });
        const pwData = await pwRes.json().catch(() => null);

        if (pwRes.ok && pwData?.jobId) {
          const jobId = String(pwData.jobId);
          update({ urlJobId: jobId, progressMessage: "Browser capture running: extracting DOM, computed styles, CSS, JS & all assets..." });
          for (let attempt = 0; attempt < 300; attempt += 1) {
            if (controller.signal.aborted) throw Object.assign(new Error("Cancelled"), { name: "AbortError" });
            await new Promise((r) => setTimeout(r, 1000));
            const pollRes = await fetch(`/api/import/url/${jobId}`, { signal: controller.signal });
            const pollData = await pollRes.json().catch(() => null);
            const jobStatus = pollData?.job?.status as string | undefined;
            const jobProgressMsg = pollData?.job?.progress?.message as string | undefined;
            if (jobProgressMsg) update({ progressMessage: jobProgressMsg });

            if (jobStatus === "completed" && pollData?.job?.projectId) {
              let site = pollData.website as WebsiteIR | undefined;
              if (!site) {
                const projRes = await fetch(`/api/projects/${pollData.job.projectId}`, { signal: controller.signal });
                const projData = await projRes.json().catch(() => null);
                site = projData?.project?.ir as WebsiteIR | undefined;
              }
              if (site) {
                const summary = pollData.summary as { totalAssetsCopied?: number; designTokensCount?: number } | undefined;
                const detail = summary
                  ? ` (${summary.totalAssetsCopied ?? site.assets.length} assets, ${summary.designTokensCount ?? site.tokens.length} design tokens)`
                  : ` (${site.assets.length} assets, ${site.tokens.length} design tokens)`;
                clearDraft();
                onProjectCreated(pollData.job.projectId, site, `Imported ${state.sourceUrl}${detail}`);
                return;
              }
            }
            if (jobStatus === "failed" || jobStatus === "cancelled") {
              // Fall back to deep HTTP import if headless capture failed (e.g., Chromium/worker error)
              break;
            }
          }
        }

        // Deep HTTP URL import (fetches HTML, all external/inline CSS, JS, images, fonts, SVGs, media & compiles Design System)
        update({ progressMessage: "Downloading HTML, CSS, inline styles, JS, fonts, images & compiling Design System..." });
        const res = await fetch("/api/import/url", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ url: state.sourceUrl.trim(), authorized: true, mode: "http" })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error ?? "URL import failed");
        const summary = data.summary as { totalAssetsCopied?: number; designTokensCount?: number } | undefined;
        const detail = summary
          ? ` (${summary.totalAssetsCopied ?? 0} assets copied, ${summary.designTokensCount ?? 0} design tokens)`
          : "";
        clearDraft();
        onProjectCreated(data.id, data.website, `Imported ${state.sourceUrl}${detail}`);
        return;
      }

      if (state.branch === "zip") {
        if (!zipFile) throw new Error("Select a .zip archive to import");
        update({ progressMessage: `Scanning and importing ${zipFile.name}...` });
        const form = new FormData();
        form.set("file", zipFile);
        const res = await fetch("/api/import/zip", {
          method: "POST",
          signal: controller.signal,
          body: form
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error ?? "ZIP import failed");
        clearDraft();
        onProjectCreated(data.id, data.website, `Imported ${data.framework} ZIP (${data.entries} entries)`);
        return;
      }

      if (state.branch === "design") {
        if (!state.figmaFileKey.trim()) throw new Error("Enter a Figma file key");
        update({ progressMessage: "Importing design nodes from Figma..." });
        const res = await fetch("/api/integrations/figma/import", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ fileKey: state.figmaFileKey.trim() })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error ?? "Figma design import failed");
        clearDraft();
        onProjectCreated(data.id, data.website, "Imported Figma design into IR v2");
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        update({ status: "cancelled", progressMessage: "Operation cancelled.", error: null });
      } else {
        update({
          status: "error",
          error: err instanceof Error ? err.message : "Creation failed",
          progressMessage: ""
        });
      }
    } finally {
      abortRef.current = null;
    }
  }

  const branches: Array<{ id: WizardBranch; label: string; desc: string; disabled?: boolean }> = [
    { id: "manual", label: "Manual", desc: "Start from a clean canonical IR v2 scaffold" },
    { id: "ai", label: "AI Agents", desc: "Generate structured pages via configured AI provider" },
    { id: "url", label: "Import URL", desc: "Capture an authorized public website safely" },
    { id: "zip", label: "Import ZIP", desc: "Reconstruct static, React, Next.js or WordPress archives" },
    { id: "design", label: "Figma Design", desc: figmaEnabled ? "Import Figma frames and tokens" : "Connect Figma OAuth (VB-R15) to unlock", disabled: !figmaEnabled }
  ];

  return (
    <div className="studio-modal-backdrop" role="dialog" aria-label="Adaptive Creation Wizard">
      <div className="studio-modal">
        <div className="studio-modal-header">
          <strong>Create Website — Adaptive Wizard</strong>
          <button type="button" onClick={onClose} aria-label="Close wizard">×</button>
        </div>

        <div className="wizard-branch-grid" role="radiogroup" aria-label="Creation method">
          {branches.map((b) => (
            <button
              key={b.id}
              type="button"
              role="radio"
              aria-checked={state.branch === b.id}
              disabled={b.disabled || state.status === "running"}
              className={`wizard-branch-card ${state.branch === b.id ? "active" : ""}`}
              onClick={() => update({ branch: b.id, step: 2, error: null })}
            >
              <strong>{b.label}</strong>
              <small>{b.desc}</small>
            </button>
          ))}
        </div>

        <div className="wizard-body">
          {state.branch === "manual" && (
            <label>
              PROJECT TITLE
              <input
                aria-label="Manual project title"
                placeholder="e.g. Karoo Architecture Studio"
                value={state.projectTitle}
                onChange={(e) => update({ projectTitle: e.target.value })}
              />
            </label>
          )}
          {state.branch === "ai" && (
            <label>
              WEBSITE BRIEF
              <textarea
                aria-label="AI website brief"
                rows={4}
                placeholder="Describe target audience, pages, tone, visual palette and sections..."
                value={state.aiPrompt}
                onChange={(e) => update({ aiPrompt: e.target.value })}
              />
            </label>
          )}
          {state.branch === "url" && (
            <>
              <label>
                PUBLIC SOURCE URL
                <input
                  aria-label="Source website URL"
                  placeholder="https://example.com"
                  value={state.sourceUrl}
                  onChange={(e) => update({ sourceUrl: e.target.value })}
                />
              </label>
              <label className="motion-checkbox">
                <input
                  type="checkbox"
                  checked={state.urlAuthorized}
                  onChange={(e) => update({ urlAuthorized: e.target.checked })}
                />
                <span>I confirm I am authorized to import this site and respect robots.txt</span>
              </label>
            </>
          )}
          {state.branch === "zip" && (
            <label>
              WEBSITE ZIP ARCHIVE (MAX 100 MB)
              <input
                type="file"
                accept=".zip,application/zip"
                aria-label="ZIP archive file"
                onChange={(e) => setZipFile(e.target.files?.[0] ?? null)}
              />
            </label>
          )}
          {state.branch === "design" && (
            <label>
              FIGMA FILE KEY
              <input
                aria-label="Figma file key"
                placeholder="e.g. AbCdEf123456"
                value={state.figmaFileKey}
                onChange={(e) => update({ figmaFileKey: e.target.value })}
              />
            </label>
          )}
        </div>

        {state.progressMessage && <p className="inline-status" role="status">{state.progressMessage}</p>}
        {state.error && <p className="inline-error" role="alert">{state.error}</p>}

        <div className="wizard-footer">
          {state.status === "running" ? (
            <button type="button" onClick={() => void cancelActiveOperation()}>Cancel safely</button>
          ) : (
            <button type="button" onClick={clearDraft}>Reset draft</button>
          )}
          <button
            type="button"
            className="publish"
            disabled={state.status === "running" || !isBranchEnabled(state.branch, figmaEnabled)}
            onClick={() => void executeBranch()}
          >
            {state.status === "running" ? "Working..." : "Create project"}
          </button>
        </div>
      </div>
    </div>
  );
}
