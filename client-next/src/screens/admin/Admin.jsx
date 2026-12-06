import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Check, CheckCircle2, ClipboardList, Crown, Flag, Megaphone, Pencil, Plus, Radio, Send, Shirt as ShirtIcon,
  Trash2, Trophy, UserPlus, Users, Wallet, CircleAlert, CalendarPlus, Shuffle, Eye, EyeOff, Gift
} from "lucide-react";
import { del, patch, post } from "../../lib/api.js";
import { useApp } from "../../lib/store.jsx";
import { Avatar, Btn, Field, Flip, Reveal, Seg, Sheet, Stepper, SwipeCommit, Toggle, burst } from "../../ui/kit.jsx";
import { STAGES, stageIndex, capacityOf } from "../../lib/rules.js";
import { dayNum, displayDate, hhmm, monthDay, shekel, shortDate, localPhone } from "../../lib/format.js";
import { QueueSheet } from "./Queue.jsx";
import { TeamsSheet } from "./Teams.jsx";
import { ResultsSheet } from "./Results.jsx";
import { PlayersPanel } from "./Players.jsx";
import { ClubPanel } from "./Club.jsx";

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
      <FixtureSheet open={sheet === "new" || sheet === "edit"} editing={sheet === "edit" ? bundle?.match : null} onClose={() => setSheet(null)} />
      <QueueSheet open={sheet === "queue"} onClose={() => setSheet(null)} />
      <TeamsSheet open={sheet === "teams"} onClose={() => setSheet(null)} />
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
        <RegistrationSwitches match={m} />
        <div className="kpis">
          <div className="kpi good"><b><Flip value={count(["attending"])} plain /></b><small>מאושרים</small></div>
          <div className="kpi"><b style={{ color: "var(--gold)" }}><Flip value={count(["payment_pending"])} plain /></b><small>לתשלום</small></div>
          <div className="kpi"><b style={{ color: "var(--ice)" }}><Flip value={count(["standby"])} plain /></b><small>המתנה</small></div>
        </div>
        <button className="btn block" onClick={() => open("queue")}><ClipboardList size={18} /> ניהול רשימת הנרשמים</button>
        <SwipeCommit label="החליקו לבניית קבוצות אוטומטית" icon={<Shuffle size={24} />} disabled={!seats}
          onCommit={async () => { const r = await run(() => post(`/api/admin/matches/${m.id}/autobalance`), { ok: "הקבוצות נבנו ⚡" }); if (r) open("teams"); }} />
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
      <div className="row" style={{ alignItems: "flex-end", marginBottom: 16 }}>
        <Flip value={String(dayNum(m.match_date)).padStart(2, "0")} size={64} />
        <div className="grow">
          <div className="kicker">{m.title} · {hhmm(m.starts_at)}</div>
          <div className="title sm">{monthDay(m.match_date)}</div>
        </div>
        <button className="btn ghost sm icon" onClick={() => open("edit")} aria-label="עריכת מחזור"><Pencil size={16} /></button>
      </div>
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

/* ─── Alerts: everything waiting on the admin, actionable in place ─── */
function Alerts() {
  const { admin, run, loadAdmin } = useApp();
  const joins = admin.pendingJoinRequests || [];
  const pays = admin.pendingPayments || [];
  const cancels = admin.pendingCancellations || [];
  const short = admin.understaffedTeams || [];
  if (!joins.length && !pays.length && !cancels.length && !short.length) {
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
          <Btn className="primary sm grow" onClick={() => run(() => patch(`/api/admin/registrations/${p.id}`, { payment_confirmed: true }), { ok: "התשלום אושר" })}><Check size={16} /> שולם</Btn>
          <PaymentLinkButton registrationId={p.id} name={p.player_name} />
        </AlertCard>
      ))}
      {cancels.map((c) => (
        <AlertCard key={c.id} tone="flare" icon={<CircleAlert size={18} />} kicker={`ביטול · ${shortDate(c.match_date)}`} title={c.player_name} sub={c.cancellation_reason} avatar={c.player_avatar_url}>
          <Btn className="sm grow" onClick={() => run(() => patch(`/api/admin/registrations/${c.id}`, { cancellation_review: "אושר זיכוי", credited: true }), { ok: "ניתן זיכוי" })}><Gift size={16} /> זיכוי</Btn>
          <Btn className="ghost sm grow" onClick={() => run(() => patch(`/api/admin/registrations/${c.id}`, { cancellation_review: "טופל ללא זיכוי" }), { ok: "סומן כמטופל" })}>בלי זיכוי</Btn>
        </AlertCard>
      ))}
      {short.length > 0 && (
        <AlertCard tone="flare" icon={<Users size={18} />} kicker="קבוצות חסרות" title={`${short.length} קבוצות חסרות שחקנים`} sub={short.map((t) => `${t.color_name} (${t.pitch_label}) −${t.needed}`).join(" · ")} />
      )}
    </div>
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
function FixtureSheet({ open, editing, onClose }) {
  const { run, loadAdmin, adminSel, confirm } = useApp();
  const offerPush = useOfferPush();
  const blank = { title: "", match_date: nextSunday(), starts_at: "21:30", location: "", teams_per_pitch: 3, players_per_team: 5, one_time_price: 39, banner: "" };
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
      const r = await run(() => post("/api/admin/matches", { title: f.title || `מחזור ${displayDate(f.match_date)}`, matchDate: f.match_date, startsAt: f.starts_at, location: f.location, teamsPerPitch: f.teams_per_pitch, playersPerTeam: f.players_per_team, oneTimePrice: f.one_time_price, banner: f.banner || null }), { reloadAdmin: false });
      if (r) { await loadAdmin({ matchId: r.match.id }); onClose(); burst(); }
    }
  }
  return (
    <Sheet open={open} onClose={onClose} kicker={editing ? "עריכה" : "מחזור חדש"} title={editing ? editing.title : "פותחים מחזור"}>
      <div className="stack lg">
        <Field label="שם המחזור" value={f.title} onChange={set("title")} />
        <div className="row">
          <div className="grow"><Field label="תאריך" type="date" value={f.match_date} onChange={set("match_date")} /></div>
          <div className="grow"><Field label="שעה" type="time" value={f.starts_at} onChange={set("starts_at")} /></div>
        </div>
        <Field label="מיקום" value={f.location} onChange={set("location")} />
        <div className="row between wrap">
          <span><b>קבוצות במגרש</b></span><Stepper value={f.teams_per_pitch} onChange={set("teams_per_pitch")} min={2} max={6} />
        </div>
        <div className="row between wrap">
          <span><b>שחקנים בקבוצה</b></span><Stepper value={f.players_per_team} onChange={set("players_per_team")} min={1} max={11} />
        </div>
        <div className="chip volt" style={{ justifySelf: "start" }}>מגרש מלא = {f.teams_per_pitch * f.players_per_team} שחקנים · מגרשים נפתחים אוטומטית</div>
        <Field label="מחיר לחד־פעמי (₪)" type="number" inputMode="numeric" value={f.one_time_price} onChange={(v) => set("one_time_price")(Number(v))} />
        <Field label="הודעה לשחקנים (באנר)" value={f.banner} onChange={set("banner")} />
        <Btn className="primary block big-cta" disabled={!f.match_date} onClick={save}>{editing ? "שמירה" : "פתיחת המחזור"}</Btn>
        {editing && (
          <Btn className="danger block" onClick={async () => {
            if (await confirm({ title: "למחוק את המחזור?", text: "כל ההרשמות, הקבוצות והתוצאות יימחקו לצמיתות.", danger: true, confirmLabel: "החליקו למחיקה" })) {
              adminSel.current.matchId = null;
              const r = await run(() => del(`/api/admin/matches/${editing.id}`), { ok: "המחזור נמחק" });
              if (r) onClose();
            }
          }}><Trash2 size={16} /> מחיקת המחזור</Btn>
        )}
      </div>
    </Sheet>
  );
}

function nextSunday() {
  const d = new Date();
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
