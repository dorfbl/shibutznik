import React, { useMemo, useState } from "react";
import { motion } from "motion/react";
import { ArrowDown, ArrowUp, Check, Crown, Repeat, Search, UserMinus, UserPlus, Hourglass, ArrowUpCircle } from "lucide-react";
import { patch, post } from "../../lib/api.js";
import { useApp } from "../../lib/store.jsx";
import { Avatar, Btn, Field, Seg, Sheet } from "../../ui/kit.jsx";
import { REG_LABEL, capacityOf, waitReason } from "../../lib/rules.js";
import { PaymentLinkButton } from "./Admin.jsx";
import { InviteCard } from "./Players.jsx";

const TONE = { attending: "volt", payment_pending: "gold", standby: "ice", cancelled: "flare", not_attending: "" };

export function QueueSheet({ open, onClose }) {
  const { admin, run, confirm, data } = useApp();
  const money = data.user.role === "admin";
  const bundle = admin?.activeMatch;
  const [view, setView] = useState("in");
  const [selected, setSelected] = useState(null);
  const [replaceFrom, setReplaceFrom] = useState(null);
  const [adding, setAdding] = useState(false);
  if (!bundle) return <Sheet open={open} onClose={onClose} title="אין מחזור" />;
  const regs = bundle.registrations;
  const byTime = (a, b) => new Date(a.requested_at) - new Date(b.requested_at);
  const active = regs.filter((r) => ["attending", "payment_pending", "standby"].includes(r.status)).sort(byTime);
  const seated = active.filter((r) => r.status !== "standby");
  const standby = active.filter((r) => r.status === "standby");
  const out = regs.filter((r) => ["cancelled", "not_attending"].includes(r.status));
  const cap = capacityOf(bundle.match);
  const list = view === "in" ? seated : view === "wait" ? standby : out;
  const m = bundle.match.id;

  async function move(reg, delta) {
    const idx = active.findIndex((r) => r.id === reg.id);
    await run(() => patch(`/api/admin/matches/${m}/registrations/reorder`, { registrationId: reg.id, toIndex: Math.max(0, idx + delta) }), { reload: false });
  }
  async function replace(incoming, outgoing) {
    const outcome = await confirm({ kicker: "החלפה", title: `${incoming.player_name} נכנס במקום ${outgoing.player_name}`, text: "ומה עם השחקן שיוצא?", swipe: false, confirmLabel: "יורד להמתנה", cancelLabel: "יוצא מהמחזור" });
    await run(() => post(`/api/admin/matches/${m}/registrations/replace-with-standby`, {
      approvedRegistrationId: outgoing.id, standbyRegistrationId: incoming.id, outgoingOutcome: outcome ? "standby" : "removed"
    }), { ok: "ההחלפה בוצעה", reload: false });
    setReplaceFrom(null); setSelected(null);
  }

  return (
    <Sheet open={open} onClose={() => { setSelected(null); setReplaceFrom(null); onClose(); }} full kicker={`${seated.length}/${cap * Math.max(1, bundle.pitches.length)} מקומות`} title="הנרשמים"
      actions={<button className="btn primary sm" onClick={() => setAdding(true)}><UserPlus size={16} /> הוספה</button>}>
      <div className="stack lg">
        <Seg value={view} onChange={(v) => { setView(v); setSelected(null); }} layoutId="queue-seg" options={[
          ["in", `במגרש · ${seated.length}`], ["wait", `המתנה · ${standby.length}`], ["out", `יצאו · ${out.length}`]
        ]} />
        {replaceFrom && (
          <div className="slab tight" style={{ background: "var(--ice-dim)", borderColor: "transparent" }}>
            <b>בחרו את מי {replaceFrom.player_name} מחליף</b>
            <button className="btn ghost xs" style={{ marginInlineStart: 8 }} onClick={() => setReplaceFrom(null)}>ביטול</button>
          </div>
        )}
        <div className="list">
          {list.map((r, i) => {
            const open = selected === r.id;
            const isNext = view === "wait" && i === 0;
            return (
              <div key={r.id}>
                <motion.button layout className={`li tap ${open ? "picked" : ""}`} style={{ width: "100%", textAlign: "start" }}
                  onClick={() => (replaceFrom && view === "in" ? replace(replaceFrom, r) : setSelected(open ? null : r.id))}>
                  <span className="num">{i + 1}</span>
                  <Avatar src={r.player_avatar_url} name={r.player_name} size="sm" />
                  <span className="grow">
                    <b>{r.player_name} {r.is_monthly_member && <Crown size={13} style={{ color: "var(--volt)", verticalAlign: -1 }} />}</b>
                    <small>{r.cancellation_reason || (r.is_monthly_member ? "מנוי" : r.paid_with_credit ? "שולם בזיכוי" : r.payment_confirmed ? "שולם" : "חד־פעמי")}</small>
                    {/* Why they're waiting — so the admin knows what would let them in. */}
                    {view === "wait" && <small className="wait-reason">{waitReason(r, bundle, i + 1)}</small>}
                  </span>
                  <span className={`chip ${TONE[r.status]}`}>{REG_LABEL[r.status]}</span>
                </motion.button>
                {open && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} className="row wrap" style={{ padding: "8px 4px 14px", gap: 8 }}>
                    {money && r.status === "payment_pending" && <Btn className="primary sm" onClick={() => run(() => patch(`/api/admin/registrations/${r.id}`, { payment_confirmed: true }), { ok: "שולם ✓", reload: false })}><Check size={15} /> שולם</Btn>}
                    {r.status === "payment_pending" && <PaymentLinkButton registrationId={r.id} name={r.player_name} />}
                    {view !== "out" && <Btn className="sm icon" aria-label="למעלה" onClick={() => move(r, -1)}><ArrowUp size={16} /></Btn>}
                    {view !== "out" && <Btn className="sm icon" aria-label="למטה" onClick={() => move(r, 1)}><ArrowDown size={16} /></Btn>}
                    {isNext && <Btn className="primary sm" onClick={() => run(() => patch(`/api/admin/registrations/${r.id}`, { status: "attending" }), { ok: "קודם למגרש", reload: false })}><ArrowUpCircle size={15} /> קידום</Btn>}
                    {view === "wait" && <button className="btn sm" onClick={() => { setReplaceFrom(r); setView("in"); setSelected(null); }}><Repeat size={15} /> מחליף מישהו</button>}
                    {view === "in" && <Btn className="sm" onClick={() => run(() => post(`/api/admin/registrations/${r.id}/standby`), { ok: "הועבר להמתנה", reload: false })}><Hourglass size={15} /> להמתנה</Btn>}
                    {view !== "out" && (
                      <Btn className="danger sm" onClick={async () => {
                        const reason = await confirm({ title: `להוציא את ${r.player_name}?`, input: "סיבה", danger: true, swipe: false, confirmLabel: "הוצאה" });
                        // A full admin's removal also closes the review; an assistant's
                        // goes to the full admin, who decides about any money (D1).
                        if (reason !== false) run(() => patch(`/api/admin/registrations/${r.id}`, { status: "cancelled", cancellation_reason: typeof reason === "string" && reason ? reason : "הוסר ע״י המנהל", ...(money ? { cancellation_review: "הוסר ע״י המנהל" } : {}) }), { ok: "הוסר", reload: false });
                      }}><UserMinus size={15} /> הוצאה</Btn>
                    )}
                    {view === "out" && <Btn className="sm" onClick={() => run(() => post(`/api/admin/matches/${m}/registrations`, { playerId: r.player_id, status: "attending" }), { ok: "הוחזר לרשימה", reload: false })}><UserPlus size={15} /> החזרה</Btn>}
                  </motion.div>
                )}
              </div>
            );
          })}
          {!list.length && <p className="muted center">אין כאן אף אחד</p>}
        </div>
      </div>
      <AddPlayer open={adding} onClose={() => setAdding(false)} bundle={bundle} />
    </Sheet>
  );
}

function AddPlayer({ open, onClose, bundle }) {
  const { admin, run } = useApp();
  const [q, setQ] = useState("");
  const [as, setAs] = useState("attending");
  const taken = new Set(bundle.registrations.filter((r) => ["attending", "payment_pending", "standby"].includes(r.status)).map((r) => r.player_id));
  const options = useMemo(() => (admin.players || [])
    .filter((p) => p.status === "active" && !taken.has(p.id) && p.full_name.includes(q.trim()))
    .slice(0, 30), [admin.players, q, taken]);
  return (
    <Sheet open={open} onClose={onClose} kicker="הוספה למחזור" title="מי מצטרף?">
      <div className="stack lg">
        <Seg value={as} onChange={setAs} layoutId="add-as" options={[["attending", "למגרש"], ["standby", "להמתנה"]]} />
        <Field label="חיפוש שחקן" value={q} onChange={setQ} suffix={<Search size={18} className="muted" />} autoFocus />
        <div className="list">
          {q.trim() && !options.length && <div className="stack" style={{ gap: 8 }}><span className="muted small">לא נמצא שחקן בשם הזה. שחקן חדש מצטרף דרך קישור ההזמנה, ואחרי אישור אפשר להוסיף אותו:</span><InviteCard /></div>}
          {options.map((p) => (
            <button key={p.id} className="li tap" style={{ width: "100%", textAlign: "start" }}
              onClick={async () => { const r = await run(() => post(`/api/admin/matches/${bundle.match.id}/registrations`, { playerId: p.id, status: as }), { ok: `${p.full_name} נוסף`, reload: false }); if (r) onClose(); }}>
              <Avatar src={p.avatar_url} name={p.full_name} size="sm" />
              <span className="grow"><b>{p.full_name}</b><small>{p.is_monthly_member ? "מנוי" : "חד־פעמי"}{p.credits > 0 ? ` · ${p.credits} זיכויים` : ""}</small></span>
              <UserPlus size={18} className="muted" />
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
