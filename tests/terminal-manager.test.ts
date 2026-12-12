import { describe, expect, it } from "vitest";
import {
  closeTerminalSession,
  createTerminalSession,
  listAvailableShells,
  listTerminalSessions,
  resolveSafeCwd,
  subscribeTerminalSession,
  writeTerminalInput
} from "../apps/web/lib/terminal-manager";

describe("Integrated xterm.js Terminal Session Manager", () => {
  it("lists available shells and restricts cwd strictly inside the workspace root", () => {
    const shells = listAvailableShells();
    expect(shells.some((s) => s.available)).toBe(true);

    const webDir = resolveSafeCwd("apps/web");
    expect(webDir.replace(/\\/g, "/")).toMatch(/apps\/web$/);

    expect(() => resolveSafeCwd("../../..")).toThrow(/inside the VisualBliss workspace root/i);
  });

  it("spawns a live shell session, executes a real command, streams output, and terminates cleanly", async () => {
    const ownerKey = `test-tenant:test-admin-${Date.now()}`;
    const session = createTerminalSession({
      ownerKey,
      cwd: ".",
      title: "Unit Test Shell"
    });

    expect(session.id).toMatch(/^term-/);
    expect(session.status).toBe("running");
    expect(listTerminalSessions(ownerKey)).toHaveLength(1);

    let captured = "";
    const sub = subscribeTerminalSession(session.id, ownerKey, (evt) => {
      if (evt.type === "data" && evt.data) {
        captured += evt.data;
      }
    });
    expect(sub).not.toBeNull();
    captured += sub!.scrollback;

    const marker = `VB_XTERM_OK_${Date.now()}`;
    writeTerminalInput(session.id, ownerKey, { input: `echo ${marker}\n` });

    // Wait up to 8s for the live shell to echo our marker
    const deadline = Date.now() + 8_000;
    while (!captured.includes(marker) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    sub!.unsubscribe();
    expect(captured).toContain(marker);

    // Cleanly close session
    const closed = closeTerminalSession(session.id, ownerKey);
    expect(closed).toBe(true);
    expect(listTerminalSessions(ownerKey)).toHaveLength(0);
  }, 15_000);
});
