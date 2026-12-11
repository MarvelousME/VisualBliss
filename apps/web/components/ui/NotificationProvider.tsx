"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export type NotificationSeverity = "success" | "info" | "warning" | "error";

export interface NotifyOptions {
  title: string;
  message?: string;
  severity?: NotificationSeverity;
  durationMs?: number;
  source?: "studio" | "realtime";
  actionLabel?: string;
  onAction?: () => void;
}

export interface ToastItem {
  id: string;
  title: string;
  message?: string;
  severity: NotificationSeverity;
  durationMs: number;
  createdAt: string;
  source: "studio" | "realtime";
  read: boolean;
  actionLabel?: string;
  onAction?: () => void;
}

export interface AlertDialogOptions {
  title: string;
  message: string;
  detail?: string;
  severity?: NotificationSeverity | "danger";
  confirmText?: string;
  cancelText?: string;
  showCancel?: boolean;
}

interface NotificationContextValue {
  notify(options: NotifyOptions): string;
  dismissToast(id: string): void;
  alert(options: Omit<AlertDialogOptions, "showCancel">): Promise<void>;
  confirm(options: AlertDialogOptions): Promise<boolean>;
  feed: ToastItem[];
  unreadCount: number;
  realtimeConnected: boolean;
  markAllRead(): void;
  clearFeed(): void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

function SeverityIcon({ severity }: { severity: NotificationSeverity | "danger" }) {
  if (severity === "success") {
    return (
      <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <circle cx="10" cy="10" r="8" />
        <path d="M6.5 10.2l2.3 2.3 4.8-5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (severity === "warning") {
    return (
      <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
        <path d="M10 2.8L18 17H2L10 2.8z" strokeLinejoin="round" />
        <path d="M10 8v4" strokeLinecap="round" />
        <circle cx="10" cy="14.5" r="0.8" fill="currentColor" />
      </svg>
    );
  }
  if (severity === "error" || severity === "danger") {
    return (
      <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <circle cx="10" cy="10" r="8" />
        <path d="M7 7l6 6M13 7l-6 6" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
      <circle cx="10" cy="10" r="8" />
      <path d="M10 9v5" strokeLinecap="round" />
      <circle cx="10" cy="6.2" r="0.8" fill="currentColor" />
    </svg>
  );
}

export function classifyNotificationSeverity(text: string): NotificationSeverity {
  const lower = text.toLowerCase();
  if (/\b(fail|failed|error|unable|invalid|rejected|blocked|denied|could not)\b/.test(lower)) return "error";
  if (/\b(warn|warning|cancel|cancelled|suspend|unsaved|removed|deleted|limit)\b/.test(lower)) return "warning";
  if (/\b(saved|created|imported|downloaded|generated|published|applied|restored|added|opened|updated|synced)\b/.test(lower)) return "success";
  return "info";
}

export function NotificationProvider({
  enabledRealtime = true,
  children
}: {
  enabledRealtime?: boolean;
  children: ReactNode;
}) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [feed, setFeed] = useState<ToastItem[]>([]);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [activeAlert, setActiveAlert] = useState<{
    options: AlertDialogOptions;
    resolve: (confirmed: boolean) => void;
  } | null>(null);
  const timersRef = useRef<Map<string, number>>(new Map());
  const seqRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback((options: NotifyOptions): string => {
    const id = `vb-ntf-${Date.now()}-${++seqRef.current}`;
    const severity = options.severity ?? classifyNotificationSeverity(`${options.title} ${options.message ?? ""}`);
    const durationMs = options.durationMs ?? (severity === "error" ? 7000 : 4800);
    const entry: ToastItem = {
      id,
      title: options.title,
      message: options.message,
      severity,
      durationMs,
      createdAt: new Date().toISOString(),
      source: options.source ?? "studio",
      read: false,
      actionLabel: options.actionLabel,
      onAction: options.onAction
    };

    setToasts((prev) => [entry, ...prev].slice(0, 5));
    setFeed((prev) => [entry, ...prev].slice(0, 40));

    if (durationMs > 0) {
      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);
      timersRef.current.set(id, timer);
    }

    return id;
  }, []);

  const confirm = useCallback((options: AlertDialogOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      setActiveAlert({
        options: {
          confirmText: "Confirm",
          cancelText: "Cancel",
          showCancel: true,
          severity: "warning",
          ...options
        },
        resolve
      });
    });
  }, []);

  const alert = useCallback(async (options: Omit<AlertDialogOptions, "showCancel">): Promise<void> => {
    await new Promise<boolean>((resolve) => {
      setActiveAlert({
        options: {
          confirmText: "OK",
          showCancel: false,
          severity: "info",
          ...options
        },
        resolve
      });
    });
  }, []);

  const markAllRead = useCallback(() => {
    setFeed((prev) => prev.map((item) => ({ ...item, read: true })));
  }, []);

  const clearFeed = useCallback(() => {
    setFeed([]);
  }, []);

  // Connect to authenticated tenant Server-Sent Events (/api/notifications/stream)
  useEffect(() => {
    if (!enabledRealtime || typeof window === "undefined" || typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    try {
      source = new EventSource("/api/notifications/stream");
      source.addEventListener("connected", (evt) => {
        setRealtimeConnected(true);
        try {
          const data = JSON.parse((evt as MessageEvent).data) as {
            recent?: Array<{ id: string; title: string; message: string; severity: NotificationSeverity; createdAt: string }>;
          };
          if (Array.isArray(data.recent) && data.recent.length > 0) {
            setFeed((prev) => {
              const existingIds = new Set(prev.map((x) => x.id));
              const seeded: ToastItem[] = data.recent!
                .filter((r) => !existingIds.has(r.id))
                .map((r) => ({
                  id: r.id,
                  title: r.title,
                  message: r.message,
                  severity: r.severity,
                  durationMs: 4500,
                  createdAt: r.createdAt,
                  source: "realtime",
                  read: true
                }));
              return [...prev, ...seeded].slice(0, 40);
            });
          }
        } catch {
          // ignore malformed event
        }
      });

      source.addEventListener("notification", (evt) => {
        try {
          const item = JSON.parse((evt as MessageEvent).data) as {
            id: string;
            title: string;
            message: string;
            severity: NotificationSeverity;
            createdAt: string;
          };
          notify({
            title: item.title,
            message: item.message,
            severity: item.severity,
            source: "realtime",
            durationMs: 5200
          });
        } catch {
          // ignore malformed event
        }
      });

      source.onerror = () => {
        setRealtimeConnected(false);
      };
    } catch {
      setRealtimeConnected(false);
    }

    return () => {
      source?.close();
      setRealtimeConnected(false);
    };
  }, [enabledRealtime, notify]);

  // Keyboard shortcuts for AlertJS modal
  useEffect(() => {
    if (!activeAlert) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        const res = activeAlert.resolve;
        setActiveAlert(null);
        res(false);
      } else if (e.key === "Enter") {
        const res = activeAlert.resolve;
        setActiveAlert(null);
        res(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeAlert]);

  const unreadCount = useMemo(() => feed.filter((item) => !item.read).length, [feed]);

  const contextValue = useMemo<NotificationContextValue>(
    () => ({ notify, dismissToast, alert, confirm, feed, unreadCount, realtimeConnected, markAllRead, clearFeed }),
    [notify, dismissToast, alert, confirm, feed, unreadCount, realtimeConnected, markAllRead, clearFeed]
  );

  return (
    <NotificationContext.Provider value={contextValue}>
      {children}

      {/* NotifyJS-style stacked realtime toast notifications */}
      <div className="vb-toast-stack" role="region" aria-label="Notifications" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`vb-notify-card ${toast.severity}`} role="status">
            <div className="vb-notify-icon">
              <SeverityIcon severity={toast.severity} />
            </div>
            <div className="vb-notify-body">
              <div className="vb-notify-title-row">
                <strong>{toast.title}</strong>
                {toast.source === "realtime" && <span className="vb-rt-pill">LIVE</span>}
              </div>
              {toast.message && <p>{toast.message}</p>}
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  className="vb-notify-action"
                  onClick={() => {
                    toast.onAction?.();
                    dismissToast(toast.id);
                  }}
                >
                  {toast.actionLabel}
                </button>
              )}
            </div>
            <button
              type="button"
              className="vb-notify-close"
              aria-label="Dismiss notification"
              onClick={() => dismissToast(toast.id)}
            >
              ×
            </button>
            {toast.durationMs > 0 && (
              <span
                className="vb-notify-progress"
                style={{ animationDuration: `${toast.durationMs}ms` }}
                aria-hidden="true"
              />
            )}
          </div>
        ))}
      </div>

      {/* AlertJS-style interactive modal alert / confirmation */}
      {activeAlert && (
        <div className="vb-alert-backdrop" role="alertdialog" aria-modal="true" aria-label={activeAlert.options.title}>
          <div className={`vb-alert-card ${activeAlert.options.severity ?? "info"}`}>
            <div className={`vb-alert-badge ${activeAlert.options.severity ?? "info"}`}>
              <SeverityIcon severity={activeAlert.options.severity ?? "info"} />
            </div>
            <h3>{activeAlert.options.title}</h3>
            <p className="vb-alert-message">{activeAlert.options.message}</p>
            {activeAlert.options.detail && <div className="vb-alert-detail">{activeAlert.options.detail}</div>}
            <div className="vb-alert-actions">
              {activeAlert.options.showCancel && (
                <button
                  type="button"
                  className="vb-alert-cancel"
                  onClick={() => {
                    const res = activeAlert.resolve;
                    setActiveAlert(null);
                    res(false);
                  }}
                >
                  {activeAlert.options.cancelText ?? "Cancel"}
                </button>
              )}
              <button
                type="button"
                className={`vb-alert-confirm ${activeAlert.options.severity === "danger" || activeAlert.options.severity === "error" ? "danger" : ""}`}
                autoFocus
                onClick={() => {
                  const res = activeAlert.resolve;
                  setActiveAlert(null);
                  res(true);
                }}
              >
                {activeAlert.options.confirmText ?? "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error("useNotifications must be used inside NotificationProvider");
  return ctx;
}

export function RealtimeNotificationBell() {
  const { feed, unreadCount, realtimeConnected, markAllRead, clearFeed } = useNotifications();
  const [open, setOpen] = useState(false);

  return (
    <div className="vb-bell-wrap">
      <button
        type="button"
        className="icon-button vb-bell-btn"
        aria-label="Realtime notifications"
        data-tip="Realtime Notifications"
        data-tip-desc={realtimeConnected ? "Live stream connected — click to view recent events" : "View recent Studio notifications"}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) markAllRead();
        }}
      >
        <span aria-hidden="true">🔔</span>
        <span className={`vb-bell-live-dot ${realtimeConnected ? "online" : ""}`} aria-hidden="true" />
        {unreadCount > 0 && <span className="vb-bell-badge">{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>

      {open && (
        <div className="vb-bell-popover" role="dialog" aria-label="Realtime Notifications Center">
          <div className="vb-bell-head">
            <div>
              <strong>Realtime Alerts &amp; Activity</strong>
              <small className={realtimeConnected ? "live-on" : ""}>
                {realtimeConnected ? "● Live stream active" : "○ Reconnecting..."}
              </small>
            </div>
            <div className="vb-bell-head-actions">
              <button type="button" onClick={clearFeed}>Clear</button>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close notifications">×</button>
            </div>
          </div>

          <div className="vb-bell-list">
            {feed.length === 0 ? (
              <p className="vb-bell-empty">No notifications yet. Live tenant and Studio alerts appear here in real time.</p>
            ) : (
              feed.map((item) => (
                <div key={item.id} className={`vb-bell-item ${item.severity}`}>
                  <div className="vb-bell-item-icon">
                    <SeverityIcon severity={item.severity} />
                  </div>
                  <div className="vb-bell-item-body">
                    <div className="vb-bell-item-top">
                      <strong>{item.title}</strong>
                      <time>{new Date(item.createdAt).toLocaleTimeString()}</time>
                    </div>
                    {item.message && <p>{item.message}</p>}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
