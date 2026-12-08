import React, { useEffect, useState } from "react";
import { motion } from "motion/react";
import { BellRing, CalendarClock, CalendarDays, Check, Clock, Crown, CreditCard, ExternalLink, Flag, Lock, MapPin, Megaphone, Sparkles, X } from "lucide-react";
import { api, post } from "../lib/api.js";
import { useApp } from "../lib/store.jsx";
import { Btn, Flip, Jersey, Path, Reveal, SeatRing, SwipeCommit, burst, Shirt } from "../ui/kit.jsx";
import { canRegister, cancelConsequences, closedReason, findAssignment, isRoundOver, myPath, teamsVisible, LIVE_REG, SEAT } from "../lib/rules.js";
import { dayNum, hhmm, monthDay, monthLabel, shekel, shortDate, HE_DAYS_SHORT, parts } from "../lib/format.js";
import { PlayerStatsSheet } from "./Stats.jsx";
import { pushState, enablePush } from "./Profile.jsx";

export function HomeScreen({ goTab }) {
  const { data } = useApp();
  const bundle = data.activeMatch;
  const user = data.user;
  return (
    <div className="screen">
      <PushCard />
      {data.payment && <PaymentCard payment={data.payment} />}
      {bundle ? <FixtureTicket bundle={bundle} user={user} /> : (
        <Reveal className="slab center" id="home-no-round"><h2 className="title md">אין מחזור פתוח</h2>
          {["admin", "stats_admin"].includes(user.role)
            ? <><p className="muted">פתחו מחזור חדש — השחקנים יראו אותו כאן.</p><button className="btn primary" onClick={() => goTab("admin")}>לפתיחת מחזור</button></>
            : <p className="muted">כשהמנהל יפתח מחזור חדש הוא יופיע כאן.</p>}
        </Reveal>
      )}
      {bundle && <MyTeam bundle={bundle} user={user} goTab={goTab} />}
      {data.subscription && <SubscriptionCard sub={data.subscription} user={user} />}
      <Career user={user} />
    </div>
  );
}

/* ─── The ticket ─── */
function FixtureTicket({ bundle, user }) {
  const { run, confirm, celebrate, toast } = useApp();
  const match = bundle.match;
  const reg = bundle.registrations?.find((r) => r.player_id === user.id);
  const open = canRegister(match, user);
  const signedUp = LIVE_REG.includes(reg?.status);
  const path = myPath(reg, user, bundle);
  // Seated players can't cancel themselves once games are being recorded (N-E03).
  const locked = bundle.gamesStarted && SEAT.includes(reg?.status);
  const moved = Boolean(match.previous_match_date);
  const askReconfirm = reg?.reconfirm_state === "pending" && signedUp;
  const over = isRoundOver(match.status);

  async function register(attending) {
    const before = reg?.status;
    const res = await run(() => post(`/api/matches/${match.id}/register`, { attending }));
    if (!res) return;
    if (!attending) { toast("סימנת שלא תגיע. נתראה בפעם הבאה"); return; }
    const mineNow = res.registrations?.find((r) => r.player_id === user.id);
    if (mineNow?.status === "attending" && before !== "attending") { celebrate("בפנים!", "var(--volt)", "המקום שלך שמור"); burst(); }
    else if (mineNow?.status === "payment_pending") { celebrate("יש מקום!", "#ffc233", "נשאר רק לשלם"); burst("#ffc233"); }
    else if (res.match?.status === "draft" && res.queue && res.queue.seated === 0) toast(`נרשמת! המגרש נפתח כשיהיו ${res.queue.capacity} נרשמים (${res.queue.registered}/${res.queue.capacity})`);
    else toast("נרשמת! אתה ברשימת ההמתנה");
  }
  async function cancel() {
    const reason = await confirm({ kicker: "ביטול השתתפות", title: "לבטל את ההגעה?", text: cancelConsequences(reg, user, bundle), input: "סיבה (לא חובה)", danger: true, confirmLabel: "החליקו לביטול" });
    if (reason === false) return;
    await run(() => post(`/api/matches/${match.id}/cancel`, { reason: typeof reason === "string" ? reason : "" }), { ok: "הביטול נשלח" });
  }
  async function reconfirm(attending) {
    if (!attending) {
      const ok = await confirm({
        kicker: "המחזור נדחה", title: "לא יכול במועד החדש?",
        text: `המקום שלך ישוחרר. זה לא ביטול שלך — המועד השתנה.${reg?.payment_confirmed && !user.is_monthly_member ? "\nשילמת: המנהל יחליט על זיכוי. שום דבר לא מוחזר אוטומטית." : ""}`,
        danger: true, swipe: false, confirmLabel: "לא אגיע במועד החדש", cancelLabel: "חזרה"
      });
      if (!ok) return;
    }
    await run(() => post(`/api/matches/${match.id}/reconfirm`, { attending }), { ok: attending ? "מעולה — אישרת הגעה למועד החדש" : "עדכנו את המנהל" });
  }

  // Seat ring only when the roster is public (otherwise we don't know the count).
  const roster = bundle.roster;
  const capacity = Number(match.teams_per_pitch) * Number(match.players_per_team) * Math.max(1, bundle.pitches.length);
  const playing = roster ? roster.filter((r) => r.playing).sort((a, b) => new Date(a.requested_at) - new Date(b.requested_at)) : null;
  const myPos = playing ? playing.findIndex((r) => r.player_id === user.id) + 1 : 0;
  const waiting = roster ? roster.filter((r) => !r.playing).sort((a, b) => new Date(a.requested_at) - new Date(b.requested_at)) : [];
  const myWait = waiting.findIndex((r) => r.player_id === user.id) + 1;

  return (
    <Reveal className="ticket" id="home-fixture">
      <div className="ticket-main">
        <div className="row between">
          <span className="kicker"><CalendarDays size={13} /> {over ? "המחזור האחרון" : "המחזור הבא"}</span>
          <span className={`chip ${match.status === "teams_published" ? "flare" : "volt"}`}>
            {match.status === "teams_published" && <span className="pulse-dot" />}
            {{ draft: "הרשמה", teams_draft: "בונים קבוצות", teams_published: "הרכבים בחוץ", finished: "הסתיים", stats_published: "תוצאות בחוץ" }[match.status]}
          </span>
        </div>
        <div className="when" style={{ marginTop: 8 }}>
          <Flip value={String(dayNum(match.match_date)).padStart(2, "0")} className="day" />
          <div className="meta">
            <div className="month">{monthDay(match.match_date)}</div>
            <div className="clock">
              <span><Clock size={15} /> {hhmm(match.starts_at)}</span>
              {match.location && <span><MapPin size={15} /> {match.location}</span>}
            </div>
          </div>
        </div>
        {moved && (
          <div className="banner" style={{ background: "var(--gold-dim)" }}>
            <CalendarClock size={18} style={{ flex: "none", color: "var(--gold)" }} />
            <span><b style={{ color: "var(--gold)" }}>המחזור נדחה</b> · היה <s>{monthDay(match.previous_match_date)} {hhmm(match.previous_starts_at)}{match.previous_location && match.previous_location !== match.location ? ` · ${match.previous_location}` : ""}</s></span>
          </div>
        )}
        {match.banner && <div className="banner"><Megaphone size={18} style={{ flex: "none" }} />{match.banner}</div>}
      </div>
      <div className="ticket-stub stack lg">
        <span className="notch-end" />
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="grow stack" style={{ gap: 4 }}>
            <div className={`title sm`} style={{ color: path.tone ? `var(--${path.tone})` : undefined }}>{path.headline}</div>
            <Path steps={path.steps} />
            <span className="muted small">{path.caption}</span>
            {/* Paid with a credit — visible in every state, not only once seated (N-C04). */}
            {signedUp && reg?.paid_with_credit && <span className="chip gold" style={{ justifySelf: "start" }}><Sparkles size={14} /> שולם בזיכוי</span>}
            {/* Before the first pitch fills there is no waiting list yet — only "x/15". */}
            {myWait > 0 && !(match.status === "draft" && bundle.queue?.seated === 0) && <span className="chip ice" style={{ justifySelf: "start" }}>#{myWait} בתור ההמתנה</span>}
          </div>
          {playing && signedUp && reg?.status !== "standby" && (
            <SeatRing total={capacity} filled={Math.min(playing.length, capacity)} mine={myPos} label="מקומות" />
          )}
        </div>

        {open && !signedUp && (
          <div className="stack">
            <SwipeCommit label="החליקו לשער — אני מגיע" onCommit={() => register(true)} />
            <button className="btn ghost sm" onClick={() => register(false)} style={{ justifySelf: "center" }}><X size={16} /> לא מגיע הפעם</button>
          </div>
        )}
        {askReconfirm && (
          <div className="slab tight stack" style={{ background: "var(--gold-dim)", borderColor: "transparent" }} id="reconfirm">
            <b>המחזור נדחה — מגיעים במועד החדש?</b>
            <span className="muted small">
              {monthDay(match.match_date)} {hhmm(match.starts_at)}{match.location ? ` · ${match.location}` : ""}
              {match.reconfirm_deadline ? ` · לאשר עד ${new Date(match.reconfirm_deadline).toLocaleString("he-IL", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}` : ""}
              {reg?.payment_confirmed && !user.is_monthly_member ? " · התשלום שלך נשמר" : ""}
            </span>
            <div className="row">
              <Btn className="primary grow" onClick={() => reconfirm(true)}><Check size={16} /> מגיע</Btn>
              <Btn className="ghost grow" onClick={() => reconfirm(false)}>לא יכול במועד החדש</Btn>
            </div>
          </div>
        )}
        {reg?.reconfirm_state === "confirmed" && signedUp && <div className="chip volt" style={{ justifySelf: "start" }}><Check size={14} /> אישרת הגעה למועד החדש</div>}
        {signedUp && locked && <div className="chip" style={{ justifySelf: "start" }}><Lock size={14} /> המשחקים התחילו — לביטול דברו עם המנהל</div>}
        {/* Closing registration stops new sign-ups, not cancelling: a registered
            player can cancel until games start (approved 2026-12-07). */}
        {signedUp && !over && !locked && !askReconfirm && <button className="btn danger sm" onClick={cancel} style={{ justifySelf: "start" }}>ביטול השתתפות</button>}
        {!open && !signedUp && <div className="chip" style={{ justifySelf: "start" }}>{over ? <Flag size={14} /> : <BellRing size={14} />} {closedReason(match, user)}</div>}
      </div>
    </Reveal>
  );
}

/* ─── Today's team ─── */
function MyTeam({ bundle, user, goTab }) {
  const { data } = useApp();
  const [stats, setStats] = useState(null);
  if (!teamsVisible(bundle.match.status)) return null;
  const mine = findAssignment(bundle, user.id);
  if (!mine) return null;
  const canPeek = data.settings?.player_stats_visible !== false;
  return (
    <Reveal i={1} className="slab cut" style={{ "--team": mine.team.color_hex, overflow: "hidden" }}>
      <div style={{ position: "absolute", insetInlineEnd: -30, top: -20, opacity: 0.18, transform: "rotate(-12deg)" }}><Shirt color={mine.team.color_hex} size={180} /></div>
      <div className="kicker">{isRoundOver(bundle.match.status) ? "שיחקת ב" : "היום אתה משחק ב"}</div>
      <div className="title" style={{ marginBottom: 12 }}>{mine.pitch.label} · <span style={{ textDecoration: `underline 6px ${mine.team.color_hex}`, textUnderlineOffset: 8 }}>{mine.team.color_name}</span></div>
      <div className="row wrap" style={{ gap: 8 }}>
        {mine.team.players.map((p, i) => (
          <motion.div key={p.id} initial={{ y: 30, opacity: 0, rotate: -6 }} animate={{ y: 0, opacity: 1, rotate: 0 }} transition={{ delay: 0.15 + i * 0.07, type: "spring", stiffness: 300, damping: 18 }}>
            <Jersey player={p} color={mine.team.color_hex} me={p.id === user.id} onClick={canPeek && p.id !== user.id ? () => setStats(p) : undefined} />
          </motion.div>
        ))}
      </div>
      <button className="btn sm" style={{ marginTop: 14 }} onClick={() => goTab(bundle.match.status === "teams_published" ? "live" : "squad")}>
        {bundle.match.status === "teams_published" ? "לתיעוד לייב" : "לכל ההרכבים"}
      </button>
      <PlayerStatsSheet player={stats} onClose={() => setStats(null)} />
    </Reveal>
  );
}

/* ─── Payment waiting ─── */
// Every open payment request, with what it's for, how much, and by when —
// one card, a direct link per request (N-G01). Round and subscription
// payments are separate lines so nobody confuses them.
function PaymentCard({ payment }) {
  const lines = [
    payment.match && {
      key: "match", label: "תשלום על המחזור", what: `${payment.match.title} · ${shortDate(payment.match.date)}`,
      amount: payment.match.amount, url: payment.match.url, cta: "לתשלום על המחזור"
    },
    payment.subscription && {
      key: "sub", label: "תשלום המנוי", what: `${monthLabel(payment.subscription.year, payment.subscription.month)} · ${payment.subscription.days} משחקים`,
      amount: payment.subscription.amount, url: payment.subscription.url, cta: "לתשלום המנוי",
      deadline: payment.subscription.deadline, overdue: payment.subscription.overdue
    }
  ].filter(Boolean);
  return (
    <Reveal className="slab" style={{ background: "linear-gradient(135deg, var(--gold-dim), var(--slab))", borderColor: "color-mix(in srgb, var(--gold) 40%, transparent)" }} id="home-payment">
      <div className="row">
        <motion.span animate={{ rotate: [0, -12, 12, 0] }} transition={{ repeat: Infinity, repeatDelay: 2, duration: 0.6 }}
          className="round-btn" style={{ background: "var(--gold)", color: "#1a1200", border: 0 }}><CreditCard size={20} /></motion.span>
        <div className="grow"><div className="kicker" style={{ color: "var(--gold)" }}>תשלום ממתין</div><b>{lines.length > 1 ? "יש לך שני תשלומים פתוחים" : lines[0]?.key === "sub" ? "נשאר לשלם על המנוי" : "נשאר רק לשלם כדי לסגור את המקום"}</b></div>
      </div>
      <div className="stack" style={{ marginTop: 12, gap: 10 }}>
        {lines.map((l) => (
          <div key={l.key} className="stack" style={{ gap: 6 }} data-payment={l.key}>
            <div className="row between">
              <span><b>{l.label}</b><div className="muted small">{l.what}{l.deadline ? ` · ${l.overdue ? "המועד עבר" : `עד ${new Date(l.deadline).toLocaleString("he-IL", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}`}` : ""}</div></span>
              <b className="num" style={{ fontSize: 26 }}>{shekel(l.amount)}</b>
            </div>
            {l.url
              ? <a className="btn primary block" href={l.url} target="_blank" rel="noreferrer">{l.cta} <ExternalLink size={16} /></a>
              : <span className="muted small">המנהל ישלח פרטי תשלום.</span>}
          </div>
        ))}
      </div>
      <p className="muted small" style={{ margin: "10px 0 0" }}>אחרי התשלום המנהל מאשר והסטטוס מתעדכן כאן.</p>
    </Reveal>
  );
}

/* ─── Monthly subscription ─── */
function SubscriptionCard({ sub, user }) {
  const { run, confirm, data } = useApp();
  const payUrl = data.payment?.subscription?.url || "";
  const mine = sub.mySignup;
  const credits = Number(user.credits || 0);
  const due = Math.max(sub.total_price - credits * sub.price_per_match, 0);
  return (
    <Reveal i={2} className="slab" id="home-subscription">
      <div className="slab-head">
        <div>
          <div className="kicker"><Crown size={13} /> מנוי חודשי</div>
          <div className="title md">{monthLabel(sub.year, sub.month)}</div>
        </div>
        <div style={{ textAlign: "end" }}>
          <Flip value={shekel(mine?.paid ? sub.total_price : due)} plain size={40} />
          <div className="muted small">{sub.match_dates.length} משחקים · {shekel(sub.price_per_match)} למשחק</div>
        </div>
      </div>
      <div className="hscroll" style={{ marginBottom: 14 }}>
        {sub.match_dates.map((d) => {
          const p = parts(d);
          return (
            <div key={d} className="kpi" style={{ minWidth: 64, textAlign: "center", padding: "8px 6px" }}>
              <small>{HE_DAYS_SHORT[p.weekday]}</small>
              <b style={{ fontSize: 32 }}>{shortDate(d)}</b>
            </div>
          );
        })}
      </div>
      {credits > 0 && !mine?.paid && <div className="chip gold" style={{ marginBottom: 12 }}><Sparkles size={14} /> {credits} זיכויים מקוזזים מהסכום</div>}
      {/* This month's membership vs next month's payment — two different things (D3). */}
      {!mine?.paid && (
        <div className="stack" style={{ gap: 4, marginBottom: 12 }} id="sub-status">
          {user.is_monthly_member && <span className="small"><Crown size={13} /> המנוי הנוכחי שלך פעיל{sub.payment_deadline && !sub.transition_at ? ` עד ${deadlineText(sub.payment_deadline)}` : ""}</span>}
          {sub.payment_deadline && !sub.transition_at && (
            <span className={`small ${sub.overdue ? "" : "muted"}`} style={sub.overdue ? { color: "var(--flare)", fontWeight: 700 } : undefined}>
              {sub.overdue ? "המועד לתשלום עבר" : `לשלם עד ${deadlineText(sub.payment_deadline)}${user.is_monthly_member ? " כדי להישאר מנוי" : ""}`}
            </span>
          )}
          {sub.transition_at && !user.is_monthly_member && <span className="small muted">המועד עבר — כרגע נרשמים כחד־פעמי. תשלום על החודש מחזיר את המנוי מיד.</span>}
        </div>
      )}
      {!mine && <SwipeCommit label="החליקו להצטרפות למנוי" icon={<Crown size={24} />} onCommit={() => run(() => post(`/api/subscriptions/${sub.id}/signup`), { ok: "נרשמת למנוי! קישור התשלום מופיע למעלה" })} />}
      {/* The way to pay is right here, not only in the payment card above (N-G01). */}
      {mine && !mine.paid && payUrl && <a className="btn primary block" style={{ marginBottom: 10 }} href={payUrl} target="_blank" rel="noreferrer">לתשלום המנוי · {shekel(due)} <ExternalLink size={16} /></a>}
      {mine && !mine.paid && (
        <div className="row between">
          <span className={`chip ${sub.overdue ? "flare" : "gold"}`}>{sub.overdue ? "באיחור — ממתין לתשלום" : "ממתין לתשלום"}</span>
          <button className="btn ghost sm" onClick={async () => {
            if (await confirm({ title: "לבטל את ההרשמה למנוי?", danger: true, swipe: false, confirmLabel: "ביטול הרשמה" })) {
              run(() => post(`/api/subscriptions/${sub.id}/cancel-signup`), { ok: "ההרשמה למנוי בוטלה" });
            }
          }}>ביטול הרשמה</button>
        </div>
      )}
      {mine?.paid && <div className="chip volt"><Crown size={14} /> מנוי פעיל — נרשמים בלי לשלם על כל מחזור</div>}
    </Reveal>
  );
}

const deadlineText = (v) => new Date(v).toLocaleString("he-IL", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });

/* ─── Career numbers ─── */
function Career({ user }) {
  const [stats, setStats] = useState(null);
  useEffect(() => { api(`/api/players/${user.id}/stats`).then(setStats).catch(() => {}); }, [user.id]);
  if (!stats) return null;
  const tiles = [["שערים", stats.totals.goals], ["בישולים", stats.totals.assists], ["הופעות", stats.totals.appearances]];
  return (
    <Reveal i={3} className="slab">
      <div className="kicker">הקריירה שלי</div>
      <div className="kpis" style={{ marginTop: 10 }}>
        {tiles.map(([label, value]) => (
          <div className="kpi good" key={label}><b><Flip value={value} plain /></b><small>{label}</small></div>
        ))}
      </div>
      {stats.history.length > 0 && (
        <div className="list" style={{ marginTop: 10 }}>
          {stats.history.slice(0, 4).map((h) => (
            <div className="li" key={h.match_id} style={{ minHeight: 52 }}>
              <span className="num" style={{ fontSize: 22 }}>{shortDate(h.match_date)}</span>
              <span className="chip"><span className="swatch" style={{ background: h.color_hex }} />{h.color_name}</span>
              <span className="grow muted small">{h.label}</span>
              {h.goals > 0 && <span className="chip volt">⚽ {h.goals}</span>}
              {h.assists > 0 && <span className="chip ice">🅰 {h.assists}</span>}
            </div>
          ))}
        </div>
      )}
    </Reveal>
  );
}

/* ─── Push opt-in ─── */
function PushCard() {
  const { toast, data } = useApp();
  const [state, setState] = useState("checking");
  useEffect(() => { pushState().then(setState); }, []);
  if (state !== "off" || localStorage.getItem("sq:push-dismissed")) return null;
  return (
    <Reveal className="slab tight row" style={{ borderColor: "color-mix(in srgb, var(--ice) 40%, transparent)" }}>
      <span className="round-btn" style={{ background: "var(--ice-dim)", color: "var(--ice)", border: 0 }}><BellRing size={20} /></span>
      <div className="grow"><b>לא לפספס כלום</b><div className="muted small">הרשמה נפתחה, הרכבים, תשלום — ישר לטלפון</div></div>
      <Btn className="sm primary" onClick={async () => { try { await enablePush(data.user); setState("on"); toast("התראות הופעלו"); } catch (e) { toast(e.message, "error"); } }}>הפעלה</Btn>
      <button className="btn ghost sm icon" aria-label="לא עכשיו" onClick={() => { localStorage.setItem("sq:push-dismissed", "1"); setState("dismissed"); }}><X size={16} /></button>
    </Reveal>
  );
}
