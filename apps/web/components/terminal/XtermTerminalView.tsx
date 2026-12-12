"use client";

import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Terminal, type ITheme } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { SearchAddon } from "@xterm/addon-search";
import "@xterm/xterm/css/xterm.css";

export type TerminalThemeKey = "obsidian" | "dracula" | "solarized" | "light";

export const TERMINAL_THEMES: Record<TerminalThemeKey, { label: string; bg: string; theme: ITheme }> = {
  obsidian: {
    label: "VisualBliss Obsidian",
    bg: "#0a0e0b",
    theme: {
      background: "#0a0e0b",
      foreground: "#e8efe5",
      cursor: "#c8f042",
      cursorAccent: "#0a0e0b",
      selectionBackground: "rgba(200, 240, 66, 0.28)",
      black: "#151a16",
      red: "#f87171",
      green: "#c8f042",
      yellow: "#facc15",
      blue: "#60a5fa",
      magenta: "#c084fc",
      cyan: "#34d399",
      white: "#e2e8f0",
      brightBlack: "#64748b",
      brightRed: "#fca5a5",
      brightGreen: "#d9f99d",
      brightYellow: "#fde047",
      brightBlue: "#93c5fd",
      brightMagenta: "#d8b4fe",
      brightCyan: "#6ee7b7",
      brightWhite: "#ffffff"
    }
  },
  dracula: {
    label: "Dracula",
    bg: "#1e1f29",
    theme: {
      background: "#1e1f29",
      foreground: "#f8f8f2",
      cursor: "#bd93f9",
      cursorAccent: "#1e1f29",
      selectionBackground: "rgba(189, 147, 249, 0.3)",
      black: "#21222c",
      red: "#ff5555",
      green: "#50fa7b",
      yellow: "#f1fa8c",
      blue: "#bd93f9",
      magenta: "#ff79c6",
      cyan: "#8be9fd",
      white: "#f8f8f2",
      brightBlack: "#6272a4",
      brightRed: "#ff6e6e",
      brightGreen: "#69ff94",
      brightYellow: "#ffffa5",
      brightBlue: "#d6acff",
      brightMagenta: "#ff92df",
      brightCyan: "#a4ffff",
      brightWhite: "#ffffff"
    }
  },
  solarized: {
    label: "Solarized Dark",
    bg: "#002b36",
    theme: {
      background: "#002b36",
      foreground: "#93a1a1",
      cursor: "#2aa198",
      cursorAccent: "#002b36",
      selectionBackground: "rgba(42, 161, 152, 0.32)",
      black: "#073642",
      red: "#dc322f",
      green: "#859900",
      yellow: "#b58900",
      blue: "#268bd2",
      magenta: "#d33682",
      cyan: "#2aa198",
      white: "#eee8d5",
      brightBlack: "#586e75",
      brightRed: "#cb4b16",
      brightGreen: "#859900",
      brightYellow: "#b58900",
      brightBlue: "#839496",
      brightMagenta: "#6c71c4",
      brightCyan: "#93a1a1",
      brightWhite: "#fdf6e3"
    }
  },
  light: {
    label: "Paper Light",
    bg: "#f8faf8",
    theme: {
      background: "#f8faf8",
      foreground: "#162018",
      cursor: "#15803d",
      cursorAccent: "#f8faf8",
      selectionBackground: "rgba(21, 128, 61, 0.2)",
      black: "#162018",
      red: "#dc2626",
      green: "#15803d",
      yellow: "#b45309",
      blue: "#2563eb",
      magenta: "#9333ea",
      cyan: "#0f766e",
      white: "#e2e8f0",
      brightBlack: "#64748b",
      brightRed: "#ef4444",
      brightGreen: "#16a34a",
      brightYellow: "#d97706",
      brightBlue: "#3b82f6",
      brightMagenta: "#a855f7",
      brightCyan: "#14b8a6",
      brightWhite: "#ffffff"
    }
  }
};

export interface XtermTerminalHandle {
  runCommand: (command: string) => Promise<void>;
  sendInterrupt: () => Promise<void>;
  restartShell: () => Promise<void>;
  clear: () => void;
  focus: () => void;
  findNext: (query: string) => boolean;
  findPrevious: (query: string) => boolean;
  exportTranscript: () => string;
}

interface XtermTerminalViewProps {
  sessionId: string;
  shell: string;
  themeKey: TerminalThemeKey;
  fontSize: number;
  onConnectionChange?: (state: "connecting" | "connected" | "disconnected" | "exited") => void;
  onDimensionsChange?: (cols: number, rows: number) => void;
  onSessionExit?: (exitCode: number | null) => void;
}

const PROMPT_PREFIX = "\x1b[1;32mvb>\x1b[0m ";

export const XtermTerminalView = React.forwardRef<XtermTerminalHandle, XtermTerminalViewProps>(
  function XtermTerminalView(
    {
      sessionId,
      shell,
      themeKey,
      fontSize,
      onConnectionChange,
      onDimensionsChange,
      onSessionExit
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const termRef = useRef<Terminal | null>(null);
    const fitRef = useRef<FitAddon | null>(null);
    const searchRef = useRef<SearchAddon | null>(null);
    const lineBufferRef = useRef<string>("");
    const cursorPosRef = useRef<number>(0);
    const historyRef = useRef<string[]>([]);
    const historyIndexRef = useRef<number>(-1);
    const transcriptRef = useRef<string>("");
    const [dimensions, setDimensions] = useState<{ cols: number; rows: number }>({ cols: 120, rows: 32 });

    const postInput = useCallback(
      async (payload: { input?: string; signal?: "SIGINT" | "RESTART"; cols?: number; rows?: number }) => {
        const res = await fetch(`/api/terminal/sessions/${encodeURIComponent(sessionId)}/input`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          termRef.current?.write(`\r\n\x1b[31m[${err.error ?? "Terminal input failed"}]\x1b[0m\r\n`);
        }
      },
      [sessionId]
    );

    const redrawLine = useCallback((term: Terminal, nextLine: string, nextCursor: number) => {
      const clampedCursor = Math.max(0, Math.min(nextLine.length, nextCursor));
      // Clear current line, print prompt + line, move cursor back to clampedCursor
      term.write(`\r\x1b[2K${PROMPT_PREFIX}${nextLine}`);
      const back = nextLine.length - clampedCursor;
      if (back > 0) {
        term.write(`\x1b[${back}D`);
      }
      lineBufferRef.current = nextLine;
      cursorPosRef.current = clampedCursor;
    }, []);

    const executeLine = useCallback(
      async (command: string, echoInTerminal = true) => {
        const term = termRef.current;
        const trimmed = command.trim();
        if (trimmed && historyRef.current[historyRef.current.length - 1] !== trimmed) {
          historyRef.current.push(trimmed);
          if (historyRef.current.length > 200) historyRef.current.shift();
        }
        historyIndexRef.current = -1;
        lineBufferRef.current = "";
        cursorPosRef.current = 0;

        if (term && echoInTerminal) {
          term.write(`\r\n`);
        }
        if (!trimmed) {
          term?.write(PROMPT_PREFIX);
          return;
        }
        transcriptRef.current += `$ ${command}\n`;
        await postInput({ input: `${command}\n` });
      },
      [postInput]
    );

    useImperativeHandle(
      ref,
      () => ({
        runCommand: async (command: string) => {
          const term = termRef.current;
          if (term) {
            term.write(`\r\x1b[2K${PROMPT_PREFIX}${command}`);
          }
          await executeLine(command, true);
          termRef.current?.focus();
        },
        sendInterrupt: async () => {
          lineBufferRef.current = "";
          cursorPosRef.current = 0;
          await postInput({ signal: "SIGINT" });
          termRef.current?.focus();
        },
        restartShell: async () => {
          lineBufferRef.current = "";
          cursorPosRef.current = 0;
          await postInput({ signal: "RESTART" });
          termRef.current?.focus();
        },
        clear: () => {
          termRef.current?.clear();
          termRef.current?.write(`\r\x1b[2K${PROMPT_PREFIX}${lineBufferRef.current}`);
          termRef.current?.focus();
        },
        focus: () => {
          termRef.current?.focus();
        },
        findNext: (query: string) => {
          if (!query || !searchRef.current) return false;
          return searchRef.current.findNext(query, { caseSensitive: false });
        },
        findPrevious: (query: string) => {
          if (!query || !searchRef.current) return false;
          return searchRef.current.findPrevious(query, { caseSensitive: false });
        },
        exportTranscript: () => transcriptRef.current
      }),
      [executeLine, postInput]
    );

    // Mount xterm.js + SSE stream for this sessionId
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const selectedTheme = TERMINAL_THEMES[themeKey] ?? TERMINAL_THEMES.obsidian;
      const terminal = new Terminal({
        cursorBlink: true,
        cursorStyle: "bar",
        fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', Consolas, monospace",
        fontSize,
        lineHeight: 1.35,
        scrollback: 5000,
        allowProposedApi: true,
        theme: selectedTheme.theme
      });

      const fitAddon = new FitAddon();
      const webLinksAddon = new WebLinksAddon();
      const searchAddon = new SearchAddon();
      terminal.loadAddon(fitAddon);
      terminal.loadAddon(webLinksAddon);
      terminal.loadAddon(searchAddon);
      terminal.open(container);

      termRef.current = terminal;
      fitRef.current = fitAddon;
      searchRef.current = searchAddon;
      lineBufferRef.current = "";
      cursorPosRef.current = 0;
      transcriptRef.current = "";

      const syncFit = () => {
        try {
          fitAddon.fit();
          const cols = terminal.cols;
          const rows = terminal.rows;
          setDimensions({ cols, rows });
          onDimensionsChange?.(cols, rows);
        } catch {
          // ignore fit while hidden
        }
      };

      syncFit();
      const resizeObserver = new ResizeObserver(() => {
        syncFit();
      });
      resizeObserver.observe(container);

      // Handle interactive keyboard & paste input in xterm.js
      const disposable = terminal.onData((data) => {
        // Ctrl+C
        if (data === "\x03") {
          if (lineBufferRef.current.length > 0) {
            terminal.write("^C\r\n" + PROMPT_PREFIX);
            lineBufferRef.current = "";
            cursorPosRef.current = 0;
          } else {
            void postInput({ signal: "SIGINT" });
          }
          return;
        }
        // Ctrl+L (clear)
        if (data === "\x0c") {
          terminal.clear();
          redrawLine(terminal, lineBufferRef.current, cursorPosRef.current);
          return;
        }
        // Enter
        if (data === "\r") {
          const cmd = lineBufferRef.current;
          void executeLine(cmd, true);
          return;
        }
        // Backspace
        if (data === "\x7f" || data === "\b") {
          const pos = cursorPosRef.current;
          if (pos > 0) {
            const buf = lineBufferRef.current;
            const next = buf.slice(0, pos - 1) + buf.slice(pos);
            redrawLine(terminal, next, pos - 1);
          }
          return;
        }
        // Arrow Up (history previous)
        if (data === "\x1b[A") {
          const hist = historyRef.current;
          if (hist.length === 0) return;
          const nextIdx = historyIndexRef.current === -1
            ? hist.length - 1
            : Math.max(0, historyIndexRef.current - 1);
          historyIndexRef.current = nextIdx;
          const cmd = hist[nextIdx] ?? "";
          redrawLine(terminal, cmd, cmd.length);
          return;
        }
        // Arrow Down (history next)
        if (data === "\x1b[B") {
          const hist = historyRef.current;
          if (historyIndexRef.current === -1) return;
          const nextIdx = historyIndexRef.current + 1;
          if (nextIdx >= hist.length) {
            historyIndexRef.current = -1;
            redrawLine(terminal, "", 0);
          } else {
            historyIndexRef.current = nextIdx;
            const cmd = hist[nextIdx] ?? "";
            redrawLine(terminal, cmd, cmd.length);
          }
          return;
        }
        // Arrow Left
        if (data === "\x1b[D") {
          if (cursorPosRef.current > 0) {
            cursorPosRef.current -= 1;
            terminal.write("\x1b[D");
          }
          return;
        }
        // Arrow Right
        if (data === "\x1b[C") {
          if (cursorPosRef.current < lineBufferRef.current.length) {
            cursorPosRef.current += 1;
            terminal.write("\x1b[C");
          }
          return;
        }
        // Home
        if (data === "\x1b[H" || data === "\x01") {
          redrawLine(terminal, lineBufferRef.current, 0);
          return;
        }
        // End
        if (data === "\x1b[F" || data === "\x05") {
          redrawLine(terminal, lineBufferRef.current, lineBufferRef.current.length);
          return;
        }
        // Delete key
        if (data === "\x1b[3~") {
          const pos = cursorPosRef.current;
          const buf = lineBufferRef.current;
          if (pos < buf.length) {
            const next = buf.slice(0, pos) + buf.slice(pos + 1);
            redrawLine(terminal, next, pos);
          }
          return;
        }
        // Ignore other raw escape sequences
        if (data.startsWith("\x1b")) return;

        // Multi-line paste handling
        if (data.includes("\r") || data.includes("\n")) {
          const lines = data.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
          for (let i = 0; i < lines.length; i++) {
            const segment = lines[i];
            const pos = cursorPosRef.current;
            const buf = lineBufferRef.current;
            const next = buf.slice(0, pos) + segment + buf.slice(pos);
            redrawLine(terminal, next, pos + segment.length);
            if (i < lines.length - 1) {
              void executeLine(lineBufferRef.current, true);
            }
          }
          return;
        }

        // Standard printable text
        const pos = cursorPosRef.current;
        const buf = lineBufferRef.current;
        const next = buf.slice(0, pos) + data + buf.slice(pos);
        redrawLine(terminal, next, pos + data.length);
      });

      onConnectionChange?.("connecting");
      const eventSource = new EventSource(`/api/terminal/sessions/${encodeURIComponent(sessionId)}/stream`);

      eventSource.addEventListener("connected", (evt) => {
        onConnectionChange?.("connected");
        try {
          const parsed = JSON.parse((evt as MessageEvent).data) as {
            scrollback?: string;
            session?: { status?: string };
          };
          if (parsed.scrollback) {
            terminal.write(parsed.scrollback);
            transcriptRef.current += parsed.scrollback;
          }
          terminal.write(PROMPT_PREFIX);
          terminal.focus();
          if (parsed.session?.status === "exited") {
            onConnectionChange?.("exited");
          }
        } catch {
          // ignore malformed payload
        }
      });

      eventSource.addEventListener("data", (evt) => {
        try {
          const parsed = JSON.parse((evt as MessageEvent).data) as { data?: string };
          if (parsed.data) {
            // Erase any active prompt line, write stream chunk, restore prompt + pending buffer
            terminal.write(`\r\x1b[2K${parsed.data}`);
            transcriptRef.current += parsed.data;
            if (!parsed.data.endsWith("\n")) {
              terminal.write("\r\n");
            }
            terminal.write(`${PROMPT_PREFIX}${lineBufferRef.current}`);
            const back = lineBufferRef.current.length - cursorPosRef.current;
            if (back > 0) terminal.write(`\x1b[${back}D`);
          }
        } catch {
          // ignore
        }
      });

      eventSource.addEventListener("exit", (evt) => {
        try {
          const parsed = JSON.parse((evt as MessageEvent).data) as { exitCode?: number | null };
          onConnectionChange?.("exited");
          onSessionExit?.(parsed.exitCode ?? null);
        } catch {
          onConnectionChange?.("exited");
        }
      });

      eventSource.onerror = () => {
        onConnectionChange?.("disconnected");
      };

      return () => {
        eventSource.close();
        disposable.dispose();
        resizeObserver.disconnect();
        terminal.dispose();
        termRef.current = null;
        fitRef.current = null;
        searchRef.current = null;
      };
    }, [sessionId]);

    // Live theme & fontSize updates without recreating session
    useEffect(() => {
      const term = termRef.current;
      const fit = fitRef.current;
      if (!term) return;
      const selectedTheme = TERMINAL_THEMES[themeKey] ?? TERMINAL_THEMES.obsidian;
      term.options.theme = selectedTheme.theme;
      term.options.fontSize = fontSize;
      try {
        fit?.fit();
        setDimensions({ cols: term.cols, rows: term.rows });
        onDimensionsChange?.(term.cols, term.rows);
      } catch {
        // ignore
      }
    }, [themeKey, fontSize, onDimensionsChange]);

    // Notify backend when terminal dimensions change
    useEffect(() => {
      const timer = setTimeout(() => {
        void postInput({ cols: dimensions.cols, rows: dimensions.rows });
      }, 300);
      return () => clearTimeout(timer);
    }, [dimensions.cols, dimensions.rows, postInput]);

    const bg = (TERMINAL_THEMES[themeKey] ?? TERMINAL_THEMES.obsidian).bg;

    return (
      <div
        data-testid="xterm-canvas-host"
        data-shell={shell}
        onClick={() => termRef.current?.focus()}
        style={{
          flex: 1,
          minHeight: 0,
          width: "100%",
          background: bg,
          padding: "10px 12px",
          overflow: "hidden",
          position: "relative"
        }}
      >
        <div
          ref={containerRef}
          style={{
            width: "100%",
            height: "100%"
          }}
        />
      </div>
    );
  }
);
