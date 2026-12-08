import { contextBridge, ipcRenderer } from "electron";
import { isAllowedIpcChannel } from "./local-runtime.js";

/**
 * Strict preload bridge exposing ONLY allowlisted IPC channels.
 * Raw ipcRenderer, Node APIs, filesystem, and shell access are never exposed to the renderer.
 */
function safeInvoke(channel: string, payload?: unknown): Promise<unknown> {
  if (!isAllowedIpcChannel(channel)) {
    return Promise.reject(new Error(`Blocked unauthorized IPC channel: ${channel}`));
  }
  return ipcRenderer.invoke(channel, payload);
}

contextBridge.exposeInMainWorld("visualBlissDesktop", Object.freeze({
  getRuntimeInfo: () => safeInvoke("vb:runtime:info"),
  listProjects: () => safeInvoke("vb:projects:list"),
  saveProject: (projectId: string, website: unknown) => safeInvoke("vb:projects:save", { projectId, website }),
  loadProject: (projectId: string) => safeInvoke("vb:projects:load", { projectId }),
  exportHtml: (website: unknown) => safeInvoke("vb:export:html", { website }),
  setSecret: (name: string, value: string) => safeInvoke("vb:secrets:set", { name, value }),
  hasSecret: (name: string) => safeInvoke("vb:secrets:has", { name }),
  deleteSecret: (name: string) => safeInvoke("vb:secrets:delete", { name })
}));
