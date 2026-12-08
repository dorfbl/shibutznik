import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { Pencil, Plus, Star, Trash2, Check } from "lucide-react";
import { del, patch, post } from "../../lib/api.js";
import { useApp } from "../../lib/store.jsx";
import { Avatar, Btn, Field, Flip, Seg, Sheet, Shirt, Stepper } from "../../ui/kit.jsx";
import { UndoBar } from "../Live.jsx";

// Where the round's results stand, in one line (N-F01).
export function resultsState(match) {
  if (match.status === "stats_published") return { id: "published", tone: "volt", text: `פורסמו${match.results_published_at ? ` · ${new Date(match.results_published_at).toLocaleDateString("he-IL")}` : ""} — כל תיקון מתעדכן אצל כולם מיד` };
  if (match.results_published_at) return { id: "republish", tone: "gold", text: "ממתינות לפרסום מחדש — השחקנים לא רואים את הטבלה של המחזור הזה" };
  return { id: "draft", tone: "", text: "טיוטה — השחקנים עוד לא רואים תוצאות" };
}

export function ResultsSheet({ open, onClose }) {
  const { admin, loadAdmin, toast } = useApp();
  const bundle = admin?.activeMatch;
  const [pitchId, setPitchId] = useState(null);
  const [tab, setTab] = useState("games");
  const [editing, setEditing] = useState(null);
  const [undo, setUndo] = useState(null);
  if (!bundle) return <Sheet open={open} onClose={onClose} title="אין מחזור" />;
  const pitch = bundle.pitches.find((p) => p.id === pitchId) || bundle.pitches[0];
  const rs = resultsState(bundle.match);
  const editingGame = editing && bundle.games.find((g) => g.id === editing.id);
  return (
    <Sheet open={open} onClose={onClose} full kicker="תוצאות" title={pitch?.label || "אין מגרשים"}>
      <div className="stack lg">
        <div className={`chip ${rs.tone}`} id="results-state" data-state={rs.id} style={{ height: "auto", whiteSpace: "normal", padding: "6px 12px", justifySelf: "start" }}>{rs.text}</div>
        <Seg value={tab} onChange={setTab} layoutId="res-tab" options={[["games", "משחקים"], ["add", "הוספת משחק"], ["stars", "מצטיינים"]]} />
        {tab !== "stars" && bundle.pitches.length > 1 && <Seg value={pitch?.id} onChange={setPitchId} layoutId="res-pitch" options={bundle.pitches.map((p) => [p.id, p.label])} />}
        {pitch && tab === "games" && (
          <div className="stack">
            {!pitch.games.length && <p className="muted center">עוד אין משחקים במגרש הזה</p>}
            {pitch.games.map((g, i) => <GameRow key={g.id} n={i + 1} game={g} pitch={pitch} live={bundle.match.status === "teams_published" && i === pitch.games.length - 1 && !g.ended_at} goals={bundle.goals.filter((x) => x.game_id === g.id)} onEdit={() => setEditing({ id: g.id, n: i + 1 })} />)}
            {pitch.standings?.length > 0 && (
              <div className="slab flat tight">
                <div className="kicker">{bundle.match.status === "stats_published" ? "הטבלה · רשמית (פורסמה)" : "טבלה חיה · זמנית, לא פורסמה"}</div>
                {pitch.standings.map((t, i) => (
                  <div className="row" key={t.id} style={{ padding: "6px 0" }}>
                    <span className="num" style={{ fontSize: 20 }}>{i + 1}</span><Shirt color={t.color_hex} size={22} /><b className="grow">{t.color_name}</b>
                    <span className="muted small" dir="ltr">{t.stats.goals_for}:{t.stats.goals_against}</span>
                    <b style={{ fontFamily: "var(--font-display)", fontSize: 24, color: "var(--volt)", width: 34, textAlign: "center" }}>{t.stats.points}</b>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {pitch && tab === "add" && <GameForm pitch={pitch} onDone={() => setTab("games")} />}
        {tab === "stars" && <Standouts bundle={bundle} />}
      </div>
      <Sheet open={Boolean(editing)} onClose={() => setEditing(null)} kicker={`עריכת משחק ${editing?.n || ""} · ${pitch?.label || ""}`} title="תיקון תוצאה">
        {editingGame && pitch
          ? <GameEditor pitch={pitch} game={editingGame} n={editing.n} match={bundle.match} goals={bundle.goals.filter((x) => x.game_id === editingGame.id)} onUndo={setUndo} onDone={() => setEditing(null)} />
          : editing && <p className="muted center">המשחק נמחק בינתיים</p>}
      </Sheet>
      <UndoBar undo={undo} onDone={() => setUndo(null)} onUndo={async (u) => {
        try {
          await post(`/api/admin/games/${u.gameId}/goals/${u.goalId}/restore`, { undoId: u.undoId });
          setUndo(null); await loadAdmin(); toast("השער הוחזר");
        } catch (e) {
          if (e.status === 0) { setUndo({ ...u, until: Date.now() + 8000, failed: true }); toast("הביטול לא הגיע לשרת — נסו שוב", "error"); }
          else { setUndo(null); toast(e.message, "error"); await loadAdmin(); }
        }
      }} />
    </Sheet>
  );
}

function GameRow({ n, game, pitch, goals, onEdit, live }) {
  const { run, confirm } = useApp();
  const a = pitch.teams.find((t) => t.id === game.team_a_id);
  const b = pitch.teams.find((t) => t.id === game.team_b_id);
  if (!a || !b) return null;
  return (
    <div className="slab tight">
      <div className="row">
        <span className="num" style={{ fontSize: 20 }}>{n}</span>
        <span className="grow row" style={{ gap: 6 }}><Shirt color={a.color_hex} size={24} /><b>{a.color_name}</b></span>
        <span style={{ fontFamily: "var(--font-display)", fontSize: 32, direction: "ltr" }}>{game.team_b_goals} : {game.team_a_goals}</span>
        <span className="grow row" style={{ gap: 6, justifyContent: "flex-end" }}><b>{b.color_name}</b><Shirt color={b.color_hex} size={24} /></span>
      </div>
      <div className="row wrap" style={{ marginTop: 8, gap: 6 }}>
        {live ? <span className="chip flare"><span className="pulse-dot" /> בלייב עכשיו</span> : <span className="chip">{game.ended_by === "two_goals" ? "2 שערים" : "זמן"}</span>}
        {game.penalty_winner_id && <span className="chip gold">פנדלים · {pitch.teams.find((t) => t.id === game.penalty_winner_id)?.color_name}</span>}
        {goals.map((g) => <span key={g.id} className="chip">{g.own_goal ? "עצמי" : g.unknown_scorer ? "לא ידוע" : g.scorer_name}{g.assist_name ? ` ← ${g.assist_name}` : ""}</span>)}
        {unrecorded(game, goals) > 0 && <span className="chip gold">{unrecorded(game, goals)} בלי רישום</span>}
        <span className="grow" />
        <button className="btn ghost xs icon" onClick={onEdit} aria-label="עריכה"><Pencil size={13} /></button>
        <button className="btn ghost xs icon" aria-label="מחיקה" onClick={async () => { if (await confirm({ title: `למחוק את משחק ${n}?`, text: `${a.color_name} ${game.team_a_goals} : ${game.team_b_goals} ${b.color_name}${goals.length ? ` · ${goals.length} שערים יימחקו איתו` : ""}. הטבלה והסטטיסטיקות יתעדכנו.`, danger: true, swipe: false, confirmLabel: "מחיקה", cancelLabel: "השארה" })) run(() => del(`/api/admin/games/${game.id}`), { reload: false, ok: "המשחק נמחק" }); }}><Trash2 size={13} /></button>
      </div>
    </div>
  );
}

// Goals on the scoreline without a goal record (games typed before D2).
const unrecorded = (game, goals) => Math.max(0, game.team_a_goals - goals.filter((g) => g.team_id === game.team_a_id).length)
  + Math.max(0, game.team_b_goals - goals.filter((g) => g.team_id === game.team_b_id).length);
const goalName = (g) => (g.own_goal ? "שער עצמי" : g.unknown_scorer ? "כובש לא ידוע" : g.scorer_name);

// A whole game typed in after the fact. Every goal gets a row; a row left
// without a scorer is saved as "scorer unknown" (D2) — nobody gets credit.
function GameForm({ pitch, onDone }) {
  const { run } = useApp();
  const [aId, setA] = useState(pitch.teams[0]?.id);
  const [bId, setB] = useState(pitch.teams[1]?.id);
  const [ga, setGa] = useState(0);
  const [gb, setGb] = useState(0);
  const [endedBy, setEndedBy] = useState("time");
  const [pen, setPen] = useState(null);
  const [events, setEvents] = useState([]);
  const key = useRef(newKey());
  const a = pitch.teams.find((t) => t.id === aId);
  const b = pitch.teams.find((t) => t.id === bId);
  // One scorer row per goal on the scoreline.
  useEffect(() => {
    setEvents((cur) => {
      const side = (teamId, count) => {
        const have = cur.filter((e) => e.teamId === teamId);
        return have.length >= count ? have.slice(0, count) : [...have, ...Array.from({ length: count - have.length }, () => ({ teamId, scorerId: "", assistId: "", ownGoal: false }))];
      };
      return [...side(aId, ga), ...side(bId, gb)];
    });
  }, [aId, bId, ga, gb]);
  const level = ga === gb;
  async function save() {
    const penaltyWinnerId = level && [aId, bId].includes(pen) ? pen : null;
    const ok = await run(() => post(`/api/admin/pitches/${pitch.id}/games`, { teamAId: aId, teamBId: bId, teamAGoals: ga, teamBGoals: gb, endedBy, penaltyWinnerId, events, clientKey: key.current }), { reload: false, ok: "המשחק נוסף" });
    if (ok) { key.current = newKey(); onDone?.(); }
  }
  const side = (teamId, setTeam, goalsVal, setGoals) => (
    <div className="stack" style={{ justifyItems: "center", minWidth: 0 }}>
      <div className="row wrap" style={{ justifyContent: "center", gap: 6 }}>
        {pitch.teams.map((t) => (
          // A1-19: every shirt carries its name (not colour alone); the chosen one is outlined and bold.
          <button key={t.id} type="button" className="team-pick" onClick={() => setTeam(t.id)} aria-pressed={teamId === t.id}>
            <Shirt color={t.color_hex} size={30} />
            <small>{t.color_name}</small>
          </button>
        ))}
      </div>
      <Stepper value={goalsVal} onChange={setGoals} max={30} label={`שערים · ${pitch.teams.find((t) => t.id === teamId)?.color_name || ""}`} />
    </div>
  );
  return (
    <div className="stack lg">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="grow" style={{ minWidth: 0 }}>{side(aId, setA, ga, setGa)}</div>
        <span className="vs" style={{ fontFamily: "var(--font-display)", fontSize: 40, color: "var(--mute)", marginTop: 50 }}>:</span>
        <div className="grow" style={{ minWidth: 0 }}>{side(bId, setB, gb, setGb)}</div>
      </div>
      {aId === bId && <div className="chip flare">בחרו שתי קבוצות שונות</div>}
      <Seg value={endedBy} onChange={setEndedBy} layoutId="ended-new" options={[["time", "נגמר בזמן"], ["two_goals", "נגמר ב־2 שערים"]]} />
      {level && a && b && aId !== bId && <PenaltyPick a={a} b={b} value={pen} onPick={setPen} />}
      {events.length > 0 && (
        <div className="stack">
          <div className="kicker">מי הבקיע · שורה בלי כובש נשמרת ככובש לא ידוע</div>
          {events.map((e, i) => {
            const team = pitch.teams.find((t) => t.id === e.teamId);
            const upd = (ch) => setEvents(events.map((x, j) => (j === i ? { ...x, ...ch, ...(ch.ownGoal !== undefined ? { scorerId: "", assistId: "" } : {}) } : x)));
            return (
              <div key={i} className="row wrap" style={{ gap: 6 }}>
                <Shirt color={team?.color_hex} size={24} />
                {e.ownGoal ? <span className="chip grow">שער עצמי לטובת {team?.color_name}</span> : (
                  <>
                    <select className="chip grow" aria-label="כובש" value={e.scorerId} onChange={(ev) => upd({ scorerId: ev.target.value })} style={{ height: 40, minWidth: 0 }}>
                      <option value="">לא ידוע</option>{team?.players.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                    </select>
                    {e.scorerId && (
                      <select className="chip grow" aria-label="בישול" value={e.assistId} onChange={(ev) => upd({ assistId: ev.target.value })} style={{ height: 40, minWidth: 0 }}>
                        <option value="">בלי בישול</option>{team?.players.filter((p) => p.id !== e.scorerId).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                      </select>
                    )}
                  </>
                )}
                <button className={`chip ${e.ownGoal ? "on" : ""}`} onClick={() => upd({ ownGoal: !e.ownGoal })}>עצמי</button>
              </div>
            );
          })}
        </div>
      )}
      <Btn className="primary block big-cta" disabled={aId === bId} onClick={save}>הוספת משחק</Btn>
    </div>
  );
}

function PenaltyPick({ a, b, value, onPick }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row wrap" style={{ gap: 6 }}>
        <b style={{ color: "var(--gold)" }}>תיקו · פנדלים?</b>
        <button className={`chip ${!value ? "on" : ""}`} onClick={() => onPick(null)}>לא</button>
        {[a, b].map((t) => <button key={t.id} className={`chip ${value === t.id ? "on" : ""}`} onClick={() => onPick(t.id)}><span className="swatch" style={{ background: t.color_hex }} />{t.color_name}</button>)}
      </div>
      <small className="muted">הפנדלים קובעים רק את המנצחת — לא נספרים כשערים ולא לטבלת הכובשים</small>
    </div>
  );
}

// Editing a recorded game (D2): the score moves only through its goals.
// "+" asks who scored (or "unknown" / own goal); "−" asks which goal to
// remove when there's more than one — removal is immediate with undo. The
// teams, how it ended and the shoot-out winner are saved with "שמירה",
// refused if someone else changed them meanwhile.
function GameEditor({ pitch, game, n, match, goals, onUndo, onDone }) {
  const { run, toast, loadAdmin } = useApp();
  const [aId, setA] = useState(game.team_a_id);
  const [bId, setB] = useState(game.team_b_id);
  const [endedBy, setEndedBy] = useState(game.ended_by || "time");
  const [pen, setPen] = useState(game.penalty_winner_id || null);
  const [adding, setAdding] = useState(null); // { teamId, mode, goal? }
  const [removing, setRemoving] = useState(null); // teamId
  const a = pitch.teams.find((t) => t.id === game.team_a_id);
  const b = pitch.teams.find((t) => t.id === game.team_b_id);
  const live = match.status === "teams_published" && pitch.games[pitch.games.length - 1]?.id === game.id && !game.ended_at;
  const published = match.status === "stats_published";
  const sideGoals = (teamId) => goals.filter((g) => g.team_id === teamId);
  const gap = (teamId) => Math.max(0, (teamId === game.team_a_id ? game.team_a_goals : game.team_b_goals) - sideGoals(teamId).length);
  const level = game.team_a_goals === game.team_b_goals;
  const dirty = aId !== game.team_a_id || bId !== game.team_b_id || endedBy !== (game.ended_by || "time") || (level ? pen : null) !== (game.penalty_winner_id || null);

  async function removeGoal(g) {
    try {
      const r = await del(`/api/admin/games/${game.id}/goals/${g.id}`);
      await loadAdmin();
      setRemoving(null);
      if (r.undo) onUndo({ ...r.undo, key: r.undo.undoId, label: `${goalName(g)} · ${pitch.teams.find((t) => t.id === g.team_id)?.color_name || ""}`, until: Date.now() + 8000 });
      else if (r.alreadyGone) toast("השער כבר נמחק");
    } catch (e) { toast(e.message, "error"); await loadAdmin({ silent: true }); }
  }
  async function lower(teamId) {
    const options = sideGoals(teamId);
    // Nothing to choose: the only goal record (or only unrecorded goals).
    if (options.length === 1 && !gap(teamId)) return removeGoal(options[0]);
    if (!options.length && gap(teamId)) return run(() => post(`/api/admin/games/${game.id}/unrecorded/remove`, { teamId }), { reload: false, ok: "התוצאה עודכנה" });
    setRemoving(teamId);
  }
  const scoreSide = (t, value) => (
    <div className="stack" style={{ justifyItems: "center", minWidth: 0, gap: 6 }}>
      <Shirt color={t?.color_hex} size={34} />
      <b style={{ overflowWrap: "anywhere", textAlign: "center" }}>{t?.color_name}</b>
      <div className="stepper">
        <button type="button" aria-label={`הפחתה · שער של ${t?.color_name || ""}`} disabled={!value} onClick={() => lower(t.id)}>−</button>
        <output><Flip value={value} plain /></output>
        <button type="button" aria-label={`הוספה · שער ל${t?.color_name || ""}`} onClick={() => setAdding({ teamId: t.id, mode: "raise" })}>+</button>
      </div>
    </div>
  );
  return (
    <div className="stack lg" id="game-editor">
      {/* Which game, and what changing it means (historical / published). */}
      <div className={`chip ${live ? "flare" : published ? "gold" : ""}`} id="editing-which" style={{ height: "auto", whiteSpace: "normal", padding: "8px 12px" }}>
        {live ? `משחק ${n} — זה המשחק שמשוחק עכשיו בלייב. שינוי כאן מופיע מיד בטלפונים במגרש.`
          : `משחק ${n} שהסתיים · ${pitch.label}. השינוי מעדכן את הטבלה, הכובשים וכרטיסי השחקנים${published ? " — התוצאות כבר פורסמו, כולם יראו את התיקון מיד" : ""}. נרשם ביומן הפעולות.`}
      </div>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="grow" style={{ minWidth: 0 }}>{scoreSide(a, game.team_a_goals)}</div>
        <span className="vs" style={{ fontFamily: "var(--font-display)", fontSize: 40, color: "var(--mute)", marginTop: 60 }}>:</span>
        <div className="grow" style={{ minWidth: 0 }}>{scoreSide(b, game.team_b_goals)}</div>
      </div>
      <div className="slab flat tight stack">
        <div className="kicker">השערים במשחק · לחיצה על שער לתיקון הכובש</div>
        {goals.map((g) => (
          <div className="row" key={g.id} style={{ gap: 6 }}>
            <span className="swatch" style={{ background: pitch.teams.find((t) => t.id === g.team_id)?.color_hex, width: 14, height: 14, borderRadius: 4, flex: "none" }} />
            <button className="grow" style={{ textAlign: "start", minWidth: 0, minHeight: 40 }} onClick={() => setAdding({ teamId: g.team_id, mode: "edit", goal: g })}>
              {goalName(g)}{g.assist_name ? ` · בישול ${g.assist_name}` : ""}
            </button>
            <button className="btn ghost sm icon" aria-label={`מחיקת השער של ${goalName(g)}`} onClick={() => removeGoal(g)}><Trash2 size={15} /></button>
          </div>
        ))}
        {[game.team_a_id, game.team_b_id].map((id) => gap(id) > 0 && (
          <div className="row" key={`gap-${id}`} style={{ gap: 6, flexWrap: "wrap" }} id="unrecorded">
            <span className="chip gold grow" style={{ height: "auto", whiteSpace: "normal" }}>{gap(id)} שערים של {pitch.teams.find((t) => t.id === id)?.color_name} בלי רישום (נרשמו לפני שהיה רישום כובשים)</span>
            <button className="btn sm" onClick={() => setAdding({ teamId: id, mode: "backfill" })}>מי הבקיע?</button>
          </div>
        ))}
        {!goals.length && ![game.team_a_id, game.team_b_id].some((id) => gap(id)) && <small className="muted">אין שערים</small>}
      </div>
      <details>
        <summary className="small muted">קבוצות, סיום ופנדלים</summary>
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="row wrap" style={{ gap: 6 }}>
            {[["A", aId, setA], ["B", bId, setB]].map(([k, val, set]) => (
              <select key={k} className="chip grow" aria-label={k === "A" ? "קבוצה א" : "קבוצה ב"} value={val} onChange={(e) => set(e.target.value)} disabled={goals.length > 0} style={{ height: 40 }}>
                {pitch.teams.map((t) => <option key={t.id} value={t.id}>{t.color_name}</option>)}
              </select>
            ))}
          </div>
          {goals.length > 0 && <small className="muted">כדי להחליף קבוצות — מחקו קודם את השערים שלהן</small>}
          <Seg value={endedBy} onChange={setEndedBy} layoutId={`ended-${game.id}`} options={[["time", "נגמר בזמן"], ["two_goals", "נגמר ב־2 שערים"]]} />
          {level && a && b && <PenaltyPick a={a} b={b} value={pen} onPick={setPen} />}
        </div>
      </details>
      <Btn className="primary block" disabled={aId === bId} onClick={async () => {
        if (!dirty) return onDone?.();
        const ok = await run(() => patch(`/api/admin/games/${game.id}`, {
          teamAId: aId, teamBId: bId, endedBy, penaltyWinnerId: level && [aId, bId].includes(pen) ? pen : null,
          expect: { teamAId: game.team_a_id, teamBId: game.team_b_id, endedBy: game.ended_by, penaltyWinnerId: game.penalty_winner_id }
        }), { reload: false, ok: "עודכן" });
        if (ok) onDone?.();
      }}>{dirty ? "שמירה" : "סגירה"}</Btn>
      <ScorerSheet game={game} pitch={pitch} req={adding} onClose={() => setAdding(null)} />
      <Sheet open={Boolean(removing)} onClose={() => setRemoving(null)} kicker="הורדת שער" title="איזה שער למחוק?">
        {removing && (
          <div className="list">
            {sideGoals(removing).map((g) => (
              <button key={g.id} className="li tap" style={{ width: "100%", textAlign: "start" }} onClick={() => removeGoal(g)}>
                <span className="grow"><b>{goalName(g)}</b>{g.assist_name && <small>בישול: {g.assist_name}</small>}</span><Trash2 size={16} />
              </button>
            ))}
            {gap(removing) > 0 && (
              <button className="li tap" style={{ width: "100%", textAlign: "start" }} onClick={async () => { const ok = await run(() => post(`/api/admin/games/${game.id}/unrecorded/remove`, { teamId: removing }), { reload: false, ok: "התוצאה עודכנה" }); if (ok) setRemoving(null); }}>
                <span className="grow"><b>שער בלי רישום</b><small>לא משנה סטטיסטיקה של אף שחקן</small></span><Trash2 size={16} />
              </button>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}

// Who scored: a player of the team, "unknown", or an own goal; then the
// assist. Used to raise a score, to name a goal without a record, and to
// correct an existing goal's scorer.
function ScorerSheet({ game, pitch, req, onClose }) {
  const { run } = useApp();
  const [scorer, setScorer] = useState(null);
  const key = useRef("");
  useEffect(() => { setScorer(null); key.current = newKey(); }, [req]);
  const team = req && pitch.teams.find((t) => t.id === req.teamId);
  const other = req && pitch.teams.find((t) => t.id === (req.teamId === game.team_a_id ? game.team_b_id : game.team_a_id));
  async function send(body) {
    const ok = req.mode === "edit"
      ? await run(() => patch(`/api/admin/games/${game.id}/goals/${req.goal.id}`, body), { reload: false, ok: "הכובש תוקן" })
      : await run(() => post(`/api/admin/games/${game.id}/goals`, { ...body, teamId: req.teamId, mode: req.mode, clientKey: key.current }), { reload: false, ok: req.mode === "raise" ? "השער נוסף" : "השער נרשם" });
    if (ok) onClose();
  }
  return (
    <Sheet open={Boolean(req)} onClose={onClose} kicker={team ? `${req.mode === "edit" ? "תיקון כובש" : req.mode === "raise" ? "שער נוסף" : "שער בלי רישום"} · ${team.color_name}` : ""} title={scorer ? "מי בישל?" : "מי הבקיע?"}>
      {team && (
        <div className="stack">
          <div className="list">
            {team.players.filter((p) => p.id !== scorer).map((p) => (
              <button key={p.id} className="li tap" style={{ width: "100%", textAlign: "start" }} onClick={() => (scorer ? send({ scorerId: scorer, assistId: p.id }) : setScorer(p.id))}>
                <Avatar src={p.avatar_url} name={p.full_name} size="sm" team={team.color_hex} /><b className="grow">{p.full_name}</b>
              </button>
            ))}
          </div>
          {scorer
            ? <Btn className="primary block" onClick={() => send({ scorerId: scorer })}>בלי בישול</Btn>
            : (
              <>
                <Btn className="block" onClick={() => send({ unknown: true })}>לא ידוע מי הבקיע</Btn>
                <button className="btn ghost block" style={{ whiteSpace: "normal", height: "auto", minHeight: 52 }} onClick={() => send({ ownGoal: true })}>שער עצמי של {other?.color_name}</button>
              </>
            )}
        </div>
      )}
    </Sheet>
  );
}

function newKey() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function Standouts({ bundle }) {
  const { run } = useApp();
  const playing = useMemo(() => bundle.pitches.flatMap((p) => p.teams.flatMap((t) => t.players.map((x) => ({ ...x, team: t })))), [bundle]);
  const [sel, setSel] = useState(() => (bundle.standouts || []).map((s) => ({ playerId: s.player_id, reason: s.reason || "" })));
  const toggle = (id) => setSel((s) => (s.some((x) => x.playerId === id) ? s.filter((x) => x.playerId !== id) : s.length >= 5 ? s : [...s, { playerId: id, reason: "" }]));
  return (
    <div className="stack lg">
      <div className="row between"><b>בחרו בדיוק 5</b><span className="chip gold"><Flip value={sel.length} plain />/5</span></div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))", gap: 8 }}>
        {playing.map((p) => {
          const rank = sel.findIndex((x) => x.playerId === p.id);
          return (
            <motion.button key={p.id} whileTap={{ scale: 0.9 }} onClick={() => toggle(p.id)}
              style={{ position: "relative", display: "grid", justifyItems: "center", gap: 4, padding: "10px 4px", borderRadius: 18, background: rank >= 0 ? "var(--gold-dim)" : "var(--bg-2)", border: `1.5px solid ${rank >= 0 ? "var(--gold)" : "var(--edge)"}` }}>
              {rank >= 0 && <span className="chip gold" style={{ position: "absolute", top: 4, insetInlineStart: 4, height: 22, padding: "0 7px" }}>{rank + 1}</span>}
              <Avatar src={p.avatar_url} name={p.full_name} team={p.team.color_hex} />
              <small style={{ fontWeight: 700, fontSize: 12 }}>{p.full_name}</small>
            </motion.button>
          );
        })}
      </div>
      {sel.map((s, i) => (
        <Field key={s.playerId} label={`למה ${playing.find((p) => p.id === s.playerId)?.full_name}? (לא חובה)`} value={s.reason} onChange={(v) => setSel(sel.map((x, j) => (j === i ? { ...x, reason: v } : x)))} />
      ))}
      <Btn className="primary block" disabled={sel.length !== 5} onClick={() => run(() => post(`/api/admin/matches/${bundle.match.id}/standouts`, { standouts: sel }), { reload: false, ok: "המצטיינים נשמרו ⭐" })}><Star size={18} /> שמירת המצטיינים</Btn>
    </div>
  );
}
