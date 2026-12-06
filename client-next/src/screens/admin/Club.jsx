import React, { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { CloudRain, Copy, Crown, Plus, Send, Share2, Trash2, Clock, Pause, Play, ArrowUp, ArrowDown, Check, Link2, History } from "lucide-react";
import { api, del, patch, post } from "../../lib/api.js";
import { useApp } from "../../lib/store.jsx";
import { Avatar, Btn, Field, Flip, Reveal, Seg, Sheet, Stepper, Toggle, burst } from "../../ui/kit.jsx";
import { HE_DAYS_SHORT, ago, monthLabel, shekel, whatsApp } from "../../lib/format.js";
import { PaymentLinkButton } from "./Admin.jsx";

export function ClubPanel() {
  const [tab, setTab] = useState(() => localStorage.getItem("sq:club-tab") || "sub");
  useEffect(() => { localStorage.setItem("sq:club-tab", tab); }, [tab]);
  return (
    <div className="stack lg">
      <Seg value={tab} onChange={setTab} layoutId="club-tab" options={[["sub", "מנוי"], ["push", "התראות"], ["settings", "הגדרות"], ["log", "לוג"]]} />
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
                <Stepper value={price} min={0} max={500} onChange={setPrice} />
                {price !== sub.price_per_match && <Btn className="primary sm icon" aria-label="שמירה" onClick={() => run(() => patch(`/api/admin/subscriptions/${sub.id}`, { pricePerMatch: price }), { reload: false, ok: "המחיר עודכן" })}><Check size={16} /></Btn>}
              </div>
            </div>
            {sub.status === "draft" ? (
              <div className="stack">
                <Btn className="primary block big-cta" onClick={async () => {
                  if (!(await confirm({ title: `לפרסם את ${monthLabel(sub.year, sub.month)}?`, text: "השחקנים יוכלו להירשם. מנויים שלא שילמו על החודש הקודם יאבדו את המנוי.", confirmLabel: "החליקו לפרסום" }))) return;
                  const r = await run(() => post(`/api/admin/subscriptions/${sub.id}/publish`), { reload: false, ok: "פורסם!" });
                  if (r) burst();
                }}>פרסום החודש</Btn>
                <Btn className="ghost block" onClick={async () => { if (await confirm({ title: "למחוק את הטיוטה?", danger: true, swipe: false, confirmLabel: "מחיקה" })) run(() => del(`/api/admin/subscriptions/${sub.id}`), { reload: false }); }}><Trash2 size={15} /> מחיקת טיוטה</Btn>
              </div>
            ) : (
              <Btn className="ghost block" onClick={() => run(() => post(`/api/admin/subscriptions/${sub.id}/unpublish`), { reload: false, ok: "הוחזר לטיוטה" })}>החזרה לטיוטה</Btn>
            )}
          </Reveal>
        )}
      </div>
      {sub && (
        <Reveal i={1} className="slab">
          <div className="slab-head">
            <div><div className="kicker">נרשמים למנוי</div><div className="title sm">{sub.signups.filter((s) => s.paid).length} שילמו מתוך {sub.signups.length}</div></div>
          </div>
          <div className="list">
            {sub.signups.map((s) => (
              <div key={s.id} className="li" style={{ flexWrap: "wrap" }}>
                <Avatar src={s.player_avatar_url} name={s.player_name} />
                <span className="grow">
                  <b>{s.player_name}</b>
                  <small>
                    {s.paid ? `שולם ${shekel(Math.max(0, ((s.paid_days ?? sub.match_dates.length) - (s.credits_used || 0)) * sub.price_per_match))}` : `לתשלום ${shekel(s.amount_due)}${s.payment_link_sent_at ? " · קישור נשלח" : ""}`}
                    {s.rain_credits > 0 ? ` · 🌧 ${s.rain_credits} זיכוי גשם` : ""}
                  </small>
                </span>
                <Toggle on={s.paid} onChange={(v) => run(() => patch(`/api/admin/subscriptions/${sub.id}/signups/${s.id}`, { paid: v }), { reload: false, ok: v ? "סומן כשולם · המנוי פעיל" : "בוטל סימון התשלום" })} label="" />
                {!s.paid && <PaymentLinkButton name={s.player_name} path={`/api/admin/subscriptions/${sub.id}/signups/${s.id}/payment-link`} />}
                {!s.paid && <a className="btn ghost xs" href={whatsApp(s.player_phone, `היי ${s.player_name.split(" ")[0]}, המנוי ל${monthLabel(sub.year, sub.month)} מוכן. לתשלום: ${shekel(s.amount_due)} 🙏`)} target="_blank" rel="noreferrer">וואטסאפ</a>}
              </div>
            ))}
            {!sub.signups.length && <p className="muted center">עוד אין נרשמים</p>}
          </div>
        </Reveal>
      )}
    </div>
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
        return <motion.button key={iso} whileTap={{ scale: 0.85 }} className={on ? "on" : ""} onClick={() => onToggle(iso)}>{i + 1}</motion.button>;
      })}
    </div>
  );
}

/* ═══ Notifications ═══ */
const TEMPLATES = [
  ["reg_members", "הרשמה למנויים", "נפתחה הרשמה למנויים", "מנויים יקרים, כנסו לאפליקציה ואשרו הגעה למחזור הבא.", "members"],
  ["reg_all", "הרשמה לחד־פעמיים", "נפתחה הרשמה לכניסה חד פעמית", "נפתחה ההרשמה למחזור הקרוב לכניסה חד פעמית.", "one_timers"],
  ["squad", "הרכבים פורסמו", "ההרכבים פורסמו", "ההרכבים למחזור הקרוב פורסמו. כנסו לראות באיזה מגרש וקבוצה אתם.", "match"],
  ["roster", "רשימת נרשמים", "רשימת הנרשמים פורסמה", "רשימת הנרשמים למחזור הקרוב פורסמה. כנסו לראות מי מגיע.", "match"],
  ["pay", "תזכורת תשלום", "תזכורת תשלום", "תזכורת ידידותית להשלים את התשלום למחזור הקרוב 🙏", "one_timers"],
  ["free", "הודעה חופשית", "", "", "all"]
];
const AUDIENCES = [["all", "כולם"], ["members", "מנויים"], ["one_timers", "חד־פעמיים"], ["match", "רשומים למחזור"], ["custom", "בחירה"]];

function Notifications() {
  const { admin, data, run } = useApp();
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
          <div className="row between"><span>חזרה כל (שעות, 0 = פעם אחת)</span><Stepper value={repeat} min={0} max={720} onChange={setRepeat} /></div>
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
                  <Btn className="ghost xs icon" aria-label="מחיקה" onClick={() => run(() => del(`/api/admin/notifications/schedule/${s.id}`), { reload: false })}><Trash2 size={13} /></Btn>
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
  const { admin, run } = useApp();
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
            <Btn className="ghost xs icon" aria-label="מחיקה" onClick={() => run(() => del(`/api/admin/registration-questions/${q.id}`), { reload: false })}><Trash2 size={13} /></Btn>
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
            <div className="row between"><b>מ־</b><Stepper value={q.scaleMin} min={0} max={q.scaleMax - 1} onChange={(v) => setQ({ ...q, scaleMin: v })} /><b>עד</b><Stepper value={q.scaleMax} min={q.scaleMin + 1} max={10} onChange={(v) => setQ({ ...q, scaleMax: v })} /></div>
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
const ACTION = {
  login: "התחבר", player_signup: "נרשם לאפליקציה", player_attending: "אישר הגעה", player_not_attending: "לא מגיע", player_left_team: "יצא מקבוצה",
  admin_create_match: "פתח מחזור", admin_update_match: "עדכן מחזור", admin_delete_match: "מחק מחזור", admin_update_registration: "עדכן הרשמה",
  admin_add_registration: "הוסיף לרשימה", admin_move_to_standby: "העביר להמתנה", admin_replace_registration: "החליף שחקן", admin_swap_players: "החליף בין שחקנים",
  admin_assign_player: "שיבץ שחקן", admin_update_player: "עדכן שחקן", admin_delete_player: "מחק שחקן", credit_granted: "נתן זיכוי", credit_used: "ניצל זיכוי",
  rain_credit_granted: "זיכוי גשם", rain_credit_revoked: "ביטל זיכוי גשם", stats_add_game: "הוסיף משחק", player_add_game: "פתח משחק לייב", set_penalty_winner: "קבע פנדלים",
  admin_send_notification: "שלח התראה", admin_publish_subscription: "פרסם מנוי", admin_mark_signup_paid: "סימן מנוי כשולם", admin_send_payment_link: "שלח קישור תשלום"
};
function Log() {
  const { admin } = useApp();
  return (
    <Reveal className="slab">
      <div className="kicker">פעילות אחרונה</div>
      <div className="list">
        {(admin.audit || []).map((a) => (
          <div className="li" key={a.id} style={{ minHeight: 52 }}>
            <span className="grow"><b style={{ fontWeight: 600 }}>{a.actor_name || "מערכת"} · {ACTION[a.action] || a.action}</b><small>{ago(a.created_at)}</small></span>
          </div>
        ))}
      </div>
    </Reveal>
  );
}
