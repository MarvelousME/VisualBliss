import { app, BrowserWindow, ipcMain, shell } from "electron";
import path from "node:path";
import { WebsiteIRSchema, renderWebsiteHtml } from "@visualbliss/shared";
import {
  LOCAL_TENANT_ID,
  startDesktopLocalRuntime,
  type DesktopLocalRuntime
} from "./local-runtime.js";

let runtime: DesktopLocalRuntime | null = null;

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function registerSecureIpc(activeRuntime: DesktopLocalRuntime) {
  ipcMain.handle("vb:runtime:info", () => ({
    mode: "desktop-sqlite",
    baseUrl: activeRuntime.baseUrl,
    dockerRequired: false,
    version: app.getVersion()
  }));

  ipcMain.handle("vb:projects:list", async () => {
    return activeRuntime.repository.listProjects(LOCAL_TENANT_ID);
  });

  ipcMain.handle("vb:projects:load", async (_event, payload: { projectId?: string }) => {
    if (!payload?.projectId || typeof payload.projectId !== "string") throw new Error("projectId is required");
    return activeRuntime.repository.getProject(LOCAL_TENANT_ID, payload.projectId);
  });

  ipcMain.handle("vb:projects:save", async (_event, payload: { projectId?: string; website?: unknown }) => {
    if (!payload?.projectId || typeof payload.projectId !== "string") throw new Error("projectId is required");
    const ir = WebsiteIRSchema.parse({ ...(payload.website as Record<string, unknown>), projectId: payload.projectId });
    await activeRuntime.repository.saveProject(LOCAL_TENANT_ID, payload.projectId, ir);
    await activeRuntime.repository.createRevision(LOCAL_TENANT_ID, payload.projectId, {
      id: `${Date.now()}`,
      label: "Desktop IPC save",
      ir
    });
    return { saved: true, projectId: payload.projectId };
  });

  ipcMain.handle("vb:export:html", async (_event, payload: { website?: unknown }) => {
    const ir = WebsiteIRSchema.parse(payload?.website);
    return renderWebsiteHtml(ir);
  });

  ipcMain.handle("vb:secrets:set", async (_event, payload: { name?: string; value?: string }) => {
    if (!payload?.name || typeof payload.value !== "string") throw new Error("Secret name and value are required");
    await activeRuntime.secrets.set(payload.name, payload.value);
    return { stored: true };
  });

  ipcMain.handle("vb:secrets:has", async (_event, payload: { name?: string }) => {
    if (!payload?.name) return false;
    return activeRuntime.secrets.has(payload.name);
  });

  ipcMain.handle("vb:secrets:delete", async (_event, payload: { name?: string }) => {
    if (!payload?.name) return { deleted: false };
    await activeRuntime.secrets.delete(payload.name);
    return { deleted: true };
  });
}

async function createWindow() {
  const dataDir = path.join(app.getPath("userData"), "visualbliss-data");
  runtime = await startDesktopLocalRuntime({ dataDir });
  registerSecureIpc(runtime);

  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    title: "VisualBliss Studio (Desktop)",
    backgroundColor: "#101210",
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      preload: path.join(__dirname, "preload.js")
    }
  });

  const studioUrl = process.env.VISUALBLISS_URL ?? `${runtime.baseUrl}/api/health`;
  await window.loadURL(studioUrl);

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
}

app.whenReady().then(() => void createWindow());

app.on("window-all-closed", async () => {
  await runtime?.close();
  runtime = null;
  if (process.platform !== "darwin") app.quit();
});
