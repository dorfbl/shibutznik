import React, { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { Archive, Copy, Crown, Link2, Search, Share2, Star, MessageSquarePlus, Phone, Undo2, UserPlus } from "lucide-react";
import { api, del, patch, post } from "../../lib/api.js";
import { useApp } from "../../lib/store.jsx";
import { Avatar, Btn, Field, Flip, Reveal, Seg, Sheet, Stepper, Toggle } from "../../ui/kit.jsx";
import { ROLE_LABEL, STATUS_LABEL, strength, weightsOf } from "../../lib/rules.js";
import { ago, displayDate, whatsApp, localPhone } from "../../lib/format.js";

const FILTERS = [["all", "כולם"], ["pending", "ממתינים"], ["members", "מנויים"], ["one", "חד־פעמיים"], ["off", "לא פעילים"]];
const PAGE = 20;

export function PlayersPanel() {
  const { admin } = useApp();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState(admin.pendingJoinRequests?.length ? "pending" : "all");
  const [limit, setLimit] = useState(PAGE);
  const [openId, setOpenId] = useState(null);
  const w = weightsOf(admin.settings);
  const list = useMemo(() => {
    const needle = q.trim();
    return (admin.players || []).filter((p) => {
      if (needle && !p.full_name.includes(needle) && !String(p.phone).includes(needle.replace(/^0/, ""))) return false;
      if (filter === "pending") return p.status === "pending";
      if (filter === "members") return p.status === "active" && p.is_monthly_member;
      if (filter === "one") return p.status === "active" && !p.is_monthly_member;
      if (filter === "off") return ["inactive", "blocked"].includes(p.status);
      // Archived and blocked players are under "לא פעילים" (a search still finds them).
      return needle || !["inactive", "blocked"].includes(p.status);
    });
  }, [admin.players, q, filter]);
  const player = (admin.players || []).find((p) => p.id === openId);
  const count = (id) => (admin.players || []).filter((p) => id === "all" ? !["inactive", "blocked"].includes(p.status) : id === "pending" ? p.status === "pending"
    : id === "members" ? p.status === "active" && p.is_monthly_member : id === "one" ? p.status === "active" && !p.is_monthly_member
      : ["inactive", "blocked"].includes(p.status)).length;
  return (
    <div className="stack lg">
      <InviteCard />
      <Field label={`חיפוש בין ${admin.players.length} שחקנים`} value={q} onChange={setQ} suffix={<Search size={18} className="muted" />} />
      <div className="hscroll">
        {FILTERS.map(([id, label]) => <button key={id} className={`chip ${filter === id ? "on" : ""} ${id === "pending" && count(id) ? "flare" : ""}`} style={{ height: 38, padding: "0 16px" }} onClick={() => { setFilter(id); setLimit(PAGE); }}>{label} · {count(id)}</button>)}
      </div>
      <Reveal className="slab tight">
        <div className="list">
          {list.slice(0, limit).map((p) => p.status === "pending" ? <PendingRow key={p.id} p={p} onOpen={() => setOpenId(p.id)} /> : (
            <button key={p.id} className="li tap" style={{ width: "100%", textAlign: "start" }} onClick={() => setOpenId(p.id)}>
              <Avatar src={p.avatar_url} name={p.full_name} />
              <span className="grow">
                <b>{p.full_name} {p.is_monthly_member && <Crown size={13} style={{ color: "var(--volt)", verticalAlign: -1 }} />}</b>
                <small>{p.status !== "active" ? STATUS_LABEL[p.status] : ROLE_LABEL[p.role]}{p.credits > 0 ? ` · ${p.credits} זיכויים` : ""}</small>
              </span>
              <span className="kpi" style={{ padding: "4px 10px", textAlign: "center" }}><b style={{ fontSize: 26 }}>{strength(p, w).toFixed(1)}</b></span>
            </button>
          ))}
          {!list.length && <p className="muted center">אין תוצאות</p>}
        </div>
        {list.length > limit && <button className="btn ghost block" onClick={() => setLimit(limit + PAGE)}>עוד {Math.min(PAGE, list.length - limit)}</button>}
      </Reveal>
      <PlayerSheet player={player} onClose={() => setOpenId(null)} />
    </div>
  );
}

// The club's invite link, where players are managed (N-A02): copy, share,
// WhatsApp. Staff only (assistants included — they approve join requests).
export function InviteCard() {
  const { admin, toast } = useApp();
  const code = admin.organization?.join_code;
  if (!code) return null;
  const link = `${location.origin}/next/?code=${code}`;
  const text = `הצטרפות ל${admin.organization.name}: ${link}`;
  return (
    <Reveal className="slab tight row" id="invite-card" style={{ flexWrap: "wrap", rowGap: 8 }}>
      <span className="round-btn" style={{ background: "var(--volt-dim)", color: "var(--volt)", border: 0, width: 40, height: 40 }}><Link2 size={18} /></span>
      <span className="grow" style={{ minWidth: 0 }}><b>הזמנת שחקנים</b><small className="muted" dir="ltr" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{link}</small></span>
      <div className="row" style={{ gap: 6 }}>
        <Btn className="sm" onClick={() => { navigator.clipboard?.writeText(link).catch(() => {}); toast("הקישור הועתק"); }}><Copy size={14} /> העתקה</Btn>
        {navigator.share
          ? <Btn className="sm" onClick={() => navigator.share({ title: `הצטרפות ל${admin.organization.name}`, url: link }).catch(() => {})}><Share2 size={14} /> שיתוף</Btn>
          : <a className="btn sm" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><Share2 size={14} /> וואטסאפ</a>}
      </div>
    </Reveal>
  );
}

// A join request in the list: approve or reject right here.
function PendingRow({ p, onOpen }) {
  const { run } = useApp();
  return (
    <div>
      <button className="li tap" style={{ width: "100%", textAlign: "start" }} onClick={onOpen}>
        <Avatar src={p.avatar_url} name={p.full_name} />
        <span className="grow" style={{ minWidth: 0 }}><b>{p.full_name}</b><small>ממתין לאישור · <span dir="ltr">{localPhone(p.phone)}</span>{p.admin_note ? ` · ${p.admin_note}` : ""}</small></span>
      </button>
      <div className="row" style={{ gap: 6, padding: "0 4px 10px" }}>
        <Btn className="primary sm grow" aria-label={`אישור ${p.full_name}`} onClick={() => run(() => patch(`/api/admin/players/${p.id}`, { status: "active" }), { reload: false, ok: `${p.full_name} אושר/ה 🎉` })}>אישור</Btn>
        <Btn className="ghost sm grow" aria-label={`דחיית ${p.full_name}`} onClick={() => run(() => patch(`/api/admin/players/${p.id}`, { status: "blocked" }), { reload: false, ok: "הבקשה נדחתה" })}>דחייה</Btn>
      </div>
    </div>
  );
}

function PlayerSheet({ player, onClose }) {
  const { admin, data, run, confirm, toast } = useApp();
  const [r, setR] = useState(null);
  const [notes, setNotes] = useState([]);
  const [answers, setAnswers] = useState([]);
  const [note, setNote] = useState("");
  const [history, setHistory] = useState([]);
  const money = data.user.role === "admin";
  const loadHistory = () => player && api(`/api/admin/players/${player.id}/credit-history`).then(setHistory).catch(() => setHistory([]));
  useEffect(() => {
    if (!player) return;
    loadHistory();
    setR({ attack: player.attack, defense: player.defense, fitness: player.fitness });
    api(`/api/admin/players/${player.id}/notes`).then(setNotes).catch(() => setNotes([]));
    if (data.user.role === "admin") api(`/api/admin/players/${player.id}/registration-answers`).then(setAnswers).catch(() => setAnswers([]));
    else setAnswers([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player?.id]);
  if (!player || !r) return <Sheet open={false} onClose={onClose} />;
  // Removing a player from the club (decision of 2026-12-08): someone with any
  // history is archived — results, statistics, payments and credits stay as
  // they are — and only a player with no record at all is deleted. Nothing
  // open is cancelled or settled automatically: the admin sees it first.
  const leave = async (status) => {
    let f;
    try { f = await api(`/api/admin/players/${player.id}/removal`); } catch (e) { toast(e.message || "לא הצלחנו לבדוק את ההיסטוריה של השחקן", "error"); return; }
    if (!f.hasHistory && status === "inactive") {
      if (!await confirm({ title: `למחוק את ${player.full_name}?`, text: "אין לו היסטוריה במועדון — לא שיחק, לא נרשם ולא שילם — ולכן הוא יימחק לגמרי. אי אפשר לבטל.", danger: true, confirmLabel: "החליקו למחיקה" })) return;
      if (await run(() => del(`/api/admin/players/${player.id}`), { reload: false, ok: "השחקן נמחק" })) onClose();
      return;
    }
    if (!await confirm({ title: status === "blocked" ? `לחסום את ${player.full_name}?` : `להעביר את ${player.full_name} לארכיון?`, text: leaveText(f), danger: true, confirmLabel: status === "blocked" ? "החליקו לחסימה" : "החליקו להעברה לארכיון" })) return;
    await run(() => patch(`/api/admin/players/${player.id}`, { status, confirmArchive: true }), { reload: false, ok: status === "blocked" ? "השחקן נחסם" : "השחקן הועבר לארכיון" });
  };
  const w = weightsOf(admin.settings);
  const save = (body, ok) => run(() => patch(`/api/admin/players/${player.id}`, body), { reload: false, ok });
  const dirty = r.attack !== player.attack || r.defense !== player.defense || r.fitness !== player.fitness;
  const bundle = admin.activeMatch;
  const reg = bundle?.registrations.find((x) => x.player_id === player.id);
  return (
    <Sheet open={Boolean(player)} onClose={onClose} full kicker={STATUS_LABEL[player.status]} title={player.full_name}>
      <div className="stack lg">
        <div className="row" style={{ gap: 16 }}>
          <Avatar src={player.avatar_url} name={player.full_name} size="xl" team="var(--volt)" />
          <div className="grow stack" style={{ gap: 6 }}>
            <a className="chip" href={`tel:${player.phone}`} style={{ justifySelf: "start" }}><Phone size={13} /> <span dir="ltr">{localPhone(player.phone)}</span></a>
            <a className="chip volt" href={whatsApp(player.phone, `היי ${player.full_name.split(" ")[0]}`)} target="_blank" rel="noreferrer" style={{ justifySelf: "start" }}>וואטסאפ</a>
            <small className="muted">הצטרף {displayDate(player.joined_at)}{player.admin_note ? ` · ${player.admin_note}` : ""}</small>
          </div>
          <div className="kpi good" style={{ textAlign: "center" }}><b><Flip value={strength({ ...player, ...r }, w).toFixed(1)} plain /></b><small>דירוג</small></div>
        </div>

        {player.status === "pending" && (
          <div className="row">
            <Btn className="primary grow" onClick={() => save({ status: "active" }, "השחקן אושר 🎉")}>אישור הצטרפות</Btn>
            <Btn className="ghost" onClick={() => save({ status: "blocked" }, "נדחה")}>דחייה</Btn>
          </div>
        )}

        <div className="slab flat tight stack">
          <div className="kicker">דירוג (1–20)</div>
          {[["attack", "התקפה"], ["defense", "הגנה"], ["fitness", "כושר"]].map(([k, label]) => (
            <div className="row between" key={k}>
              <b>{label}</b>
              <div className="grow" style={{ margin: "0 12px", height: 6, borderRadius: 3, background: "var(--slab-2)", overflow: "hidden" }}>
                <motion.div animate={{ width: `${(r[k] / 20) * 100}%` }} style={{ height: "100%", background: "var(--volt)" }} />
              </div>
              <Stepper value={r[k]} min={1} max={20} onChange={(v) => setR({ ...r, [k]: v })} label={label} />
            </div>
          ))}
          {dirty && <Btn className="primary block" onClick={() => save(r, "הדירוג נשמר")}>שמירת דירוג</Btn>}
        </div>

        <div className="slab flat tight">
          {money && <Toggle on={player.is_monthly_member} onChange={(v) => save({ is_monthly_member: v }, v ? "סומן כמנוי" : "הוסר ממנויים")} label="מנוי חודשי" sub="נרשם בלי לשלם על כל מחזור" />}
          {!money && <div className="muted small" style={{ padding: "8px 4px" }}>{player.is_monthly_member ? "מנוי חודשי" : "לא מנוי"} · שינוי שמור למנהל הראשי</div>}
          {money
            ? <Toggle on={player.is_senior_pitch} onChange={(v) => save({ is_senior_pitch: v })} label="שחקן מגרש בכיר" sub="משובץ קודם למגרש הבכיר" />
            : <div className="muted small" id="senior-readonly" style={{ padding: "8px 4px" }}>{player.is_senior_pitch ? "שחקן מגרש בכיר" : "לא מסווג כשחקן מגרש בכיר"} · הסיווג נקבע ע״י המנהל הראשי (שיבוץ למחזור — בבונה הקבוצות)</div>}
        </div>

        {money ? (
          <div className="stack">
            <div className="kicker">תפקיד</div>
            <Seg value={player.role} onChange={(v) => save({ role: v }, "התפקיד עודכן")} layoutId="role" options={[["player", "שחקן"], ["stats_admin", "עוזר"], ["admin", "מנהל"]]} />
            <div className="kicker">סטטוס</div>
            <Seg value={player.status} onChange={(v) => (player.status === "active" && ["inactive", "blocked"].includes(v) ? leave(v) : save({ status: v }, v === "active" ? "הסטטוס עודכן" : undefined))} layoutId="pstatus" options={[["active", "פעיל"], ["pending", "ממתין"], ["inactive", "בארכיון"], ["blocked", "חסום"]]} />
          </div>
        ) : <div className="muted small">{ROLE_LABEL[player.role]} · {STATUS_LABEL[player.status]} — תפקיד וסטטוס משנה המנהל הראשי</div>}

        <div className="row between">
          <div><b>זיכויים</b><div className="muted small">משחק חינם אחד לכל זיכוי</div></div>
          {/* Sent with the balance this screen showed: if a credit was spent or
              granted meanwhile the server refuses (409) instead of overwriting
              it, and a retried request can never grant twice. */}
          {money
            ? <Stepper value={player.credits} min={0} max={50} label="זיכויים" onChange={(v) => save({ credits: v, expectCredits: player.credits, creditReason: "עדכון ידני" }, v > player.credits ? "נוסף זיכוי" : "הורד זיכוי").then((ok) => { if (ok) loadHistory(); })} />
            : <b className="num">{player.credits}</b>}
        </div>
        {history.length > 0 && (
          <details className="slab flat tight" id="credit-history">
            <summary className="small"><b>למה יש לו {player.credits} זיכויים?</b></summary>
            <div className="list" style={{ marginTop: 6 }}>
              {history.map((h) => (
                <div key={h.id} className="li" style={{ minHeight: 0 }}>
                  <span className="grow"><b style={{ fontWeight: 600 }}>{creditLine(h)}</b><small>{h.actor_name || "מערכת"} · {ago(h.created_at)}{h.match_title ? ` · ${h.match_title}` : h.after_value?.matchTitle ? ` · ${h.after_value.matchTitle}` : ""}</small></span>
                </div>
              ))}
            </div>
          </details>
        )}

        {bundle && player.status === "active" && (
          <div className="slab flat tight row">
            <span className="grow"><b>במחזור הנוכחי</b><div className="muted small">{reg ? { attending: "מאושר", payment_pending: "ממתין לתשלום", standby: "המתנה", cancelled: "ביטל", not_attending: "לא מגיע" }[reg.status] : "לא רשום"}</div></span>
            {(!reg || ["cancelled", "not_attending"].includes(reg.status)) && (
              <Btn className="sm" onClick={() => run(() => post(`/api/admin/matches/${bundle.match.id}/registrations`, { playerId: player.id, status: "attending" }), { reload: false, ok: "נרשם למחזור" })}><UserPlus size={15} /> רישום</Btn>
            )}
          </div>
        )}

        {answers.length > 0 && (
          <div className="slab flat tight stack">
            <div className="kicker">תשובות מההרשמה</div>
            {answers.map((a) => <div key={a.question_id}><small className="muted">{a.label}</small><div style={{ fontWeight: 600 }}>{a.value_list?.join(", ") || a.value}</div></div>)}
          </div>
        )}

        <div className="stack">
          <div className="kicker">הערות</div>
          <div className="row">
            <div className="grow"><Field label="הערה חדשה" value={note} onChange={setNote} /></div>
            <Btn className="primary icon" disabled={!note.trim()} aria-label="הוספת הערה" onClick={async () => {
              const n = await run(() => post(`/api/admin/players/${player.id}/notes`, { body: note }), { reload: false, reloadAdmin: false });
              if (n) { setNotes([n, ...notes]); setNote(""); }
            }}><MessageSquarePlus size={18} /></Btn>
          </div>
          {notes.map((n) => <div key={n.id} className="li" style={{ minHeight: 0 }}><span className="grow"><b style={{ fontWeight: 500 }}>{n.body}</b><small>{n.author_name} · {ago(n.created_at)}</small></span></div>)}
        </div>

        {money && player.id !== data.user.id && ["inactive", "blocked"].includes(player.status) && (
          <Btn className="primary block" id="restore-player" onClick={() => save({ status: "active" }, `${player.full_name} חזר/ה למועדון`)}><Undo2 size={16} /> החזרה למועדון</Btn>
        )}
        {money && player.id !== data.user.id && player.status !== "inactive" && (
          <Btn className="danger block" id="remove-player" onClick={() => leave("inactive")}><Archive size={16} /> הסרה מהמועדון</Btn>
        )}
      </div>
    </Sheet>
  );
}

// The archive confirmation, in words: what is kept, what is still open and
// stays open, and what changes for the player.
export function leaveText(f) {
  const h = f.history || {};
  const kept = [h.games && `${h.games} משחקים`, h.goals && `${h.goals} שערים`, h.assists && `${h.assists} בישולים`, h.registrations && `${h.registrations} הרשמות`, h.subscriptions && `${h.subscriptions} חודשי מנוי`].filter(Boolean);
  const o = f.open || {};
  const reg = { attending: "מאושר", payment_pending: "ממתין לתשלום", standby: "בהמתנה" };
  const lines = [
    ...(o.registrations || []).map((r) => `• רשום ל${r.title} (${displayDate(r.match_date)}) · ${reg[r.status] || r.status}. ההרשמה נשארת — אם הוא לא יגיע, בטלו אותה במסך המחזור.`),
    ...(o.financialItems || []).map((i) => `• החזר כספי פתוח: ₪${i.amount}${i.match_title ? ` · ${i.match_title}` : ""}. נשאר במרכז הפעולות עד שתטפלו בו.`),
    ...(o.subscriptions || []).map((x) => `• מנוי ${x.month}/${x.year} · ${x.paid ? "שולם" : "לא שולם"}. נשאר כמו שהוא.`),
    o.credits > 0 && `• ${o.credits === 1 ? "זיכוי אחד נשמר" : `${o.credits} זיכויים נשמרים`} ביתרה שלו.`,
    o.monthlyMember && "• מסומן כמנוי חודשי — הסימון נשאר; אפשר להסיר אותו בנפרד."
  ].filter(Boolean);
  return [
    `ההיסטוריה שלו נשמרת${kept.length ? ` (${kept.join(", ")})` : ""}: תוצאות, טבלאות וסטטיסטיקות לא ישתנו.`,
    lines.length ? `פתוח כרגע — לא מתבטל אוטומטית:\n${lines.join("\n")}` : "אין לו הרשמות, תשלומים או מנויים פתוחים.",
    "הוא לא יופיע ברשימות הבחירה, לא יוכל להירשם או להתחבר ולא יקבל התראות. אפשר להחזיר אותו בכל עת מ״לא פעילים״."
  ].join("\n\n");
}

const CREDIT_REASON = {
  round_deleted: "המחזור נמחק", payment_reversed: "תשלום בוטל", subscription_payment_reversed: "תשלום מנוי בוטל",
  subscription_payment: "קוזז מתשלום מנוי", deleted_round_payment: "תשלום ממחזור שנמחק"
};
// One line per credit event, in words.
function creditLine(h) {
  const v = h.after_value || {};
  const why = CREDIT_REASON[v.reason] ? ` · ${CREDIT_REASON[v.reason]}` : "";
  switch (h.action) {
    case "credit_used": return `נוצל${v.credits > 1 ? ` ${v.credits} זיכויים` : " זיכוי"}${v.subscriptionId ? " על מנוי" : " על מחזור"}`;
    case "credit_granted": return `ניתן זיכוי${v.registrationId ? " · ביטול שאושר" : ""}${why}`;
    case "credit_restored": return `הוחזר${v.restored > 1 ? ` ${v.restored} זיכויים` : " זיכוי"}${why}`;
    case "credit_adjusted": return `${v.delta > 0 ? "+" : ""}${v.delta} ידנית (${v.before}→${v.after})${v.reason ? ` · ${v.reason}` : ""}`;
    case "rain_credit_granted": return `+${v.delta} זיכוי גשם`;
    case "rain_credit_revoked": return `${v.delta} זיכוי גשם (יום חלופי)`;
    default: return h.action;
  }
}
