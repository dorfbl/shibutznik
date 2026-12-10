import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Check, CheckCircle2, ClipboardList, Crown, Flag, Megaphone, Pencil, Plus, Radio, Send, Shirt as ShirtIcon,
  Trash2, Trophy, UserPlus, Users, Wallet, CircleAlert, CalendarPlus, Shuffle, Eye, EyeOff, Gift, CalendarClock, UserCheck, UserX, Hourglass, Lock
} from "lucide-react";
import { api, del, patch, post } from "../../lib/api.js";
import { useApp } from "../../lib/store.jsx";
import { Avatar, Btn, Field, Flip, Reveal, Seg, Sheet, Stepper, SwipeCommit, Toggle, burst } from "../../ui/kit.jsx";
import { STAGES, stageIndex, capacityOf, findAssignment } from "../../lib/rules.js";
import { dayNum, displayDate, hhmm, monthDay, shekel, shortDate, localPhone } from "../../lib/format.js";
import { QueueSheet } from "./Queue.jsx";
import { TeamsSheet } from "./Teams.jsx";
import { ResultsSheet, resultsState } from "./Results.jsx";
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
      {area === "round" && <RoundControl goArea={setArea} />}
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

function RoundControl({ goArea }) {
  const { admin, loadAdmin } = useApp();
  const [sheet, setSheet] = useState(null);
  const bundle = admin.activeMatch;
  return (
    <div className="stack lg">
      {/* Above both columns: on wide screens the tools column sits beside the
          round, never beside (and over) the round switcher. */}
      <FixtureStrip onNew={() => setSheet("new")} />
      <div className="screen cols">
      <div className="stack lg">
        {/* Blocking problems first, then the round's stage and its main action,
            then the routine decisions (payments, reviews, join requests). */}
        <ActionCenter bundle={bundle} open={setSheet} goArea={goArea} part="urgent" />
        {bundle ? <Stages bundle={bundle} open={setSheet} /> : (
          <Reveal className="slab center stack" style={{ justifyItems: "center" }}>
            <div className="title md">אין עדיין מחזורים</div>
            <button className="btn primary" onClick={() => setSheet("new")}><CalendarPlus size={18} /> פתיחת מחזור ראשון</button>
          </Reveal>
        )}
        <ActionCenter bundle={bundle} open={setSheet} goArea={goArea} part="routine" />
      </div>
      <div className="stack lg">
        {bundle && <Tools bundle={bundle} open={setSheet} />}
      </div>
      </div>
      <FixtureSheet open={sheet === "new" || sheet === "edit"} editing={sheet === "edit" ? bundle?.match : null} onClose={() => setSheet(null)}
        registered={bundle ? bundle.registrations.filter((r) => ["attending", "payment_pending", "standby"].includes(r.status)).length : 0}
        onPostpone={() => setSheet("postpone")} />
      <PostponeSheet open={sheet === "postpone"} bundle={bundle} onClose={() => setSheet(null)} />
      <QueueSheet open={sheet === "queue"} onClose={() => setSheet(null)} />
      <TeamsSheet open={sheet === "teams"} onClose={() => setSheet(null)} />
      <PaymentsSheet open={sheet === "payments"} onClose={() => setSheet(null)} />
      {bundle && <ReconfirmSheet open={sheet === "reconfirm"} bundle={bundle} onClose={() => setSheet(null)} />}
      <ReviewSheet open={sheet === "reviews"} onClose={() => setSheet(null)} />
      <ResultsSheet open={sheet === "results"} onClose={() => setSheet(null)} />
    </div>
  );
}

// The round switcher: open rounds and the 3 latest finished ones (older ones
// behind "+N"), scrolling; "new round" stays pinned at the end (the left in
// RTL), always visible without scrolling.
const RECENT_FINISHED = 3;
function FixtureStrip({ onNew }) {
  const { admin, loadAdmin } = useApp();
  const current = admin.activeMatch?.match?.id;
  const [all, setAll] = useState(false);
  const list = admin.fixtures;
  let finishedKept = 0;
  const shown = all ? list : list.filter((f) => f.status !== "stats_published" || f.id === current || finishedKept++ < RECENT_FINISHED);
  const hidden = list.length - shown.length;
  return (
    <div className="fixture-strip">
      <div className="hscroll">
        {shown.map((f) => (
          <motion.button key={f.id} whileTap={{ scale: 0.95 }} className="kpi" onClick={() => loadAdmin({ matchId: f.id })}
            aria-current={f.id === current ? "true" : undefined}
            style={f.id === current ? { background: "var(--volt)", color: "var(--volt-ink)", borderColor: "transparent" } : undefined}>
            <b>{shortDate(f.match_date)}</b>
            <small style={f.id === current ? { color: "var(--volt-ink)" } : undefined}>{STAGES[stageIndex(f.status)].short} · {f.registration_count}</small>
          </motion.button>
        ))}
        {hidden > 0 && (
          <button className="kpi more" onClick={() => setAll(true)} aria-label={`עוד ${hidden} מחזורים קודמים`}>
            <b><bdi dir="ltr">+{hidden}</bdi></b><small>קודמים</small>
          </button>
        )}
        {all && list.length > RECENT_FINISHED && (
          <button className="kpi more" onClick={() => setAll(false)}><small>פחות</small></button>
        )}
      </div>
      <button className="kpi new" onClick={onNew}>
        <Plus size={16} /><small>מחזור חדש</small>
      </button>
    </div>
  );
}

/* ─── The stage track ─── */
function Stages({ bundle, open }) {
  const { run, celebrate, confirm } = useApp();
  const offerPush = useOfferPush();
  const m = bundle.match;
  const idx = stageIndex(m.status);
  const regs = bundle.registrations;
  const count = (s) => regs.filter((r) => s.includes(r.status)).length;
  const seats = count(["attending", "payment_pending"]);
  const regClosed = !m.members_can_register && !m.one_timers_can_register;
  // expect: refuse if another admin already moved the round to another stage.
  const setStatus = (status, ok, extra = {}) => run(() => patch(`/api/admin/matches/${m.id}`, { status, expect: { status: m.status }, ...extra }), { ok });
  // Going back over results (N-F01) is never one stray tap: the consequence
  // is spelled out and confirmed. Nothing recorded is deleted.
  const goBack = async (s) => {
    const games = bundle.games.length;
    const goals = (bundle.goals || []).length;
    const kept = `${games} משחקים ו־${goals} שערים נשמרים כמו שהם — שום דבר לא נמחק.`;
    if (m.status === "stats_published") {
      const ok = await confirm({
        kicker: "התוצאות יוסתרו מהשחקנים", title: "לפתוח מחדש תוצאות שפורסמו?",
        text: `השחקנים לא יראו את הטבלה, הכובשים והמצטיינים של המחזור הזה עד שתפרסמו שוב (בטבלה תוצג התוצאה שפורסמה לפני כן).
${kept}${s.id === "teams_published" ? "\nחזרה ל״ההרכבים פורסמו״ פותחת שוב את הלייב לתיעוד במגרש." : ""}
לתיקון קטן אין צורך לפתוח: ״תיקון תוצאות״ מתקן ישירות, וכולם רואים את התיקון מיד.`,
        danger: true, confirmLabel: "החליקו להסתרת התוצאות", cancelLabel: "השארה"
      });
      if (ok) setStatus(s.id, "התוצאות הוסתרו — ממתינות לפרסום מחדש", { confirmReopenResults: true });
      return;
    }
    if (m.status === "finished" && s.id === "teams_published") {
      const ok = await confirm({ kicker: "חזרה ללייב", title: "לפתוח שוב את הלייב?", text: `שחקני המגרש יוכלו שוב לתעד משחקים ושערים. ${kept}`, confirmLabel: "החליקו לפתיחת הלייב", cancelLabel: "השארה" });
      if (ok) setStatus(s.id, "הלייב נפתח שוב");
      return;
    }
    setStatus(s.id, `חזרה לשלב: ${s.label}`);
  };

  const body = {
    draft: (
      <div className="stack" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
        {/* Say plainly when nobody can register (N-A01); the switches live
            behind the registration chip in the header, as in later stages.
            While nobody can play yet, opening registration comes first; once a
            full pitch is registered, building teams does (A1-05). */}
        {regClosed && !seats && (
          <div role="status" id="registration-closed">
            <button className="btn block" onClick={openRegistration} aria-label="ההרשמה סגורה — שחקנים לא יכולים להירשם. פתיחת ההרשמה"
              style={{ background: "var(--flare-dim)", color: "var(--flare)", borderColor: "transparent", whiteSpace: "normal", height: "auto", minHeight: 48, padding: "6px 12px" }}>
              <EyeOff size={16} style={{ flex: "none" }} /><span style={{ minWidth: 0 }}>סגורה להרשמה · <b style={{ textDecoration: "underline" }}>פתיחה</b></span>
            </button>
          </div>
        )}
        {/* One card says where registration stands and opens the list
            (it replaces the separate counts line, progress chip, note and
            "registrants" buttons). The swipe appears once it can be used. */}
        <RegistrantsCard bundle={bundle} onOpen={() => open("queue")} />
        {seats > 0 && (
          <SwipeCommit label="החליקו לבניית קבוצות אוטומטית" icon={<Shuffle size={24} />}
            onCommit={async () => { const r = await run(() => post(`/api/admin/matches/${m.id}/autobalance`), { ok: "הקבוצות נבנו ⚡" }); if (r) open("teams"); }} />
        )}
        {regClosed && seats > 0 && (
          <div role="status" id="registration-closed">
            <button className="btn block" onClick={openRegistration} aria-label="ההרשמה סגורה — שחקנים לא יכולים להירשם. פתיחת ההרשמה"
              style={{ background: "var(--flare-dim)", color: "var(--flare)", borderColor: "transparent", whiteSpace: "normal", height: "auto", minHeight: 48, padding: "6px 12px" }}>
              <EyeOff size={16} style={{ flex: "none" }} /><span style={{ minWidth: 0 }}>סגורה להרשמה · <b style={{ textDecoration: "underline" }}>פתיחה</b></span>
            </button>
          </div>
        )}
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
        <ResultsStateLine match={m} />
        <p className="muted small" style={{ margin: 0 }}>בדקו תוצאות, בחרו 5 מצטיינים, ופרסמו.</p>
        <button className="btn block" onClick={() => open("results")}><Trophy size={18} /> תוצאות ומצטיינים</button>
        <SwipeCommit label="החליקו לפרסום התוצאות" icon={<Trophy size={22} />}
          onCommit={async () => { const r = await setStatus("stats_published"); if (r) { celebrate("אלופים!", "#ffc233", "התוצאות פורסמו"); burst("#ffc233"); } }} />
      </div>
    ),
    stats_published: (
      <div className="stack">
        <ResultsStateLine match={m} />
        <p className="muted small" style={{ margin: 0 }}>המחזור הושלם. אפשר לפתוח את הבא.</p>
        <button className="btn ghost block" onClick={() => open("results")}><Trophy size={18} /> תיקון תוצאות</button>
      </div>
    )
  }[m.status];

  return (
    <Reveal className="slab">
      {/* Wraps on narrow phones: the round's actions drop below the date instead of pushing the card sideways. */}
      <div className="row" style={{ alignItems: "flex-start", marginBottom: 14, gap: 12 }}>
        <Flip value={String(dayNum(m.match_date)).padStart(2, "0")} size={40} />
        <div className="grow" style={{ minWidth: 0, display: "grid", gap: 4, justifyItems: "start" }}>
          <div className="kicker" style={{ whiteSpace: "normal", overflowWrap: "break-word" }}>{m.title} · {hhmm(m.starts_at)}</div>
          <div className="title sm">{monthDay(m.match_date)}</div>
          {!["finished", "stats_published"].includes(m.status) && <RegistrationChip match={m} />}
        </div>
        <div className="row" style={{ gap: 6, flex: "none" }}>
          {!["finished", "stats_published"].includes(m.status) && (
            <button className="btn ghost sm icon" onClick={() => open("postpone")} aria-label="דחייה" title="דחיית מחזור"><CalendarClock size={18} /></button>
          )}
          <button className="btn ghost sm icon" onClick={() => open("edit")} aria-label="עריכת מחזור" title="עריכת מחזור"><Pencil size={16} /></button>
        </div>
      </div>
      <NextStep bundle={bundle} open={open} />
      {m.previous_match_date && (
        <div className="chip gold" style={{ marginBottom: 12, height: "auto", whiteSpace: "normal" }}>
          <CalendarClock size={14} /> נדחה · היה {monthDay(m.previous_match_date)} {hhmm(m.previous_starts_at)}{m.previous_location && m.previous_location !== m.location ? ` · ${m.previous_location}` : ""}
        </div>
      )}
      <div className="stages">
        {STAGES.map((s, i) => (
          <div key={s.id} className={`stage ${i < idx ? "done" : i === idx ? "now" : ""}`}>
            <div className="rail"><span className="node">{i < idx ? <Check size={16} strokeWidth={3} /> : i + 1}</span></div>
            <div className="body" style={i < idx ? { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } : undefined}>
              <b>{s.label}</b>
              <AnimatePresence initial={false}>
                {i === idx && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: "hidden" }}>
                    <div style={{ paddingTop: 10 }}>{body}</div>
                  </motion.div>
                )}
              </AnimatePresence>
              {i !== idx && i < idx && (
                <button className="btn ghost xs" onClick={() => goBack(s)}>חזרה לשלב הזה</button>
              )}
            </div>
          </div>
        ))}
      </div>
    </Reveal>
  );
}

// Registration at a glance: progress to a full pitch, then who is in, who
// still pays and who waits. The whole card opens the registrants list.
function RegistrantsCard({ bundle, onOpen }) {
  const m = bundle.match;
  const count = (s) => bundle.registrations.filter((r) => s.includes(r.status)).length;
  const seats = count(["attending", "payment_pending"]);
  const waiting = count(["standby"]);
  const unpaid = count(["payment_pending"]);
  const cap = capacityOf(m);
  const registered = seats + waiting;
  const parts = seats
    ? [unpaid && <><b style={{ color: "var(--gold)" }}>{unpaid}</b> לתשלום</>, waiting && <><b style={{ color: "var(--ice)" }}>{waiting}</b> בהמתנה</>].filter(Boolean)
    : [];
  return (
    <button type="button" className="reg-card" id="draft-counts" onClick={onOpen} aria-label="ניהול רשימת הנרשמים" aria-describedby="draft-counts-text">
      <span id="draft-counts-text" className="reg-card-text">
        <span className="row" style={{ justifyContent: "space-between", gap: 8 }}>
          <span>{seats ? <><b className="reg-num">{seats}</b> במגרש</> : <><bdi dir="ltr"><b className="reg-num">{registered}</b><span className="muted">/{cap}</span></bdi> נרשמים</>}</span>
          <span className="small" style={{ color: seats ? "var(--volt)" : "var(--gold)" }}>{seats ? "יש מגרש מלא" : `עוד ${Math.max(0, cap - registered)} למגרש מלא`}</span>
        </span>
        <span className="reg-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.round(((seats ? cap : registered) / cap) * 100))}%` }} /></span>
        {parts.length > 0 && <span className="small muted">{parts.map((p, i) => <React.Fragment key={i}>{i ? " · " : ""}{p}</React.Fragment>)}</span>}
      </span>
      <ClipboardList size={18} style={{ flex: "none", color: "var(--ink-2)" }} />
    </button>
  );
}

function ResultsStateLine({ match }) {
  const rs = resultsState(match);
  return <div className={`chip ${rs.tone}`} id="results-state-line" data-state={rs.id} style={{ height: "auto", whiteSpace: "normal", padding: "6px 12px", justifySelf: "start" }}>תוצאות: {rs.text}</div>;
}

// The stage's next step in one line, and what (if anything) stands in the
// way — each blocker with the action that clears it. Guidance only: every
// stage action stays available in any order.
function stageGuide(bundle, admin) {
  const m = bundle.match;
  const regs = bundle.registrations;
  const seated = regs.filter((r) => ["attending", "payment_pending"].includes(r.status));
  const registered = regs.filter((r) => ["attending", "payment_pending", "standby"].includes(r.status)).length;
  const unpaid = seated.filter((r) => r.status === "payment_pending" && !r.payment_confirmed).length;
  const cap = capacityOf(m);
  const assigned = new Set(bundle.pitches.flatMap((p) => p.teams.flatMap((t) => t.players.map((x) => x.id))));
  const bench = seated.filter((r) => !assigned.has(r.player_id)).length;
  const usedTeams = bundle.pitches.filter((p) => p.teams.some((t) => t.players.length)).flatMap((p) => p.teams);
  const notFull = usedTeams.filter((t) => t.players.length < m.players_per_team).length;
  const b = [];
  let next;
  if (m.status === "draft") {
    // A closed registration is shown in the stage itself, with its button.
    // The registrants card in the stage shows progress and opens the list.
    next = seated.length ? `יש מגרש מלא — אפשר לבנות קבוצות${unpaid ? ` (${unpaid} שעוד לא שילמו לא מעכבים)` : ""}` : "פותחים הרשמה ומחכים למגרש מלא";
  } else if (m.status === "teams_draft") {
    // Bench and money already sit in "דורש טיפול" above — not repeated here.
    if (notFull) b.push({ tone: "gold", text: `${notFull} קבוצות לא מלאות`, action: "teams", label: "לבונה" });
    next = bench || notFull ? "משלימים את הקבוצות ומפרסמים" : "הקבוצות מוכנות — אפשר לפרסם";
  } else if (m.status === "teams_published") {
    const short = shortTeamsOf(admin, bundle).length;
    next = short ? "קודם משלימים את הקבוצות החסרות (למעלה), ואז משחקים" : bundle.games.length ? `${bundle.games.length} משחקים תועדו · כשמסיימים — מסמנים שהמשחק הסתיים` : "ההרכבים בחוץ — המשחקים מתועדים בלייב";
  } else if (m.status === "finished") {
    const standouts = (bundle.standouts || []).length;
    if (!bundle.games.length) b.push({ tone: "gold", text: "לא תועדו משחקים", action: "results", label: "לתוצאות" });
    if (!standouts) b.push({ tone: "", text: "עוד לא נבחרו מצטיינים", action: "results", label: "לבחירה" });
    next = "בודקים תוצאות ומפרסמים";
  } else {
    next = "המחזור הושלם — אפשר לפתוח את הבא";
  }
  return { next, blockers: b };
}

function NextStep({ bundle, open }) {
  const { admin } = useApp();
  const { next, blockers } = stageGuide(bundle, admin);
  const go = (action) => (action === "attention" ? (document.getElementById("action-center") || document.getElementById("action-center-routine"))?.scrollIntoView({ behavior: "smooth" })
    : action === "registration" ? openRegistration() : open(action));
  // During registration the stage itself says it (counts + the swipe), so
  // only blockers are listed — the main action stays on the first screen.
  const quiet = bundle.match.status === "draft";
  if (quiet && !blockers.length) return null;
  return (
    <div className="stack" id="next-step" style={{ gap: 6, marginBottom: 14 }}>
      {!quiet && <div className="small"><b style={{ color: "var(--volt)" }}>הצעד הבא:</b> {next}</div>}
      {blockers.map((x) => (
        <div key={x.text} className="row" style={{ gap: 8, flexWrap: "wrap", rowGap: 4 }}>
          <span className={`chip ${x.tone}`} style={{ height: "auto", whiteSpace: "normal", padding: "6px 10px" }}>{x.text}</span>
          <button className="btn ghost xs" onClick={() => go(x.action)}>{x.label}</button>
        </div>
      ))}
    </div>
  );
}

// Registration open/closed, in the stage header at every stage until the
// games are over (closing registration after the teams are built used to
// mean going back a stage; during registration the switches pushed the main
// action below the first screen — A1-05). Other buttons open the same sheet.
const openRegistration = () => window.dispatchEvent(new Event("sq:registration"));
function RegistrationChip({ match }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("sq:registration", show);
    return () => window.removeEventListener("sq:registration", show);
  }, []);
  const on = match.members_can_register || match.one_timers_can_register;
  const label = match.members_can_register && match.one_timers_can_register ? "ההרשמה פתוחה" : match.members_can_register ? "ההרשמה פתוחה למנויים" : match.one_timers_can_register ? "ההרשמה פתוחה לחד־פעמיים" : "ההרשמה סגורה";
  return (
    <>
      <button className={`chip ${on ? "volt" : ""}`} id="registration-chip" onClick={() => setOpen(true)} style={{ height: 32 }}>{on ? <Eye size={13} /> : <EyeOff size={13} />} {label}</button>
      <Sheet open={open} onClose={() => setOpen(false)} kicker="הרשמה" title={label}>
        <RegistrationSwitches match={match} />
      </Sheet>
    </>
  );
}

function RegistrationSwitches({ match }) {
  const { run } = useApp();
  const offerPush = useOfferPush();
  async function flip(key, on) {
    const r = await run(() => patch(`/api/admin/matches/${match.id}`, { [key]: on, expect: { [key]: String(Boolean(match[key])) } }), { ok: on ? "ההרשמה נפתחה" : "ההרשמה נסגרה" });
    if (r && on) {
      if (key === "members_can_register") offerPush("נפתחה הרשמה למנויים", "מנויים יקרים, כנסו לאפליקציה ואשרו הגעה למחזור הבא.", "members", "כל המנויים");
      else offerPush("נפתחה הרשמה לכניסה חד־פעמית", "נפתחה ההרשמה למחזור הקרוב לכניסה חד־פעמית.", "one_timers", "כל מי שאינו מנוי");
    }
  }
  return (
    <div className="slab flat tight" id="reg-switches">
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

/* ─── "דורש טיפול": everything waiting on the admin, most urgent first ─── */
// Only actionable items; each says what, how many, and has the action that
// resolves it. Small groups are shown in place (one tap, as before); larger
// ones collapse into one line that opens the full list. Resolved items
// disappear on the next refresh. Money decisions are the full admin's —
// assistants see them as "waiting for the full admin", without buttons.
const INLINE_MAX = 3;
function ActionCenter({ bundle, open, goArea, part }) {
  const { admin, data } = useApp();
  const money = data.user.role === "admin";
  const all = attentionGroups(admin, bundle, money);
  const groups = all.filter((g) => (part === "urgent" ? g.priority === 1 : g.priority > 1));
  if (part === "urgent" && !groups.length) return null;
  if (!all.length && part === "routine") {
    return (
      <Reveal className="slab tight row" id="action-center-clear">
        <span className="round-btn" style={{ background: "var(--volt-dim)", color: "var(--volt)", border: 0, width: 36, height: 36 }}><CheckCircle2 size={18} /></span>
        <div><b>הכל מטופל</b><div className="muted small">אין משהו שמחכה לך עכשיו</div></div>
      </Reveal>
    );
  }
  if (!groups.length) return null;
  return (
    <Reveal className="stack" id={part === "urgent" ? "action-center" : "action-center-routine"} style={{ gap: 10 }}>
      <div className="kicker" style={{ color: part === "urgent" ? "var(--flare)" : "var(--gold)" }}><CircleAlert size={13} /> {part === "urgent" ? "דורש טיפול עכשיו" : "דורש טיפול"}</div>
      {groups.map((g) => <AttentionGroup key={g.id} g={g} bundle={bundle} open={open} goArea={goArea} money={money} />)}
    </Reveal>
  );
}

// The list itself (pure): [{ id, priority, tone, title, count, sub, kind }]
function attentionGroups(admin, bundle, money) {
  const out = [];
  const m = bundle?.match;
  const status = m?.status;
  const regs = bundle?.registrations || [];
  // 1 = blocks the round now, 2 = needs a decision soon, 3 = routine.
  if (bundle && status === "teams_published") {
    const short = shortTeamsOf(admin, bundle);
    if (short.length) out.push({ id: "short-teams", priority: 1, tone: "flare", kind: "short", title: "קבוצות חסרות שחקנים", count: short.length, teams: short });
  }
  if (bundle && !["finished", "stats_published"].includes(status)) {
    const active = (r) => ["attending", "payment_pending", "standby"].includes(r.status);
    const asked = regs.filter((r) => r.reconfirm_state);
    const pending = asked.filter((r) => r.reconfirm_state === "pending" && active(r));
    if (pending.length) {
      const overdue = m.reconfirm_deadline && new Date(m.reconfirm_deadline) < new Date();
      out.push({
        id: "reconfirmations", priority: overdue ? 1 : 2, tone: overdue ? "flare" : "gold", kind: "reconfirm", count: pending.length,
        title: overdue ? "אישורי הגעה למועד החדש — המועד עבר" : "אישורי הגעה למועד החדש — ממתינים",
        names: pending.map((r) => r.player_name),
        confirmed: asked.filter((r) => r.reconfirm_state === "confirmed" && active(r)).length,
        declined: asked.filter((r) => r.reconfirm_state === "declined").length
      });
    }
    // Seated players without a team (D5 bench), once teams exist.
    if (["teams_draft", "teams_published"].includes(status) && bundle.pitches.length) {
      const assigned = new Set(bundle.pitches.flatMap((p) => p.teams.flatMap((t) => t.players.map((x) => x.id))));
      const bench = regs.filter((r) => ["attending", "payment_pending"].includes(r.status) && !assigned.has(r.player_id));
      if (bench.length) out.push({ id: "bench", priority: status === "teams_published" ? 1 : 2, tone: "gold", kind: "bench", count: bench.length, title: "רשומים עם מקום ובלי קבוצה", names: bench.map((r) => r.player_name) });
    }
    const held = regs.filter((r) => r.status === "standby" && r.held_on_standby);
    if (held.length) out.push({ id: "held", priority: 3, tone: "ice", kind: "held", count: held.length, title: "הועברו להמתנה ע״י מנהל — ייכנסו רק אם תכניסו אותם", names: held.map((r) => r.player_name) });
  }
  const joins = admin.pendingJoinRequests || [];
  if (joins.length) out.push({ id: "joins", priority: 2, tone: "ice", kind: "joins", count: joins.length, title: "בקשות הצטרפות", rows: joins });
  const cancels = admin.pendingCancellations || [];
  if (cancels.length) out.push({ id: "cancellations", priority: 2, tone: "flare", kind: "cancels", count: cancels.length, title: "ביטולים שמחכים להחלטה", rows: cancels });
  const items = admin.financialItems || [];
  if (items.length) out.push({ id: "money-items", priority: 2, tone: "gold", kind: "items", count: items.length, title: items.every((i) => i.kind === "deleted_round_payment") ? "תשלומים ממחזור שנמחק" : "תשלומים לבדיקה", rows: items });
  const pays = admin.pendingPayments || [];
  if (pays.length) out.push({ id: "payments", priority: 3, tone: "gold", kind: "pays", count: pays.length, title: "ממתינים לאישור תשלום", rows: pays });
  if (money) {
    const noDeadline = (admin.subscriptions || []).filter((x) => x.status === "open" && !x.payment_deadline);
    if (noDeadline.length) out.push({ id: "sub-deadline", priority: 3, tone: "gold", kind: "sub", count: noDeadline.length, title: "חודש מנוי פתוח בלי מועד לתשלום" });
  }
  const restricted = (g) => !money && ["cancels", "items", "pays"].includes(g.kind);
  return out.sort((a, b) => Number(restricted(a)) - Number(restricted(b)) || a.priority - b.priority);
}

// Teams on a published lineup that are short — but not the teams of a pitch
// nobody plays on (an empty extra pitch isn't "three short teams").
function shortTeamsOf(admin, bundle) {
  const usedPitches = new Set(bundle.pitches.filter((p) => p.teams.some((t) => t.players.length)).map((p) => p.id));
  return (admin.understaffedTeams || []).filter((t) => usedPitches.has(t.pitch_id));
}

function AttentionGroup({ g, bundle, open, goArea, money }) {
  const { run } = useApp();
  const [team, setTeam] = useState(null);
  const head = (action) => (
    <div className="row" style={{ alignItems: "center", flexWrap: "wrap", rowGap: 6 }}>
      <span className={`chip ${g.tone}`} style={{ minWidth: 34, justifyContent: "center" }}>{g.count}</span>
      <b className="grow" style={{ minWidth: 0 }}>{g.title}</b>
      {action}
    </div>
  );
  const box = (children, extra = {}) => (
    <motion.div layout className="slab tight" id={g.id} data-priority={g.priority}
      style={{ borderColor: `color-mix(in srgb, var(--${g.tone}) ${g.priority === 1 ? 55 : 30}%, transparent)`, ...extra }}>{children}</motion.div>
  );
  // A list of person cards: a header and the cards, not a card around cards.
  const list = (children) => (
    <motion.div layout className="stack" id={g.id} data-priority={g.priority} style={{ gap: 8 }}>{children}</motion.div>
  );
  if (g.kind === "short") {
    const standbyCount = bundle.registrations.filter((r) => r.status === "standby").length;
    return box(<>
      {head(null)}
      <div className="list" style={{ marginTop: 6 }}>
        {g.teams.map((t) => (
          <div key={t.team_id} className="li" style={{ minHeight: 52 }}>
            <span className="swatch" style={{ background: t.color_hex, width: 18, height: 18, borderRadius: 6, flex: "none" }} />
            <span className="grow"><b>{t.color_name} · {t.pitch_label}</b><small>חסר{t.needed > 1 ? "ים" : ""} {t.needed} · {t.player_count}/{t.players_per_team}</small></span>
            <button className="btn primary sm" onClick={() => setTeam(t)} disabled={!standbyCount}>{standbyCount ? "השלמה מהמתנה" : "אין בהמתנה"}</button>
          </div>
        ))}
      </div>
      {!standbyCount && <button className="btn ghost xs" style={{ marginTop: 6 }} onClick={() => open("queue")}>הוספת שחקן לקבוצה דרך הנרשמים</button>}
      <FillSheet team={team} bundle={bundle} onClose={() => setTeam(null)} />
    </>);
  }
  if (g.kind === "reconfirm") {
    return box(<>
      {head(<Btn className="sm" onClick={() => open("reconfirm")}>לטיפול</Btn>)}
      <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
        <span className="chip volt"><UserCheck size={14} /> אישרו {g.confirmed}</span>
        <span className="chip gold"><Hourglass size={14} /> ממתינים {g.count}</span>
        <span className="chip flare"><UserX size={14} /> לא מגיעים {g.declined}</span>
      </div>
      {/* Who hasn't answered, without opening the list (Batch 5 follow-up). */}
      <div className="muted small" id="reconfirm-names" style={{ marginTop: 6 }}>עוד לא אישרו: {namesLine(g.names)}</div>
    </>);
  }
  if (g.kind === "bench") {
    return box(<>
      {head(<Btn className="sm" onClick={() => open("teams")}>לשיבוץ</Btn>)}
      <div className="muted small" style={{ marginTop: 4 }}>{g.names.join(", ")} · לא מספיק למגרש מלא נוסף — שבצו או פתחו מגרש חסר</div>
    </>);
  }
  if (g.kind === "held") {
    return box(<>{head(<Btn className="ghost sm" onClick={() => open("queue")}>לרשימה</Btn>)}<div className="muted small" style={{ marginTop: 4 }}>{g.names.join(", ")}</div></>);
  }
  if (g.kind === "sub") {
    return box(head(<Btn className="sm" onClick={() => goArea?.("club")}>קביעת מועד</Btn>));
  }
  // People lists: shown in place when few; otherwise one line + the full list.
  const moneyKind = ["cancels", "items", "pays"].includes(g.kind);
  if (moneyKind && !money) {
    // Not the assistant's to resolve: visibly different (no buttons, lock).
    return (
      <motion.div layout className="slab tight row" id={g.id} data-restricted="true" style={{ opacity: 0.8, borderStyle: "dashed", flexWrap: "wrap", rowGap: 4 }}>
        <span className="chip" style={{ minWidth: 34, justifyContent: "center" }}>{g.count}</span>
        <b className="grow" style={{ minWidth: 0, fontWeight: 600 }}>{g.title}</b>
        <span className="muted small row" style={{ gap: 4 }}><Lock size={13} /> ממתין למנהל הראשי</span>
      </motion.div>
    );
  }
  // Payments: the oldest two stay one tap away even when the list is long.
  if (g.kind === "pays" && g.rows.length > INLINE_MAX) {
    return list(<>
      <div style={{ padding: "0 4px" }}>{head(<Btn className="sm" onClick={() => open("payments")}>כל התשלומים</Btn>)}</div>
      <div className="stack" style={{ gap: 8 }}>{g.rows.slice(0, 2).map((p) => <PayCard key={p.id} p={p} />)}</div>
      <button className="btn ghost sm block" onClick={() => open("payments")} id="payments-more">עוד {g.rows.length - 2} ממתינים לאישור</button>
    </>);
  }
  if (g.rows.length > INLINE_MAX) {
    const target = g.kind === "joins" ? null : "reviews";
    return box(head(<Btn className="sm" onClick={() => (target ? open(target) : goArea?.("players"))}>לטיפול</Btn>));
  }
  return list(<>
    <div style={{ padding: "0 4px" }}>{head(null)}</div>
    <div className="stack" style={{ gap: 8 }}>
      {g.kind === "joins" && g.rows.map((j) => <JoinCard key={j.id} j={j} />)}
      {g.kind === "pays" && g.rows.map((p) => <PayCard key={p.id} p={p} />)}
      {g.kind === "items" && g.rows.map((it) => <ItemCard key={it.id} it={it} />)}
      {g.kind === "cancels" && g.rows.map((c) => <CancelCard key={c.id} c={c} />)}
    </div>
  </>);
}

const namesLine = (names, max = 4) => (names.length > max ? `${names.slice(0, max).join(", ")} ועוד ${names.length - max}` : names.join(", "));

function JoinCard({ j }) {
  const { run } = useApp();
  return (
    <AlertCard tone="ice" icon={<UserPlus size={18} />} kicker="בקשת הצטרפות" title={j.full_name} sub={<><span dir="ltr">{localPhone(j.phone)}</span>{j.admin_note ? ` · ${j.admin_note}` : ""}</>} avatar={j.avatar_url}>
      <Btn className="primary sm grow" onClick={() => run(() => patch(`/api/admin/players/${j.id}`, { status: "active" }), { ok: `${j.full_name} אושר/ה 🎉` })}><Check size={16} /> אישור</Btn>
      <Btn className="ghost sm" onClick={() => run(() => patch(`/api/admin/players/${j.id}`, { status: "blocked" }), { ok: "הבקשה נדחתה" })}>דחייה</Btn>
    </AlertCard>
  );
}
function PayCard({ p }) {
  const { run } = useApp();
  return (
    <AlertCard tone="gold" icon={<Wallet size={18} />} kicker={`תשלום · ${shortDate(p.match_date)}`} title={p.player_name} sub={`${shekel(p.one_time_price)} · ${p.match_title}`} avatar={p.player_avatar_url}>
      <Btn className="primary sm grow" onClick={() => run(() => patch(`/api/admin/registrations/${p.id}`, { payment_confirmed: true }), { ok: "התשלום אושר" })}><Check size={16} /> שולם</Btn>
      <PaymentLinkButton registrationId={p.id} name={p.player_name} />
    </AlertCard>
  );
}
function ItemCard({ it }) {
  const { run } = useApp();
  return (
    <AlertCard tone="gold" icon={<Wallet size={18} />} kicker={`${it.kind === "double_payment" ? "שולם פעמיים" : "מחזור שנמחק"} · ${shortDate(it.match_date)}`} title={it.player_name}
      sub={it.kind === "double_payment"
        ? `שילם על ${it.match_title || "המחזור"} (${it.details?.paidWith === "credit" ? "בזיכוי" : shekel(it.amount)}) וגם את המנוי שמכסה אותו. שום דבר לא הוחזר אוטומטית — החליטו.`
        : `שילם ${shekel(it.amount)} על ${it.match_title || "מחזור"} — המחזור נמחק. שום דבר לא הוחזר אוטומטית.`}>
      <Btn className="sm grow" onClick={() => run(() => post(`/api/admin/financial-items/${it.id}/resolve`, { credit: true }), { ok: `ניתן זיכוי ל${it.player_name}` })}><Gift size={16} /> זיכוי</Btn>
      <Btn className="ghost sm grow" onClick={() => run(() => post(`/api/admin/financial-items/${it.id}/resolve`, { credit: false, note: "טופל מחוץ לאפליקציה" }), { ok: "סומן כמטופל" })}>טופל בחוץ</Btn>
    </AlertCard>
  );
}
function CancelCard({ c }) {
  const { run } = useApp();
  return (
    <AlertCard tone="flare" icon={<CircleAlert size={18} />}
      kicker={`${c.reconfirm_state === "declined" ? "לא מגיע במועד החדש" : "ביטול"} · ${shortDate(c.match_date)}`}
      title={c.player_name} avatar={c.player_avatar_url}
      sub={<>
        <span className={`chip ${moneyTone(c)}`} style={{ marginInlineEnd: 6 }}>{moneyLabel(c)}</span>
        {c.cancellation_reason}
        {c.reconfirm_state === "declined" && <div>המועד השתנה — זה לא ביטול של השחקן. {c.payment_confirmed && !c.is_monthly_member ? "מומלץ זיכוי." : ""}</div>}
      </>}>
      <Btn className="sm grow" onClick={() => run(() => patch(`/api/admin/registrations/${c.id}`, { cancellation_review: "אושר זיכוי", credited: true }), { ok: "ניתן זיכוי" })}><Gift size={16} /> זיכוי</Btn>
      <Btn className="ghost sm grow" onClick={() => run(() => patch(`/api/admin/registrations/${c.id}`, { cancellation_review: "טופל ללא זיכוי" }), { ok: "סומן כמטופל" })}>בלי זיכוי</Btn>
    </AlertCard>
  );
}

// The full list of money decisions (when there are too many to show in place).
function ReviewSheet({ open, onClose }) {
  const { admin } = useApp();
  return (
    <Sheet open={open} onClose={onClose} kicker="דורש טיפול" title="ביטולים ותשלומים לטיפול">
      <div className="stack">
        {(admin.pendingCancellations || []).map((c) => <CancelCard key={c.id} c={c} />)}
        {(admin.financialItems || []).map((it) => <ItemCard key={it.id} it={it} />)}
        {!(admin.pendingCancellations || []).length && !(admin.financialItems || []).length && <p className="muted center">הכל טופל 👌</p>}
      </div>
    </Sheet>
  );
}

// What the player had paid, for deciding on a cancellation (N-C01).
function moneyLabel(c) {
  if (c.is_monthly_member) return "מנוי";
  if (c.paid_with_credit) return "שילם בזיכוי";
  if (c.payment_confirmed) return `שילם ${shekel(c.one_time_price)}`;
  return c.payment_link_sent_at ? "ממתין לאישור תשלום" : "לא שילם";
}
const moneyTone = (c) => (c.is_monthly_member ? "volt" : c.payment_confirmed ? "gold" : "");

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
function ReconfirmSheet({ open, bundle, onClose }) {
  const { run, confirm } = useApp();
  const m = bundle.match;
  const asked = bundle.registrations.filter((r) => r.reconfirm_state);
  const active = (r) => ["attending", "payment_pending", "standby"].includes(r.status);
  const confirmed = asked.filter((r) => r.reconfirm_state === "confirmed" && active(r));
  const pending = asked.filter((r) => r.reconfirm_state === "pending" && active(r));
  const declined = asked.filter((r) => r.reconfirm_state === "declined");
  const overdue = m.reconfirm_deadline && new Date(m.reconfirm_deadline) < new Date();
  const teamOf = (r) => findAssignment(bundle, r.player_id)?.team;
  const release = (body, ok) => run(() => post(`/api/admin/matches/${m.id}/reconfirm/release`, body), { ok, reload: false });
  return (
    <Sheet open={open} onClose={onClose} kicker="אישורי הגעה למועד החדש" title={`${pending.length} עוד לא אישרו`}>
      <div className="stack" id="reconfirm-sheet">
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
    </div>
    </Sheet>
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
  const { run, loadAdmin, adminSel, confirm, data, admin } = useApp();
  const isFullAdmin = data.user.role === "admin";
  const offerPush = useOfferPush();
  // New rounds start from the club's current price (its latest round).
  const blank = { title: "", match_date: nextSunday(), starts_at: "21:30", location: "", teams_per_pitch: 3, players_per_team: 5, one_time_price: Number(admin?.fixtures?.[0]?.one_time_price ?? 39), banner: "", open_members: false, open_ones: false };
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
      const r = await run(() => post("/api/admin/matches", { title: f.title || `מחזור ${displayDate(f.match_date)}`, matchDate: f.match_date, startsAt: f.starts_at, location: f.location, teamsPerPitch: f.teams_per_pitch, playersPerTeam: f.players_per_team, ...(isFullAdmin ? { oneTimePrice: f.one_time_price } : {}), banner: f.banner || null, membersCanRegister: f.open_members, oneTimersCanRegister: f.open_ones }), { reloadAdmin: false });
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
          <span><b>קבוצות במגרש</b></span><Stepper value={f.teams_per_pitch} onChange={set("teams_per_pitch")} min={2} max={6} label="קבוצות במגרש" />
        </div>
        <div className="row between wrap">
          <span><b>שחקנים בקבוצה</b></span><Stepper value={f.players_per_team} onChange={set("players_per_team")} min={1} max={11} label="שחקנים בקבוצה" />
        </div>
        <div className="chip volt" style={{ justifySelf: "start" }}>מגרש מלא = {f.teams_per_pitch * f.players_per_team} שחקנים · מגרשים נפתחים אוטומטית</div>
        {isFullAdmin
          ? <Field label="מחיר לחד־פעמי (₪)" type="number" inputMode="numeric" value={f.one_time_price} onChange={(v) => set("one_time_price")(Number(v))} />
          : <div className="muted small">מחיר לחד־פעמי: {shekel(f.one_time_price)} (המחיר של המועדון — משנה המנהל הראשי)</div>}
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
