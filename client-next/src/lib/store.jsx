import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, readSession, writeSession } from "./api.js";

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

  const load = useCallback(async () => {
    if (!readSession()?.token) { setLoading(false); return null; }
    try {
      const payload = await api("/api/bootstrap");
      setData(payload);
      return payload;
    } catch (error) {
      if (error.status === 401) setSession(null);
      else toast(error.message, "error");
      return null;
    } finally {
      setLoading(false);
    }
  }, [setSession, toast]);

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
      setAdmin(payload);
      return payload;
    } catch (error) {
      toast(error.message, "error");
      return null;
    }
  }, [toast]);

  useEffect(() => { if (session?.token) { setLoading(true); load(); } }, [session?.token, session?.orgId, load]);
  useEffect(() => { if (isStaff) loadAdmin(); }, [isStaff, data?.organization?.id, loadAdmin]);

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
      // 409 = someone else changed this first: show what is true now.
      if (error.status === 409) { await load(); if (isStaff) await loadAdmin(); }
      return null;
    }
  }, [isStaff, load, loadAdmin, toast]);

  // Swipe-to-confirm sheet: resolves true/false.
  const confirm = useCallback((options) => new Promise((resolve) => {
    setConfirmState({ ...options, resolve });
  }), []);

  const value = useMemo(() => ({
    session, setSession, data, setData, admin, loading, load, loadAdmin, run, toast, toasts,
    celebrate, celebration, confirm, confirmState, setConfirmState, isStaff, adminSel
  }), [session, setSession, data, admin, loading, load, loadAdmin, run, toast, toasts, celebrate, celebration, confirm, confirmState, isStaff]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
