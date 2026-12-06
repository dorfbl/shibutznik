import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Lock, Pause, Play, Plus, RotateCcw, Trash2, Volume2, VolumeX, Radio, Swords } from "lucide-react";
import { api, del, patch, post } from "../lib/api.js";
import { haptic, useApp } from "../lib/store.jsx";
import { Avatar, Btn, Empty, Flip, Reveal, Seg, Sheet, Shirt, burst, isDark } from "../ui/kit.jsx";
import { findAssignment } from "../lib/rules.js";

export function LiveScreen() {
  const { data, isStaff } = useApp();
  const bundle = data.activeMatch;
  const status = bundle?.match?.status;
  const mine = findAssignment(bundle, data.user.id);
  const open = ["teams_published", "finished"].includes(status);
  const pitches = isStaff ? bundle?.pitches || [] : mine ? [mine.pitch] : [];
  const [pitchId, setPitchId] = useState(mine?.pitch.id || pitches[0]?.id);

  if (!open || !pitches.length) {
    return (
      <div className="screen">
        <MatchClock />
        <Reveal i={1} className="slab">
          <Empty icon={<Radio size={30} />}
            title={!open ? (status === "stats_published" ? "המחזור נסגר" : "הלייב ייפתח עם פרסום ההרכבים") : "אתה לא משובץ במחזור הזה"}
            text={!open ? "ברגע שההרכבים יתפרסמו, כל מי שמשחק יוכל לתעד משחקים ושערים בזמן אמת" : "רק שחקני המגרש מתעדים את התוצאות שלו"} />
        </Reveal>
      </div>
    );
  }
  return (
    <div className="screen">
      <MatchClock />
      {pitches.length > 1 && <Seg value={pitchId} onChange={setPitchId} options={pitches.map((p) => [p.id, p.label])} />}
      <PitchLive key={pitchId || pitches[0].id} pitchId={pitchId || pitches[0].id} readOnly={status === "finished"} />
    </div>
  );
}

function PitchLive({ pitchId, readOnly }) {
  const { toast, celebrate, data } = useApp();
  const [state, setState] = useState(null);
  const [picking, setPicking] = useState(false);
  const [goalFor, setGoalFor] = useState(null);
  // silent: background polls don't toast (the offline bar covers no-network).
  const load = useCallback(async ({ silent = false } = {}) => {
    try {
      const next = await api(`/api/pitches/${pitchId}/games`);
      setState((cur) => (cur && JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
    } catch (e) { if (!silent) toast(e.message, "error"); }
  }, [pitchId, toast]);
  useEffect(() => {
    load();
    // Other phones on the pitch record too — keep this one in step, and
    // catch up at once when the phone comes back to the app.
    const poll = () => { if (document.visibilityState === "visible") load({ silent: true }); };
    const t = setInterval(poll, 8000);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => { clearInterval(t); window.removeEventListener("focus", poll); document.removeEventListener("visibilitychange", poll); };
  }, [load]);
  if (!state) return <div className="slab center muted">טוען…</div>;

  // The pitch endpoint carries names only — photos come from the club roster.
  const photo = new Map((data.players || []).map((p) => [p.id, p.avatar_url]));
  const teams = state.teams.map((t) => ({ ...t, players: t.players.map((p) => ({ ...p, avatar_url: photo.get(p.id) })) }));
  const team = (id) => teams.find((t) => t.id === id);
  const games = [...state.games].reverse();
  const current = games[0];
  const goalsOf = (g) => state.goals.filter((x) => x.game_id === g.id);

  async function act(fn, ok) {
    try { await fn(); await load(); if (ok) toast(ok); return true; } catch (e) { toast(e.message, "error"); if (e.status === 409) await load(); return false; }
  }
  async function scored(teamObj, scorerId, assistId, ownGoal, clientKey) {
    try {
      // expectLatest: if another phone has started a newer game, the server
      // refuses instead of putting this goal into the previous one.
      await post(`/api/pitches/${pitchId}/games/${current.id}/goals`, ownGoal ? { ownGoal: true, teamId: teamObj.id, expectLatest: true, clientKey } : { scorerId, assistId: assistId || undefined, expectLatest: true, clientKey });
      setGoalFor(null);
      const name = ownGoal ? "שער עצמי" : teamObj.players.find((p) => p.id === scorerId)?.full_name;
      celebrate("גוֹל!", teamObj.color_hex, `${name} · ${teamObj.color_name}`);
      burst(teamObj.color_hex);
      await load();
    } catch (e) {
      toast(e.message, "error");
      if (e.status === 409) { setGoalFor(null); await load(); }
    }
  }

  return (
    <>
      {readOnly && <div className="chip" style={{ justifySelf: "start" }}><Lock size={14} /> המשחק הסתיים · צפייה בלבד</div>}
      {current ? (
        <Reveal className="slab" key={current.id}>
          <div className="row between" style={{ marginBottom: 10 }}>
            <span className="kicker">{!readOnly && <span className="pulse-dot" />} משחק {state.games.length} · {state.pitch.label}</span>
            {!readOnly && <button className="btn primary xs" onClick={() => setPicking(true)}><Plus size={14} /> משחק חדש</button>}
          </div>
          <Scoreboard game={current} a={team(current.team_a_id)} b={team(current.team_b_id)} />
          {!readOnly && (
            <div className="goal-pad" style={{ marginTop: 16 }}>
              {[team(current.team_a_id), team(current.team_b_id)].map((t) => t && (
                <button key={t.id} style={{ "--team": t.color_hex }} onClick={() => { haptic(10); setGoalFor(t); }}>
                  <Shirt color={t.color_hex} size={36} />
                  <span>גול ל{t.color_name}</span>
                </button>
              ))}
            </div>
          )}
          {current.team_a_goals === current.team_b_goals && (
            <Penalties game={current} a={team(current.team_a_id)} b={team(current.team_b_id)} readOnly={readOnly}
              onPick={(id) => act(() => patch(`/api/pitches/${pitchId}/games/${current.id}`, { penaltyWinnerId: id }), id ? "המנצחת בפנדלים נקבעה" : undefined)} />
          )}
          <GoalList goals={goalsOf(current)} teams={teams} readOnly={readOnly}
            onDelete={(g) => act(() => del(`/api/pitches/${pitchId}/games/${current.id}/goals/${g.id}`))} />
          {!readOnly && (
            <button className="btn ghost xs" style={{ marginTop: 10 }} onClick={() => { if (confirm("למחוק את המשחק הזה וכל השערים שלו?")) act(() => del(`/api/pitches/${pitchId}/games/${current.id}`), "המשחק נמחק"); }}>
              <Trash2 size={13} /> מחיקת משחק
            </button>
          )}
        </Reveal>
      ) : (
        <Reveal className="slab">
          <Empty icon={<Swords size={30} />} title="עוד לא התחיל אף משחק" text={readOnly ? "" : "בחרו שתי קבוצות ויאללה"}>
            {!readOnly && <button className="btn primary" onClick={() => setPicking(true)}><Plus size={18} /> משחק ראשון</button>}
          </Empty>
        </Reveal>
      )}

      {games.length > 1 && (
        <Reveal i={1} className="slab">
          <div className="kicker">משחקים קודמים</div>
          <div className="list">
            {games.slice(1).map((g, i) => {
              const a = team(g.team_a_id); const b = team(g.team_b_id);
              if (!a || !b) return null;
              return (
                <div className="li" key={g.id} style={{ minHeight: 52 }}>
                  <span className="num" style={{ fontSize: 18 }}>{games.length - 1 - i}</span>
                  <span className="grow row" style={{ gap: 6 }}><Shirt color={a.color_hex} size={22} />{a.color_name}</span>
                  <span style={{ fontFamily: "var(--font-display)", fontSize: 26, direction: "ltr" }}>{g.team_b_goals} : {g.team_a_goals}</span>
                  <span className="grow row" style={{ gap: 6, justifyContent: "flex-end" }}>{b.color_name}<Shirt color={b.color_hex} size={22} /></span>
                  {g.penalty_winner_id && <span className="chip gold">פנ׳ {team(g.penalty_winner_id)?.color_name}</span>}
                </div>
              );
            })}
          </div>
        </Reveal>
      )}

      <NewGameSheet open={picking} teams={teams} onClose={() => setPicking(false)}
        onCreate={async (a, b, clientKey) => {
          // afterGameId: the game this phone is showing. If another phone
          // kicked off meanwhile, the server says so (409) instead of making
          // a second game; the same pairing just joins the game already started.
          await act(() => post(`/api/pitches/${pitchId}/games`, { teamAId: a, teamBId: b, afterGameId: current?.id ?? null, clientKey }), "יאללה, שורקים!");
          setPicking(false);
        }} />
      <GoalSheet team={goalFor} other={current && goalFor ? team(goalFor.id === current.team_a_id ? current.team_b_id : current.team_a_id) : null}
        onClose={() => setGoalFor(null)} onScore={scored} />
    </>
  );
}

function Scoreboard({ game, a, b }) {
  if (!a || !b) return null;
  return (
    <div className="scoreboard">
      <div className="side"><Shirt color={a.color_hex} size={58} /><span className="tname">{a.color_name}</span></div>
      <div className="row" style={{ gap: 8, direction: "ltr" }}>
        <Flip value={game.team_b_goals} className="score" />
        <span className="vs">:</span>
        <Flip value={game.team_a_goals} className="score" />
      </div>
      <div className="side"><Shirt color={b.color_hex} size={58} /><span className="tname">{b.color_name}</span></div>
    </div>
  );
}

function Penalties({ game, a, b, onPick, readOnly }) {
  if (!a || !b) return null;
  if (readOnly) {
    const w = [a, b].find((t) => t.id === game.penalty_winner_id);
    return w ? <div className="chip gold" style={{ marginTop: 12 }}>הוכרע בפנדלים · {w.color_name}</div> : null;
  }
  return (
    <div className="slab flat tight" style={{ marginTop: 14, background: "var(--gold-dim)", borderColor: "transparent" }}>
      <div className="row between wrap">
        <b style={{ color: "var(--gold)" }}>תיקו · הוכרע בפנדלים?</b>
        <div className="row" style={{ gap: 6 }}>
          <button className={`chip ${!game.penalty_winner_id ? "on" : ""}`} onClick={() => onPick(null)}>לא</button>
          {[a, b].map((t) => (
            <button key={t.id} className={`chip ${game.penalty_winner_id === t.id ? "on" : ""}`} onClick={() => onPick(t.id)}>
              <span className="swatch" style={{ background: t.color_hex }} />{t.color_name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function GoalList({ goals, teams, onDelete, readOnly }) {
  if (!goals.length) return null;
  return (
    <div className="list" style={{ marginTop: 12 }}>
      <AnimatePresence initial={false}>
        {goals.map((g) => {
          const t = teams.find((x) => x.id === g.team_id);
          return (
            <motion.div key={g.id} layout initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, height: 0 }} className="li" style={{ minHeight: 50 }}>
              <span className="chip" style={{ background: t?.color_hex, color: isDark(t?.color_hex) ? "#fff" : "#000" }}>⚽</span>
              <span className="grow"><b>{g.own_goal ? `שער עצמי · לטובת ${t?.color_name}` : g.scorer_name}</b>{g.assist_name && <small>בישול: {g.assist_name}</small>}</span>
              {!readOnly && <button className="btn ghost xs icon" aria-label="מחיקת שער" onClick={() => onDelete(g)}><Trash2 size={13} /></button>}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

function NewGameSheet({ open, teams, onClose, onCreate }) {
  const [sel, setSel] = useState([]);
  // One key per opening: a retried or double-sent kick-off from this sheet
  // returns the same game.
  const key = useRef("");
  useEffect(() => { if (open) { setSel([]); key.current = newKey(); } }, [open]);
  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length === 2 ? [s[1], id] : [...s, id]));
  return (
    <Sheet open={open} onClose={onClose} kicker="משחק חדש" title="מי עולה לשחק?">
      <div className="stack lg">
        <div className="row wrap" style={{ justifyContent: "center", gap: 14 }}>
          {teams.map((t) => {
            const on = sel.includes(t.id);
            return (
              <motion.button key={t.id} whileTap={{ scale: 0.9 }} animate={{ scale: on ? 1.08 : 1, y: on ? -6 : 0 }} onClick={() => { haptic(8); toggle(t.id); }}
                style={{ display: "grid", justifyItems: "center", gap: 6, padding: 12, borderRadius: 22, background: on ? "var(--volt-dim)" : "var(--bg-2)", border: `2px solid ${on ? "var(--volt)" : "var(--edge)"}`, minWidth: 100 }}>
                <Shirt color={t.color_hex} size={60} />
                <b>{t.color_name}</b>
              </motion.button>
            );
          })}
        </div>
        <Btn className="primary block big-cta" disabled={sel.length !== 2} onClick={() => onCreate(sel[0], sel[1], key.current)}>שריקת פתיחה</Btn>
      </div>
    </Sheet>
  );
}

function GoalSheet({ team, other, onClose, onScore }) {
  const [scorer, setScorer] = useState(null);
  // One key per goal being entered: a retry after a timeout never records it twice.
  const key = useRef("");
  useEffect(() => { setScorer(null); key.current = newKey(); }, [team]);
  if (!team) return <Sheet open={false} onClose={onClose} />;
  const players = team.players;
  return (
    <Sheet open={Boolean(team)} onClose={onClose} kicker={`גול ל${team.color_name}`} title={scorer ? "מי בישל?" : "מי הבקיע?"}>
      <div className="stack lg">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))", gap: 10 }}>
          {players.filter((p) => p.id !== scorer).map((p, i) => (
            <motion.button key={p.id} initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.03 }} whileTap={{ scale: 0.9 }}
              onClick={() => { haptic(10); if (!scorer) setScorer(p.id); else onScore(team, scorer, p.id, false, key.current); }}
              style={{ display: "grid", justifyItems: "center", gap: 6, padding: "12px 6px", borderRadius: 20, background: "var(--bg-2)", border: "1px solid var(--edge)" }}>
              <Avatar name={p.full_name} src={p.avatar_url} size="lg" team={team.color_hex} />
              <b style={{ fontSize: 13 }}>{p.full_name}</b>
            </motion.button>
          ))}
        </div>
        {scorer
          ? <Btn className="primary block" onClick={() => onScore(team, scorer, null, false, key.current)}>בלי בישול</Btn>
          : <button className="btn ghost block" onClick={() => onScore(team, null, null, true, key.current)}>שער עצמי של {other?.color_name} לטובת {team.color_name}</button>}
      </div>
    </Sheet>
  );
}

/* ─── Match clock: wall-clock deadline, persisted, whistle at 1:00, horn at 0 ─── */
const CLOCK_KEY = "sq:clock";
const sounds = {};
let audioCtx;
function unlockAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  audioCtx = audioCtx || new Ctx();
  if (audioCtx.state === "suspended") audioCtx.resume();
  for (const [k, file] of Object.entries({ whistle: "/final whistle.mp3", horn: "/nba-horn.mp3" })) {
    sounds[k] = sounds[k] || fetch(encodeURI(file)).then((r) => r.arrayBuffer()).then((b) => audioCtx.decodeAudioData(b)).catch(() => null);
  }
  return audioCtx;
}
async function play(name) {
  const ctx = unlockAudio(); const buf = await sounds[name];
  if (!ctx || !buf) return;
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start();
}
function loadClock() { try { return JSON.parse(localStorage.getItem(CLOCK_KEY) || "{}"); } catch { return {}; } }

export function MatchClock() {
  const saved = useRef(loadClock()).current;
  const [minutes, setMinutes] = useState(saved.minutes || 7);
  const [deadline, setDeadline] = useState(saved.deadline || null);
  const [remaining, setRemaining] = useState(() => (saved.deadline ? Math.max(0, Math.round((saved.deadline - Date.now()) / 1000)) : saved.remaining ?? (saved.minutes || 7) * 60));
  const [muted, setMuted] = useState(Boolean(saved.muted));
  const cues = useRef({ whistle: false, horn: false });
  useEffect(() => { localStorage.setItem(CLOCK_KEY, JSON.stringify({ minutes, deadline, remaining, muted })); }, [minutes, deadline, remaining, muted]);
  useEffect(() => {
    if (!deadline) return undefined;
    const tick = () => {
      const left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 60 && left > 0 && !cues.current.whistle) { cues.current.whistle = true; if (!muted) play("whistle"); haptic([60, 60, 60]); }
      if (left === 0) { if (!cues.current.horn && !muted) play("horn"); cues.current.horn = true; haptic([200, 80, 200]); setDeadline(null); }
    };
    tick();
    const t = setInterval(tick, 250);
    const vis = () => tick();
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [deadline, muted]);
  const running = Boolean(deadline);
  const mm = String(Math.floor(remaining / 60)).padStart(2, "0");
  const ss = String(remaining % 60).padStart(2, "0");
  return (
    <Reveal className={`slab timer ${remaining <= 60 && remaining > 0 ? "warn" : ""}`}>
      <div className="row between" style={{ width: "100%" }}>
        <span className="kicker">שעון משחק</span>
        <button className="btn ghost xs icon" onClick={() => setMuted(!muted)} aria-label={muted ? "הפעלת צליל" : "השתקה"}>{muted ? <VolumeX size={14} /> : <Volume2 size={14} />}</button>
      </div>
      <Flip value={`${mm}:${ss}`} className="clock-face" />
      <div className="row">
        <button className="btn icon" onClick={() => { setDeadline(null); setRemaining(minutes * 60); cues.current = { whistle: false, horn: false }; }} aria-label="איפוס"><RotateCcw size={20} /></button>
        <motion.button whileTap={{ scale: 0.92 }} className="btn primary" style={{ minWidth: 150, minHeight: 60, fontSize: 20 }}
          onClick={() => {
            unlockAudio();
            if (running) { setDeadline(null); }
            else {
              const left = remaining || minutes * 60;
              if (!remaining) cues.current = { whistle: false, horn: false };
              setRemaining(left); setDeadline(Date.now() + left * 1000);
            }
          }}>
          {running ? <><Pause size={22} /> עצירה</> : <><Play size={22} /> {remaining === minutes * 60 ? "התחלה" : "המשך"}</>}
        </motion.button>
        {!running && (
          <div className="stepper">
            <button onClick={() => { const m = Math.max(1, minutes - 1); setMinutes(m); setRemaining(m * 60); }}>−</button>
            <output style={{ fontSize: 22 }}>{minutes}′</output>
            <button onClick={() => { const m = Math.min(30, minutes + 1); setMinutes(m); setRemaining(m * 60); }}>+</button>
          </div>
        )}
      </div>
    </Reveal>
  );
}

function newKey() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
