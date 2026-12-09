import React, { Suspense, lazy, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Home, Shirt as ShirtIcon, Radio, Trophy, Gauge, Bell, Building2, WifiOff } from "lucide-react";
import "./styles.css";
import { AppProvider, haptic, useApp } from "./lib/store.jsx";
import { Stadium, Layers, Logo, Avatar } from "./ui/kit.jsx";
import { AuthScreen, ClubPicker } from "./screens/Auth.jsx";
import { HomeScreen } from "./screens/Home.jsx";
import { SquadScreen } from "./screens/Squad.jsx";
import { LiveScreen } from "./screens/Live.jsx";
import { StatsScreen } from "./screens/Stats.jsx";
import { ProfileSheet } from "./screens/Profile.jsx";
import { InboxSheet, useTodos } from "./screens/Inbox.jsx";
// A1-10: the admin and platform screens are loaded only by staff, on first
// use (players never download them). Staff prefetch them right after sign-in
// so opening ניהול stays instant.
const loadAdmin = () => import("./screens/admin/Admin.jsx");
const AdminScreen = lazy(() => loadAdmin().then((m) => ({ default: m.AdminScreen })));
// Staff on this device (a hint only, not a permission): start loading the
// admin code at once, in parallel with the first data request.
try { if (localStorage.getItem("sq:staff") === "1") loadAdmin().catch(() => {}); } catch { /* storage blocked */ }
const PlatformScreen = lazy(() => import("./screens/Platform.jsx").then((m) => ({ default: m.PlatformScreen })));
import { findAssignment, liveOpen } from "./lib/rules.js";
import { onTabBack, pushTab, replaceTab } from "./lib/backstack.js";

const IDLE_MS = 60 * 60 * 1000;

// Opened from a push notification: /next/?go=<tab|inbox> (see sw.js). Read
// once at start-up and removed from the address, so a refresh or Back does
// not repeat it. Anything unknown is ignored (home); a tab the person may
// not see (ניהול for a player) is corrected to home by Shell below.
const PUSH_TABS = new Set(["home", "squad", "live", "stats", "admin", "inbox"]);
const LAUNCH_GO = (() => {
  try {
    const params = new URLSearchParams(location.search);
    const go = params.get("go");
    if (go === null) return null;
    params.delete("go");
    const rest = params.toString();
    history.replaceState(history.state, "", `${location.pathname}${rest ? `?${rest}` : ""}${location.hash}`);
    return PUSH_TABS.has(go) ? go : "home";
  } catch { return null; }
})();

// A screen whose code can't be loaded — a new version was deployed and the
// old file is gone, or the network dropped while opening it — must not take
// the whole app down (React would unmount everything). The rest of the app
// stays usable; a refresh loads the current version.
class ScreenBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: null }; }
  static getDerivedStateFromError(error) { return { failed: error || true }; }
  componentDidCatch(error) { console.error("screen failed", error); }
  render() {
    if (!this.state.failed) return this.props.children;
    const loading = /dynamically imported module|Importing a module script failed|error loading dynamically|Failed to fetch|Load failed|ChunkLoad/i.test(String(this.state.failed?.message || this.state.failed));
    return (
      <div className="screen" role="alert">
        <div className="slab stack" style={{ gap: 10 }}>
          <b>{loading ? "יש גרסה חדשה של האפליקציה, או שהחיבור נקטע" : "משהו השתבש במסך הזה"}</b>
          <p className="muted" style={{ margin: 0 }}>{loading ? "המסך לא נטען. רעננו כדי לטעון את הגרסה העדכנית — שום דבר לא אבד." : "רעננו את האפליקציה ונסו שוב. אם זה חוזר, ספרו למנהל."}</p>
          <button className="btn primary" onClick={() => window.location.reload()}>רענון</button>
        </div>
      </div>
    );
  }
}

function Shell() {
  const { session, data, loading, isStaff, online } = useApp();
  const [tab, setTabState] = useState(() => {
    // Fresh launch or an hour idle: staff land on match control, players at home.
    const last = Number(localStorage.getItem("sq:active")) || 0;
    const fresh = !sessionStorage.getItem("sq:launched");
    sessionStorage.setItem("sq:launched", "1");
    if (LAUNCH_GO) return LAUNCH_GO === "inbox" ? "home" : LAUNCH_GO;
    if (fresh || Date.now() - last > IDLE_MS) return "__auto";
    return localStorage.getItem("sq:tab") || "home";
  });
  // Every tab change the user makes gets a history entry, so the phone's
  // Back button returns to the previous tab instead of leaving the app.
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const setTab = (next) => {
    if (next !== tabRef.current && next !== "__auto") pushTab(next);
    setTabState(next);
  };
  useEffect(() => onTabBack((state) => setTabState(state?.tab || "home")), []);
  const [profileOpen, setProfileOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(LAUNCH_GO === "inbox");
  const todos = useTodos({ goTab: (t) => { setInboxOpen(false); setTab(t); } });

  useEffect(() => {
    if (!data) return;
    try { if (isStaff) localStorage.setItem("sq:staff", "1"); else localStorage.removeItem("sq:staff"); } catch { /* storage blocked */ }
    if (isStaff) loadAdmin().catch(() => {});
  }, [isStaff, data]);
  useEffect(() => {
    const mark = () => localStorage.setItem("sq:active", String(Date.now()));
    mark();
    ["pointerdown", "keydown"].forEach((e) => window.addEventListener(e, mark, { passive: true }));
    return () => ["pointerdown", "keydown"].forEach((e) => window.removeEventListener(e, mark));
  }, []);
  useEffect(() => { if (tab !== "__auto") localStorage.setItem("sq:tab", tab); window.scrollTo({ top: 0 }); }, [tab]);
  // Corrections (first launch, lost permission) replace the entry, they aren't steps to go back to.
  useEffect(() => {
    const fix = (next) => { replaceTab(next); setTabState(next); };
    if (tab === "__auto" && data) fix(data.user?.role === "admin" ? "admin" : "home");
    else if (data && tab === "admin" && !isStaff) fix("home");
    else if (data && tab === "platform" && !data.user?.is_platform_admin) fix("home");
    else if (tab !== "__auto" && history.state?.tab === undefined) replaceTab(tab);
  }, [tab, data, isStaff]);

  if (!session?.token) return <AuthScreen />;
  if (loading || !data) return <div className="splash"><div className="logo"><Logo size={84} /></div></div>;
  if (data.organizations?.length > 1 && !session.orgChosen) return <ClubPicker />;

  const user = data.user;
  const mine = findAssignment(data.activeMatch, user.id);
  const live = liveOpen(data.activeMatch?.match?.status) && Boolean(mine);
  const unread = (data.notifications || []).filter((n) => new Date(n.created_at).getTime() > (Number(localStorage.getItem("sq:inbox-seen")) || 0)).length + todos.unseen;

  const tabs = [
    ["home", "בית", Home],
    ["squad", "הרכב", ShirtIcon],
    ["live", "לייב", Radio],
    ["stats", "טבלה", Trophy],
    ...(isStaff ? [["admin", "ניהול", Gauge]] : [])
  ];
  const current = tab === "__auto" ? "home" : tab;

  return (
    <div className={`app ${current === "admin" || current === "platform" ? "wide" : ""}`}>
      {!online && <div className="offline-bar" role="status"><WifiOff size={16} /> אין חיבור לאינטרנט — מוצג המידע האחרון שנטען</div>}
      <header className="topbar">
        <button className="me-btn" onClick={() => setProfileOpen(true)} aria-label="הפרופיל שלי">
          <Avatar src={user.avatar_url} name={user.full_name} />
        </button>
        <div className="club">
          <div className="club-kicker">SQUADIO</div>
          <div className="club-name">{data.organization?.name}</div>
        </div>
        {user.is_platform_admin && (
          <button className="round-btn" onClick={() => setTab("platform")} aria-label="ניהול מועדונים"><Building2 size={20} /></button>
        )}
        <button className="round-btn" onClick={() => { setInboxOpen(true); haptic(8); }} aria-label={unread > 0 ? `התראות · ${unread > 9 ? "9+" : unread} חדשות` : "התראות"}>
          <Bell size={20} />
          {unread > 0 && <span className="dot">{unread > 9 ? "9+" : unread}</span>}
        </button>
      </header>

      <AnimatePresence mode="wait">
        <motion.main
          key={current}
          initial={{ opacity: 0, y: 18, filter: "blur(6px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)", transitionEnd: { filter: "none", transform: "none" } }}
          exit={{ opacity: 0, y: -10, filter: "blur(6px)" }}
          transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {current === "home" && <HomeScreen goTab={setTab} />}
          {current === "squad" && <SquadScreen />}
          {current === "live" && <LiveScreen />}
          {current === "stats" && <StatsScreen />}
          {(current === "admin" || current === "platform") && (
            <ScreenBoundary>
              <Suspense fallback={<div className="screen" aria-busy="true"><p className="muted center" role="status">טוען…</p></div>}>
                {current === "admin" && isStaff && <AdminScreen />}
                {current === "platform" && <PlatformScreen />}
              </Suspense>
            </ScreenBoundary>
          )}
        </motion.main>
      </AnimatePresence>

      <nav className="dock" aria-label="ניווט">
        {tabs.map(([id, label, Icon]) => (
          <button key={id} className={current === id ? "on" : ""} onClick={() => { haptic(6); setTab(id); }} aria-current={current === id}>
            {current === id && <motion.span layoutId="dock-pill" className="pill" transition={{ type: "spring", stiffness: 520, damping: 38 }} />}
            <Icon size={22} strokeWidth={current === id ? 2.6 : 2} />
            <span>{label}</span>
            {id === "live" && live && current !== "live" && <span className="badge" />}
            {id === "admin" && isStaff && todos.adminCount > 0 && current !== "admin" && <span className="badge" />}
          </button>
        ))}
      </nav>

      <ProfileSheet open={profileOpen} onClose={() => setProfileOpen(false)} />
      <InboxSheet open={inboxOpen} onClose={() => setInboxOpen(false)} todos={todos} goTab={(t) => { setInboxOpen(false); setTab(t); }} />
    </div>
  );
}

function Root() {
  return (
    // A1-24: with "reduce motion" on, Motion skips movement (slides, springs,
    // the page change) and keeps fades, so feedback stays without motion.
    <MotionConfig reducedMotion="user">
    <AppProvider>
      <Stadium />
      <Shell />
      <Layers />
    </AppProvider>
    </MotionConfig>
  );
}

createRoot(document.getElementById("root")).render(<Root />);
