import React, { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { CloudRain, Copy, Crown, Plus, Send, Share2, Trash2, Clock, Pause, Play, ArrowUp, ArrowDown, Check, Link2, History } from "lucide-react";
import { api, del, patch, post } from "../../lib/api.js";
import { useApp } from "../../lib/store.jsx";
import { Avatar, Btn, Field, Flip, Reveal, Seg, Sheet, Stepper, SwipeCommit, Toggle, burst } from "../../ui/kit.jsx";
import { HE_DAYS_SHORT, ago, monthLabel, shekel, whatsApp } from "../../lib/format.js";
import { PaymentLinkButton } from "./Admin.jsx";

export function ClubPanel() {
  const { data } = useApp();
  // Subscriptions, notifications and club settings are the full admin's (D1);
  // an assistant sees the activity log only.
  const full = data.user.role === "admin";
  const [stored, setTab] = useState(() => localStorage.getItem("sq:club-tab") || "sub");
  const tab = full ? stored : "log";
  useEffect(() => { localStorage.setItem("sq:club-tab", stored); }, [stored]);
  return (
    <div className="stack lg">
      {full
        ? <Seg value={tab} onChange={setTab} layoutId="club-tab" options={[["sub", "מנוי"], ["push", "התראות"], ["settings", "הגדרות"], ["log", "לוג"]]} />
        : <div className="muted small">מנויים, התראות והגדרות המועדון — אצל המנהל הראשי. כאן: יומן הפעולות.</div>}
      {tab === "sub" && <Subscription />}
      {tab === "push" && <Notifications />}
      {tab === "settings" && <Settings />}
      {tab === "log" && <Log />}
    </div>
  );
}

/* ═══ Monthly subscription ═══ */
function Subscription() {
  const { admin, run, loadAdmin, confirm } = useApp();
  const sub = admin.subscription;
  const [dates, setDates] = useState(sub?.match_dates || []);
  const [price, setPrice] = useState(sub?.price_per_match || 39);
  // Re-seed only when the stored values really change (by value, not by
  // object identity), so a background refresh never wipes unsaved edits.
  const storedDates = JSON.stringify(sub?.match_dates || []);
  useEffect(() => { setDates(JSON.parse(storedDates)); setPrice(sub?.price_per_match || 39); }, [sub?.id, storedDates, sub?.price_per_match]);
  const next = nextMonth(admin.subscriptions);
  const anyPaid = sub?.signups?.some((s) => s.paid);
  const [publishing, setPublishing] = useState(false);
  // The publish summary is fetched as soon as a draft is on screen, so the
  // confirmation opens complete (and refreshed again when it opens).
  const [preview, setPreview] = useState(null);
  const signupKey = (sub?.signups || []).map((s) => `${s.id}:${s.paid}`).join();
  useEffect(() => {
    setPreview(null);
    if (sub?.status !== "draft") return;
    api(`/api/admin/subscriptions/${sub.id}/publish-preview`).then(setPreview).catch(() => setPreview({ error: true }));
  }, [sub?.id, sub?.status, signupKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Marking paid is one tap; un-marking explains what happens and needs a swipe (N-G02).
  async function setPaid(s, paid) {
    if (paid) return run(() => patch(`/api/admin/subscriptions/${sub.id}/signups/${s.id}`, { paid: true }), { reload: false, ok: "סומן כשולם · המנוי פעיל" });
    const ok = await confirm({
      kicker: "ביטול תשלום מנוי", title: `לבטל את התשלום של ${s.player_name}?`, danger: true, confirmLabel: "החליקו לביטול התשלום",
      text: [
        `התשלום על ${monthLabel(sub.year, sub.month)} יסומן כלא שולם. כסף לא מוחזר דרך האפליקציה.`,
        s.credits_used ? `${s.credits_used} זיכויים שקוזזו יחזרו לחשבון שלו.` : null,
        s.rain_credits ? `${s.rain_credits} זיכויי גשם שקיבל על החודש יילקחו בחזרה (רק מה שלא נוצל).` : null,
        sub.transition_at ? "המועד לתשלום כבר עבר — אם אין לו חודש אחר ששולם, הוא יהפוך לחד־פעמי במחזורים הפתוחים." : "המועד לתשלום עוד לא עבר — המנוי שלו יחזור למה שהיה לפני הסימון.",
        "הפעולה נרשמת ביומן."
      ].filter(Boolean).join("\n")
    });
    if (ok) run(() => patch(`/api/admin/subscriptions/${sub.id}/signups/${s.id}`, { paid: false, reverse: true }), { reload: false, ok: "התשלום בוטל" });
  }

  async function toggleDay(iso) {
    const has = dates.includes(iso);
    const nextDates = has ? dates.filter((d) => d !== iso) : [...dates, iso].sort();
    setDates(nextDates);
    await run(() => patch(`/api/admin/subscriptions/${sub.id}`, { matchDates: nextDates }), {
      reload: false,
      ok: anyPaid ? (has ? "🌧 יום בוטל · מי ששילם קיבל זיכוי" : "יום חלופי נוסף · זיכויים שלא נוצלו עודכנו") : undefined
    });
  }

  return (
    <div className="screen cols">
      <div className="stack lg">
        <SubOverview subs={admin.subscriptions} selected={sub} next={next} />
        <div className="hscroll">
          <button className="kpi" style={{ minWidth: 110, borderStyle: "dashed", color: "var(--volt)" }}
            onClick={() => run(async () => { const s = await post("/api/admin/subscriptions", { year: next.y, month: next.m, pricePerMatch: price }); await loadAdmin({ subscriptionId: s.id }); }, { reload: false, reloadAdmin: false, ok: `נוצר מנוי ל${monthLabel(next.y, next.m)}` })}>
            <Plus size={22} /><small style={{ color: "var(--volt)" }}>{monthLabel(next.y, next.m)}</small>
          </button>
          {admin.subscriptions.map((s) => (
            <button key={s.id} className="kpi" onClick={() => loadAdmin({ subscriptionId: s.id })}
              style={{ minWidth: 110, textAlign: "start", ...(s.id === sub?.id ? { background: "var(--volt)", color: "var(--volt-ink)", borderColor: "transparent" } : {}) }}>
              <b style={{ fontSize: 26 }}>{monthLabel(s.year, s.month)}</b>
              <small style={s.id === sub?.id ? { color: "var(--volt-ink)" } : undefined}>{s.status === "open" ? "פורסם" : "טיוטה"} · {s.day_count} ימים</small>
            </button>
          ))}
        </div>
        {!sub ? <Reveal className="slab center muted">צרו את החודש הראשון</Reveal> : (
          <Reveal className="slab stack lg" key={sub.id}>
            <div className="row between">
              <div><div className="kicker"><Crown size={13} /> {sub.status === "open" ? "פורסם לשחקנים" : "טיוטה"}</div><div className="title md">{monthLabel(sub.year, sub.month)}</div></div>
              <div style={{ textAlign: "end" }}><Flip value={shekel(dates.length * price)} plain size={36} /><div className="muted small">{dates.length} × {shekel(price)}</div></div>
            </div>
            <div className="stack">
              <div className="row between"><b>ימי משחק</b>{anyPaid && <span className="chip ice"><CloudRain size={13} /> ביטול יום = זיכוי למשלמים</span>}</div>
              <MonthGrid year={sub.year} month={sub.month} marked={dates} onToggle={toggleDay} />
            </div>
            <div className="row between">
              <b>מחיר למשחק</b>
              <div className="row">
                <Stepper value={price} min={0} max={500} onChange={setPrice} label="מחיר למשחק" />
                {price !== sub.price_per_match && <Btn className="primary sm icon" aria-label="שמירה" onClick={() => run(() => patch(`/api/admin/subscriptions/${sub.id}`, { pricePerMatch: price }), { reload: false, ok: "המחיר עודכן" })}><Check size={16} /></Btn>}
              </div>
            </div>
            {sub.status === "draft" ? (
              <div className="stack">
                <Btn className="primary block big-cta" onClick={() => setPublishing(true)}>פרסום החודש</Btn>
                <Btn className="ghost block" onClick={async () => { if (await confirm({ title: "למחוק את הטיוטה?", danger: true, swipe: false, confirmLabel: "מחיקה" })) run(() => del(`/api/admin/subscriptions/${sub.id}`), { reload: false }); }}><Trash2 size={15} /> מחיקת טיוטה</Btn>
              </div>
            ) : (
              <>
                <DeadlineLine sub={sub} />
                <Btn className="ghost block" onClick={() => run(() => post(`/api/admin/subscriptions/${sub.id}/unpublish`), { reload: false, ok: "הוחזר לטיוטה" })}>החזרה לטיוטה</Btn>
              </>
            )}
          </Reveal>
        )}
      </div>
      <PublishSheet sub={publishing ? sub : null} preview={preview} onClose={() => setPublishing(false)} />
      {sub && (
        <Reveal i={1} className="slab">
          <div className="slab-head">
            <div><div className="kicker">נרשמים למנוי</div><div className="title sm">{sub.signups.filter((s) => s.paid).length} שילמו מתוך {sub.signups.length}</div></div>
          </div>
          {sub.counts && sub.status === "open" && (
            <div className="row wrap" style={{ gap: 6, marginBottom: 10 }} id="sub-counts">
              <span className="chip volt">שילמו {sub.counts.paid}</span>
              <span className={`chip ${sub.counts.pending ? "gold" : ""}`}>ממתינים {sub.counts.pending}</span>
              {sub.counts.overdue > 0 && <span className="chip flare">באיחור {sub.counts.overdue}</span>}
              {sub.counts.not_signed > 0 && <span className="chip">מנויים שלא נרשמו {sub.counts.not_signed}</span>}
              {sub.counts.lapsed > 0 && <span className="chip flare">עברו לחד־פעמי {sub.counts.lapsed}</span>}
            </div>
          )}
          {sub.transition_summary && (
            <div className="slab flat tight small" style={{ marginBottom: 10 }}>
              <b>המועד לתשלום עבר ויושם ב־{new Date(sub.transition_at).toLocaleString("he-IL", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}</b>
              <div className="muted">{sub.transition_summary.lapsed?.length ? `עברו לחד־פעמי: ${sub.transition_summary.lapsed.map((p) => p.name).join(", ")}. תשלום מאוחר מחזיר את המנוי מיד.` : "כל המנויים שילמו — אף אחד לא איבד מנוי."}</div>
            </div>
          )}
          <div className="list">
            {sub.signups.map((s) => (
              <div key={s.id} className="li" style={{ flexWrap: "wrap" }}>
                <Avatar src={s.player_avatar_url} name={s.player_name} />
                <span className="grow" style={{ minWidth: 0 }}>
                  <b>{s.player_name}</b>
                  <small>
                    {s.paid ? `שולם ${shekel(Math.max(0, ((s.paid_days ?? sub.match_dates.length) - (s.credits_used || 0)) * sub.price_per_match))}` : `לתשלום ${shekel(s.amount_due)}`}
                    {s.rain_credits > 0 ? ` · 🌧 ${s.rain_credits} זיכוי גשם` : ""}
                  </small>
                </span>
                <span className={`chip ${STATE_TONE[s.payment_state]}`}>{STATE_LABEL[s.payment_state]}</span>
                <Toggle on={s.paid} onChange={(v) => setPaid(s, v)} label="" ariaLabel={`שולם · ${s.player_name}`} />
                {!s.paid && <PaymentLinkButton name={s.player_name} path={`/api/admin/subscriptions/${sub.id}/signups/${s.id}/payment-link`} />}
                {!s.paid && <a className="btn ghost xs" href={whatsApp(s.player_phone, `היי ${s.player_name.split(" ")[0]}, המנוי ל${monthLabel(sub.year, sub.month)} מוכן. לתשלום: ${shekel(s.amount_due)} 🙏`)} target="_blank" rel="noreferrer">וואטסאפ</a>}
              </div>
            ))}
            {!sub.signups.length && <p className="muted center">עוד אין נרשמים</p>}
          </div>
          {sub.members_not_signed?.length > 0 && (
            <div className="stack" style={{ marginTop: 12 }} id="members-not-signed">
              <div className="kicker">מנויים שעוד לא נרשמו לחודש</div>
              <p className="muted small" style={{ margin: 0 }}>נשארים מנויים עד המועד לתשלום. אחריו — חד־פעמיים, אלא אם ישלמו.</p>
              <div className="list">
                {sub.members_not_signed.map((p) => (
                  <div key={p.player_id} className="li" style={{ flexWrap: "wrap" }}>
                    <Avatar src={p.player_avatar_url} name={p.player_name} />
                    <span className="grow" style={{ minWidth: 0 }}><b>{p.player_name}</b><small>{p.role === "admin" ? "מנהל · " : p.role === "stats_admin" ? "עוזר מנהל · " : ""}לתשלום {shekel(p.amount_due)}</small></span>
                    <span className={`chip ${STATE_TONE[p.payment_state]}`}>{STATE_LABEL[p.payment_state]}</span>
                    <a className="btn ghost xs" href={whatsApp(p.player_phone, `היי ${p.player_name.split(" ")[0]}, המנוי ל${monthLabel(sub.year, sub.month)} פתוח באפליקציה — ${shekel(p.amount_due)}${sub.payment_deadline ? `, עד ${fmtDeadline(sub.payment_deadline)}` : ""} 🙏`)} target="_blank" rel="noreferrer">וואטסאפ</a>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Reveal>
      )}
    </div>
  );
}

// Which month is running, whether the next one is out, and what to do next.
function SubOverview({ subs, selected, next }) {
  const now = new Date();
  const key = (s) => s.year * 12 + s.month;
  const nowKey = now.getFullYear() * 12 + now.getMonth() + 1;
  const open = (subs || []).filter((s) => s.status === "open");
  const current = open.filter((s) => key(s) <= nowKey).sort((a, b) => key(b) - key(a))[0];
  const upcoming = (subs || []).filter((s) => key(s) > nowKey).sort((a, b) => key(a) - key(b))[0];
  const sel = selected && upcoming && selected.id === upcoming.id ? selected : null;
  let action;
  if (!upcoming) action = `ליצור את ${monthLabel(next.y, next.m)} ולפרסם אותו`;
  else if (upcoming.status === "draft") action = `לפרסם את ${monthLabel(upcoming.year, upcoming.month)} ולקבוע מועד לתשלום`;
  else if (upcoming.transition_at) action = "המועד עבר — מי ששילם באיחור: לסמן כשולם והמנוי יחזור";
  else if (upcoming.payment_deadline && new Date(upcoming.payment_deadline) <= now) action = "המועד עבר — מעדכן מנויים…";
  else action = sel?.counts ? `לעקוב אחרי תשלומים: ${sel.counts.pending} ממתינים${sel.counts.not_signed ? `, ${sel.counts.not_signed} מנויים לא נרשמו` : ""}` : "לעקוב אחרי התשלומים עד המועד";
  return (
    <Reveal className="slab tight stack" style={{ gap: 4 }} id="sub-overview">
      <span className="small"><b>החודש הפעיל:</b> {current ? monthLabel(current.year, current.month) : "אין"}</span>
      <span className="small"><b>החודש הבא:</b> {upcoming ? `${monthLabel(upcoming.year, upcoming.month)} · ${upcoming.status === "open" ? "פורסם" : "טיוטה"}${upcoming.payment_deadline ? ` · לשלם עד ${fmtDeadline(upcoming.payment_deadline)}` : ""}` : "עוד לא נוצר"}</span>
      <span className="small" style={{ color: "var(--volt)" }}><b>הצעד הבא:</b> {action}</span>
    </Reveal>
  );
}

const STATE_LABEL = { paid: "שולם", pending: "ממתין", overdue: "באיחור" };
const STATE_TONE = { paid: "volt", pending: "gold", overdue: "flare" };
const fmtDeadline = (v) => new Date(v).toLocaleString("he-IL", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
const localInput = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
// Default deadline: two days before the month's first game, at noon.
function defaultDeadline(sub) {
  const first = [...(sub.match_dates || [])].sort()[0];
  const d = first ? new Date(`${first}T12:00:00`) : new Date(Date.now() + 7 * 864e5);
  if (first) d.setDate(d.getDate() - 2);
  if (d.getTime() <= Date.now()) return localInput(new Date(Date.now() + 2 * 3600e3));
  return localInput(d);
}

// The month's payment deadline after publishing, and moving it while it
// hasn't been applied yet.
function DeadlineLine({ sub }) {
  const { run } = useApp();
  const [value, setValue] = useState(null);
  if (!sub.payment_deadline) return <NoDeadline sub={sub} />;
  if (value !== null) {
    return (
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="grow"><Field label="מועד אחרון לתשלום" type="datetime-local" value={value} onChange={setValue} /></div>
        <Btn className="primary sm" onClick={async () => { const r = await run(() => patch(`/api/admin/subscriptions/${sub.id}`, { paymentDeadline: new Date(value).toISOString() }), { reload: false, ok: "המועד עודכן" }); if (r) setValue(null); }}>שמירה</Btn>
        <Btn className="ghost sm" onClick={() => setValue(null)}>ביטול</Btn>
      </div>
    );
  }
  return (
    <div className="row between" id="sub-deadline" style={{ flexWrap: "wrap", rowGap: 6 }}>
      <span className={sub.overdue ? "" : "muted"} style={{ minWidth: 0, ...(sub.overdue ? { color: "var(--flare)", fontWeight: 700 } : {}) }}>
        {sub.transition_at ? `המועד לתשלום עבר (${fmtDeadline(sub.payment_deadline)}) ויושם` : sub.overdue ? `המועד עבר (${fmtDeadline(sub.payment_deadline)}) — מעדכן…` : `לשלם עד ${fmtDeadline(sub.payment_deadline)}`}
      </span>
      {!sub.transition_at && <button className="btn ghost xs" onClick={() => setValue(localInput(new Date(sub.payment_deadline)))}>שינוי</button>}
    </div>
  );
}

// A month published before deadlines existed: say so, and let the admin set
// one after seeing who it affects. Nothing changes for anyone until then —
// and the deadline must be in the future, so no immediate change-over.
function NoDeadline({ sub }) {
  const { run } = useApp();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [deadline, setDeadline] = useState("");
  useEffect(() => {
    if (!open) return;
    setDeadline(defaultDeadline(sub));
    api(`/api/admin/subscriptions/${sub.id}/publish-preview`).then(setPreview).catch(() => setPreview({ error: true }));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = preview && !preview.error ? preview : null;
  return (
    <>
      <div className="slab flat tight stack" id="sub-no-deadline" style={{ gap: 6, borderColor: "color-mix(in srgb, var(--gold) 45%, transparent)" }}>
        <b style={{ color: "var(--gold)" }}>לחודש הזה אין מועד לתשלום</b>
        <span className="small muted">הוא פורסם לפני שהיו מועדים. בלי מועד אף אחד לא עובר לחד־פעמי, גם אם לא שילם.</span>
        <Btn className="sm" onClick={() => setOpen(true)}>קביעת מועד לתשלום</Btn>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} kicker="מועד לתשלום" title={monthLabel(sub.year, sub.month)}>
        {!p ? <div className="muted center">{preview?.error ? "לא הצלחנו לטעון" : "טוען…"}</div> : (
          <div className="stack lg">
            <Field label="מועד אחרון לתשלום" type="datetime-local" value={deadline} onChange={setDeadline} hint="רק מועד עתידי — שום דבר לא משתנה עכשיו" />
            <span className="small">• {p.at_risk.length ? `${p.at_risk.length} מנויים עוד לא שילמו ויקבלו הודעה עם הסכום והמועד` : "כל המנויים כבר שילמו"}. אף אחד לא מאבד מנוי עכשיו.</span>
            <span className="small">• במועד: מי שלא שילם על החודש עובר לחד־פעמי (ההרשאות של מנהלים לא משתנות). תשלום מאוחר מחזיר את המנוי.</span>
            {p.at_risk.length > 0 && <div className="row wrap" style={{ gap: 6 }}>{p.at_risk.map((m) => <span key={m.id} className="chip">{m.name}</span>)}</div>}
            <Btn className="primary block" disabled={!deadline} onClick={async () => {
              const r = await run(() => patch(`/api/admin/subscriptions/${sub.id}`, { paymentDeadline: new Date(deadline).toISOString() }), { reload: false, ok: "נקבע מועד — המנויים קיבלו הודעה" });
              if (r) setOpen(false);
            }}>קביעת המועד</Btn>
          </div>
        )}
      </Sheet>
    </>
  );
}

// D3: before publishing, the admin sees who is affected and what happens.
function PublishSheet({ sub, preview: prefetched, onClose }) {
  const { run } = useApp();
  const [fresh, setFresh] = useState(null);
  const [deadline, setDeadline] = useState("");
  useEffect(() => {
    setFresh(null);
    if (!sub) return;
    setDeadline(defaultDeadline(sub));
    api(`/api/admin/subscriptions/${sub.id}/publish-preview`).then(setFresh).catch(() => {});
  }, [sub?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const preview = fresh || prefetched;
  const open = Boolean(sub);
  const p = preview && !preview.error ? preview : null;
  return (
    <Sheet open={open} onClose={onClose} kicker="פרסום מנוי" title={sub ? `לפרסם את ${monthLabel(sub.year, sub.month)}?` : ""}>
      {!p ? <div className="muted center">{preview?.error ? "לא הצלחנו לטעון את הסיכום" : "טוען…"}</div> : (
        <div className="stack lg" id="publish-preview">
          <div className="kpis">
            <div className="kpi"><b>{shekel(p.total_price)}</b><small>{p.days} משחקים × {shekel(p.price_per_match)}</small></div>
            <div className="kpi good"><b>{p.members.length}</b><small>מנויים היום</small></div>
            <div className="kpi"><b style={{ color: "var(--volt)" }}>{p.already_paid}</b><small>כבר שילמו</small></div>
          </div>
          <Field label="מועד אחרון לתשלום" type="datetime-local" value={deadline} onChange={setDeadline} hint="עד המועד אף אחד לא מאבד מנוי. במועד — מי שלא שילם על החודש עובר לחד־פעמי" />
          <div className="slab flat tight stack" style={{ gap: 6 }}>
            <b>מה יקרה</b>
            <span className="small">• הפרסום לא משנה אף מנוי. {p.members.length} המנויים הנוכחיים נשארים מנויים עד {deadline ? fmtDeadline(deadline) : "המועד"}.</span>
            <span className="small">• {p.at_risk.length ? `${p.at_risk.length} מנויים יקבלו הודעה באפליקציה עם הסכום והמועד` : "כל המנויים כבר שילמו"}; כל מי שנרשם רואה מיד את קישור התשלום.</span>
            <span className="small">• במועד: מי שלא שילם עובר לחד־פעמי (גם מנהלים — ההרשאות שלהם לא משתנות). תשלום מאוחר מחזיר את המנוי מיד.</span>
          </div>
          {p.at_risk.length > 0 && (
            <div className="stack" style={{ gap: 6 }}>
              <b>יאבדו מנוי אם לא ישלמו עד המועד ({p.at_risk.length})</b>
              <div className="row wrap" style={{ gap: 6 }}>
                {p.at_risk.map((m) => <span key={m.id} className="chip">{m.name}{m.role === "admin" ? " · מנהל" : m.role === "stats_admin" ? " · עוזר" : ""}</span>)}
              </div>
            </div>
          )}
          <SwipeCommit label="החליקו לפרסום" disabled={!deadline} onCommit={async () => {
            const r = await run(() => post(`/api/admin/subscriptions/${sub.id}/publish`, { deadline: new Date(deadline).toISOString() }), { reload: false, ok: "פורסם! המנויים קיבלו הודעה" });
            if (r) { burst(); onClose(); }
          }} />
        </div>
      )}
    </Sheet>
  );
}

function nextMonth(subs) {
  const latest = [...(subs || [])].sort((a, b) => b.year - a.year || b.month - a.month)[0];
  const now = new Date();
  let y = latest ? latest.year : now.getFullYear();
  let m = latest ? latest.month + 1 : now.getMonth() + 2;
  if (m > 12) { m = 1; y += 1; }
  return { y, m };
}

const HE_DAYS_LONG = ["יום א׳", "יום ב׳", "יום ג׳", "יום ד׳", "יום ה׳", "יום ו׳", "שבת"];
function MonthGrid({ year, month, marked, onToggle }) {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return (
    <div className="cal">
      {HE_DAYS_SHORT.map((d) => <span key={d} className="wd">{d}</span>)}
      {Array.from({ length: first }).map((_, i) => <span key={`e${i}`} />)}
      {Array.from({ length: days }).map((_, i) => {
        const iso = `${year}-${String(month).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
        const on = marked.includes(iso);
        // A1-20: announced as a date with its state, e.g. "יום א׳ 4.9 · יום משחק".
        const wd = HE_DAYS_LONG[(first + i) % 7];
        return <motion.button key={iso} whileTap={{ scale: 0.85 }} className={on ? "on" : ""} aria-pressed={on} aria-label={`${wd} ${i + 1}.${month} · ${on ? "יום משחק" : "אין משחק"}`} onClick={() => onToggle(iso)}>{i + 1}</motion.button>;
      })}
    </div>
  );
}

/* ═══ Notifications ═══ */
const TEMPLATES = [
  ["reg_members", "הרשמה למנויים", "נפתחה הרשמה למנויים", "מנויים יקרים, כנסו לאפליקציה ואשרו הגעה למחזור הבא.", "members"],
  ["reg_all", "הרשמה לחד־פעמיים", "נפתחה הרשמה לכניסה חד־פעמית", "נפתחה ההרשמה למחזור הקרוב לכניסה חד־פעמית.", "one_timers"],
  ["squad", "הרכבים פורסמו", "ההרכבים פורסמו", "ההרכבים למחזור הקרוב פורסמו. כנסו לראות באיזה מגרש וקבוצה אתם.", "match"],
  ["roster", "רשימת נרשמים", "רשימת הנרשמים פורסמה", "רשימת הנרשמים למחזור הקרוב פורסמה. כנסו לראות מי מגיע.", "match"],
  ["pay", "תזכורת תשלום", "תזכורת תשלום", "תזכורת ידידותית להשלים את התשלום למחזור הקרוב 🙏", "unpaid_round"],
  ["pay_sub", "תזכורת מנוי", "תזכורת: תשלום המנוי", "המנוי לחודש הבא מחכה לתשלום באפליקציה 🙏", "unpaid_subscription"],
  ["free", "הודעה חופשית", "", "", "all"]
];
// Payment reminders go only to people who still owe — resolved when sent.
const AUDIENCES = [["all", "כולם"], ["members", "מנויים"], ["one_timers", "חד־פעמיים"], ["match", "רשומים למחזור"], ["unpaid_round", "לא שילמו על המחזור"], ["unpaid_subscription", "לא שילמו מנוי"], ["custom", "בחירה"]];

function Notifications() {
  const { admin, data, run, confirm } = useApp();
  const full = data.user.role === "admin";
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [aud, setAud] = useState("all");
  const [picked, setPicked] = useState([]);
  const [count, setCount] = useState(null);
  const [when, setWhen] = useState("");
  const [repeat, setRepeat] = useState(0);
  const params = aud === "match" ? { matchId: admin.activeMatch?.match.id } : aud === "custom" ? { playerIds: picked } : {};
  const label = aud === "custom" ? `${picked.length} שחקנים` : AUDIENCES.find((a) => a[0] === aud)[1];
  useEffect(() => {
    if (!full) return;
    post("/api/admin/notifications/preview", { audienceType: aud, audienceParams: params }).then((r) => setCount(r.count)).catch(() => setCount(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aud, picked.join(","), admin.activeMatch?.match.id]);
  if (!full) return <Reveal className="slab center muted">שליחת התראות זמינה למנהלים בלבד</Reveal>;
  const ready = title.trim() && body.trim() && count;
  return (
    <div className="screen cols">
      <Reveal className="slab stack lg">
        <div className="kicker"><Send size={13} /> הודעה חדשה</div>
        <div className="hscroll">
          {TEMPLATES.map(([id, name, t, b, a]) => <button key={id} className="chip" style={{ height: 38, padding: "0 14px" }} onClick={() => { setTitle(t); setBody(b); setAud(a); }}>{name}</button>)}
        </div>
        <Field label="כותרת" value={title} onChange={setTitle} />
        <Field label="תוכן" as="textarea" value={body} onChange={setBody} />
        <div className="hscroll">
          {AUDIENCES.map(([id, name]) => <button key={id} className={`chip ${aud === id ? "on" : ""}`} style={{ height: 38, padding: "0 14px" }} onClick={() => setAud(id)}>{name}</button>)}
        </div>
        {aud === "custom" && <PlayerPicker picked={picked} setPicked={setPicked} />}
        <div className="row between"><span className="muted">יגיע אל</span><b><Flip value={count ?? "–"} plain size={30} /> נמענים</b></div>
        <Btn className="primary block big-cta" disabled={!ready} onClick={async () => {
          const r = await run(() => post("/api/admin/notifications/send", { audienceType: aud, audienceParams: params, audienceLabel: label, title, body }), { reload: false, ok: "נשלח! 🚀" });
          if (r) { setTitle(""); setBody(""); burst(); }
        }}><Send size={20} /> שליחה עכשיו</Btn>
        <div className="slab flat tight stack">
          <div className="kicker"><Clock size={13} /> או לתזמן</div>
          <Field label="מתי" type="datetime-local" value={when} onChange={setWhen} />
          <div className="row between"><span>חזרה כל (שעות, 0 = פעם אחת)</span><Stepper value={repeat} min={0} max={720} onChange={setRepeat} label="חזרה כל (שעות)" /></div>
          <Btn className="block" disabled={!title.trim() || !body.trim() || !when} onClick={async () => {
            const r = await run(() => post("/api/admin/notifications/schedule", { title, body, audienceType: aud, audienceParams: params, audienceLabel: label, sendAt: new Date(when).toISOString(), repeatEveryHours: repeat || null }), { reload: false, ok: "תוזמן ⏰" });
            if (r) { setTitle(""); setBody(""); setWhen(""); }
          }}>תזמון</Btn>
        </div>
      </Reveal>
      <div className="stack lg">
        {admin.scheduledNotifications?.length > 0 && (
          <Reveal i={1} className="slab">
            <div className="kicker">מתוזמנות</div>
            <div className="list">
              {admin.scheduledNotifications.map((s) => (
                <div className="li" key={s.id}>
                  <span className="grow"><b>{s.title}</b><small>{new Date(s.next_send_at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}{s.repeat_every_hours ? ` · כל ${s.repeat_every_hours} ש׳` : ""} · {s.audience_label}</small></span>
                  <Btn className="ghost xs icon" aria-label={s.active ? "השהיה" : "הפעלה"} onClick={() => run(() => patch(`/api/admin/notifications/schedule/${s.id}`, { active: !s.active }), { reload: false })}>{s.active ? <Pause size={13} /> : <Play size={13} />}</Btn>
                  <Btn className="ghost xs icon" aria-label="מחיקה" onClick={async () => {
                    const answer = await confirm({ title: "למחוק את ההתראה המתוזמנת?", text: `"${s.title}" לא תישלח${s.repeat_every_hours ? " — גם לא בפעמים הבאות" : ""}. אפשר במקום להשהות אותה ולהפעיל שוב אחר כך.`, danger: true, swipe: false, confirmLabel: "מחיקה", cancelLabel: "השארה", altLabel: s.active ? "השהיה במקום מחיקה" : undefined });
                    if (answer === "alt") run(() => patch(`/api/admin/notifications/schedule/${s.id}`, { active: false }), { reload: false, ok: "ההתראה הושהתה — לא תישלח עד שתפעילו אותה" });
                    else if (answer) run(() => del(`/api/admin/notifications/schedule/${s.id}`), { reload: false, ok: "ההתראה המתוזמנת נמחקה" });
                  }}><Trash2 size={13} /></Btn>
                </div>
              ))}
            </div>
          </Reveal>
        )}
        <Reveal i={2} className="slab">
          <div className="kicker"><History size={13} /> נשלחו</div>
          <div className="list">
            {(admin.notifications || []).map((n) => (
              <div className="li" key={n.id}>
                <span className="grow"><b>{n.title}</b><small>{n.audience_label} · {n.recipient_count} נמענים · {n.sent_count} מכשירים · {ago(n.created_at)}</small></span>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </div>
  );
}

function PlayerPicker({ picked, setPicked }) {
  const { admin } = useApp();
  const [q, setQ] = useState("");
  const list = (admin.players || []).filter((p) => p.status === "active" && p.full_name.includes(q.trim())).slice(0, 40);
  return (
    <div className="stack">
      <Field label="חיפוש שחקנים" value={q} onChange={setQ} />
      <div className="row wrap" style={{ gap: 6, maxHeight: 220, overflowY: "auto" }}>
        {list.map((p) => {
          const on = picked.includes(p.id);
          return <button key={p.id} className={`chip ${on ? "on" : ""}`} style={{ height: 36 }} onClick={() => setPicked(on ? picked.filter((x) => x !== p.id) : [...picked, p.id])}>{p.full_name}</button>;
        })}
      </div>
    </div>
  );
}

/* ═══ Settings ═══ */
function Settings() {
  const { admin, data, run, toast } = useApp();
  const s = admin.settings || {};
  const full = data.user.role === "admin";
  const link = `${location.origin}/next/?code=${admin.organization.join_code}`;
  const save = (key, value, ok) => run(() => patch(`/api/admin/settings/${key}`, { value }), { ok });
  return (
    <div className="screen cols">
      <div className="stack lg">
        <Reveal className="slab volt stack">
          <div className="kicker"><Link2 size={13} /> קישור הזמנה</div>
          <div className="title md">קוד {admin.organization.join_code}</div>
          <p style={{ margin: 0, fontWeight: 600, wordBreak: "break-all" }}>{link}</p>
          <div className="row">
            <button className="btn grow" style={{ background: "var(--volt-ink)", color: "var(--volt)" }} onClick={() => { navigator.clipboard?.writeText(link); toast("הקישור הועתק"); }}><Copy size={16} /> העתקה</button>
            {navigator.share && <button className="btn grow" style={{ background: "var(--volt-ink)", color: "var(--volt)" }} onClick={() => navigator.share({ title: "הצטרפות ל" + admin.organization.name, url: link }).catch(() => {})}><Share2 size={16} /> שיתוף</button>}
          </div>
        </Reveal>
        <Reveal i={1} className="slab">
          <Toggle on={s.player_stats_visible !== false} onChange={(v) => save("player_stats_visible", v)} label="שחקנים רואים כרטיסי שחקן" sub="שערים, בישולים והיסטוריה של חברים" />
          <Toggle on={s.registration_questionnaire_enabled === true} onChange={(v) => save("registration_questionnaire_enabled", v)} label="שאלון הרשמה" sub="שלב שאלות לנרשמים חדשים" />
        </Reveal>
        {s.registration_questionnaire_enabled === true && <Questions />}
      </div>
      <div className="stack lg">
        <Weights value={s.rank_weights} onSave={(v) => save("rank_weights", v, "המשקלים נשמרו")} />
        {full && <PaymentLinks value={s.payment_link} onSave={(v) => save("payment_link", v, "קישורי התשלום נשמרו")} />}
      </div>
    </div>
  );
}

function Weights({ value, onSave }) {
  const init = { attack: Number(value?.attack ?? 50), defense: Number(value?.defense ?? 40), stamina: Number(value?.stamina ?? 10) };
  const [w, setW] = useState(init);
  const keys = [["attack", "התקפה"], ["defense", "הגנה"], ["stamina", "כושר"]];
  // Linked sliders: the other two give way in proportion, always summing to 100.
  function set(key, raw) {
    const v = Math.max(0, Math.min(100, Math.round(raw)));
    const others = keys.map(([k]) => k).filter((k) => k !== key);
    const rest = 100 - v;
    const sum = others.reduce((a, k) => a + w[k], 0);
    const next = { ...w, [key]: v };
    const first = sum ? Math.round((w[others[0]] / sum) * rest) : Math.round(rest / 2);
    next[others[0]] = first; next[others[1]] = rest - first;
    setW(next);
  }
  return (
    <Reveal i={2} className="slab stack">
      <div className="kicker">משקל הדירוג</div>
      <div className="row" style={{ height: 14, borderRadius: 7, overflow: "hidden", gap: 0 }}>
        {keys.map(([k], i) => <motion.div key={k} animate={{ width: `${w[k]}%` }} style={{ height: "100%", background: ["var(--volt)", "var(--ice)", "var(--gold)"][i] }} />)}
      </div>
      {keys.map(([k, label], i) => (
        <label key={k} className="row between" style={{ gap: 12 }}>
          <b style={{ width: 60, color: ["var(--volt)", "var(--ice)", "var(--gold)"][i] }}>{label}</b>
          <input type="range" min="0" max="100" value={w[k]} onChange={(e) => set(k, Number(e.target.value))} className="grow" style={{ accentColor: ["#c8ff2e", "#5be3ff", "#ffc233"][i] }} />
          <b style={{ width: 44, fontFamily: "var(--font-display)", fontSize: 24 }}>{w[k]}%</b>
        </label>
      ))}
      <Btn className="primary block" onClick={() => onSave(w)}>שמירה</Btn>
    </Reveal>
  );
}

function PaymentLinks({ value, onSave }) {
  const fields = [["url", "קישור למחזור בודד"], ...[1, 2, 3, 4, 5].map((n) => [`days${n}`, `מנוי של ${n} ${n === 1 ? "יום" : "ימים"}`])];
  const [v, setV] = useState(() => Object.fromEntries(fields.map(([k]) => [k, value?.[k] || ""])));
  const bad = fields.some(([k]) => v[k] && !/^https:\/\/\S+$/i.test(v[k]));
  return (
    <Reveal i={3} className="slab stack">
      <div className="kicker">קישורי תשלום</div>
      {fields.map(([k, label]) => <Field key={k} label={label} value={v[k]} onChange={(x) => setV({ ...v, [k]: x })} inputMode="url" dir="ltr" />)}
      {bad && <span className="chip flare">הקישורים חייבים להתחיל ב־https://</span>}
      <Btn className="primary block" disabled={bad} onClick={() => onSave(v)}>שמירה</Btn>
    </Reveal>
  );
}

function Questions() {
  const { admin, run, confirm } = useApp();
  const [adding, setAdding] = useState(false);
  const qs = admin.registrationQuestions || [];
  const TYPES = [["text", "טקסט"], ["radio", "בחירה"], ["dropdown", "רשימה"], ["multiselect", "רב־בחירה"], ["scale", "סולם"]];
  return (
    <Reveal i={2} className="slab stack">
      <div className="row between"><div className="kicker">שאלות ההרשמה</div><button className="btn primary xs" onClick={() => setAdding(true)}><Plus size={14} /> שאלה</button></div>
      <div className="list">
        {qs.map((q, i) => (
          <div className="li" key={q.id} style={{ opacity: q.active ? 1 : 0.5 }}>
            <span className="grow"><b>{q.label}{q.required ? " *" : ""}</b><small>{TYPES.find((t) => t[0] === q.type)?.[1]}{q.options?.length ? ` · ${q.options.join(", ")}` : ""}</small></span>
            <Btn className="ghost xs icon" disabled={i === 0} aria-label="למעלה" onClick={() => run(() => post(`/api/admin/registration-questions/${q.id}/move`, { direction: "up" }), { reload: false })}><ArrowUp size={13} /></Btn>
            <Btn className="ghost xs icon" disabled={i === qs.length - 1} aria-label="למטה" onClick={() => run(() => post(`/api/admin/registration-questions/${q.id}/move`, { direction: "down" }), { reload: false })}><ArrowDown size={13} /></Btn>
            <Btn className="ghost xs" onClick={() => run(() => patch(`/api/admin/registration-questions/${q.id}`, { active: !q.active }), { reload: false })}>{q.active ? "הסתרה" : "הצגה"}</Btn>
            <Btn className="ghost xs icon" aria-label={`מחיקת השאלה ${q.label}`} onClick={async () => {
              // Deleting a question also drops its answers from the players' cards — ask first (hiding keeps them).
              const answer = await confirm({ title: "למחוק את השאלה?", text: `"${q.label}" — גם התשובות שכבר נאספו יימחקו. אפשר להסתיר אותה במקום — התשובות נשמרות.`, danger: true, swipe: false, confirmLabel: "מחיקה", cancelLabel: "השארה", altLabel: q.active ? "הסתרה במקום מחיקה" : undefined });
              if (answer === "alt") run(() => patch(`/api/admin/registration-questions/${q.id}`, { active: false }), { reload: false, ok: "השאלה הוסתרה" });
              else if (answer) run(() => del(`/api/admin/registration-questions/${q.id}`), { reload: false, ok: "השאלה נמחקה" });
            }}><Trash2 size={13} /></Btn>
          </div>
        ))}
        {!qs.length && <p className="muted center">אין עדיין שאלות</p>}
      </div>
      <QuestionSheet open={adding} onClose={() => setAdding(false)} types={TYPES} />
    </Reveal>
  );
}

function QuestionSheet({ open, onClose, types }) {
  const { run } = useApp();
  const [q, setQ] = useState({ label: "", type: "text", options: "", required: false, scaleMin: 1, scaleMax: 5, scaleMinLabel: "", scaleMaxLabel: "" });
  useEffect(() => { if (open) setQ({ label: "", type: "text", options: "", required: false, scaleMin: 1, scaleMax: 5, scaleMinLabel: "", scaleMaxLabel: "" }); }, [open]);
  const withOptions = ["radio", "dropdown", "multiselect"].includes(q.type);
  return (
    <Sheet open={open} onClose={onClose} kicker="שאלון" title="שאלה חדשה">
      <div className="stack lg">
        <Field label="השאלה" value={q.label} onChange={(v) => setQ({ ...q, label: v })} />
        <div className="hscroll">{types.map(([id, l]) => <button key={id} className={`chip ${q.type === id ? "on" : ""}`} style={{ height: 38, padding: "0 14px" }} onClick={() => setQ({ ...q, type: id })}>{l}</button>)}</div>
        {withOptions && <Field label="אפשרויות (שורה לכל אחת)" as="textarea" value={q.options} onChange={(v) => setQ({ ...q, options: v })} />}
        {q.type === "scale" && (
          <>
            <div className="row between"><b>מ־</b><Stepper value={q.scaleMin} min={0} max={q.scaleMax - 1} onChange={(v) => setQ({ ...q, scaleMin: v })} label="סולם מ־" /><b>עד</b><Stepper value={q.scaleMax} min={q.scaleMin + 1} max={10} onChange={(v) => setQ({ ...q, scaleMax: v })} label="סולם עד" /></div>
            <div className="row"><div className="grow"><Field label="תווית נמוך" value={q.scaleMinLabel} onChange={(v) => setQ({ ...q, scaleMinLabel: v })} /></div><div className="grow"><Field label="תווית גבוה" value={q.scaleMaxLabel} onChange={(v) => setQ({ ...q, scaleMaxLabel: v })} /></div></div>
          </>
        )}
        <Toggle on={q.required} onChange={(v) => setQ({ ...q, required: v })} label="חובה" />
        <Btn className="primary block" disabled={!q.label.trim() || (withOptions && !q.options.trim())} onClick={async () => {
          const r = await run(() => post("/api/admin/registration-questions", { ...q, options: q.options.split("\n").map((x) => x.trim()).filter(Boolean) }), { reload: false, ok: "השאלה נוספה" });
          if (r) onClose();
        }}>הוספה</Btn>
      </div>
    </Sheet>
  );
}

/* ═══ Activity log ═══ */
// Every logged action in plain Hebrew (A1-22). Unknown keys never show raw.
const ACTION = {
  login: "התחבר/ה", player_signup: "נרשם/ה לאפליקציה", player_update_profile: "עדכן/ה פרופיל",
  admin_create_match: "פתח/ה מחזור", admin_update_match: "עדכן/ה מחזור", admin_postpone_match: "דחה/תה מחזור", admin_delete_match: "מחק/ה מחזור",
  admin_reconfirm_deadline: "שינה/תה מועד לאישור הגעה", admin_release_unconfirmed: "שחרר/ה מי שלא אישר הגעה",
  player_attending: "נרשם/ה למחזור", player_not_attending: "סימן/ה שלא מגיע", player_left_team: "יצא/ה מקבוצה",
  admin_add_registration: "הוסיף/ה שחקן למחזור", admin_update_registration: "עדכן/ה הרשמה", admin_move_to_standby: "העביר/ה להמתנה",
  admin_replace_registration: "החליף/ה שחקן מההמתנה", admin_reorder_registration: "שינה/תה סדר בתור", admin_fill_from_standby: "השלים/ה קבוצה מההמתנה",
  queue_status_changed: "שינוי אוטומטי בתור", admin_autobalance: "בנה/תה קבוצות", admin_place_bench: "שיבץ/ה את הספסל",
  admin_assign_player: "שיבץ/ה שחקן בקבוצה", admin_swap_players: "החליף/ה בין שחקנים",
  stats_add_game: "תיעד/ה משחק", player_add_game: "תיעד/ה משחק (לייב)", admin_update_game: "תיקן/ה משחק", admin_add_goal: "הוסיף/ה שער", admin_remove_goal: "מחק/ה שער",
  payment_confirmed: "אישר/ה תשלום", payment_reversed: "ביטל/ה אישור תשלום", admin_send_payment_link: "שלח/ה בקשת תשלום",
  credit_used: "זיכוי נוצל", credit_granted: "ניתן זיכוי", credit_restored: "זיכוי הוחזר", credit_adjusted: "שינוי ידני בזיכויים",
  rain_credit_granted: "זיכוי גשם", rain_credit_revoked: "זיכוי גשם בוטל", cancellation_auto_resolved: "ביטול נסגר אוטומטית (אין מה להחליט)",
  financial_item_resolved: "טיפל/ה בתשלום ממחזור שנמחק",
  admin_create_subscription: "יצר/ה חודש מנוי", admin_update_subscription: "עדכן/ה חודש מנוי", admin_publish_subscription: "פרסם/ה חודש מנוי",
  admin_unpublish_subscription: "החזיר/ה מנוי לטיוטה", admin_delete_subscription: "מחק/ה טיוטת מנוי", admin_mark_signup_paid: "סימן/ה מנוי כשולם",
  admin_mark_signup_unpaid: "ביטל/ה תשלום מנוי", admin_delete_subscription_signup: "הסיר/ה הרשמה למנוי", player_subscribe: "נרשם/ה למנוי",
  player_cancel_subscription_signup: "ביטל/ה הרשמה למנוי", subscription_deadline_transition: "המועד לתשלום המנוי עבר — מי שלא שילם עבר לחד־פעמי",
  admin_update_player: "עדכן/ה שחקן", admin_delete_player: "מחק/ה שחקן", admin_archive_player: "העביר/ה שחקן לארכיון", admin_restore_player: "החזיר/ה שחקן למועדון", admin_add_player_note: "הוסיף/ה הערה לשחקן",
  admin_send_notification: "שלח/ה התראה", scheduled_send_notification: "התראה מתוזמנת נשלחה", admin_schedule_notification: "תזמן/ה התראה",
  admin_cancel_scheduled_notification: "ביטל/ה התראה מתוזמנת", admin_add_registration_question: "הוסיף/ה שאלת הרשמה",
  admin_update_registration_question: "עדכן/ה שאלת הרשמה", admin_delete_registration_question: "מחק/ה שאלת הרשמה", admin_update_settings: "עדכן/ה הגדרות",
  credit_correction: "תיקון זיכוי (ידני, מתועד)", set_penalty_winner: "קבע/ה מנצחת בפנדלים", admin_delete_game: "מחק/ה משחק",
  goal_removed: "מחק/ה שער", goal_restored: "ביטל/ה מחיקת שער", goal_updated: "תיקן/ה כובש", game_ended: "סיים/ה משחק", game_reopened: "החזיר/ה משחק לתיעוד",
  admin_publish_results: "פרסם/ה תוצאות", admin_reopen_results: "פתח/ה תוצאות שפורסמו לתיקון"
};
const STATUS_HE = { attending: "מאושר", payment_pending: "ממתין לתשלום", standby: "המתנה", cancelled: "ביטל", not_attending: "לא מגיע" };
const LOG_FILTERS = [["", "הכל"], ["money", "כספים"], ["round", "מחזורים"], ["players", "שחקנים"], ["destructive", "מחיקות וביטולים"]];

// The activity log (A1-22, A1-23): readable, who did what to whom, money and
// destructive actions highlighted; logins hidden unless asked for.
function Log() {
  const { toast, data } = useApp();
  // Assistants get the matchday history only (filtered on the server too).
  const full = data.user.role === "admin";
  const filters = full ? LOG_FILTERS : LOG_FILTERS.filter(([id]) => ["", "round"].includes(id));
  const [group, setGroup] = useState("");
  const [logins, setLogins] = useState(false);
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(true);
  const load = async (before) => {
    const qs = new URLSearchParams({ ...(group ? { group } : {}), ...(logins ? { logins: "1" } : {}), ...(before ? { before } : {}) });
    try {
      const page = await api(`/api/admin/activity?${qs}`);
      setRows((cur) => (before ? [...(cur || []), ...page] : page));
      setMore(page.length === 50);
    } catch (e) { toast(e.message, "error"); setRows((cur) => cur || []); }
  };
  useEffect(() => { setRows(null); load(); }, [group, logins]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Reveal className="slab" id="activity-log">
      <div className="kicker"><History size={13} /> פעילות אחרונה</div>
      <div className="hscroll" style={{ margin: "8px 0" }}>
        {filters.map(([id, label]) => <button key={id || "all"} className={`chip ${group === id ? "on" : ""}`} style={{ height: 36, padding: "0 14px" }} onClick={() => setGroup(id)}>{label}</button>)}
        {full && <button className={`chip ${logins ? "on" : ""}`} style={{ height: 36, padding: "0 14px" }} onClick={() => setLogins(!logins)}>{logins ? "כולל התחברויות" : "בלי התחברויות"}</button>}
      </div>
      {!full && <p className="muted small" id="log-scope">היסטוריית יום המשחק: הרשמות, המתנה, קבוצות, דחיות ותוצאות. כספים, זיכויים, מנויים, תפקידים והגדרות — אצל המנהל הראשי.</p>}
      {rows === null ? <p className="muted center">טוען…</p> : (
        <div className="list">
          {rows.map((a) => (
            <div className="li" key={a.id} style={{ minHeight: 52, borderInlineStart: a.destructive ? "3px solid var(--flare)" : a.money ? "3px solid var(--gold)" : undefined, paddingInlineStart: a.money || a.destructive ? 10 : undefined }}>
              <span className="grow" style={{ minWidth: 0 }}>
                <b style={{ fontWeight: 600 }}>{a.actor_name || "המערכת"} · {ACTION[a.action] || "פעולה במערכת"}</b>
                <small>{[logSubject(a), ago(a.created_at)].filter(Boolean).join(" · ")}</small>
              </span>
              {a.money && <span className="chip gold" style={{ flex: "none" }}>כספים</span>}
            </div>
          ))}
          {!rows.length && <p className="muted center">אין פעולות להצגה</p>}
          {more && rows.length > 0 && <button className="btn ghost block" onClick={() => load(rows[rows.length - 1].created_at)}>עוד</button>}
        </div>
      )}
    </Reveal>
  );
}
function logSubject(a) {
  const d = a.detail || {};
  const parts = [];
  if (a.player_name && a.player_name !== a.actor_name) parts.push(a.player_name);
  if (a.match_title) parts.push(a.match_title);
  if (d.amount) parts.push(shekel(d.amount));
  if (d.delta) parts.push(`${d.delta > 0 ? "+" : ""}${d.delta}`);
  if (d.from && d.to) parts.push(`${STATUS_HE[d.from] || d.from} → ${STATUS_HE[d.to] || d.to}`);
  return parts.join(" · ");
}
