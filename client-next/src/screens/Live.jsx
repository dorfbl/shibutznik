import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Flag, Lock, Pause, Play, Plus, RotateCcw, Trash2, Undo2, Volume2, VolumeX, Radio, Swords } from "lucide-react";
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
  const current = pitches.find((p) => p.id === pitchId) ? pitchId : pitches[0].id;
  return (
    <div className="screen live-screen">
      <MatchClock />
      {/* Several pitches: the card names the active pitch; the switcher sits
          under the scoring controls so the goal buttons stay on the first
          screen of a small phone (scoring is far more frequent than switching). */}
      <PitchLive key={current} pitchId={current} readOnly={status === "finished"}
        switcher={pitches.length > 1 ? <div id="pitch-switcher" style={{ marginTop: 12 }}><Seg value={current} onChange={setPitchId} layoutId="live-pitch" options={pitches.map((p) => [p.id, p.label])} /></div> : null} />
    </div>
  );
}

const UNDO_MS = 8000;

function PitchLive({ pitchId, readOnly, switcher }) {
  const { toast, celebrate, data, confirm } = useApp();
  const [state, setState] = useState(null);
  const [picking, setPicking] = useState(false);
  const [goalFor, setGoalFor] = useState(null);
  const [undo, setUndo] = useState(null);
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
    window.addEventListener("online", poll);
    document.addEventListener("visibilitychange", poll);
    return () => { clearInterval(t); window.removeEventListener("focus", poll); window.removeEventListener("online", poll); document.removeEventListener("visibilitychange", poll); };
  }, [load]);
  if (!state) return <div className="slab center muted">טוען…</div>;

  // The pitch endpoint carries names only — photos come from the club roster.
  const photo = new Map((data.players || []).map((p) => [p.id, p.avatar_url]));
  const teams = state.teams.map((t) => ({ ...t, players: t.players.map((p) => ({ ...p, avatar_url: photo.get(p.id) })) }));
  const team = (id) => teams.find((t) => t.id === id);
  const games = [...state.games].reverse();
  const current = games[0];
  const live = current && !current.ended_at && !readOnly;
  const goalsOf = (g) => state.goals.filter((x) => x.game_id === g.id);

  async function act(fn, ok) {
    try { await fn(); await load(); if (ok) toast(ok); return true; } catch (e) { toast(e.message, "error"); if ([409, 404, 0].includes(e.status)) await load(); return false; }
  }
  async function scored(teamObj, { scorerId = null, assistId = null, ownGoal = false, unknown = false }, clientKey) {
    try {
      // expectLatest: if another phone has started a newer game — or ended
      // this one — the server refuses instead of misplacing the goal.
      const body = ownGoal || unknown
        ? { [ownGoal ? "ownGoal" : "unknown"]: true, teamId: teamObj.id, expectLatest: true, clientKey }
        : { scorerId, assistId: assistId || undefined, expectLatest: true, clientKey };
      await post(`/api/pitches/${pitchId}/games/${current.id}/goals`, body);
      setGoalFor(null);
      const name = ownGoal ? "שער עצמי" : unknown ? "כובש לא ידוע" : teamObj.players.find((p) => p.id === scorerId)?.full_name;
      celebrate("גוֹל!", teamObj.color_hex, `${name} · ${teamObj.color_name}`);
      burst(teamObj.color_hex);
      await load();
    } catch (e) {
      toast(e.message, "error");
      if ([409, 0].includes(e.status)) { setGoalFor(null); await load(); }
    }
  }
  // Removing a goal is immediate (the score updates at once) and can be
  // undone for a few seconds — no confirmation in the middle of a game (A1-16).
  async function removeGoal(g) {
    haptic(12);
    const t = team(g.team_id);
    try {
      const r = await del(`/api/pitches/${pitchId}/games/${g.game_id}/goals/${g.id}`);
      await load();
      if (r.alreadyGone) { toast("השער כבר נמחק"); return; }
      setUndo({ key: r.undoId, undoId: r.undoId, goalId: g.id, gameId: g.game_id, label: `${g.own_goal ? "שער עצמי" : g.scorer_name} · ${t?.color_name || ""}`, until: Date.now() + UNDO_MS });
    } catch (e) { toast(e.message, "error"); await load(); }
  }
  async function restore(u) {
    try {
      const r = await post(`/api/pitches/${pitchId}/games/${u.gameId}/goals/${u.goalId}/restore`, { undoId: u.undoId });
      setUndo(null);
      await load();
      toast(r.existing ? "השער כבר הוחזר" : "השער הוחזר");
    } catch (e) {
      // No answer: it may or may not have reached the server — the button
      // stays so the admin can try again (a repeat is harmless).
      if (e.status === 0) { setUndo({ ...u, until: Date.now() + UNDO_MS, failed: true }); toast("הביטול לא הגיע לשרת — נסו שוב", "error"); }
      else { setUndo(null); toast(e.message, "error"); await load(); }
    }
  }
  async function deleteGame() {
    const n = goalsOf(current).length;
    const ok = await confirm({ kicker: "מחיקת משחק", title: `למחוק את משחק ${state.games.length}?`, text: `${team(current.team_a_id)?.color_name} ${current.team_a_goals} : ${current.team_b_goals} ${team(current.team_b_id)?.color_name}${n ? ` · ${n} שערים יימחקו איתו` : ""}.\nאם רק שער אחד שגוי — מחקו את השער (יש ביטול).`, danger: true, swipe: false, confirmLabel: "מחיקת המשחק", cancelLabel: "השארה" });
    if (ok) act(() => del(`/api/pitches/${pitchId}/games/${current.id}`), "המשחק נמחק");
  }

  return (
    <>
      {readOnly && <div className="chip" style={{ justifySelf: "start" }}><Lock size={14} /> המשחק הסתיים · צפייה בלבד</div>}
      {current ? (
        <Reveal className="slab live-game" key={current.id} id="live-game" data-state={live ? "live" : "ended"}>
          <div className="row between" style={{ marginBottom: 8, gap: 8, flexWrap: "wrap", rowGap: 6 }}>
            <span className="kicker" style={{ whiteSpace: "normal" }}>משחק {state.games.length} · {state.pitch.label}</span>
            {live ? <span className="chip flare" id="game-state"><span className="pulse-dot" /> בלייב</span>
              : <span className="chip" id="game-state"><Flag size={13} /> {readOnly ? "תוצאה" : "המשחק הסתיים"}</span>}
          </div>
          <Scoreboard game={current} a={team(current.team_a_id)} b={team(current.team_b_id)} />
          {live && (
            <div className="goal-pad" style={{ marginTop: 14 }}>
              {[team(current.team_a_id), team(current.team_b_id)].map((t) => t && (
                <button key={t.id} style={{ "--team": t.color_hex }} onClick={() => { haptic(10); setGoalFor(t); }} aria-label={`גול ל${t.color_name}`}>
                  <Shirt color={t.color_hex} size={32} />
                  <span>גול ל{t.color_name}</span>
                </button>
              ))}
            </div>
          )}
          {current.team_a_goals === current.team_b_goals && (
            <Penalties game={current} a={team(current.team_a_id)} b={team(current.team_b_id)} readOnly={readOnly}
              onPick={(id) => act(() => patch(`/api/pitches/${pitchId}/games/${current.id}`, { penaltyWinnerId: id }), id ? "המנצחת בפנדלים נקבעה" : undefined)} />
          )}
          {!readOnly && (
            <div className="row live-actions" style={{ marginTop: 12, gap: 8, flexWrap: "wrap" }}>
              {live ? (
                <>
                  <Btn className="grow" id="end-game" onClick={() => act(() => post(`/api/pitches/${pitchId}/games/${current.id}/end`, {}), "המשחק הסתיים")}><Flag size={16} /> סיום משחק</Btn>
                  <Btn className="ghost grow" onClick={() => setPicking(true)}><Plus size={16} /> משחק חדש</Btn>
                </>
              ) : (
                <>
                  <Btn className="primary grow big-cta" id="next-game" onClick={() => setPicking(true)}><Plus size={18} /> משחק הבא</Btn>
                  <Btn className="ghost grow" id="reopen-game" onClick={() => act(() => post(`/api/pitches/${pitchId}/games/${current.id}/reopen`, {}), "חזרתם למשחק")}><RotateCcw size={16} /> חזרה למשחק</Btn>
                </>
              )}
            </div>
          )}
          {switcher}
          <GoalList goals={goalsOf(current)} teams={teams} readOnly={readOnly} onDelete={removeGoal} />
          {!readOnly && (
            <button className="btn ghost sm" style={{ marginTop: 10, minHeight: 44 }} onClick={deleteGame}>
              <Trash2 size={13} /> מחיקת משחק
            </button>
          )}
        </Reveal>
      ) : (
        <Reveal className="slab">
          <Empty icon={<Swords size={30} />} title="עוד לא התחיל אף משחק" text={readOnly ? "" : "בחרו שתי קבוצות ויאללה"}>
            {!readOnly && <button className="btn primary" onClick={() => setPicking(true)}><Plus size={18} /> משחק ראשון</button>}
          </Empty>
          {switcher}
        </Reveal>
      )}

      {games.length > 1 && (
        <Reveal i={1} className="slab">
          <div className="kicker">משחקים קודמים · תיקון דרך ״תוצאות״</div>
          <div className="list">
            {games.slice(1).map((g, i) => {
              const a = team(g.team_a_id); const b = team(g.team_b_id);
              if (!a || !b) return null;
              return (
                <div className="li game-li" key={g.id} style={{ minHeight: 52 }}>
                  <span className="num" style={{ fontSize: 18 }}>{games.length - 1 - i}</span>
                  <span className="grow row" style={{ gap: 6, minWidth: 0 }}><Shirt color={a.color_hex} size={22} /><span className="ell">{a.color_name}</span></span>
                  <span className="score" style={{ direction: "ltr" }}>{g.team_b_goals} : {g.team_a_goals}</span>
                  <span className="grow row" style={{ gap: 6, justifyContent: "flex-end", minWidth: 0 }}><span className="ell">{b.color_name}</span><Shirt color={b.color_hex} size={22} /></span>
                  {g.penalty_winner_id && <span className="chip gold">פנ׳ {team(g.penalty_winner_id)?.color_name}</span>}
                </div>
              );
            })}
          </div>
        </Reveal>
      )}

      <NewGameSheet open={picking} teams={teams} last={current} onClose={() => setPicking(false)}
        onCreate={async (a, b, clientKey) => {
          // afterGameId: the game this phone is showing. If another phone
          // kicked off meanwhile, the server says so (409) instead of making
          // a second game. Kicking off ends the previous game.
          await act(() => post(`/api/pitches/${pitchId}/games`, { teamAId: a, teamBId: b, afterGameId: current?.id ?? null, clientKey }), "יאללה, שורקים!");
          setPicking(false);
        }} />
      <GoalSheet team={goalFor} other={current && goalFor ? team(goalFor.id === current.team_a_id ? current.team_b_id : current.team_a_id) : null}
        onClose={() => setGoalFor(null)} onScore={scored} />
      <UndoBar undo={undo} onUndo={restore} onDone={() => setUndo(null)} />
    </>
  );
}

// "Removed · undo" above the navigation bar for a few seconds (A1-16).
export function UndoBar({ undo, onUndo, onDone, text = "השער נמחק" }) {
  useEffect(() => {
    if (!undo) return undefined;
    const t = setTimeout(onDone, Math.max(0, undo.until - Date.now()));
    return () => clearTimeout(t);
  }, [undo, onDone]);
  return (
    <AnimatePresence>
      {undo && (
        <motion.div key={undo.key} className="undo-bar" id="undo-bar" role="status" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}>
          <span className="grow" style={{ minWidth: 0 }}><b>{undo.failed ? "הביטול לא נשמר" : text}</b><small className="ell" style={{ display: "block" }}>{undo.label}</small></span>
          <Btn className="primary sm" onClick={() => onUndo(undo)}><Undo2 size={16} /> ביטול</Btn>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Scoreboard({ game, a, b }) {
  if (!a || !b) return null;
  return (
    <div className="scoreboard" role="group" aria-label={`${a.color_name} ${game.team_a_goals}, ${b.color_name} ${game.team_b_goals}`}>
      <div className="side"><Shirt color={a.color_hex} size={44} /><span className="tname">{a.color_name}</span></div>
      <div className="row" style={{ gap: 6, direction: "ltr" }}>
        <Flip value={game.team_b_goals} className="score" />
        <span className="vs">:</span>
        <Flip value={game.team_a_goals} className="score" />
      </div>
      <div className="side"><Shirt color={b.color_hex} size={44} /><span className="tname">{b.color_name}</span></div>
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
      <b style={{ color: "var(--gold)", display: "block", marginBottom: 6 }}>תיקו · הוכרע בפנדלים?</b>
      <div className="row wrap" style={{ gap: 6 }}>
        <button className={`chip ${!game.penalty_winner_id ? "on" : ""}`} style={{ height: 40 }} onClick={() => onPick(null)}>לא</button>
        {[a, b].map((t) => (
          <button key={t.id} className={`chip ${game.penalty_winner_id === t.id ? "on" : ""}`} style={{ height: 40, maxWidth: "100%" }} onClick={() => onPick(t.id)}>
            <span className="swatch" style={{ background: t.color_hex }} /><span className="ell">{t.color_name}</span>
          </button>
        ))}
      </div>
      <small className="muted">הפנדלים קובעים רק את המנצחת — לא נספרים כשערים ולא לטבלת הכובשים</small>
    </div>
  );
}

function GoalList({ goals, teams, onDelete, readOnly }) {
  if (!goals.length) return null;
  return (
    <div className="list" style={{ marginTop: 12 }} id="goal-list">
      <AnimatePresence initial={false}>
        {goals.map((g) => {
          const t = teams.find((x) => x.id === g.team_id);
          return (
            <motion.div key={g.id} layout initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, height: 0 }} className="li" style={{ minHeight: 50 }}>
              <span className="chip" style={{ background: t?.color_hex, color: isDark(t?.color_hex) ? "#fff" : "#000", flex: "none" }}>⚽</span>
              <span className="grow" style={{ minWidth: 0 }}><b className="ell" style={{ display: "block" }}>{g.own_goal ? `שער עצמי · לטובת ${t?.color_name}` : g.unknown_scorer ? `כובש לא ידוע · ${t?.color_name}` : g.scorer_name}</b>{g.assist_name && <small>בישול: {g.assist_name}</small>}</span>
              {!readOnly && <button className="btn ghost sm icon" aria-label="מחיקת שער" onClick={() => onDelete(g)}><Trash2 size={16} /></button>}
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
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: 10 }}>
          {teams.map((t) => {
            const on = sel.includes(t.id);
            return (
              <motion.button key={t.id} whileTap={{ scale: 0.9 }} animate={{ scale: on ? 1.05 : 1, y: on ? -4 : 0 }} onClick={() => { haptic(8); toggle(t.id); }} aria-pressed={on}
                style={{ display: "grid", justifyItems: "center", gap: 6, padding: 10, borderRadius: 22, background: on ? "var(--volt-dim)" : "var(--bg-2)", border: `2px solid ${on ? "var(--volt)" : "var(--edge)"}`, minWidth: 0 }}>
                <Shirt color={t.color_hex} size={52} />
                <b style={{ overflowWrap: "anywhere", textAlign: "center" }}>{t.color_name}</b>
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
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(88px, 1fr))", gap: 10 }}>
          {players.filter((p) => p.id !== scorer).map((p, i) => (
            <motion.button key={p.id} initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.03 }} whileTap={{ scale: 0.9 }}
              onClick={() => { haptic(10); if (!scorer) setScorer(p.id); else onScore(team, { scorerId: scorer, assistId: p.id }, key.current); }}
              style={{ display: "grid", justifyItems: "center", gap: 6, padding: "12px 6px", borderRadius: 20, background: "var(--bg-2)", border: "1px solid var(--edge)", minWidth: 0 }}>
              <Avatar name={p.full_name} src={p.avatar_url} size="lg" team={team.color_hex} />
              <b style={{ fontSize: 13, overflowWrap: "anywhere", textAlign: "center" }}>{p.full_name}</b>
            </motion.button>
          ))}
        </div>
        {scorer
          ? <Btn className="primary block" onClick={() => onScore(team, { scorerId: scorer }, key.current)}>בלי בישול</Btn>
          : (
            <div className="stack" style={{ gap: 8 }}>
              {/* D2: the goal counts even when nobody saw who scored — it just isn't credited to anyone. */}
              <Btn className="block" onClick={() => onScore(team, { unknown: true }, key.current)}>לא ידוע מי הבקיע</Btn>
              <button className="btn ghost block" style={{ whiteSpace: "normal", height: "auto", minHeight: 52 }} onClick={() => onScore(team, { ownGoal: true }, key.current)}>שער עצמי של {other?.color_name} לטובת {team.color_name}</button>
            </div>
          )}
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
  // The new app's own copies (A1-06) — not the classic app's files.
  for (const [k, file] of Object.entries({ whistle: "sounds/whistle.mp3", horn: "sounds/horn.mp3" })) {
    sounds[k] = sounds[k] || fetch(`${import.meta.env.BASE_URL}${file}`).then((r) => r.arrayBuffer()).then((b) => audioCtx.decodeAudioData(b)).catch(() => null);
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
  // Compact (Batch 6, A1-03): the clock and its start button on one line,
  // the tools below — the score and the goal buttons stay on the first screen.
  return (
    <Reveal className={`slab timer ${remaining <= 60 && remaining > 0 ? "warn" : ""}`} role="timer" aria-label="שעון משחק">
      <div className="timer-row">
        <Flip value={`${mm}:${ss}`} className="clock-face" />
        <motion.button whileTap={{ scale: 0.92 }} className="btn primary timer-go"
          onClick={() => {
            unlockAudio();
            if (running) { setDeadline(null); }
            else {
              const left = remaining || minutes * 60;
              if (!remaining) cues.current = { whistle: false, horn: false };
              setRemaining(left); setDeadline(Date.now() + left * 1000);
            }
          }}>
          {running ? <><Pause size={20} /> עצירה</> : <><Play size={20} /> {remaining === minutes * 60 ? "התחלה" : "המשך"}</>}
        </motion.button>
      </div>
      <div className="timer-tools">
        <button className="btn icon" onClick={() => { setDeadline(null); setRemaining(minutes * 60); cues.current = { whistle: false, horn: false }; }} aria-label="איפוס"><RotateCcw size={18} /></button>
        {!running && (
          <div className="stepper">
            <button onClick={() => { const m = Math.max(1, minutes - 1); setMinutes(m); setRemaining(m * 60); }} aria-label="דקה פחות">−</button>
            <output style={{ fontSize: 20 }}>{minutes}′</output>
            <button onClick={() => { const m = Math.min(30, minutes + 1); setMinutes(m); setRemaining(m * 60); }} aria-label="דקה יותר">+</button>
          </div>
        )}
        <button className="btn icon" onClick={() => setMuted(!muted)} aria-label={muted ? "הפעלת צליל" : "השתקה"}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
      </div>
    </Reveal>
  );
}

function newKey() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
