"use client";

import { useEffect, useRef, useState } from "react";
import { createBlankWebsite, mergeWebsiteIRAppend, type WebsiteIR } from "@visualbliss/shared";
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
  /** When "append" (Resume Wizard), appends content into the current project without creating a duplicate project. */
  mode?: "new" | "append";
  currentProjectId?: string | null;
  currentWebsite?: WebsiteIR;
  onBeforeCreate?: () => Promise<void> | void;
  onProjectCreated(projectId: string | null, website: WebsiteIR, message: string, appended?: boolean): void;
  onClose(): void;
}

export default function CreationWizard({
  figmaEnabled = false,
  freshStart = false,
  mode = "new",
  currentProjectId = null,
  currentWebsite,
  onBeforeCreate,
  onProjectCreated,
  onClose
}: CreationWizardProps) {
  const isAppendMode = mode === "append" && Boolean(currentWebsite);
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
    if (state.branch === "url" || state.branch === "styling") {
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
    update({
      status: "running",
      error: null,
      progressMessage: isAppendMode
        ? `Appending ${state.branch} content into "${currentWebsite?.title ?? "current project"}"...`
        : "Archiving previous workspace to history and clearing canvas..."
    });

    try {
      if (!isAppendMode) {
        await onBeforeCreate?.();
      }
      update({ progressMessage: isAppendMode ? `Running ${state.branch} append workflow...` : `Starting ${state.branch} workflow...` });

      if (state.branch === "manual") {
        const title = state.projectTitle.trim() || (isAppendMode ? "New Section" : "Untitled Website");
        const site = createBlankWebsite(title, true);

        if (isAppendMode && currentWebsite) {
          const merged = mergeWebsiteIRAppend(currentWebsite, site);
          if (currentProjectId) {
            const res = await fetch(`/api/projects/${currentProjectId}`, {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              signal: controller.signal,
              body: JSON.stringify({
                website: merged.website,
                name: currentWebsite.title,
                label: `Resume Wizard append: ${title}`
              })
            });
            const data = await res.json().catch(() => null);
            if (!res.ok) throw new Error(data?.error ?? "Could not append to current project");
            clearDraft();
            const note = merged.addedNodes > 0
              ? `Appended "${title}" into "${currentWebsite.title}" (no duplicate project created)`
              : `Section "${title}" already exists in "${currentWebsite.title}" (deduplicated)`;
            onProjectCreated(currentProjectId, data.website ?? merged.website, note, true);
            return;
          }
          clearDraft();
          const note = merged.addedNodes > 0
            ? `Appended "${title}" into "${currentWebsite.title}"`
            : `Section "${title}" already exists in "${currentWebsite.title}" (deduplicated)`;
          onProjectCreated(null, merged.website, note, true);
          return;
        }

        const res = await fetch("/api/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ website: site, name: title })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error ?? "Could not create manual project");
        clearDraft();
        onProjectCreated(data.id, data.project, `Created manual project "${title}"`, false);
        return;
      }

      if (state.branch === "ai") {
        if (!state.aiPrompt.trim()) throw new Error("Enter a prompt describing the website you want to build");
        update({ progressMessage: "Orchestrating AI website generation..." });
        const res = await fetch("/api/ai/generate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            prompt: state.aiPrompt.trim(),
            ...(isAppendMode && currentProjectId ? { appendToProjectId: currentProjectId } : {})
          })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error ?? "AI generation failed");
        clearDraft();
        if (isAppendMode && currentWebsite && !currentProjectId) {
          const merged = mergeWebsiteIRAppend(currentWebsite, data.website);
          onProjectCreated(null, merged.website, `Appended AI content into "${currentWebsite.title}"`, true);
          return;
        }
        onProjectCreated(
          data.id,
          data.website,
          isAppendMode ? `Appended AI content into "${currentWebsite?.title ?? "project"}"` : "AI website created",
          isAppendMode
        );
        return;
      }

      if (state.branch === "url" || state.branch === "styling") {
        if (!state.sourceUrl.trim()) throw new Error("Enter a public HTTP(S) URL");
        if (!state.urlAuthorized) throw new Error("Confirm you are authorized to capture this website");

        const isStylingBranch = state.branch === "styling";
        const importScope = isStylingBranch ? "styling-and-animations" : "full";
        update({
          progressMessage: isStylingBranch
            ? "Retrieving Design System, CSS, JS, inline code, snippets, animations & all *.* referenced files from <link> and <script> tags..."
            : "Capturing full page, CSS, inline styles, JS, media, fonts & design system..."
        });

        const appendTarget = isAppendMode && currentProjectId ? currentProjectId : undefined;
        const formatImportDetail = (
          summary: {
            totalAssetsCopied?: number;
            designTokensCount?: number;
            animationsExtracted?: number;
            codeSnippetsCount?: number;
            fileExtensionsFound?: string[];
          } | undefined,
          site: WebsiteIR
        ) => {
          const assetsN = summary?.totalAssetsCopied ?? site.assets.length;
          const tokensN = summary?.designTokensCount ?? site.tokens.length;
          const animsN = summary?.animationsExtracted ?? site.motion.timelines.length;
          const snippetsN = summary?.codeSnippetsCount ?? 0;
          if (isStylingBranch) {
            return ` (${assetsN} files, ${tokensN} design tokens, ${animsN} animations, ${snippetsN} code snippets)`;
          }
          return ` (${assetsN} assets, ${tokensN} design tokens${animsN > 0 ? `, ${animsN} animations` : ""})`;
        };

        // Prefer full Playwright capture worker when available; fall back seamlessly to deep HTTP+Asset+Design-System import
        const pwRes = await fetch("/api/import/url", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            url: state.sourceUrl.trim(),
            authorized: true,
            mode: "playwright",
            importScope,
            budget: { maxPages: 1 },
            ...(appendTarget ? { appendToProjectId: appendTarget } : {})
          })
        });
        const pwData = await pwRes.json().catch(() => null);

        if (pwRes.ok && pwData?.jobId) {
          const jobId = String(pwData.jobId);
          update({
            urlJobId: jobId,
            progressMessage: isStylingBranch
              ? "Browser capture running: extracting Design System, CSS, JS, inline code, snippets, animations & *.* assets..."
              : "Browser capture running: extracting DOM, computed styles, CSS, JS & all assets..."
          });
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
                const detail = formatImportDetail(pollData.summary, site);
                const verb = isStylingBranch ? "Imported Styling & Animations from" : "Imported";
                clearDraft();
                if (isAppendMode && currentWebsite && !currentProjectId) {
                  const merged = mergeWebsiteIRAppend(currentWebsite, site, { stylingOnly: isStylingBranch });
                  onProjectCreated(null, merged.website, `Applied ${isStylingBranch ? "Styling & Animations from " : ""}${state.sourceUrl}${detail}`, true);
                  return;
                }
                onProjectCreated(
                  pollData.job.projectId,
                  site,
                  isAppendMode
                    ? `${isStylingBranch ? "Applied Styling & Animations from" : "Appended"} ${state.sourceUrl} into "${currentWebsite?.title ?? "project"}"${detail}`
                    : `${verb} ${state.sourceUrl}${detail}`,
                  isAppendMode
                );
                return;
              }
            }
            if (jobStatus === "failed" || jobStatus === "cancelled") {
              break;
            }
          }
        }

        // Deep HTTP URL import (fetches HTML, all external/inline CSS, JS, inline snippets, animations, fonts, media & *.* files)
        update({
          progressMessage: isStylingBranch
            ? "Downloading CSS, JS, inline code, snippets, animations, Design System & *.* files from <link> and <script> tags..."
            : "Downloading HTML, CSS, inline styles, JS, fonts, images & compiling Design System..."
        });
        const res = await fetch("/api/import/url", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            url: state.sourceUrl.trim(),
            authorized: true,
            mode: "http",
            importScope,
            ...(appendTarget ? { appendToProjectId: appendTarget } : {})
          })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error ?? "URL import failed");
        const detail = formatImportDetail(data.summary, data.website);
        const verb = isStylingBranch ? "Imported Styling & Animations from" : "Imported";
        clearDraft();
        if (isAppendMode && currentWebsite && !currentProjectId) {
          const merged = mergeWebsiteIRAppend(currentWebsite, data.website, { stylingOnly: isStylingBranch });
          onProjectCreated(null, merged.website, `Applied ${isStylingBranch ? "Styling & Animations from " : ""}${state.sourceUrl}${detail}`, true);
          return;
        }
        onProjectCreated(
          data.id,
          data.website,
          isAppendMode
            ? `${isStylingBranch ? "Applied Styling & Animations from" : "Appended"} ${state.sourceUrl} into "${currentWebsite?.title ?? "project"}"${detail}`
            : `${verb} ${state.sourceUrl}${detail}`,
          isAppendMode
        );
        return;
      }

      if (state.branch === "zip") {
        if (!zipFile) throw new Error("Select a .zip archive to import");
        update({ progressMessage: `Scanning and importing ${zipFile.name}...` });
        const form = new FormData();
        form.set("file", zipFile);
        if (isAppendMode && currentProjectId) form.set("appendToProjectId", currentProjectId);
        const res = await fetch("/api/import/zip", {
          method: "POST",
          signal: controller.signal,
          body: form
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error ?? "ZIP import failed");
        clearDraft();
        if (isAppendMode && currentWebsite && !currentProjectId) {
          const merged = mergeWebsiteIRAppend(currentWebsite, data.website);
          onProjectCreated(null, merged.website, `Appended ${data.framework} ZIP into "${currentWebsite.title}"`, true);
          return;
        }
        onProjectCreated(
          data.id,
          data.website,
          isAppendMode
            ? `Appended ${data.framework} ZIP (${data.entries} entries) into "${currentWebsite?.title ?? "project"}"`
            : `Imported ${data.framework} ZIP (${data.entries} entries)`,
          isAppendMode
        );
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
    { id: "styling", label: "Import Styling & Animations", desc: "Extract Design System, CSS, JS, inline snippets, animations & *.* linked files from URL" },
    { id: "zip", label: "Import ZIP", desc: "Reconstruct static, React, Next.js or WordPress archives" },
    { id: "design", label: "Figma Design", desc: figmaEnabled ? "Import Figma frames and tokens" : "Connect Figma OAuth (VB-R15) to unlock", disabled: !figmaEnabled }
  ];

  return (
    <div className="studio-modal-backdrop" role="dialog" aria-label="Adaptive Creation Wizard">
      <div className="studio-modal">
        <div className="studio-modal-header">
          <div>
            <strong>{isAppendMode ? `Resume Wizard — Append to "${currentWebsite?.title}"` : "Create Website — Adaptive Wizard"}</strong>
            {isAppendMode && (
              <small className="admin-subtitle">
                Appends new sections, pages, assets &amp; tokens into your active project without creating a duplicate project.
              </small>
            )}
          </div>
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
          {(state.branch === "url" || state.branch === "styling") && (
            <>
              {state.branch === "styling" && (
                <div className="wizard-scope-box">
                  <strong>Styling, Animations &amp; Asset Extraction Scope</strong>
                  <p>
                    Downloads every referenced asset from <code>&lt;link&gt;</code> &amp; <code>&lt;script&gt;</code> tags plus CSS/JS references (<code>*.*</code>: CSS, JS, fonts, images, SVGs, Lottie JSON, media, WASM, GLB, manifests), extracts the full Design System tokens, captures inline CSS/JS &amp; code snippets, and imports CSS <code>@keyframes</code> / JS animations into Motion Studio.
                    {isAppendMode ? " Existing pages and content in your active project are preserved." : ""}
                  </p>
                  <div className="wizard-scope-chips">
                    <span>Design System</span>
                    <span>CSS &amp; @import</span>
                    <span>JS &amp; Modules</span>
                    <span>Inline Code &amp; Snippets</span>
                    <span>@keyframes &amp; Motion</span>
                    <span>All *.* &lt;link&gt;/&lt;script&gt; Files</span>
                  </div>
                </div>
              )}
              <label>
                {state.branch === "styling" ? "SOURCE URL FOR STYLING & ANIMATIONS" : "PUBLIC SOURCE URL"}
                <input
                  aria-label={state.branch === "styling" ? "Styling and animations source URL" : "Source website URL"}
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
            {state.status === "running"
              ? "Working..."
              : state.branch === "styling"
                ? (isAppendMode ? "Import Styling & Animations" : "Import Styling Kit")
                : isAppendMode
                  ? "Append to project"
                  : "Create project"}
          </button>
        </div>
      </div>
    </div>
  );
}
