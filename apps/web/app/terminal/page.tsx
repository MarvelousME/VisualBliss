"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type {
  TerminalThemeKey,
  XtermTerminalHandle
} from "../../components/terminal/XtermTerminalView";
import { TERMINAL_THEMES } from "../../components/terminal/XtermTerminalView";

const XtermTerminalView = dynamic(
  () => import("../../components/terminal/XtermTerminalView").then((m) => m.XtermTerminalView),
  {
    ssr: false,
    loading: () => (
      <div style={{ flex: 1, display: "grid", placeItems: "center", color: "#9fb0a1", fontFamily: "monospace" }}>
        Initializing xterm.js terminal engine...
      </div>
    )
  }
);

interface SessionSummary {
  id: string;
  title: string;
  shell: "powershell" | "cmd" | "bash";
  shellLabel: string;
  cwd: string;
  relativeCwd: string;
  pid: number | null;
  status: "running" | "exited";
  exitCode: number | null;
  cols: number;
  rows: number;
  createdAt: string;
}

interface ShellOption {
  id: "powershell" | "cmd" | "bash";
  label: string;
  executable: string;
  available: boolean;
}

const QUICK_COMMANDS: Array<{ label: string; cmd: string }> = [
  { label: "git status", cmd: "git status -sb" },
  { label: "node -v", cmd: "node -v" },
  { label: "ls / dir", cmd: "ls" },
  { label: "typecheck", cmd: "npm run typecheck" },
  { label: "lint", cmd: "npm run lint" },
  { label: "tests", cmd: "npm test" }
];

const WORKSPACE_PRESET_DIRS = [
  { label: "Workspace Root (.)", value: "." },
  { label: "Web Studio (apps/web)", value: "apps/web" },
  { label: "Scraper Worker (apps/scraper-worker)", value: "apps/scraper-worker" },
  { label: "Shared IR (packages/shared)", value: "packages/shared" },
  { label: "Library (packages/library)", value: "packages/library" },
  { label: "Integrations (packages/integrations)", value: "packages/integrations" }
];

export default function TerminalScreenPage() {
  const [authState, setAuthState] = useState<"loading" | "ready" | "unauthenticated" | "forbidden">("loading");
  const [userEmail, setUserEmail] = useState<string>("");
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [shells, setShells] = useState<ShellOption[]>([]);
  const [selectedShell, setSelectedShell] = useState<"powershell" | "cmd" | "bash">("powershell");
  const [selectedCwd, setSelectedCwd] = useState<string>(".");
  const [workspaceRoot, setWorkspaceRoot] = useState<string>("");
  const [themeKey, setThemeKey] = useState<TerminalThemeKey>("obsidian");
  const [fontSize, setFontSize] = useState<number>(14);
  const [connectionState, setConnectionState] = useState<"connecting" | "connected" | "disconnected" | "exited">("connecting");
  const [dimensions, setDimensions] = useState<{ cols: number; rows: number }>({ cols: 120, rows: 32 });
  const [commandInput, setCommandInput] = useState<string>("");
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [spawning, setSpawning] = useState<boolean>(false);

  const termHandleRef = useRef<XtermTerminalHandle | null>(null);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;

  const spawnSession = useCallback(
    async (shellChoice?: "powershell" | "cmd" | "bash", cwdChoice?: string) => {
      setSpawning(true);
      setErrorBanner(null);
      try {
        const res = await fetch("/api/terminal/sessions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            shell: shellChoice ?? selectedShell,
            cwd: cwdChoice ?? selectedCwd,
            cols: dimensions.cols,
            rows: dimensions.rows
          })
        });
        const data = (await res.json()) as { session?: SessionSummary; error?: string };
        if (!res.ok || !data.session) {
          setErrorBanner(data.error ?? "Failed to create terminal session");
          return;
        }
        setSessions((prev) => [...prev, data.session!]);
        setActiveSessionId(data.session.id);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : "Failed to spawn terminal");
      } finally {
        setSpawning(false);
      }
    },
    [selectedShell, selectedCwd, dimensions.cols, dimensions.rows]
  );

  // Check session + load existing terminal tabs on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const authRes = await fetch("/api/auth/session", { cache: "no-store" });
        if (!authRes.ok) {
          if (!cancelled) setAuthState("unauthenticated");
          return;
        }
        const authJson = (await authRes.json()) as {
          authenticated?: boolean;
          user?: { email?: string; role?: string };
        };
        if (!authJson.authenticated || !authJson.user) {
          if (!cancelled) setAuthState("unauthenticated");
          return;
        }
        if (authJson.user.role !== "ADMIN") {
          if (!cancelled) {
            setUserEmail(authJson.user.email ?? "");
            setAuthState("forbidden");
          }
          return;
        }
        if (!cancelled) setUserEmail(authJson.user.email ?? "");

        const listRes = await fetch("/api/terminal/sessions", { cache: "no-store" });
        if (!listRes.ok) {
          if (!cancelled) {
            setErrorBanner("Could not load terminal sessions.");
            setAuthState("ready");
          }
          return;
        }
        const listData = (await listRes.json()) as {
          sessions: SessionSummary[];
          shells: ShellOption[];
          defaultShell: "powershell" | "cmd" | "bash";
          workspaceRoot: string;
        };
        if (cancelled) return;

        setShells(listData.shells);
        setSelectedShell(listData.defaultShell);
        setWorkspaceRoot(listData.workspaceRoot);
        setAuthState("ready");

        if (listData.sessions.length > 0) {
          setSessions(listData.sessions);
          setActiveSessionId(listData.sessions[0].id);
        } else {
          // Auto-spawn initial terminal session
          const createRes = await fetch("/api/terminal/sessions", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ shell: listData.defaultShell, cwd: "." })
          });
          const created = (await createRes.json()) as { session?: SessionSummary; error?: string };
          if (!cancelled) {
            if (createRes.ok && created.session) {
              setSessions([created.session]);
              setActiveSessionId(created.session.id);
            } else {
              setErrorBanner(created.error ?? "Failed to launch initial terminal session.");
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          setErrorBanner(err instanceof Error ? err.message : "Failed to initialize terminal");
          setAuthState("ready");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keyboard shortcut: Ctrl+Shift+F opens terminal search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const closeTab = async (sessionId: string) => {
    await fetch(`/api/terminal/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" }).catch(() => undefined);
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== sessionId);
      if (activeSessionId === sessionId) {
        setActiveSessionId(remaining[0]?.id ?? null);
      }
      return remaining;
    });
  };

  const handleRunCommandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = commandInput.trim();
    if (!cmd || !termHandleRef.current) return;
    setCommandInput("");
    await termHandleRef.current.runCommand(cmd);
  };

  const handleDownloadLog = () => {
    const text = termHandleRef.current?.exportTranscript() ?? "";
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `visualbliss-terminal-${activeSession?.id ?? "log"}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (authState === "loading") {
    return (
      <main style={{ minHeight: "100vh", background: "#0a0e0b", color: "#e8efe5", display: "grid", placeItems: "center", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 13, letterSpacing: "0.08em", textTransform: "uppercase", color: "#c8f042", marginBottom: 8 }}>
            VisualBliss Enterprise
          </div>
          <div style={{ fontSize: 16 }}>Authenticating terminal workspace...</div>
        </div>
      </main>
    );
  }

  if (authState === "unauthenticated") {
    return (
      <main style={{ minHeight: "100vh", background: "#0a0e0b", color: "#e8efe5", display: "grid", placeItems: "center", fontFamily: "system-ui, sans-serif", padding: 24 }}>
        <div style={{ maxWidth: 420, padding: 28, borderRadius: 16, background: "#121814", border: "1px solid rgba(255,255,255,0.12)", textAlign: "center" }}>
          <h1 style={{ fontSize: 20, margin: "0 0 10px" }}>Sign In Required</h1>
          <p style={{ fontSize: 14, color: "#9fb0a1", margin: "0 0 18px" }}>
            Please sign in with an Administrator account to access the integrated xterm.js terminal.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
            <Link
              href="/login"
              style={{ padding: "10px 18px", borderRadius: 10, background: "#c8f042", color: "#0c120d", fontWeight: 700, textDecoration: "none", fontSize: 13 }}
            >
              Sign In
            </Link>
            <Link
              href="/"
              style={{ padding: "10px 18px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.16)", color: "#e8efe5", textDecoration: "none", fontSize: 13 }}
            >
              Back to Studio
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (authState === "forbidden") {
    return (
      <main style={{ minHeight: "100vh", background: "#0a0e0b", color: "#e8efe5", display: "grid", placeItems: "center", fontFamily: "system-ui, sans-serif", padding: 24 }}>
        <div style={{ maxWidth: 460, padding: 28, borderRadius: 16, background: "#121814", border: "1px solid rgba(248,113,113,0.35)", textAlign: "center" }}>
          <h1 style={{ fontSize: 20, margin: "0 0 10px", color: "#fca5a5" }}>Administrator Role Required</h1>
          <p style={{ fontSize: 14, color: "#9fb0a1", margin: "0 0 18px" }}>
            Signed in as <strong>{userEmail}</strong>. Interactive host terminal execution is restricted to Administrators.
          </p>
          <Link
            href="/"
            style={{ display: "inline-block", padding: "10px 18px", borderRadius: 10, background: "#c8f042", color: "#0c120d", fontWeight: 700, textDecoration: "none", fontSize: 13 }}
          >
            ← Back to Studio
          </Link>
        </div>
      </main>
    );
  }

  const statusColor =
    connectionState === "connected"
      ? "#4ade80"
      : connectionState === "connecting"
        ? "#facc15"
        : "#f87171";

  return (
    <main
      data-testid="terminal-screen"
      style={{
        height: "100vh",
        width: "100vw",
        display: "flex",
        flexDirection: "column",
        background: "#0d120e",
        color: "#e8efe5",
        fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        overflow: "hidden"
      }}
    >
      {/* Top Bar */}
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          padding: "10px 16px",
          background: "#121814",
          borderBottom: "1px solid rgba(255,255,255,0.1)",
          flexWrap: "wrap"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Link
            href="/"
            data-testid="back-to-studio-link"
            style={{
              padding: "6px 12px",
              borderRadius: 8,
              border: "1px solid rgba(255,255,255,0.14)",
              color: "#e8efe5",
              textDecoration: "none",
              fontSize: 12,
              fontWeight: 600,
              background: "rgba(255,255,255,0.04)"
            }}
          >
            ← Studio
          </Link>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: "999px",
                background: "#c8f042",
                boxShadow: "0 0 10px rgba(200,240,66,0.7)"
              }}
            />
            <strong style={{ fontSize: 14, letterSpacing: "0.02em" }}>VisualBliss Terminal</strong>
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: "2px 7px",
                borderRadius: 999,
                background: "rgba(200,240,66,0.14)",
                color: "#c8f042",
                border: "1px solid rgba(200,240,66,0.3)"
              }}
            >
              xterm.js
            </span>
          </div>
        </div>

        {/* Shell & Appearance Controls */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <select
            aria-label="Shell runtime"
            value={selectedShell}
            onChange={(e) => setSelectedShell(e.target.value as "powershell" | "cmd" | "bash")}
            style={controlSelectStyle}
          >
            {shells.filter((s) => s.available).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Working directory"
            value={selectedCwd}
            onChange={(e) => setSelectedCwd(e.target.value)}
            style={controlSelectStyle}
          >
            {WORKSPACE_PRESET_DIRS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="new-terminal-tab-btn"
            disabled={spawning}
            onClick={() => void spawnSession()}
            style={{
              padding: "6px 12px",
              borderRadius: 8,
              border: "none",
              background: "#c8f042",
              color: "#0b110c",
              fontWeight: 700,
              fontSize: 12,
              cursor: "pointer"
            }}
          >
            {spawning ? "Starting..." : "+ New Terminal"}
          </button>

          <select
            aria-label="Terminal theme"
            value={themeKey}
            onChange={(e) => setThemeKey(e.target.value as TerminalThemeKey)}
            style={controlSelectStyle}
          >
            {(Object.keys(TERMINAL_THEMES) as TerminalThemeKey[]).map((key) => (
              <option key={key} value={key}>
                Theme: {TERMINAL_THEMES[key].label}
              </option>
            ))}
          </select>

          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button type="button" onClick={() => setFontSize((f) => Math.max(11, f - 1))} style={toolbarBtnStyle} title="Decrease font size">
              A-
            </button>
            <span style={{ fontSize: 11, color: "#9fb0a1", minWidth: 28, textAlign: "center" }}>{fontSize}px</span>
            <button type="button" onClick={() => setFontSize((f) => Math.min(22, f + 1))} style={toolbarBtnStyle} title="Increase font size">
              A+
            </button>
          </div>

          <button type="button" onClick={() => setSearchOpen((o) => !o)} style={toolbarBtnStyle} title="Search terminal output (Ctrl+Shift+F)">
            Search
          </button>
          <button type="button" onClick={() => termHandleRef.current?.clear()} style={toolbarBtnStyle}>
            Clear
          </button>
          <button
            type="button"
            onClick={() => void termHandleRef.current?.sendInterrupt()}
            style={{ ...toolbarBtnStyle, borderColor: "rgba(250,204,21,0.35)", color: "#fde047" }}
            title="Send Ctrl+C interrupt signal"
          >
            Ctrl+C
          </button>
          <button type="button" onClick={() => void termHandleRef.current?.restartShell()} style={toolbarBtnStyle}>
            Restart
          </button>
          <button type="button" onClick={handleDownloadLog} style={toolbarBtnStyle}>
            Export Log
          </button>
        </div>
      </header>

      {/* Multi-Session Tabs & Quick Commands Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          padding: "6px 14px",
          background: "#0f1511",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
          flexWrap: "wrap"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {sessions.map((s) => {
            const isActive = s.id === activeSessionId;
            return (
              <div
                key={s.id}
                data-testid={`terminal-tab-${s.id}`}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 10px",
                  borderRadius: 8,
                  background: isActive ? "rgba(200,240,66,0.16)" : "rgba(255,255,255,0.04)",
                  border: isActive ? "1px solid rgba(200,240,66,0.45)" : "1px solid rgba(255,255,255,0.08)",
                  color: isActive ? "#e6f99f" : "#9fb0a1",
                  fontSize: 12,
                  cursor: "pointer"
                }}
                onClick={() => setActiveSessionId(s.id)}
              >
                <span style={{ fontWeight: 600 }}>{s.title}</span>
                <span style={{ fontSize: 10, opacity: 0.7 }}>{s.relativeCwd}</span>
                <button
                  type="button"
                  aria-label={`Close ${s.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeTab(s.id);
                  }}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "inherit",
                    cursor: "pointer",
                    fontSize: 13,
                    padding: "0 2px",
                    lineHeight: 1
                  }}
                >
                  ×
                </button>
              </div>
            );
          })}
          {sessions.length === 0 ? (
            <span style={{ fontSize: 12, color: "#9fb0a1" }}>No active tabs — click &ldquo;+ New Terminal&rdquo; to start a shell.</span>
          ) : null}
        </div>

        {/* Quick Command Chips */}
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11, color: "#7f9182", textTransform: "uppercase", letterSpacing: "0.06em" }}>Quick:</span>
          {QUICK_COMMANDS.map((q) => (
            <button
              key={q.label}
              type="button"
              disabled={!activeSessionId}
              onClick={() => void termHandleRef.current?.runCommand(q.cmd)}
              style={{
                padding: "3px 8px",
                borderRadius: 6,
                border: "1px solid rgba(255,255,255,0.1)",
                background: "rgba(255,255,255,0.03)",
                color: "#cbd5ce",
                fontSize: 11,
                fontFamily: "monospace",
                cursor: activeSessionId ? "pointer" : "not-allowed"
              }}
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>

      {/* Optional Search Bar */}
      {searchOpen ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 14px",
            background: "#151d17",
            borderBottom: "1px solid rgba(255,255,255,0.1)"
          }}
        >
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                if (e.shiftKey) termHandleRef.current?.findPrevious(searchQuery);
                else termHandleRef.current?.findNext(searchQuery);
              } else if (e.key === "Escape") {
                setSearchOpen(false);
              }
            }}
            placeholder="Find in terminal scrollback..."
            autoFocus
            style={{
              flex: 1,
              maxWidth: 340,
              padding: "5px 10px",
              borderRadius: 6,
              border: "1px solid rgba(255,255,255,0.16)",
              background: "#0a0e0b",
              color: "#e8efe5",
              fontSize: 12
            }}
          />
          <button type="button" onClick={() => termHandleRef.current?.findPrevious(searchQuery)} style={toolbarBtnStyle}>
            Prev
          </button>
          <button type="button" onClick={() => termHandleRef.current?.findNext(searchQuery)} style={toolbarBtnStyle}>
            Next
          </button>
          <button type="button" onClick={() => setSearchOpen(false)} style={toolbarBtnStyle}>
            Close
          </button>
        </div>
      ) : null}

      {errorBanner ? (
        <div
          style={{
            padding: "8px 16px",
            background: "rgba(239,68,68,0.16)",
            borderBottom: "1px solid rgba(239,68,68,0.4)",
            color: "#fecaca",
            fontSize: 12,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center"
          }}
        >
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner(null)} style={toolbarBtnStyle}>
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Main xterm.js Canvas */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {activeSession ? (
          <XtermTerminalView
            key={activeSession.id}
            ref={termHandleRef}
            sessionId={activeSession.id}
            shell={activeSession.shell}
            themeKey={themeKey}
            fontSize={fontSize}
            onConnectionChange={setConnectionState}
            onDimensionsChange={(cols, rows) => setDimensions({ cols, rows })}
            onSessionExit={(code) => {
              setSessions((prev) =>
                prev.map((s) => (s.id === activeSession.id ? { ...s, status: "exited", exitCode: code } : s))
              );
            }}
          />
        ) : (
          <div style={{ flex: 1, display: "grid", placeItems: "center", color: "#9fb0a1", fontSize: 14 }}>
            <div style={{ textAlign: "center" }}>
              <p style={{ marginBottom: 12 }}>No active terminal session.</p>
              <button
                type="button"
                onClick={() => void spawnSession()}
                style={{
                  padding: "8px 16px",
                  borderRadius: 8,
                  border: "none",
                  background: "#c8f042",
                  color: "#0b110c",
                  fontWeight: 700,
                  cursor: "pointer"
                }}
              >
                Launch Terminal Session
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Direct Command Runner Bar */}
      <form
        onSubmit={handleRunCommandSubmit}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "8px 14px",
          background: "#111713",
          borderTop: "1px solid rgba(255,255,255,0.08)"
        }}
      >
        <span style={{ fontFamily: "monospace", color: "#c8f042", fontWeight: 700, fontSize: 13 }}>$</span>
        <input
          type="text"
          data-testid="terminal-command-input"
          value={commandInput}
          onChange={(e) => setCommandInput(e.target.value)}
          placeholder="Type directly inside the xterm.js canvas above OR enter a command here and press Enter..."
          disabled={!activeSessionId}
          style={{
            flex: 1,
            padding: "7px 10px",
            borderRadius: 8,
            border: "1px solid rgba(255,255,255,0.12)",
            background: "#0a0e0b",
            color: "#e8efe5",
            fontFamily: "monospace",
            fontSize: 13
          }}
        />
        <button
          type="submit"
          data-testid="terminal-run-btn"
          disabled={!activeSessionId || !commandInput.trim()}
          style={{
            padding: "7px 14px",
            borderRadius: 8,
            border: "none",
            background: activeSessionId && commandInput.trim() ? "#c8f042" : "rgba(255,255,255,0.08)",
            color: activeSessionId && commandInput.trim() ? "#0c120d" : "#7f9182",
            fontWeight: 700,
            fontSize: 12,
            cursor: activeSessionId && commandInput.trim() ? "pointer" : "not-allowed"
          }}
        >
          Run
        </button>
      </form>

      {/* Bottom Status Bar */}
      <footer
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          padding: "5px 14px",
          background: "#0b0f0c",
          borderTop: "1px solid rgba(255,255,255,0.08)",
          fontSize: 11,
          color: "#9fb0a1",
          flexWrap: "wrap"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 7, height: 7, borderRadius: "999px", background: statusColor }} />
            <strong style={{ color: "#e8efe5", textTransform: "capitalize" }}>{connectionState}</strong>
          </span>
          {activeSession ? (
            <>
              <span>Shell: {activeSession.shellLabel}</span>
              <span>PID: {activeSession.pid ?? "—"}</span>
              <span>CWD: {activeSession.cwd}</span>
            </>
          ) : (
            <span>Root: {workspaceRoot}</span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span>{dimensions.cols}×{dimensions.rows}</span>
          <span>Tabs: {sessions.length}/6</span>
          <span>Admin: {userEmail}</span>
        </div>
      </footer>
    </main>
  );
}

const controlSelectStyle: React.CSSProperties = {
  padding: "5px 9px",
  borderRadius: 8,
  border: "1px solid rgba(255,255,255,0.14)",
  background: "#0a0e0b",
  color: "#e8efe5",
  fontSize: 12
};

const toolbarBtnStyle: React.CSSProperties = {
  padding: "5px 10px",
  borderRadius: 8,
  border: "1px solid rgba(255,255,255,0.14)",
  background: "rgba(255,255,255,0.04)",
  color: "#e8efe5",
  fontSize: 12,
  cursor: "pointer"
};
