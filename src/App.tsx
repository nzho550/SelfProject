import { AppProvider, useApp, type Tab } from "./state";
import { TodayScreen } from "./screens/Today";
import { ProgressScreen } from "./screens/Progress";
import { MealsScreen } from "./screens/Meals";
import { lazy, Suspense } from "react";
// Loaded only in AI builds, so the v1 bundle doesn't pull in the chat UI.
const AskScreen = lazy(() => import("./screens/AskAI").then((m) => ({ default: m.AskScreen })));
import { SettingsScreen } from "./screens/Settings";
import { SheetHost } from "./components/LogSheets";
import { IconBike, IconChat, IconMeals, IconProgress, IconSettings, IconToday, Logo } from "./components/Icons";
import { MoveScreen } from "./screens/Move";
import { AI_ENABLED } from "./config";
import { formatLong, today } from "./lib/dates";
import { applyUpdate, useUpdateReady } from "./lib/pwa";
import type { ReactNode } from "react";

const TABS: { id: Exclude<Tab, "settings">; label: string; icon: ReactNode }[] = [
  { id: "today", label: "Today", icon: <IconToday /> },
  { id: "progress", label: "Progress", icon: <IconProgress /> },
  { id: "meals", label: "Meals", icon: <IconMeals /> },
  { id: "move", label: "Move", icon: <IconBike /> },
  // Step 2: the Ask AI tab appears only in AI builds (npm run dev:ai / start:ai).
  ...(AI_ENABLED ? [{ id: "ask" as const, label: "Ask AI", icon: <IconChat /> }] : []),
];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Shell({ toastEl }: { toastEl: ReactNode }) {
  const { tab, go, profile, online } = useApp();
  const updateReady = useUpdateReady();
  const titles: Record<Tab, [string, string]> = {
    today: [greeting(), formatLong(today())],
    progress: ["Progress", "Waist first, weight second"],
    meals: ["Meals", "Cook from what you have"],
    move: ["Move", "Mostly cardio, two strength days"],
    ask: ["Ask AI", "Answers you can check"],
    settings: ["Settings", profile.displayName],
  };
  const [title, sub] = titles[tab];

  return (
    <div className="app">
      <nav className="nav" aria-label="Main">
        <div className="nav-inner" style={{ gridTemplateColumns: `repeat(${TABS.length}, 1fr)` }}>
          <div className="nav-brand"><Logo size={28} /> Waistline</div>
          {TABS.map((t) => (
            <button key={t.id} aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)}>
              <span className="nav-pill">{t.icon}</span>
              {t.label}
            </button>
          ))}
        </div>
      </nav>
      <div className="content">
        <header className="topbar">
          <div>
            <h1>{title}</h1>
            <div className="sub">
              {sub}
              {!online && <span className="badge neutral" style={{ marginLeft: 8 }}>Offline</span>}
            </div>
          </div>
          <button className="icon-btn" aria-label="Settings" aria-current={tab === "settings" ? "page" : undefined} onClick={() => go("settings")}>
            <IconSettings />
          </button>
        </header>
        <main className="main">
          {updateReady && (
            <div className="banner small spread" role="status">
              <span>A new version of Waistline is ready.</span>
              <button className="btn sm" onClick={applyUpdate}>Update</button>
            </div>
          )}
          {tab === "today" && <TodayScreen />}
          {tab === "progress" && <ProgressScreen />}
          {tab === "meals" && <MealsScreen />}
          {tab === "move" && <MoveScreen />}
          {tab === "ask" && AI_ENABLED && (
            <Suspense fallback={<div className="dots"><span /><span /><span /></div>}>
              <AskScreen />
            </Suspense>
          )}
          {tab === "settings" && <SettingsScreen />}
        </main>
      </div>
      <SheetHost />
      {toastEl}
    </div>
  );
}

export default function App() {
  return <AppProvider>{(toastEl) => <Shell toastEl={toastEl} />}</AppProvider>;
}
