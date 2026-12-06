import React, { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { Pencil, Plus, Star, Trash2, Check } from "lucide-react";
import { del, patch, post } from "../../lib/api.js";
import { useApp } from "../../lib/store.jsx";
import { Avatar, Btn, Field, Flip, Seg, Sheet, Shirt, Stepper } from "../../ui/kit.jsx";

export function ResultsSheet({ open, onClose }) {
  const { admin } = useApp();
  const bundle = admin?.activeMatch;
  const [pitchId, setPitchId] = useState(null);
  const [tab, setTab] = useState("games");
  const [editing, setEditing] = useState(null);
  if (!bundle) return <Sheet open={open} onClose={onClose} title="אין מחזור" />;
  const pitch = bundle.pitches.find((p) => p.id === pitchId) || bundle.pitches[0];
  return (
    <Sheet open={open} onClose={onClose} full kicker="תוצאות" title={pitch?.label || "אין מגרשים"}>
      <div className="stack lg">
        <Seg value={tab} onChange={setTab} layoutId="res-tab" options={[["games", "משחקים"], ["add", "הוספת משחק"], ["stars", "מצטיינים"]]} />
        {tab !== "stars" && bundle.pitches.length > 1 && <Seg value={pitch?.id} onChange={setPitchId} layoutId="res-pitch" options={bundle.pitches.map((p) => [p.id, p.label])} />}
        {pitch && tab === "games" && (
          <div className="stack">
            {!pitch.games.length && <p className="muted center">עוד אין משחקים במגרש הזה</p>}
            {pitch.games.map((g, i) => <GameRow key={g.id} n={i + 1} game={g} pitch={pitch} goals={bundle.goals.filter((x) => x.game_id === g.id)} onEdit={() => setEditing(g)} />)}
            {pitch.standings?.length > 0 && (
              <div className="slab flat tight">
                <div className="kicker">טבלה חיה</div>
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
      <Sheet open={Boolean(editing)} onClose={() => setEditing(null)} kicker="עריכת משחק" title="תיקון תוצאה">
        {editing && pitch && <GameForm pitch={pitch} game={editing} goals={bundle.goals.filter((x) => x.game_id === editing.id)} onDone={() => setEditing(null)} />}
      </Sheet>
    </Sheet>
  );
}

function GameRow({ n, game, pitch, goals, onEdit }) {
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
        <span className="chip">{game.ended_by === "two_goals" ? "2 שערים" : "זמן"}</span>
        {game.penalty_winner_id && <span className="chip gold">פנדלים · {pitch.teams.find((t) => t.id === game.penalty_winner_id)?.color_name}</span>}
        {goals.map((g) => <span key={g.id} className="chip">{g.own_goal ? "עצמי" : g.scorer_name}{g.assist_name ? ` ← ${g.assist_name}` : ""}</span>)}
        <span className="grow" />
        <button className="btn ghost xs icon" onClick={onEdit} aria-label="עריכה"><Pencil size={13} /></button>
        <button className="btn ghost xs icon" aria-label="מחיקה" onClick={async () => { if (await confirm({ title: "למחוק את המשחק?", danger: true, swipe: false, confirmLabel: "מחיקה" })) run(() => del(`/api/admin/games/${game.id}`), { reload: false }); }}><Trash2 size={13} /></button>
      </div>
    </div>
  );
}

function GameForm({ pitch, game, goals = [], onDone }) {
  const { run } = useApp();
  const [aId, setA] = useState(game?.team_a_id || pitch.teams[0]?.id);
  const [bId, setB] = useState(game?.team_b_id || pitch.teams[1]?.id);
  const [ga, setGa] = useState(game?.team_a_goals ?? 0);
  const [gb, setGb] = useState(game?.team_b_goals ?? 0);
  const [endedBy, setEndedBy] = useState(game?.ended_by || "time");
  const [pen, setPen] = useState(game?.penalty_winner_id || null);
  const [events, setEvents] = useState([]);
  const a = pitch.teams.find((t) => t.id === aId);
  const b = pitch.teams.find((t) => t.id === bId);
  // One scorer row per goal on the scoreline (new games only).
  useEffect(() => {
    if (game) return;
    setEvents((cur) => {
      const side = (teamId, count) => {
        const have = cur.filter((e) => e.teamId === teamId);
        return have.length >= count ? have.slice(0, count) : [...have, ...Array.from({ length: count - have.length }, () => ({ teamId, scorerId: "", assistId: "", ownGoal: false }))];
      };
      return [...side(aId, ga), ...side(bId, gb)];
    });
  }, [aId, bId, ga, gb, game]);
  const level = ga === gb;
  async function save() {
    const penaltyWinnerId = level && [aId, bId].includes(pen) ? pen : null;
    const ok = game
      ? await run(() => patch(`/api/admin/games/${game.id}`, { teamAId: aId, teamBId: bId, teamAGoals: ga, teamBGoals: gb, endedBy, penaltyWinnerId }), { reload: false, ok: "עודכן" })
      : await run(() => post(`/api/admin/pitches/${pitch.id}/games`, { teamAId: aId, teamBId: bId, teamAGoals: ga, teamBGoals: gb, endedBy, penaltyWinnerId, events: events.filter((e) => e.ownGoal || e.scorerId) }), { reload: false, ok: "המשחק נוסף" });
    if (ok) onDone?.();
  }
  const side = (teamId, setTeam, goalsVal, setGoals) => (
    <div className="stack" style={{ justifyItems: "center" }}>
      <div className="row wrap" style={{ justifyContent: "center", gap: 6 }}>
        {pitch.teams.map((t) => (
          <button key={t.id} onClick={() => setTeam(t.id)} style={{ padding: 4, borderRadius: 12, background: teamId === t.id ? "var(--volt-dim)" : "transparent", outline: teamId === t.id ? "2px solid var(--volt)" : "none" }}>
            <Shirt color={t.color_hex} size={30} />
          </button>
        ))}
      </div>
      <b>{pitch.teams.find((t) => t.id === teamId)?.color_name}</b>
      <Stepper value={goalsVal} onChange={setGoals} max={30} />
    </div>
  );
  return (
    <div className="stack lg">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="grow">{side(aId, setA, ga, setGa)}</div>
        <span className="vs" style={{ fontFamily: "var(--font-display)", fontSize: 40, color: "var(--mute)", marginTop: 50 }}>:</span>
        <div className="grow">{side(bId, setB, gb, setGb)}</div>
      </div>
      {aId === bId && <div className="chip flare">בחרו שתי קבוצות שונות</div>}
      <Seg value={endedBy} onChange={setEndedBy} layoutId={`ended-${game?.id || "new"}`} options={[["time", "נגמר בזמן"], ["two_goals", "נגמר ב־2 שערים"]]} />
      {level && a && b && aId !== bId && (
        <div className="row wrap" style={{ gap: 6 }}>
          <b style={{ color: "var(--gold)" }}>תיקו · פנדלים?</b>
          <button className={`chip ${!pen ? "on" : ""}`} onClick={() => setPen(null)}>לא</button>
          {[a, b].map((t) => <button key={t.id} className={`chip ${pen === t.id ? "on" : ""}`} onClick={() => setPen(t.id)}><span className="swatch" style={{ background: t.color_hex }} />{t.color_name}</button>)}
        </div>
      )}
      {!game && events.length > 0 && (
        <div className="stack">
          <div className="kicker">מי הבקיע</div>
          {events.map((e, i) => {
            const team = pitch.teams.find((t) => t.id === e.teamId);
            const upd = (ch) => setEvents(events.map((x, j) => (j === i ? { ...x, ...ch, ...(ch.ownGoal !== undefined ? { scorerId: "", assistId: "" } : {}) } : x)));
            return (
              <div key={i} className="row wrap" style={{ gap: 6 }}>
                <Shirt color={team?.color_hex} size={24} />
                {e.ownGoal ? <span className="chip grow">שער עצמי לטובת {team?.color_name}</span> : (
                  <>
                    <select className="chip grow" value={e.scorerId} onChange={(ev) => upd({ scorerId: ev.target.value })} style={{ height: 40 }}>
                      <option value="">כובש</option>{team?.players.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                    </select>
                    <select className="chip grow" value={e.assistId} onChange={(ev) => upd({ assistId: ev.target.value })} style={{ height: 40 }}>
                      <option value="">בלי בישול</option>{team?.players.filter((p) => p.id !== e.scorerId).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                    </select>
                  </>
                )}
                <button className={`chip ${e.ownGoal ? "on" : ""}`} onClick={() => upd({ ownGoal: !e.ownGoal })}>עצמי</button>
              </div>
            );
          })}
        </div>
      )}
      {game && <GoalBackfill game={game} pitch={pitch} goals={goals} />}
      <Btn className="primary block big-cta" disabled={aId === bId} onClick={save}>{game ? "שמירה" : "הוספת משחק"}</Btn>
    </div>
  );
}

function GoalBackfill({ game, pitch, goals }) {
  const { run } = useApp();
  const [teamId, setTeamId] = useState(game.team_a_id);
  const [scorer, setScorer] = useState("");
  const [assist, setAssist] = useState("");
  const team = pitch.teams.find((t) => t.id === teamId);
  return (
    <div className="slab flat tight stack">
      <div className="kicker">כובשים במשחק</div>
      {goals.map((g) => (
        <div className="row" key={g.id}>
          <span className="grow">{g.own_goal ? "שער עצמי" : g.scorer_name}{g.assist_name ? ` · בישול ${g.assist_name}` : ""}</span>
          <button className="btn ghost xs icon" aria-label="מחיקה" onClick={() => run(() => del(`/api/admin/games/${game.id}/goals/${g.id}`), { reload: false })}><Trash2 size={13} /></button>
        </div>
      ))}
      <div className="row wrap" style={{ gap: 6 }}>
        {[game.team_a_id, game.team_b_id].map((id) => {
          const t = pitch.teams.find((x) => x.id === id);
          return <button key={id} className={`chip ${teamId === id ? "on" : ""}`} onClick={() => { setTeamId(id); setScorer(""); setAssist(""); }}><span className="swatch" style={{ background: t?.color_hex }} />{t?.color_name}</button>;
        })}
        <select className="chip grow" value={scorer} onChange={(e) => setScorer(e.target.value)} style={{ height: 40 }}>
          <option value="">כובש</option><option value="__own">שער עצמי</option>{team?.players.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
        </select>
        {scorer && scorer !== "__own" && (
          <select className="chip grow" value={assist} onChange={(e) => setAssist(e.target.value)} style={{ height: 40 }}>
            <option value="">בלי בישול</option>{team?.players.filter((p) => p.id !== scorer).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
        )}
        <Btn className="primary xs icon" disabled={!scorer} aria-label="הוספה" onClick={async () => {
          await run(() => post(`/api/admin/games/${game.id}/goals`, scorer === "__own" ? { teamId, ownGoal: true } : { teamId, scorerId: scorer, assistId: assist || undefined }), { reload: false });
          setScorer(""); setAssist("");
        }}><Plus size={14} /></Btn>
      </div>
    </div>
  );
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
