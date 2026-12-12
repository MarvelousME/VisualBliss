export type WizardBranch = "manual" | "ai" | "url" | "styling" | "zip" | "design";
export type WizardStatus = "idle" | "running" | "completed" | "cancelled" | "error";

export interface WizardDraftState {
  branch: WizardBranch;
  step: number;
  projectTitle: string;
  aiPrompt: string;
  sourceUrl: string;
  urlAuthorized: boolean;
  urlJobId: string | null;
  figmaFileKey: string;
  status: WizardStatus;
  progressMessage: string;
  error: string | null;
  updatedAt: string;
}

export const WIZARD_STORAGE_KEY = "visualbliss.creation_wizard.v1";

export function createInitialWizardState(branch: WizardBranch = "manual"): WizardDraftState {
  return {
    branch,
    step: 1,
    projectTitle: "",
    aiPrompt: "",
    sourceUrl: "",
    urlAuthorized: false,
    urlJobId: null,
    figmaFileKey: "",
    status: "idle",
    progressMessage: "",
    error: null,
    updatedAt: new Date().toISOString()
  };
}

export function serializeWizardState(state: WizardDraftState): string {
  return JSON.stringify({ ...state, updatedAt: new Date().toISOString() });
}

export function restoreWizardState(raw: string | null): WizardDraftState {
  if (!raw) return createInitialWizardState();
  try {
    const parsed = JSON.parse(raw) as Partial<WizardDraftState>;
    const validBranches: WizardBranch[] = ["manual", "ai", "url", "styling", "zip", "design"];
    const branch = parsed.branch && validBranches.includes(parsed.branch) ? parsed.branch : "manual";
    return {
      ...createInitialWizardState(branch),
      step: typeof parsed.step === "number" && parsed.step >= 1 && parsed.step <= 3 ? parsed.step : 1,
      projectTitle: typeof parsed.projectTitle === "string" ? parsed.projectTitle : "",
      aiPrompt: typeof parsed.aiPrompt === "string" ? parsed.aiPrompt : "",
      sourceUrl: typeof parsed.sourceUrl === "string" ? parsed.sourceUrl : "",
      urlAuthorized: Boolean(parsed.urlAuthorized),
      urlJobId: typeof parsed.urlJobId === "string" ? parsed.urlJobId : null,
      figmaFileKey: typeof parsed.figmaFileKey === "string" ? parsed.figmaFileKey : "",
      status: parsed.status === "running" ? "idle" : (parsed.status ?? "idle"),
      progressMessage: typeof parsed.progressMessage === "string" ? parsed.progressMessage : "",
      error: typeof parsed.error === "string" ? parsed.error : null
    };
  } catch {
    return createInitialWizardState();
  }
}

export function isBranchEnabled(branch: WizardBranch, figmaEnabled: boolean): boolean {
  if (branch === "design") return figmaEnabled;
  return true;
}
