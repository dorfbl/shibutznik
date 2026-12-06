import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, pendingWrites, readSession, writeSession } from "./api.js";

// Background refresh: admins see each other's changes within ~10 s, players
// within ~30 s, and everyone immediately on returning to the app.
const ADMIN_EVERY_MS = 10_000;
const PLAYER_EVERY_MS = 30_000;
// Identical payloads are not stored again, so an unchanged refresh doesn't
// re-render anything (no flicker, forms and scroll untouched).
const same = (a, b) => a === b || (a && b && JSON.stringify(a) === JSON.stringify(b));

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function haptic(pattern = 12) {
  try { navigator.vibrate?.(pattern); } catch { /* unsupported */ }
}

export function AppProvider({ children }) {
  const [session, setSessionState] = useState(() => readSession());
  const [data, setData] = useState(null);
  const [admin, setAdmin] = useState(null);
  const [loading, setLoading] = useState(Boolean(session?.token));
  const [toasts, setToasts] = useState([]);
  const [celebration, setCelebration] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const adminSel = useRef({ matchId: null, subscriptionId: null });

  const setSession = useCallback((next) => {
    writeSession(next);
    setSessionState(next);
    if (!next) { setData(null); setAdmin(null); }
  }, []);

  const toast = useCallback((text, type = "ok") => {
    const id = Math.random().toString(36).slice(2);
    setToasts((list) => [...list.slice(-2), { id, text, type }]);
    if (type === "error") haptic([30, 40, 30]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), type === "error" ? 4200 : 2600);
  }, []);

  const celebrate = useCallback((word, color, sub) => {
    setCelebration({ word, color, sub, key: Date.now() });
    haptic([20, 30, 60]);
    setTimeout(() => setCelebration(null), 1500);
  }, []);

  // silent: a background refresh — failures don't toast (the offline bar
  // and the next refresh cover them) and an unchanged result isn't stored.
  const load = useCallback(async ({ silent = false } = {}) => {
    if (!readSession()?.token) { setLoading(false); return null; }
    try {
      const payload = await api("/api/bootstrap");
      setData((cur) => (same(cur, payload) ? cur : payload));
      return payload;
    } catch (error) {
      if (error.status !== 401 && !silent) toast(error.message, "error");
      return null;
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const isStaff = ["admin", "stats_admin"].includes(data?.user?.role);
  const loadAdmin = useCallback(async (opts = {}) => {
    if (opts.matchId !== undefined) adminSel.current.matchId = opts.matchId;
    if (opts.subscriptionId !== undefined) adminSel.current.subscriptionId = opts.subscriptionId;
    const params = new URLSearchParams();
    if (adminSel.current.matchId) params.set("matchId", adminSel.current.matchId);
    if (adminSel.current.subscriptionId) params.set("subscriptionId", adminSel.current.subscriptionId);
    try {
      const payload = await api(`/api/admin${params.size ? `?${params}` : ""}`);
      if (!adminSel.current.matchId && payload.activeMatch) adminSel.current.matchId = payload.activeMatch.match.id;
      setAdmin((cur) => (same(cur, payload) ? cur : payload));
      return payload;
    } catch (error) {
      if (error.status !== 401 && !opts.silent) toast(error.message, "error");
      return null;
    }
  }, [toast]);

  useEffect(() => { if (session?.token) { setLoading(true); load(); } }, [session?.token, session?.orgId, load]);
  useEffect(() => { if (isStaff) loadAdmin(); }, [isStaff, data?.organization?.id, loadAdmin]);

  // Expired / revoked session (any signed-in request answered 401): back to
  // login, saying why, with the phone number kept.
  useEffect(() => {
    const expired = () => {
      const current = readSession();
      if (!current?.token) return;
      sessionStorage.setItem("sq:expired", JSON.stringify({ phone: current.phone || "" }));
      setSession(null);
    };
    window.addEventListener("sq:session-expired", expired);
    return () => window.removeEventListener("sq:session-expired", expired);
  }, [setSession]);

  // Network state for the offline bar; coming back online refreshes.
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  // Background refresh. Never while a write is on its way (its own reload
  // follows), never two at once, never while hidden or offline. Returning to
  // the app (focus / visible / back online) refreshes at once.
  const refreshing = useRef(false);
  const lastRefresh = useRef(0);
  const refresh = useCallback(async ({ force = false } = {}) => {
    if (!readSession()?.token || refreshing.current || pendingWrites() > 0) return;
    if (document.visibilityState !== "visible" || navigator.onLine === false) return;
    if (!force && Date.now() - lastRefresh.current < 2000) return;
    refreshing.current = true;
    lastRefresh.current = Date.now();
    try {
      await load({ silent: true });
      if (isStaff) await loadAdmin({ silent: true });
    } finally {
      refreshing.current = false;
    }
  }, [isStaff, load, loadAdmin]);
  useEffect(() => {
    if (!session?.token) return undefined;
    const back = () => refresh();
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("focus", back);
    window.addEventListener("online", back);
    document.addEventListener("visibilitychange", onVisible);
    const every = isStaff ? ADMIN_EVERY_MS : PLAYER_EVERY_MS;
    const timer = setInterval(() => refresh({ force: true }), every);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", back);
      window.removeEventListener("online", back);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [session?.token, isStaff, refresh]);

  // Run an action: errors become toasts, success reloads what's on screen.
  const run = useCallback(async (fn, { ok, reload = true, reloadAdmin = isStaff } = {}) => {
    try {
      const result = await fn();
      if (reload) await load();
      if (reloadAdmin) await loadAdmin();
      if (ok) toast(ok);
      return result ?? true;
    } catch (error) {
      toast(error.message, "error");
      // 409 = someone else changed this first; 404 = it was removed meanwhile;
      // 0 = timed out / no answer (it may have been saved). Show what is true now.
      if ([409, 404, 0].includes(error.status)) { await load({ silent: true }); if (isStaff) await loadAdmin({ silent: true }); }
      return null;
    }
  }, [isStaff, load, loadAdmin, toast]);

  // Swipe-to-confirm sheet: resolves true/false.
  const confirm = useCallback((options) => new Promise((resolve) => {
    setConfirmState({ ...options, resolve });
  }), []);

  const value = useMemo(() => ({
    session, setSession, data, setData, admin, loading, load, loadAdmin, run, toast, toasts,
    celebrate, celebration, confirm, confirmState, setConfirmState, isStaff, adminSel, online, refresh
  }), [session, setSession, data, admin, loading, load, loadAdmin, run, toast, toasts, celebrate, celebration, confirm, confirmState, isStaff, online, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
