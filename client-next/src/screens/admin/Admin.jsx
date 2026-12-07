import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Check, CheckCircle2, ClipboardList, Crown, Flag, Megaphone, Pencil, Plus, Radio, Send, Shirt as ShirtIcon,
  Trash2, Trophy, UserPlus, Users, Wallet, CircleAlert, CalendarPlus, Shuffle, Eye, EyeOff, Gift, CalendarClock, UserCheck, UserX, Hourglass
} from "lucide-react";
import { api, del, patch, post } from "../../lib/api.js";
import { useApp } from "../../lib/store.jsx";
import { Avatar, Btn, Field, Flip, Reveal, Seg, Sheet, Stepper, SwipeCommit, Toggle, burst } from "../../ui/kit.jsx";
import { STAGES, stageIndex, capacityOf, findAssignment } from "../../lib/rules.js";
import { dayNum, displayDate, hhmm, monthDay, shekel, shortDate, localPhone } from "../../lib/format.js";
import { QueueSheet } from "./Queue.jsx";
import { TeamsSheet } from "./Teams.jsx";
import { ResultsSheet } from "./Results.jsx";
import { PlayersPanel } from "./Players.jsx";
import { ClubPanel } from "./Club.jsx";
import { PaymentsSheet } from "./Payments.jsx";

export function AdminScreen() {
  const { admin } = useApp();
  const [area, setArea] = useState(() => localStorage.getItem("sq:admin-area") || "round");
  useEffect(() => { localStorage.setItem("sq:admin-area", area); }, [area]);
  if (!admin) return <div className="slab center muted">טוען את חדר הבקרה…</div>;
  const players = admin.pendingJoinRequests?.length || 0;
  return (
    <div className="screen">
      <Seg value={area} onChange={setArea} layoutId="admin-area" options={[
        ["round", "המחזור"],
        ["players", `שחקנים${players ? ` · ${players}` : ""}`],
        ["club", "מועדון"]
      ]} />
      {area === "round" && <RoundControl />}
      {area === "players" && <PlayersPanel />}
      {area === "club" && <ClubPanel />}
    </div>
  );
}

/* Ask whether to push a ready-made message (full admins only). */
export function useOfferPush() {
  const { data, confirm, run } = useApp();
  return async (title, body, audienceType, audienceLabel, audienceParams = {}) => {
    if (data.user.role !== "admin") return;
    const ok = await confirm({ kicker: "התראה לשחקנים", title: "לשלוח פוש?", text: `${title}\n${body}\n\nאל: ${audienceLabel}`, swipe: false, confirmLabel: "שליחה", cancelLabel: "לא עכשיו" });
    if (ok) run(() => post("/api/admin/notifications/send", { audienceType, audienceParams, audienceLabel, title, body }), { ok: "ההתראה נשלחה", reload: false, reloadAdmin: false });
  };
}

function RoundControl() {
  const { admin, loadAdmin } = useApp();
  const [sheet, setSheet] = useState(null);
  const bundle = admin.activeMatch;
  return (
    <div className="screen cols">
      <div className="stack lg">
        <FixtureStrip onNew={() => setSheet("new")} />
        {bundle && <ShortTeams bundle={bundle} />}
        {bundle && <Reconfirmations bundle={bundle} />}
        {bundle ? <Stages bundle={bundle} open={setSheet} /> : (
          <Reveal className="slab center stack" style={{ justifyItems: "center" }}>
            <div className="title md">אין עדיין מחזורים</div>
            <button className="btn primary" onClick={() => setSheet("new")}><CalendarPlus size={18} /> פתיחת מחזור ראשון</button>
          </Reveal>
        )}
      </div>
      <div className="stack lg">
        <Alerts />
        {bundle && <Tools bundle={bundle} open={setSheet} />}
      </div>
      <FixtureSheet open={sheet === "new" || sheet === "edit"} editing={sheet === "edit" ? bundle?.match : null} onClose={() => setSheet(null)}
        registered={bundle ? bundle.registrations.filter((r) => ["attending", "payment_pending", "standby"].includes(r.status)).length : 0}
        onPostpone={() => setSheet("postpone")} />
      <PostponeSheet open={sheet === "postpone"} bundle={bundle} onClose={() => setSheet(null)} />
      <QueueSheet open={sheet === "queue"} onClose={() => setSheet(null)} />
      <TeamsSheet open={sheet === "teams"} onClose={() => setSheet(null)} />
      <PaymentsSheet open={sheet === "payments"} onClose={() => setSheet(null)} />
      <ResultsSheet open={sheet === "results"} onClose={() => setSheet(null)} />
    </div>
  );
}

function FixtureStrip({ onNew }) {
  const { admin, loadAdmin } = useApp();
  const current = admin.activeMatch?.match?.id;
  return (
    <div className="hscroll">
      <button className="kpi" onClick={onNew} style={{ minWidth: 86, display: "grid", placeItems: "center", borderStyle: "dashed", color: "var(--volt)" }}>
        <Plus size={26} /><small style={{ color: "var(--volt)" }}>מחזור חדש</small>
      </button>
      {admin.fixtures.map((f) => (
        <motion.button key={f.id} whileTap={{ scale: 0.95 }} className="kpi" onClick={() => loadAdmin({ matchId: f.id })}
          style={{ minWidth: 96, textAlign: "start", ...(f.id === current ? { background: "var(--volt)", color: "var(--volt-ink)", borderColor: "transparent" } : {}) }}>
          <b>{shortDate(f.match_date)}</b>
          <small style={f.id === current ? { color: "var(--volt-ink)" } : undefined}>{STAGES[stageIndex(f.status)].short} · {f.registration_count}</small>
        </motion.button>
      ))}
    </div>
  );
}

/* ─── The stage track ─── */
function Stages({ bundle, open }) {
  const { run, celebrate } = useApp();
  const offerPush = useOfferPush();
  const m = bundle.match;
  const idx = stageIndex(m.status);
  const regs = bundle.registrations;
  const count = (s) => regs.filter((r) => s.includes(r.status)).length;
  const seats = count(["attending", "payment_pending"]);
  // expect: refuse if another admin already moved the round to another stage.
  const setStatus = (status, ok) => run(() => patch(`/api/admin/matches/${m.id}`, { status, expect: { status: m.status } }), { ok });

  const body = {
    draft: (
      <div className="stack">
        {/* Say plainly when nobody can register yet (N-A01). */}
        {!m.members_can_register && !m.one_timers_can_register && (
          <div className="chip flare" role="status" style={{ height: "auto", whiteSpace: "normal", padding: "8px 12px" }}>
            ההרשמה סגורה — שחקנים עוד לא יכולים להירשם. פתחו אותה כאן כשמוכנים
          </div>
        )}
        <RegistrationSwitches match={m} />
        <div className="kpis">
          <div className="kpi good"><b><Flip value={count(["attending"])} plain /></b><small>מאושרים</small></div>
          <div className="kpi"><b style={{ color: "var(--gold)" }}><Flip value={count(["payment_pending"])} plain /></b><small>לתשלום</small></div>
          <div className="kpi"><b style={{ color: "var(--ice)" }}><Flip value={count(["standby"])} plain /></b><small>המתנה</small></div>
        </div>
        <button className="btn block" onClick={() => open("queue")}><ClipboardList size={18} /> ניהול רשימת הנרשמים</button>
        <SwipeCommit label="החליקו לבניית קבוצות אוטומטית" icon={<Shuffle size={24} />} disabled={!seats}
          onCommit={async () => { const r = await run(() => post(`/api/admin/matches/${m.id}/autobalance`), { ok: "הקבוצות נבנו ⚡" }); if (r) open("teams"); }} />
        <small className="muted">המגרשים מתמלאים לפי הסדר. מי שלא נכנס למגרש מלא נשאר על הספסל — ואתם מחליטים.</small>
        {!seats && <small className="muted">הקבוצות נבנות כשיש מגרש מלא של נרשמים ({capacityOf(m)})</small>}
      </div>
    ),
    teams_draft: (
      <div className="stack">
        <p className="muted small" style={{ margin: 0 }}>גררו, החליפו, אזנו — השחקנים עוד לא רואים.</p>
        <div className="row">
          <button className="btn grow" onClick={() => open("teams")}><ShirtIcon size={18} /> בונה הקבוצות</button>
          <button className="btn ghost grow" onClick={() => open("queue")}><ClipboardList size={18} /> נרשמים</button>
        </div>
        <SwipeCommit label="החליקו לפרסום ההרכבים" icon={<Megaphone size={22} />}
          onCommit={async () => {
            const r = await setStatus("teams_published", "ההרכבים בחוץ!");
            if (r) { celebrate("פורסם!", "var(--volt)"); burst(); offerPush("ההרכבים פורסמו", "ההרכבים למחזור הקרוב פורסמו. כנסו לראות באיזה מגרש וקבוצה אתם.", "match", "הרשומים למחזור", { matchId: m.id }); }
          }} />
      </div>
    ),
    teams_published: (
      <div className="stack">
        <div className="chip flare" style={{ justifySelf: "start" }}><span className="pulse-dot" /> הלייב פתוח — השחקנים מתעדים במגרש</div>
        <div className="row">
          <button className="btn grow" onClick={() => open("teams")}><Shuffle size={18} /> חילופים</button>
          <button className="btn grow" onClick={() => open("results")}><Radio size={18} /> תוצאות</button>
        </div>
        <SwipeCommit label="החליקו — המשחק הסתיים" icon={<Flag size={22} />} onCommit={() => setStatus("finished", "המחזור סומן כמסתיים")} />
      </div>
    ),
    finished: (
      <div className="stack">
        <p className="muted small" style={{ margin: 0 }}>בדקו תוצאות, בחרו 5 מצטיינים, ופרסמו.</p>
        <button className="btn block" onClick={() => open("results")}><Trophy size={18} /> תוצאות ומצטיינים</button>
        <SwipeCommit label="החליקו לפרסום התוצאות" icon={<Trophy size={22} />}
          onCommit={async () => { const r = await setStatus("stats_published"); if (r) { celebrate("אלופים!", "#ffc233", "התוצאות פורסמו"); burst("#ffc233"); } }} />
      </div>
    ),
    stats_published: (
      <div className="stack">
        <p className="muted small" style={{ margin: 0 }}>המחזור הושלם. אפשר לפתוח את הבא.</p>
        <button className="btn ghost block" onClick={() => open("results")}><Trophy size={18} /> תיקון תוצאות</button>
      </div>
    )
  }[m.status];

  return (
    <Reveal className="slab">
      {/* Wraps on narrow phones: the round's actions drop below the date instead of pushing the card sideways. */}
      <div className="row" style={{ alignItems: "flex-end", marginBottom: 16, flexWrap: "wrap", rowGap: 8 }}>
        <Flip value={String(dayNum(m.match_date)).padStart(2, "0")} size={64} />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="kicker">{m.title} · {hhmm(m.starts_at)}</div>
          <div className="title sm">{monthDay(m.match_date)}</div>
        </div>
        {!["finished", "stats_published"].includes(m.status) && (
          <button className="btn ghost sm" onClick={() => open("postpone")}><CalendarClock size={16} /> דחייה</button>
        )}
        <button className="btn ghost sm icon" onClick={() => open("edit")} aria-label="עריכת מחזור"><Pencil size={16} /></button>
      </div>
      {m.previous_match_date && (
        <div className="chip gold" style={{ marginBottom: 12, height: "auto", whiteSpace: "normal" }}>
          <CalendarClock size={14} /> נדחה · היה {monthDay(m.previous_match_date)} {hhmm(m.previous_starts_at)}{m.previous_location && m.previous_location !== m.location ? ` · ${m.previous_location}` : ""}
        </div>
      )}
      <div className="stages">
        {STAGES.map((s, i) => (
          <div key={s.id} className={`stage ${i < idx ? "done" : i === idx ? "now" : ""}`}>
            <div className="rail"><span className="node">{i < idx ? <Check size={16} strokeWidth={3} /> : i + 1}</span></div>
            <div className="body">
              <b>{s.label}</b>
              <AnimatePresence initial={false}>
                {i === idx && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: "hidden" }}>
                    <div style={{ paddingTop: 10 }}>{body}</div>
                  </motion.div>
                )}
              </AnimatePresence>
              {i !== idx && i < idx && (
                <button className="btn ghost xs" style={{ marginTop: 4 }} onClick={() => setStatus(s.id, `חזרה לשלב: ${s.label}`)}>חזרה לשלב הזה</button>
              )}
            </div>
          </div>
        ))}
      </div>
    </Reveal>
  );
}

function RegistrationSwitches({ match }) {
  const { run } = useApp();
  const offerPush = useOfferPush();
  async function flip(key, on) {
    const r = await run(() => patch(`/api/admin/matches/${match.id}`, { [key]: on, expect: { [key]: String(Boolean(match[key])) } }), { ok: on ? "ההרשמה נפתחה" : "ההרשמה נסגרה" });
    if (r && on) {
      if (key === "members_can_register") offerPush("נפתחה הרשמה למנויים", "מנויים יקרים, כנסו לאפליקציה ואשרו הגעה למחזור הבא.", "members", "כל המנויים");
      else offerPush("נפתחה הרשמה לכניסה חד פעמית", "נפתחה ההרשמה למחזור הקרוב לכניסה חד פעמית.", "one_timers", "כל מי שאינו מנוי");
    }
  }
  return (
    <div className="slab flat tight">
      <Toggle on={match.members_can_register} onChange={(v) => flip("members_can_register", v)} label="הרשמה למנויים" sub="מנויים נרשמים בלי תשלום" />
      <Toggle on={match.one_timers_can_register} onChange={(v) => flip("one_timers_can_register", v)} label="הרשמה לחד־פעמיים" sub={`${shekel(match.one_time_price)} למחזור`} />
      <Toggle on={match.roster_published} onChange={(v) => run(() => patch(`/api/admin/matches/${match.id}`, { roster_published: v, expect: { roster_published: String(Boolean(match.roster_published)) } }), { ok: v ? "הרשימה גלויה לשחקנים" : "הרשימה הוסתרה" })} label="רשימת נרשמים גלויה" sub="השחקנים רואים מי מגיע" />
    </div>
  );
}

function Tools({ bundle, open }) {
  const items = [
    ["queue", "נרשמים ותור", ClipboardList, `${bundle.registrations.filter((r) => ["attending", "payment_pending", "standby"].includes(r.status)).length} בתור`],
    ["payments", "תשלומים", Wallet, paymentsLine(bundle)],
    ["teams", "מגרשים וקבוצות", Users, `${bundle.pitches.length} מגרשים`],
    ["results", "תוצאות ומצטיינים", Trophy, `${bundle.games.length} משחקים`]
  ];
  return (
    <Reveal i={2} className="slab">
      <div className="kicker">כלים</div>
      <div className="list">
        {items.map(([id, title, Icon, sub]) => (
          <button key={id} className="li tap" style={{ width: "100%", textAlign: "start" }} onClick={() => open(id)}>
            <span className="round-btn" style={{ width: 42, height: 42 }}><Icon size={18} /></span>
            <span className="grow"><b>{title}</b><small>{sub}</small></span>
          </button>
        ))}
      </div>
    </Reveal>
  );
}

// One line for the tools list: who still owes money on this round.
function paymentsLine(bundle) {
  const seated = bundle.registrations.filter((r) => ["attending", "payment_pending", "standby"].includes(r.status));
  const unpaid = seated.filter((r) => !r.is_monthly_member && !r.payment_confirmed && r.status !== "standby").length;
  const paid = seated.filter((r) => !r.is_monthly_member && r.payment_confirmed).length;
  return unpaid ? `${unpaid} לא שילמו · ${paid} שילמו` : `${paid} שילמו · אין חובות`;
}

/* ─── Alerts: everything waiting on the admin, actionable in place ─── */
function Alerts() {
  const { admin, run, loadAdmin, data } = useApp();
  // Money decisions are the full admin's (D1); assistants see them read-only.
  const money = data.user.role === "admin";
  const joins = admin.pendingJoinRequests || [];
  const pays = admin.pendingPayments || [];
  const cancels = admin.pendingCancellations || [];
  const items = admin.financialItems || [];
  if (!joins.length && !pays.length && !cancels.length && !items.length) {
    return (
      <Reveal className="slab row">
        <span className="round-btn" style={{ background: "var(--volt-dim)", color: "var(--volt)", border: 0 }}><CheckCircle2 size={20} /></span>
        <div><b>הכל מטופל</b><div className="muted small">אין בקשות שמחכות לך</div></div>
      </Reveal>
    );
  }
  return (
    <div className="stack">
      {joins.map((j) => (
        <AlertCard key={j.id} tone="ice" icon={<UserPlus size={18} />} kicker="בקשת הצטרפות" title={j.full_name} sub={<><span dir="ltr">{localPhone(j.phone)}</span>{j.admin_note ? ` · ${j.admin_note}` : ""}</>} avatar={j.avatar_url}>
          <Btn className="primary sm grow" onClick={() => run(() => patch(`/api/admin/players/${j.id}`, { status: "active" }), { ok: `${j.full_name} אושר/ה 🎉` })}><Check size={16} /> אישור</Btn>
          <Btn className="ghost sm" onClick={() => run(() => patch(`/api/admin/players/${j.id}`, { status: "blocked" }), { ok: "הבקשה נדחתה" })}>דחייה</Btn>
        </AlertCard>
      ))}
      {pays.map((p) => (
        <AlertCard key={p.id} tone="gold" icon={<Wallet size={18} />} kicker={`תשלום · ${shortDate(p.match_date)}`} title={p.player_name} sub={`${shekel(p.one_time_price)} · ${p.match_title}`} avatar={p.player_avatar_url}>
          {money && <Btn className="primary sm grow" onClick={() => run(() => patch(`/api/admin/registrations/${p.id}`, { payment_confirmed: true }), { ok: "התשלום אושר" })}><Check size={16} /> שולם</Btn>}
          <PaymentLinkButton registrationId={p.id} name={p.player_name} />
        </AlertCard>
      ))}
      {items.map((it) => (
        <AlertCard key={it.id} tone="gold" icon={<Wallet size={18} />} kicker={`מחזור שנמחק · ${shortDate(it.match_date)}`} title={it.player_name}
          sub={`שילם ${shekel(it.amount)} על ${it.match_title || "מחזור"} — המחזור נמחק. שום דבר לא הוחזר אוטומטית.`}>
          {money ? (
            <>
              <Btn className="sm grow" onClick={() => run(() => post(`/api/admin/financial-items/${it.id}/resolve`, { credit: true }), { ok: `ניתן זיכוי ל${it.player_name}` })}><Gift size={16} /> זיכוי</Btn>
              <Btn className="ghost sm grow" onClick={() => run(() => post(`/api/admin/financial-items/${it.id}/resolve`, { credit: false, note: "טופל מחוץ לאפליקציה" }), { ok: "סומן כמטופל" })}>טופל בחוץ</Btn>
            </>
          ) : <span className="muted small">ממתין להחלטת המנהל הראשי</span>}
        </AlertCard>
      ))}
      {cancels.map((c) => (
        <AlertCard key={c.id} tone="flare" icon={<CircleAlert size={18} />}
          kicker={`${c.reconfirm_state === "declined" ? "לא מגיע במועד החדש" : "ביטול"} · ${shortDate(c.match_date)}`}
          title={c.player_name} avatar={c.player_avatar_url}
          sub={<>
            <span className={`chip ${moneyTone(c)}`} style={{ marginInlineEnd: 6 }}>{moneyLabel(c)}</span>
            {c.cancellation_reason}
            {c.reconfirm_state === "declined" && <div>המועד השתנה — זה לא ביטול של השחקן. {c.payment_confirmed && !c.is_monthly_member ? "מומלץ זיכוי." : ""}</div>}
          </>}>
          {money ? (
            <>
              <Btn className="sm grow" onClick={() => run(() => patch(`/api/admin/registrations/${c.id}`, { cancellation_review: "אושר זיכוי", credited: true }), { ok: "ניתן זיכוי" })}><Gift size={16} /> זיכוי</Btn>
              <Btn className="ghost sm grow" onClick={() => run(() => patch(`/api/admin/registrations/${c.id}`, { cancellation_review: "טופל ללא זיכוי" }), { ok: "סומן כמטופל" })}>בלי זיכוי</Btn>
            </>
          ) : <span className="muted small">ממתין להחלטת המנהל הראשי</span>}
        </AlertCard>
      ))}
    </div>
  );
}

// What the player had paid, for deciding on a cancellation (N-C01).
function moneyLabel(c) {
  if (c.is_monthly_member) return "מנוי";
  if (c.paid_with_credit) return "שילם בזיכוי";
  if (c.payment_confirmed) return `שילם ${shekel(c.one_time_price)}`;
  return c.payment_link_sent_at ? "לא שולם — אולי שילם מחוץ לאפליקציה, בדקו" : "לא שילם";
}
const moneyTone = (c) => (c.is_monthly_member ? "volt" : c.payment_confirmed ? "gold" : "");

/* ─── A published team is short: fill it from standby, nothing else moves ─── */
function ShortTeams({ bundle }) {
  const { admin } = useApp();
  const [team, setTeam] = useState(null);
  const short = (admin.understaffedTeams || []).filter(() => ["teams_draft", "teams_published"].includes(bundle.match.status));
  if (!short.length) return null;
  const standbyCount = bundle.registrations.filter((r) => r.status === "standby").length;
  return (
    <Reveal className="slab" style={{ borderColor: "color-mix(in srgb, var(--flare) 45%, transparent)" }} id="short-teams">
      <div className="kicker" style={{ color: "var(--flare)" }}><Users size={13} /> קבוצות חסרות</div>
      <div className="list" style={{ marginTop: 8 }}>
        {short.map((t) => (
          <div key={t.team_id} className="li" style={{ minHeight: 56 }}>
            <span className="swatch" style={{ background: t.color_hex, width: 18, height: 18, borderRadius: 6, flex: "none" }} />
            <span className="grow"><b>{t.color_name} · {t.pitch_label}</b><small>חסר{t.needed > 1 ? "ים" : ""} {t.needed} · {t.player_count}/{t.players_per_team}</small></span>
            <button className="btn primary sm" onClick={() => setTeam(t)} disabled={!standbyCount}>{standbyCount ? "השלמה מהמתנה" : "אין בהמתנה"}</button>
          </div>
        ))}
      </div>
      <FillSheet team={team} bundle={bundle} onClose={() => setTeam(null)} />
    </Reveal>
  );
}

function FillSheet({ team, bundle, onClose }) {
  const { run } = useApp();
  const waiting = bundle.registrations.filter((r) => r.status === "standby").sort((a, b) => new Date(a.requested_at) - new Date(b.requested_at));
  return (
    <Sheet open={Boolean(team)} onClose={onClose} kicker={team ? `${team.color_name} · ${team.pitch_label}` : ""} title="מי נכנס?">
      <div className="stack">
        <p className="muted small" style={{ margin: 0 }}>השחקן נכנס רק לקבוצה הזו — שאר הקבוצות לא משתנות. הוא יקבל הודעה עם הקבוצה{team ? "" : ""}.</p>
        <div className="list">
          {waiting.map((r, i) => {
            const ready = r.is_monthly_member || r.payment_confirmed;
            return (
              <Btn key={r.id} className="li tap" style={{ width: "100%", textAlign: "start" }}
                onClick={async () => { const ok = await run(() => post(`/api/admin/teams/${team.team_id}/fill`, { registrationId: r.id }), { ok: `${r.player_name} נכנס ל${team.color_name}`, reload: false }); if (ok) onClose(); }}>
                <span className="num">{i + 1}</span>
                <Avatar src={r.player_avatar_url} name={r.player_name} size="sm" />
                <span className="grow"><b>{r.player_name}</b><small>{r.is_monthly_member ? "מנוי" : r.paid_with_credit ? "שילם בזיכוי" : r.payment_confirmed ? "שילם" : "יתבקש לשלם"}{r.held_on_standby ? " · הועבר להמתנה ע״י מנהל" : ""}</small></span>
                <span className={`chip ${ready ? "volt" : "gold"}`}>{ready ? "מוכן" : "תשלום"}</span>
              </Btn>
            );
          })}
        </div>
      </div>
    </Sheet>
  );
}

/* ─── After a postponement: who confirmed the new date ─── */
function Reconfirmations({ bundle }) {
  const { run, confirm } = useApp();
  const m = bundle.match;
  const asked = bundle.registrations.filter((r) => r.reconfirm_state);
  if (!asked.length || ["finished", "stats_published"].includes(m.status)) return null;
  const active = (r) => ["attending", "payment_pending", "standby"].includes(r.status);
  const confirmed = asked.filter((r) => r.reconfirm_state === "confirmed" && active(r));
  const pending = asked.filter((r) => r.reconfirm_state === "pending" && active(r));
  const declined = asked.filter((r) => r.reconfirm_state === "declined");
  const overdue = m.reconfirm_deadline && new Date(m.reconfirm_deadline) < new Date();
  const teamOf = (r) => findAssignment(bundle, r.player_id)?.team;
  const release = (body, ok) => run(() => post(`/api/admin/matches/${m.id}/reconfirm/release`, body), { ok, reload: false });
  return (
    <Reveal className="slab" id="reconfirmations" style={overdue && pending.length ? { borderColor: "color-mix(in srgb, var(--flare) 45%, transparent)" } : undefined}>
      <div className="kicker"><CalendarClock size={13} /> אישורי הגעה למועד החדש</div>
      <div className="row wrap" style={{ gap: 6, margin: "8px 0" }}>
        <span className="chip volt"><UserCheck size={14} /> אישרו {confirmed.length}</span>
        <span className={`chip ${pending.length ? "gold" : ""}`}><Hourglass size={14} /> ממתינים {pending.length}</span>
        <span className="chip flare"><UserX size={14} /> לא מגיעים {declined.length}</span>
      </div>
      <DeadlineEditor match={m} pending={pending.length} />
      {m.reconfirm_deadline && (
        <div className={`small ${overdue ? "" : "muted"}`} style={overdue ? { color: "var(--flare)", fontWeight: 700 } : undefined}>
          {overdue ? `המועד לאישור עבר${pending.length ? ` — ${pending.length} לא אישרו. אף אחד לא שוחרר אוטומטית.` : ""}` : `מועד אחרון לאישור: ${new Date(m.reconfirm_deadline).toLocaleString("he-IL", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}`}
        </div>
      )}
      {pending.length > 0 && (
        <div className="list" style={{ marginTop: 8 }}>
          {pending.map((r) => (
            <div key={r.id} className="li" style={{ minHeight: 54 }}>
              <Avatar src={r.player_avatar_url} name={r.player_name} size="sm" />
              <span className="grow"><b>{r.player_name}</b><small>{r.is_monthly_member ? "מנוי" : r.payment_confirmed ? (r.paid_with_credit ? "שילם בזיכוי" : "שילם") : "לא שילם"}{teamOf(r) ? ` · ${teamOf(r).color_name}` : r.status === "standby" ? " · בהמתנה" : ""}</small></span>
              <Btn className="sm" aria-label={`${r.player_name} אישר`} onClick={() => run(() => patch(`/api/admin/registrations/${r.id}`, { reconfirm_state: "confirmed" }), { ok: `${r.player_name} סומן כמגיע`, reload: false })}><Check size={15} /> אישר</Btn>
              <Btn className="ghost sm" onClick={() => release({ registrationIds: [r.id] }, `${r.player_name} שוחרר`)}>שחרור</Btn>
            </div>
          ))}
        </div>
      )}
      {pending.length > 1 && (
        <Btn className="danger block" style={{ marginTop: 10 }} onClick={async () => {
          const ok = await confirm({
            kicker: "שחרור", title: `לשחרר ${pending.length} שלא אישרו?`,
            text: "המקומות שלהם יתפנו (והקבוצות שלהם יסומנו כחסרות). תשלומים לא מוחזרים אוטומטית — כל שחרור יופיע בביטולים לטיפול שלך. כל אחד מהם יקבל הודעה.",
            danger: true, swipe: false, confirmLabel: `שחרור ${pending.length}`, cancelLabel: "לא עכשיו"
          });
          if (ok) release({ all: true }, `${pending.length} שוחררו`);
        }}>שחרור כל מי שלא אישר ({pending.length})</Btn>
      )}
    </Reveal>
  );
}

// Move the reconfirmation deadline; answers already given are kept, and
// only players who haven't answered are told about the new deadline.
function DeadlineEditor({ match, pending }) {
  const { run } = useApp();
  const [value, setValue] = useState(null);
  const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (value === null) {
    return <button className="btn ghost xs" style={{ marginBottom: 6 }} onClick={() => setValue(local(match.reconfirm_deadline ? new Date(match.reconfirm_deadline) : new Date(Date.now() + 24 * 3600 * 1000)))}><CalendarClock size={13} /> {match.reconfirm_deadline ? "שינוי המועד לאישור" : "קביעת מועד לאישור"}</button>;
  }
  return (
    <div className="row wrap" style={{ gap: 8, marginBottom: 8 }}>
      <div className="grow"><Field label="לאשר עד" type="datetime-local" value={value} onChange={setValue} hint={pending ? `${pending} שעוד לא אישרו יקבלו הודעה על המועד החדש` : undefined} /></div>
      <Btn className="primary sm" onClick={async () => { const r = await run(() => post(`/api/admin/matches/${match.id}/reconfirm/deadline`, { deadline: new Date(value).toISOString() }), { ok: "המועד לאישור עודכן", reload: false }); if (r) setValue(null); }}>שמירה</Btn>
      <Btn className="ghost sm" onClick={() => setValue(null)}>ביטול</Btn>
    </div>
  );
}

/* ─── Postpone: its own operation (D4) ─── */
function PostponeSheet({ open, bundle, onClose }) {
  const { run, data } = useApp();
  const m = bundle?.match;
  const [f, setF] = useState(null);
  const [seen, setSeen] = useState(null);
  const registered = bundle ? bundle.registrations.filter((r) => ["attending", "payment_pending", "standby"].includes(r.status)).length : 0;
  useEffect(() => {
    if (!open || !m) return;
    setSeen(m);
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
    const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    setF({ match_date: String(m.match_date).slice(0, 10), starts_at: hhmm(m.starts_at), location: m.location || "", reconfirm: registered > 0, deadline: local(tomorrow), push: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!m || !f) return <Sheet open={false} onClose={onClose} />;
  const set = (k) => (v) => setF({ ...f, [k]: v });
  const changed = f.match_date !== String(seen.match_date).slice(0, 10) || f.starts_at !== hhmm(seen.starts_at) || f.location !== (seen.location || "");
  async function save() {
    const r = await run(() => post(`/api/admin/matches/${m.id}/postpone`, {
      match_date: f.match_date, starts_at: f.starts_at, location: f.location,
      reconfirm: f.reconfirm, deadline: f.reconfirm && f.deadline ? new Date(f.deadline).toISOString() : null, push: f.push,
      expect: { match_date: seen.match_date, starts_at: hhmm(seen.starts_at), location: seen.location || "" }
    }), { ok: f.reconfirm ? "המחזור נדחה — השחקנים התבקשו לאשר הגעה" : "המחזור נדחה — השחקנים קיבלו הודעה" });
    if (r) onClose();
  }
  return (
    <Sheet open={open} onClose={onClose} kicker="דחיית מחזור" title={m.title}>
      <div className="stack lg">
        <div className="muted small">עכשיו: {monthDay(seen.match_date)} {hhmm(seen.starts_at)}{seen.location ? ` · ${seen.location}` : ""}</div>
        <div className="row">
          <div className="grow"><Field label="תאריך חדש" type="date" value={f.match_date} onChange={set("match_date")} /></div>
          <div className="grow"><Field label="שעה" type="time" value={f.starts_at} onChange={set("starts_at")} /></div>
        </div>
        <Field label="מקום" value={f.location} onChange={set("location")} />
        {registered > 0 ? (
          <>
            <Toggle on={f.reconfirm} onChange={set("reconfirm")} label="לבקש אישור הגעה מחדש" sub={`${registered} רשומים יתבקשו לאשר או לוותר על המועד החדש`} />
            {f.reconfirm && <Field label="לאשר עד" type="datetime-local" value={f.deadline} onChange={set("deadline")} hint="אחרי המועד אף אחד לא משוחרר אוטומטית — תראו מי לא אישר ותחליטו" />}
            {data.user.role === "admin" && <Toggle on={f.push} onChange={set("push")} label="לשלוח גם פוש" sub="הודעה באפליקציה נשלחת בכל מקרה" />}
          </>
        ) : <div className="muted small">אין עדיין רשומים — רק המועד ישתנה.</div>}
        <div className="chip" style={{ height: "auto", whiteSpace: "normal", padding: "10px 14px" }}>תשלומים, זיכויים והקבוצות לא משתנים.{registered > 0 ? " כל הרשומים יקבלו הודעה באפליקציה." : ""}</div>
        <Btn className="primary block big-cta" disabled={!changed || !f.match_date || !f.starts_at} onClick={save}>{changed ? "דחיית המחזור" : "בחרו מועד או מקום חדש"}</Btn>
      </div>
    </Sheet>
  );
}

function AlertCard({ tone, icon, kicker, title, sub, avatar, children }) {
  return (
    <motion.div layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="slab tight" style={{ borderColor: `color-mix(in srgb, var(--${tone}) 35%, transparent)` }}>
      <div className="row">
        {avatar ? <Avatar src={avatar} name={title} /> : <span className="round-btn" style={{ background: `var(--${tone}-dim)`, color: `var(--${tone})`, border: 0 }}>{icon}</span>}
        <div className="grow">
          <div className="kicker" style={{ color: `var(--${tone})` }}>{kicker}</div>
          <b>{title}</b>
          {sub && <div className="muted small">{sub}</div>}
        </div>
      </div>
      {children && <div className="row" style={{ marginTop: 12 }}>{children}</div>}
    </motion.div>
  );
}

export function PaymentLinkButton({ registrationId, name, path }) {
  const { data, run, confirm } = useApp();
  if (data.user.role !== "admin") return null;
  const url = path || `/api/admin/registrations/${registrationId}/payment-link`;
  return (
    <Btn className="ghost sm" onClick={async () => {
      // Step 1 stamps the request (payment card appears); step 2 optionally pushes.
      const r = await run(() => post(url, {}), { ok: "קישור התשלום מופיע אצל השחקן" });
      if (r?.notification) {
        const ok = await confirm({ kicker: "פוש", title: `לשלוח פוש ל${name}?`, text: r.notification.body, swipe: false, confirmLabel: "שליחה", cancelLabel: "לא צריך" });
        if (ok) run(() => post(url, { notify: true }), { ok: "הפוש נשלח", reload: false });
      }
    }}><Send size={14} /> קישור</Btn>
  );
}

/* ─── Create / edit fixture ─── */
function FixtureSheet({ open, editing, onClose, registered = 0, onPostpone }) {
  const { run, loadAdmin, adminSel, confirm, data } = useApp();
  const isFullAdmin = data.user.role === "admin";
  const offerPush = useOfferPush();
  const blank = { title: "", match_date: nextSunday(), starts_at: "21:30", location: "", teams_per_pitch: 3, players_per_team: 5, one_time_price: 39, banner: "", open_members: false, open_ones: false };
  // With people registered, a new date/time/place is a postponement — its own flow.
  const viaPostpone = Boolean(editing) && registered > 0;
  const [f, setF] = useState(blank);
  // The round as it was when this edit started. Filled once per opening, so
  // a background refresh never wipes what the admin is typing, and the save
  // can tell the server which values the edit was based on.
  const [seen, setSeen] = useState(null);
  useEffect(() => {
    if (!open) return;
    setSeen(editing);
    setF(editing ? {
      title: editing.title, match_date: String(editing.match_date).slice(0, 10), starts_at: hhmm(editing.starts_at), location: editing.location || "",
      teams_per_pitch: editing.teams_per_pitch, players_per_team: editing.players_per_team, one_time_price: editing.one_time_price, banner: editing.banner || ""
    } : blank);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const set = (k) => (v) => setF({ ...f, [k]: v });
  async function save() {
    if (editing) {
      const base = seen || editing;
      const moved = f.match_date !== String(base.match_date).slice(0, 10) || f.starts_at !== hhmm(base.starts_at);
      // Send only what this admin changed, with the value they started from:
      // the server refuses (409) if someone else changed the same field
      // meanwhile, and leaves fields they didn't touch alone.
      const original = {
        title: base.title, match_date: String(base.match_date).slice(0, 10), starts_at: hhmm(base.starts_at), location: base.location || "",
        teams_per_pitch: base.teams_per_pitch, players_per_team: base.players_per_team, one_time_price: base.one_time_price, banner: base.banner || ""
      };
      const changes = {}; const expect = {};
      for (const k of Object.keys(original)) {
        if (String(f[k] ?? "") === String(original[k] ?? "")) continue;
        changes[k] = f[k];
        expect[k] = k === "match_date" ? base.match_date : String(original[k] ?? "");
      }
      if (!Object.keys(changes).length) { onClose(); return; }
      const r = await run(() => patch(`/api/admin/matches/${editing.id}`, { ...changes, expect }), { ok: "המחזור עודכן" });
      if (r) {
        onClose();
        if (moved) offerPush(`${f.title || "המחזור"} נדחה`, `המחזור הועבר ל־${displayDate(f.match_date)} בשעה ${f.starts_at}. ההרשמה שלך נשארת בתוקף — אם לא תוכל להגיע, אפשר לבטל באפליקציה.`, "match", "הרשומים למחזור", { matchId: editing.id });
      }
    } else {
      const r = await run(() => post("/api/admin/matches", { title: f.title || `מחזור ${displayDate(f.match_date)}`, matchDate: f.match_date, startsAt: f.starts_at, location: f.location, teamsPerPitch: f.teams_per_pitch, playersPerTeam: f.players_per_team, oneTimePrice: f.one_time_price, banner: f.banner || null, membersCanRegister: f.open_members, oneTimersCanRegister: f.open_ones }), { reloadAdmin: false });
      if (r) { await loadAdmin({ matchId: r.match.id }); onClose(); burst(); }
    }
  }
  return (
    <Sheet open={open} onClose={onClose} kicker={editing ? "עריכה" : "מחזור חדש"} title={editing ? editing.title : "פותחים מחזור"}>
      <div className="stack lg">
        <Field label="שם המחזור" value={f.title} onChange={set("title")} />
        {viaPostpone ? (
          <button className="li tap" style={{ width: "100%", textAlign: "start" }} onClick={() => { onClose(); onPostpone?.(); }}>
            <span className="round-btn" style={{ width: 42, height: 42 }}><CalendarClock size={18} /></span>
            <span className="grow"><b>{monthDay(editing.match_date)} {hhmm(editing.starts_at)}{editing.location ? ` · ${editing.location}` : ""}</b><small>יש {registered} רשומים — שינוי מועד או מקום נעשה דרך "דחיית מחזור"</small></span>
          </button>
        ) : (
          <>
            <div className="row">
              <div className="grow"><Field label="תאריך" type="date" value={f.match_date} onChange={set("match_date")} /></div>
              <div className="grow"><Field label="שעה" type="time" value={f.starts_at} onChange={set("starts_at")} /></div>
            </div>
            <Field label="מיקום" value={f.location} onChange={set("location")} />
          </>
        )}
        <div className="row between wrap">
          <span><b>קבוצות במגרש</b></span><Stepper value={f.teams_per_pitch} onChange={set("teams_per_pitch")} min={2} max={6} />
        </div>
        <div className="row between wrap">
          <span><b>שחקנים בקבוצה</b></span><Stepper value={f.players_per_team} onChange={set("players_per_team")} min={1} max={11} />
        </div>
        <div className="chip volt" style={{ justifySelf: "start" }}>מגרש מלא = {f.teams_per_pitch * f.players_per_team} שחקנים · מגרשים נפתחים אוטומטית</div>
        <Field label="מחיר לחד־פעמי (₪)" type="number" inputMode="numeric" value={f.one_time_price} onChange={(v) => set("one_time_price")(Number(v))} />
        <Field label="הודעה לשחקנים (באנר)" value={f.banner} onChange={set("banner")} />
        {!editing && (
          <div className="slab flat tight">
            <div className="kicker">לפתוח את ההרשמה כבר עכשיו?</div>
            <Toggle on={f.open_members} onChange={set("open_members")} label="מנויים" sub="אפשר גם אחר כך, ממסך המחזור" />
            <Toggle on={f.open_ones} onChange={set("open_ones")} label="שחקנים חד־פעמיים" sub={`${shekel(f.one_time_price)} למחזור`} />
          </div>
        )}
        <Btn className="primary block big-cta" disabled={!f.match_date} onClick={save}>{editing ? "שמירה" : "פתיחת המחזור"}</Btn>
        {editing && (
          isFullAdmin && <Btn className="danger block" onClick={async () => {
            // Show exactly what happens to people and money before deleting.
            const sum = await run(() => api(`/api/admin/matches/${editing.id}/delete-preview`), { reload: false, reloadAdmin: false });
            if (!sum) return;
            if (sum.blocked) { await confirm({ title: "אי אפשר למחוק את המחזור", text: sum.blocked, swipe: false, confirmLabel: "הבנתי", cancelLabel: "סגירה" }); return; }
            if (await confirm({ title: "למחוק את המחזור?", text: deleteSummaryText(sum), danger: true, confirmLabel: "החליקו למחיקה" })) {
              adminSel.current.matchId = null;
              const r = await run(() => del(`/api/admin/matches/${editing.id}`, { confirm: true }), { ok: "המחזור נמחק" });
              if (r) onClose();
            }
          }}><Trash2 size={16} /> מחיקת המחזור</Btn>
        )}
      </div>
    </Sheet>
  );
}

function deleteSummaryText(sum) {
  const names = (list) => list.map((r) => r.name).join(", ");
  const lines = [`${sum.registrations} הרשמות, ${sum.teams} קבוצות ו־${sum.games} משחקים יימחקו לצמיתות.`];
  if (sum.affected.length) lines.push(`${sum.affected.length} רשומים יקבלו הודעה שהמחזור בוטל.`);
  if (sum.credits_restored.length) lines.push(`זיכויים יחזרו אוטומטית ל: ${names(sum.credits_restored)}.`);
  if (sum.cash_payments.length) lines.push(`שילמו בכסף (לא מוחזר אוטומטית — יופיע אצלך לטיפול): ${sum.cash_payments.map((r) => `${r.name} ${shekel(r.amount)}`).join(", ")}.`);
  if (!sum.credits_restored.length && !sum.cash_payments.length) lines.push("אין תשלומים או זיכויים במחזור הזה.");
  return lines.join("\n");
}

function nextSunday() {
  const d = new Date();
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
