import { app, BrowserWindow, shell } from "electron";
import path from "node:path";

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    title: "VisualBliss Studio",
    backgroundColor: "#101210",
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  const studioUrl = process.env.VISUALBLISS_URL ?? "http://localhost:2051";
  window.loadURL(studioUrl);
  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
}

app.whenReady().then(createWindow);
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
