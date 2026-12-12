import { spawn, execFile, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import path from "node:path";

export type TerminalShellType = "powershell" | "cmd" | "bash";

export interface TerminalShellOption {
  id: TerminalShellType;
  label: string;
  executable: string;
  available: boolean;
}

export interface TerminalSessionSummary {
  id: string;
  title: string;
  shell: TerminalShellType;
  shellLabel: string;
  cwd: string;
  relativeCwd: string;
  pid: number | null;
  status: "running" | "exited";
  exitCode: number | null;
  cols: number;
  rows: number;
  createdAt: string;
  lastActivityAt: string;
}

export interface TerminalOutputEvent {
  type: "data" | "exit" | "status";
  data?: string;
  exitCode?: number | null;
  signal?: string | null;
  message?: string;
  timestamp: string;
}

type Subscriber = (event: TerminalOutputEvent) => void;

interface ManagedTerminalSession {
  id: string;
  ownerKey: string;
  title: string;
  shell: TerminalShellType;
  shellLabel: string;
  cwd: string;
  cols: number;
  rows: number;
  process: ChildProcessWithoutNullStreams | null;
  pid: number | null;
  status: "running" | "exited";
  exitCode: number | null;
  createdAt: number;
  lastActivityAt: number;
  scrollback: string;
  subscribers: Set<Subscriber>;
}

const MAX_SESSIONS_PER_OWNER = 6;
const MAX_SCROLLBACK_CHARS = 256_000;
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

declare global {
  var __vbTerminalSessions: Map<string, ManagedTerminalSession> | undefined;
  var __vbTerminalReaperStarted: boolean | undefined;
}

function getSessionStore(): Map<string, ManagedTerminalSession> {
  if (!globalThis.__vbTerminalSessions) {
    globalThis.__vbTerminalSessions = new Map<string, ManagedTerminalSession>();
  }
  if (!globalThis.__vbTerminalReaperStarted) {
    globalThis.__vbTerminalReaperStarted = true;
    const timer = setInterval(() => {
      const now = Date.now();
      const store = globalThis.__vbTerminalSessions;
      if (!store) return;
      for (const [id, session] of store.entries()) {
        if (now - session.lastActivityAt > IDLE_TIMEOUT_MS && session.subscribers.size === 0) {
          terminateProcessTree(session.process);
          store.delete(id);
        }
      }
    }, 60_000);
    if (typeof timer.unref === "function") timer.unref();
  }
  return globalThis.__vbTerminalSessions;
}

export function resolveWorkspaceRoot(): string {
  const candidates = [
    process.env.VISUALBLISS_WORKSPACE_ROOT,
    process.cwd(),
    path.resolve(process.cwd(), "..", "..")
  ].filter((v): v is string => Boolean(v));

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (existsSync(path.join(resolved, "package.json")) && existsSync(path.join(resolved, "apps"))) {
      return resolved;
    }
  }
  return path.resolve(process.cwd());
}

export function resolveSafeCwd(requestedCwd?: string): string {
  const root = resolveWorkspaceRoot();
  if (!requestedCwd || !requestedCwd.trim()) return root;
  const candidate = path.isAbsolute(requestedCwd)
    ? path.resolve(requestedCwd)
    : path.resolve(root, requestedCwd);
  const normalizedRoot = process.platform === "win32" ? root.toLowerCase() : root;
  const normalizedCandidate = process.platform === "win32" ? candidate.toLowerCase() : candidate;
  const isInsideRoot =
    normalizedCandidate === normalizedRoot ||
    normalizedCandidate.startsWith(`${normalizedRoot}${path.sep}`);
  if (!isInsideRoot) {
    throw new Error("Working directory must remain inside the VisualBliss workspace root.");
  }
  if (!existsSync(candidate) || !statSync(candidate).isDirectory()) {
    throw new Error(`Directory does not exist: ${requestedCwd}`);
  }
  return candidate;
}

function detectGitBash(): string | null {
  if (process.platform !== "win32") {
    if (existsSync("/bin/bash")) return "/bin/bash";
    if (existsSync("/bin/sh")) return "/bin/sh";
    return null;
  }
  const candidates = [
    "C:\\Program Files\\Git\\bin\\bash.exe",
    "C:\\Program Files\\Git\\usr\\bin\\bash.exe",
    "C:\\Program Files (x86)\\Git\\bin\\bash.exe"
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function listAvailableShells(): TerminalShellOption[] {
  const bashExe = detectGitBash();
  if (process.platform === "win32") {
    return [
      {
        id: "powershell",
        label: "Windows PowerShell",
        executable: "powershell.exe",
        available: true
      },
      {
        id: "cmd",
        label: "Command Prompt (cmd)",
        executable: "cmd.exe",
        available: true
      },
      {
        id: "bash",
        label: "Git Bash",
        executable: bashExe ?? "bash",
        available: Boolean(bashExe)
      }
    ];
  }
  return [
    {
      id: "bash",
      label: "Bash / Shell",
      executable: bashExe ?? "/bin/sh",
      available: true
    },
    {
      id: "powershell",
      label: "PowerShell (pwsh)",
      executable: "pwsh",
      available: existsSync("/usr/bin/pwsh") || existsSync("/usr/local/bin/pwsh")
    }
  ];
}

export function defaultShellForPlatform(): TerminalShellType {
  return process.platform === "win32" ? "powershell" : "bash";
}

function buildSpawnSpec(shell: TerminalShellType): { command: string; args: string[]; label: string; initCommand?: string } {
  const available = listAvailableShells();
  const chosen = available.find((opt) => opt.id === shell && opt.available) ?? available.find((opt) => opt.available);
  if (!chosen) {
    throw new Error("No supported shell executable found on this host.");
  }

  if (chosen.id === "powershell" && process.platform === "win32") {
    return {
      command: chosen.executable,
      args: ["-NoLogo", "-NoProfile", "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", "-"],
      label: chosen.label,
      initCommand: "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; [Console]::InputEncoding = [System.Text.Encoding]::UTF8; Write-Host \"VisualBliss PowerShell ready in $(Get-Location)\" -ForegroundColor Green\r\n"
    };
  }
  if (chosen.id === "cmd" && process.platform === "win32") {
    return {
      command: chosen.executable,
      args: ["/Q", "/K", "chcp 65001 >nul"],
      label: chosen.label,
      initCommand: "echo VisualBliss CMD ready in %CD%\r\n"
    };
  }
  return {
    command: chosen.executable,
    args: ["-i"],
    label: chosen.label,
    initCommand: "echo \"VisualBliss Shell ready in $(pwd)\"\n"
  };
}

function normalizeForXterm(chunk: string): string {
  // Convert bare LF into CRLF so xterm.js cursor returns cleanly to column 0
  return chunk.replace(/\r?\n/g, "\r\n");
}

function appendScrollback(session: ManagedTerminalSession, text: string): void {
  session.scrollback += text;
  if (session.scrollback.length > MAX_SCROLLBACK_CHARS) {
    session.scrollback = session.scrollback.slice(session.scrollback.length - MAX_SCROLLBACK_CHARS);
  }
}

function broadcast(session: ManagedTerminalSession, event: TerminalOutputEvent): void {
  session.lastActivityAt = Date.now();
  if (event.type === "data" && event.data) {
    appendScrollback(session, event.data);
  }
  for (const subscriber of session.subscribers) {
    try {
      subscriber(event);
    } catch {
      session.subscribers.delete(subscriber);
    }
  }
}

function terminateProcessTree(proc: ChildProcessWithoutNullStreams | null): void {
  if (!proc || proc.killed || proc.pid == null) return;
  if (process.platform === "win32") {
    execFile("taskkill", ["/PID", String(proc.pid), "/T", "/F"], () => {
      // ignore if already exited
    });
  } else {
    try {
      proc.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
}

function toSummary(session: ManagedTerminalSession): TerminalSessionSummary {
  const root = resolveWorkspaceRoot();
  const rel = path.relative(root, session.cwd) || ".";
  return {
    id: session.id,
    title: session.title,
    shell: session.shell,
    shellLabel: session.shellLabel,
    cwd: session.cwd,
    relativeCwd: rel.replace(/\\/g, "/"),
    pid: session.pid,
    status: session.status,
    exitCode: session.exitCode,
    cols: session.cols,
    rows: session.rows,
    createdAt: new Date(session.createdAt).toISOString(),
    lastActivityAt: new Date(session.lastActivityAt).toISOString()
  };
}

function attachProcess(session: ManagedTerminalSession): void {
  const spec = buildSpawnSpec(session.shell);
  session.shellLabel = spec.label;

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    TERM: "xterm-256color",
    COLORTERM: "truecolor",
    FORCE_COLOR: "1",
    COLUMNS: String(session.cols),
    LINES: String(session.rows),
    VISUALBLISS_TERMINAL: "1"
  };

  const child = spawn(spec.command, spec.args, {
    cwd: session.cwd,
    env,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"]
  });

  session.process = child;
  session.pid = child.pid ?? null;
  session.status = "running";
  session.exitCode = null;

  const banner = `\x1b[1;32mVisualBliss Enterprise Terminal\x1b[0m \x1b[90m• ${spec.label} (PID ${child.pid ?? "?"}) • ${session.cwd}\x1b[0m\r\n`;
  broadcast(session, { type: "data", data: banner, timestamp: new Date().toISOString() });

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");

  child.stdout.on("data", (chunk: string) => {
    broadcast(session, {
      type: "data",
      data: normalizeForXterm(chunk),
      timestamp: new Date().toISOString()
    });
  });

  child.stderr.on("data", (chunk: string) => {
    const formatted = chunk.includes("\x1b[")
      ? normalizeForXterm(chunk)
      : `\x1b[31m${normalizeForXterm(chunk)}\x1b[0m`;
    broadcast(session, {
      type: "data",
      data: formatted,
      timestamp: new Date().toISOString()
    });
  });

  child.on("error", (error) => {
    broadcast(session, {
      type: "data",
      data: `\r\n\x1b[31m[Shell process error: ${error.message}]\x1b[0m\r\n`,
      timestamp: new Date().toISOString()
    });
  });

  child.on("exit", (code, signal) => {
    // Only mark exited if this child is still the active process for the session
    if (session.process !== child) return;
    session.status = "exited";
    session.exitCode = code;
    session.process = null;
    broadcast(session, {
      type: "data",
      data: `\r\n\x1b[33m[Process exited with code ${code ?? "null"}${signal ? ` (${signal})` : ""}]\x1b[0m\r\n`,
      timestamp: new Date().toISOString()
    });
    broadcast(session, {
      type: "exit",
      exitCode: code,
      signal,
      timestamp: new Date().toISOString()
    });
  });

  if (spec.initCommand && child.stdin.writable) {
    try {
      child.stdin.write(spec.initCommand);
    } catch {
      // ignore initial write race
    }
  }
}

export function createTerminalSession(options: {
  ownerKey: string;
  shell?: TerminalShellType;
  cwd?: string;
  title?: string;
  cols?: number;
  rows?: number;
}): TerminalSessionSummary {
  const store = getSessionStore();
  const owned = Array.from(store.values()).filter((s) => s.ownerKey === options.ownerKey);
  if (owned.length >= MAX_SESSIONS_PER_OWNER) {
    throw new Error(`Maximum of ${MAX_SESSIONS_PER_OWNER} concurrent terminal sessions reached. Close an existing tab first.`);
  }

  const shell = options.shell ?? defaultShellForPlatform();
  const cwd = resolveSafeCwd(options.cwd);
  const id = `term-${randomUUID().slice(0, 12)}`;
  const now = Date.now();
  const cols = Math.min(300, Math.max(40, Math.floor(options.cols ?? 120)));
  const rows = Math.min(120, Math.max(10, Math.floor(options.rows ?? 32)));

  const session: ManagedTerminalSession = {
    id,
    ownerKey: options.ownerKey,
    title: options.title?.trim() || `${shell.toUpperCase()} #${owned.length + 1}`,
    shell,
    shellLabel: shell,
    cwd,
    cols,
    rows,
    process: null,
    pid: null,
    status: "running",
    exitCode: null,
    createdAt: now,
    lastActivityAt: now,
    scrollback: "",
    subscribers: new Set()
  };

  store.set(id, session);
  attachProcess(session);
  return toSummary(session);
}

export function listTerminalSessions(ownerKey: string): TerminalSessionSummary[] {
  const store = getSessionStore();
  return Array.from(store.values())
    .filter((s) => s.ownerKey === ownerKey)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(toSummary);
}

export function getTerminalSession(sessionId: string, ownerKey: string): TerminalSessionSummary | null {
  const session = getSessionStore().get(sessionId);
  if (!session || session.ownerKey !== ownerKey) return null;
  return toSummary(session);
}

export function writeTerminalInput(
  sessionId: string,
  ownerKey: string,
  payload: {
    input?: string;
    signal?: "SIGINT" | "RESTART";
    cols?: number;
    rows?: number;
  }
): TerminalSessionSummary {
  const session = getSessionStore().get(sessionId);
  if (!session || session.ownerKey !== ownerKey) {
    throw new Error("Terminal session not found.");
  }

  if (typeof payload.cols === "number" && typeof payload.rows === "number") {
    session.cols = Math.min(300, Math.max(40, Math.floor(payload.cols)));
    session.rows = Math.min(120, Math.max(10, Math.floor(payload.rows)));
  }

  if (payload.signal === "RESTART") {
    const old = session.process;
    session.process = null;
    terminateProcessTree(old);
    broadcast(session, {
      type: "data",
      data: "\r\n\x1b[36m[Restarting shell session...]\x1b[0m\r\n",
      timestamp: new Date().toISOString()
    });
    attachProcess(session);
    return toSummary(session);
  }

  if (payload.signal === "SIGINT") {
    if (session.process && session.status === "running") {
      if (process.platform === "win32") {
        // Under piped stdin on Windows, Ctrl+C cannot traverse a non-ConPTY pipe reliably;
        // terminate the stuck child tree and seamlessly respawn a fresh prompt in the same tab.
        const old = session.process;
        session.process = null;
        terminateProcessTree(old);
        broadcast(session, {
          type: "data",
          data: "^C\r\n\x1b[33m[Interrupted active command — fresh shell ready]\x1b[0m\r\n",
          timestamp: new Date().toISOString()
        });
        attachProcess(session);
      } else {
        session.process.kill("SIGINT");
        broadcast(session, {
          type: "data",
          data: "^C\r\n",
          timestamp: new Date().toISOString()
        });
      }
    }
    return toSummary(session);
  }

  if (typeof payload.input === "string") {
    if (!session.process || session.status !== "running" || !session.process.stdin.writable) {
      throw new Error("Terminal process is not running. Click Restart to launch a fresh shell.");
    }
    const lineEnding = process.platform === "win32" && session.shell !== "bash" ? "\r\n" : "\n";
    const normalized = payload.input.replace(/\r?\n/g, lineEnding);
    session.process.stdin.write(normalized, "utf8");
    session.lastActivityAt = Date.now();
  }

  return toSummary(session);
}

export function subscribeTerminalSession(
  sessionId: string,
  ownerKey: string,
  listener: Subscriber
): { summary: TerminalSessionSummary; scrollback: string; unsubscribe: () => void } | null {
  const session = getSessionStore().get(sessionId);
  if (!session || session.ownerKey !== ownerKey) return null;
  session.subscribers.add(listener);
  session.lastActivityAt = Date.now();
  return {
    summary: toSummary(session),
    scrollback: session.scrollback,
    unsubscribe: () => {
      session.subscribers.delete(listener);
    }
  };
}

export function closeTerminalSession(sessionId: string, ownerKey: string): boolean {
  const store = getSessionStore();
  const session = store.get(sessionId);
  if (!session || session.ownerKey !== ownerKey) return false;
  const proc = session.process;
  session.process = null;
  terminateProcessTree(proc);
  session.subscribers.clear();
  store.delete(sessionId);
  return true;
}
