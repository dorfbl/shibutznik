import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { BellOff, CalendarDays, CircleAlert, Crown, Trash2, UserPlus, Users, Wallet, ChevronLeft, X } from "lucide-react";
import { del } from "../lib/api.js";
import { useApp } from "../lib/store.jsx";
import { Empty, Sheet } from "../ui/kit.jsx";
import { canRegister } from "../lib/rules.js";
import { ago, monthLabel } from "../lib/format.js";

const readSet = (key) => { try { return new Set(JSON.parse(localStorage.getItem(key) || "[]")); } catch { return new Set(); } };
const writeSet = (key, set) => localStorage.setItem(key, JSON.stringify([...set].slice(-200)));

// Live to-do items derived from state — they vanish once handled.
export function useTodos({ goTab }) {
  const { data, admin } = useApp();
  const [seen, setSeen] = useState(() => readSet("sq:todo-seen"));
  const [dismissed, setDismissed] = useState(() => readSet("sq:todo-dismissed"));
  const items = useMemo(() => {
    if (!data) return [];
    const list = [];
    const user = data.user;
    const bundle = data.activeMatch;
    const mine = bundle?.registrations?.find((r) => r.player_id === user.id);
    if (canRegister(bundle?.match, user) && !mine) list.push({ id: `fixture:${bundle.match.id}`, icon: CalendarDays, text: "ההרשמה למחזור הקרוב פתוחה", cta: "להרשמה", go: () => goTab("home") });
    if (data.subscription && !data.subscription.mySignup) list.push({ id: `sub:${data.subscription.id}`, icon: Crown, text: `המנוי ל${monthLabel(data.subscription.year, data.subscription.month)} נפתח`, cta: "להצטרפות", go: () => goTab("home") });
    if (data.payment) list.push({ id: `pay:${bundle?.match?.id}:${data.subscription?.id}`, icon: Wallet, text: "יש לך תשלום שממתין", cta: "לתשלום", go: () => goTab("home") });
    if (user.role === "admin" && admin) {
      const ids = (rows, f = "id") => (rows || []).map((r) => r[f]).sort().join(",");
      const n = (rows) => rows?.length || 0;
      if (n(admin.pendingJoinRequests)) list.push({ admin: true, id: `joins:${ids(admin.pendingJoinRequests)}`, icon: UserPlus, text: `${n(admin.pendingJoinRequests)} בקשות הצטרפות`, cta: "לאישור", go: () => goTab("admin") });
      if (n(admin.pendingPayments)) list.push({ admin: true, id: `pays:${ids(admin.pendingPayments)}`, icon: Wallet, text: `${n(admin.pendingPayments)} תשלומים לאישור`, cta: "לטיפול", go: () => goTab("admin") });
      if (n(admin.pendingCancellations)) list.push({ admin: true, id: `cancels:${ids(admin.pendingCancellations)}`, icon: CircleAlert, text: `${n(admin.pendingCancellations)} ביטולים לטיפול`, cta: "לטיפול", go: () => goTab("admin") });
      if (n(admin.financialItems)) list.push({ admin: true, id: `money:${ids(admin.financialItems)}`, icon: Wallet, text: `${n(admin.financialItems)} תשלומים ממחזור שנמחק לטיפול`, cta: "לטיפול", go: () => goTab("admin") });
      if (n(admin.understaffedTeams)) list.push({ admin: true, id: `short:${ids(admin.understaffedTeams, "team_id")}`, icon: Users, text: `${n(admin.understaffedTeams)} קבוצות חסרות שחקנים`, cta: "לקבוצות", go: () => goTab("admin") });
    }
    return list.filter((i) => !dismissed.has(i.id));
  }, [data, admin, dismissed, goTab]);
  return {
    items,
    unseen: items.filter((i) => !seen.has(i.id)).length,
    adminCount: items.filter((i) => i.admin).length,
    markSeen: () => { const next = new Set([...seen, ...items.map((i) => i.id)]); writeSet("sq:todo-seen", next); setSeen(next); },
    dismiss: (id) => { const next = new Set([...dismissed, id]); writeSet("sq:todo-dismissed", next); setDismissed(next); }
  };
}

// System notices link straight to where the next step is.
const NOTICE_CTA = {
  promotion: ["לכרטיס ולתשלום", "home"], lineup_change: ["להרכב שלי", "home"], postponed: ["למחזור", "home"],
  reconfirm_declined: ["למחזור", "home"], late_cancel: ["למסך המחזור", "admin"],
  demotion: ["לכרטיס שלי", "home"], reconfirm_deadline: ["לאישור הגעה", "home"],
  payment_request: ["לתשלום", "home"], subscription_open: ["למנוי ולתשלום", "home"], subscription_lapsed: ["למנוי", "home"]
};

export function InboxSheet({ open, onClose, todos, goTab }) {
  const { data, run, loadAdmin, isStaff } = useApp();
  useEffect(() => {
    if (!open) return;
    todos.markSeen();
    localStorage.setItem("sq:inbox-seen", String(Date.now()));
    if (isStaff) loadAdmin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const notes = data.notifications || [];
  return (
    <Sheet open={open} onClose={onClose} kicker="מה חדש" title="התראות">
      <div className="stack lg">
        {todos.items.length > 0 && (
          <div className="stack">
            <div className="kicker">מחכה לך</div>
            <AnimatePresence>
              {todos.items.map((item) => (
                <motion.div key={item.id} layout initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -60 }}
                  className="slab tight row" style={item.admin ? { borderColor: "color-mix(in srgb, var(--flare) 40%, transparent)" } : undefined}>
                  <span className="round-btn" style={{ width: 40, height: 40, background: item.admin ? "var(--flare-dim)" : "var(--volt-dim)", color: item.admin ? "var(--flare)" : "var(--volt)", border: 0 }}><item.icon size={18} /></span>
                  <b className="grow">{item.text}</b>
                  <button className="btn primary xs" onClick={item.go}>{item.cta} <ChevronLeft size={14} /></button>
                  <button className="btn ghost xs icon" onClick={() => todos.dismiss(item.id)} aria-label="הסתרה"><X size={14} /></button>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}
        <div className="stack">
          <div className="kicker">הודעות</div>
          {!notes.length && <Empty icon={<BellOff size={30} />} title="שקט בינתיים" text="הודעות מהמנהל יופיעו כאן" />}
          <AnimatePresence>
            {notes.map((n) => (
              <motion.div key={n.id} layout exit={{ opacity: 0, height: 0 }} className="li" style={{ alignItems: "flex-start" }}>
                <div className="grow">
                  <b>{n.title}</b>
                  <div className="muted small" style={{ whiteSpace: "pre-line" }}>{n.body}</div>
                  <small className="muted">{ago(n.created_at)}</small>
                  {NOTICE_CTA[n.kind] && goTab && (
                    <div><button className="btn primary xs" style={{ marginTop: 6 }} onClick={() => goTab(NOTICE_CTA[n.kind][1])}>{NOTICE_CTA[n.kind][0]} <ChevronLeft size={14} /></button></div>
                  )}
                </div>
                <button className="btn ghost xs icon" aria-label="מחיקה" onClick={() => run(() => del(`/api/notifications/${n.id}`), { reloadAdmin: false })}><Trash2 size={14} /></button>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </Sheet>
  );
}
