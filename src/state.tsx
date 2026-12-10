import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, initDatabase } from "./db/db";
import type { MeasurementKind, Profile } from "./db/types";
import { fetchHealth, type AiHealth } from "./lib/ai";
import { AI_ENABLED } from "./config";

export type Tab = "today" | "progress" | "meals" | "move" | "ask" | "settings";

export type SheetState =
  | { kind: "measurement"; measurementKind: MeasurementKind; editId?: string }
  | { kind: "workout" }
  | { kind: "meal-log"; title?: string; recipeId?: string; portion?: string; slot?: string }
  | null;

interface Ctx {
  profile: Profile;
  ai: AiHealth;
  refreshAi: () => void;
  online: boolean;
  tab: Tab;
  go: (t: Tab, opts?: { ask?: string; mealsFocus?: boolean }) => void;
  pendingAsk: string | null;
  clearPendingAsk: () => void;
  sheet: SheetState;
  openSheet: (s: SheetState) => void;
  toast: (msg: string, action?: { label: string; run: () => void }) => void;
}

const AppCtx = createContext<Ctx | null>(null);

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}

function tabFromHash(): Tab {
  const h = location.hash.replace("#/", "").replace("#", "");
  const tabs: Tab[] = ["today", "progress", "meals", "move", "settings", ...(AI_ENABLED ? (["ask"] as Tab[]) : [])];
  return tabs.includes(h as Tab) ? (h as Tab) : "today";
}

export function AppProvider({ children }: { children: (toastEl: ReactNode) => ReactNode }) {
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const activeId = useLiveQuery(async () => (await db.meta.get("activeProfileId"))?.value as string | undefined, []);
  const profile = useLiveQuery(async () => (activeId ? db.profiles.get(activeId) : undefined), [activeId]);
  const [ai, setAi] = useState<AiHealth>({ reachable: false, ai: false, mode: "off", accessCodeRequired: false });
  const [online, setOnline] = useState(navigator.onLine);
  const [tab, setTab] = useState<Tab>(tabFromHash());
  const [pendingAsk, setPendingAsk] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [toastState, setToast] = useState<{ msg: string; action?: { label: string; run: () => void }; id: number } | null>(null);

  useEffect(() => {
    initDatabase()
      .then(() => setReady(true))
      .catch((e) => setInitError(String(e?.message ?? e)));
    // Ask the browser to keep our data (reduces eviction risk, esp. on iOS).
    navigator.storage?.persist?.().catch(() => {});
  }, []);

  const refreshAi = useCallback(() => {
    if (!AI_ENABLED) return; // v1: no AI server
    fetchHealth().then(setAi);
  }, []);
  useEffect(() => {
    refreshAi();
    const on = () => {
      setOnline(true);
      refreshAi();
    };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener("hashchange", onHash);
    };
  }, [refreshAi]);

  const go = useCallback((t: Tab, opts?: { ask?: string }) => {
    if (opts?.ask) setPendingAsk(opts.ask);
    if (location.hash !== `#/${t}`) location.hash = `#/${t}`;
    setTab(t);
    window.scrollTo({ top: 0 });
  }, []);

  const toast = useCallback((msg: string, action?: { label: string; run: () => void }) => {
    const id = Date.now();
    setToast({ msg, action, id });
    setTimeout(() => setToast((t) => (t && t.id === id ? null : t)), action ? 5000 : 2600);
  }, []);

  if (initError) {
    return (
      <div className="main" style={{ paddingTop: 60 }}>
        <div className="card">
          <h2 className="h2">Storage isn't available</h2>
          <p className="muted">
            This browser blocked on-device storage (private mode can do this). Open the app in a normal window to keep your data on this device.
          </p>
          <p className="tiny muted">{initError}</p>
        </div>
      </div>
    );
  }
  if (!ready || !profile) {
    return (
      <div className="main" style={{ paddingTop: 80, alignItems: "center" }}>
        <div className="dots" aria-label="Loading">
          <span /><span /><span />
        </div>
      </div>
    );
  }

  const toastEl = toastState ? (
    <div className="toast" role="status">
      {toastState.msg}
      {toastState.action && (
        <button
          onClick={() => {
            toastState.action!.run();
            setToast(null);
          }}
        >
          {toastState.action.label}
        </button>
      )}
    </div>
  ) : null;

  return (
    <AppCtx.Provider
      value={{
        profile,
        ai,
        refreshAi,
        online,
        tab,
        go,
        pendingAsk,
        clearPendingAsk: () => setPendingAsk(null),
        sheet,
        openSheet: setSheet,
        toast,
      }}
    >
      {children(toastEl)}
    </AppCtx.Provider>
  );
}
