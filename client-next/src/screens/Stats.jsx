import React, { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Award, BarChart3, Lock, Star, Trophy } from "lucide-react";
import { api } from "../lib/api.js";
import { useApp } from "../lib/store.jsx";
import { Avatar, Empty, Flip, Reveal, Seg, Sheet, Shirt } from "../ui/kit.jsx";
import { findAssignment, scorers, standingsRows, statsVisible } from "../lib/rules.js";
import { displayDate, shortDate } from "../lib/format.js";

export function StatsScreen() {
  const { data } = useApp();
  const [fixtureId, setFixtureId] = useState(null);
  const active = data.activeMatch;
  // N-F03: while the next round is being prepared or played, the table of
  // the last PUBLISHED round stays here, labelled with its round and date.
  const shown = active && statsVisible(active.match.status) ? active : data.lastPublished;
  const pending = active && !statsVisible(active.match.status) ? active.match : null;
  return (
    <div className="screen">
      {shown && (
        <div className="row" id="table-of" style={{ gap: 8, flexWrap: "wrap", rowGap: 6 }}>
          <span className="chip volt">רשמי · פורסם</span>
          <b>{shown.match.title || "מחזור"} · {displayDate(shown.match.match_date)}</b>
        </div>
      )}
      {pending && shown && (
        <div className="muted small" id="next-results-note">
          {pending.status === "teams_published" ? "המחזור הנוכחי משוחק עכשיו — התוצאות שלו (זמניות) בלייב, והטבלה תתעדכן כשהמנהל יפרסם."
            : pending.status === "finished" ? "התוצאות של המחזור האחרון עוד לא פורסמו — עד אז מוצגת הטבלה הקודמת."
              : `המחזור הבא (${displayDate(pending.match_date)}) עוד לא שוחק.`}
        </div>
      )}
      {shown
        ? <FixtureStats bundle={shown} me={data.user.id} />
        : (
          <Reveal className="slab">
            <Empty icon={<Lock size={28} />} title="התוצאות עוד לא פורסמו" text="הטבלה, הכובשים והמצטיינים יופיעו כאן אחרי שהמנהל יפרסם" />
          </Reveal>
        )}
      <History onOpen={setFixtureId} />
      <FixtureSheet matchId={fixtureId} onClose={() => setFixtureId(null)} />
    </div>
  );
}

const GAMES_FOLDED = 4;

export function FixtureStats({ bundle, me }) {
  const [allGames, setAllGames] = useState(false);
  const mine = findAssignment(bundle, me);
  const [pitchId, setPitchId] = useState(mine?.pitch.id || bundle.pitches[0]?.id);
  const pitch = bundle.pitches.find((p) => p.id === pitchId) || bundle.pitches[0];
  if (!pitch) return null;
  const rows = standingsRows(pitch);
  const pitchGoals = (bundle.goals || []).filter((g) => pitch.games.some((game) => game.id === g.game_id));
  const top = scorers(pitchGoals);
  const teamById = new Map(pitch.teams.map((t) => [t.id, t]));
  return (
    <>
      <Reveal className="slab">
        <div className="slab-head">
          <div><div className="kicker"><Trophy size={13} /> הטבלה</div><div className="title md">{pitch.label}</div></div>
          <span className="chip">{pitch.games.length} משחקים</span>
        </div>
        {bundle.pitches.length > 1 && <div style={{ marginBottom: 12 }}><Seg value={pitch.id} onChange={setPitchId} options={bundle.pitches.map((p) => [p.id, p.label])} /></div>}
        <table className="table">
          <thead><tr><th>#</th><th>קבוצה</th><th className="n">מש׳</th><th className="n">נ־ת־ה</th><th className="n">שערים</th><th className="n">נק׳</th></tr></thead>
          <tbody>
            {rows.map((t, i) => (
              <motion.tr key={t.id} className={mine?.team.id === t.id ? "mine" : ""} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }}>
                <td className="rank">{i + 1}</td>
                <td className="team"><span className="row" style={{ gap: 6 }}><Shirt color={t.color_hex} size={22} /><span className="ell">{t.color_name}</span></span></td>
                <td className="n">{t.mp}</td>
                <td className="n" dir="ltr">{t.stats.wins}-{t.draws}-{t.losses}</td>
                <td className="n" dir="ltr">{t.stats.goals_for}:{t.stats.goals_against}</td>
                <td className="pts">{t.stats.points}</td>
              </motion.tr>
            ))}
          </tbody>
        </table>
      </Reveal>

      {top.length > 0 && (
        <Reveal i={1} className="slab">
          <div className="kicker"><Award size={13} /> מלכי השערים</div>
          <div className="podium" style={{ margin: "16px 0 8px" }}>
            {[top[1], top[0], top[2]].map((p, idx) => p ? (
              <div key={p.id} className={`p p${[2, 1, 3][idx]}`}>
                <b className="podium-name">{p.name}</b>
                <span className="small muted">⚽ {p.goals} · 🅰 {p.assists}</span>
                <motion.div className="block" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} style={{ transformOrigin: "bottom" }} transition={{ delay: 0.2 + idx * 0.1, type: "spring", stiffness: 160, damping: 16 }}>
                  {[2, 1, 3][idx]}
                </motion.div>
              </div>
            ) : <div key={idx} />)}
          </div>
          <div className="list">
            {top.slice(3, 10).map((p, i) => (
              <div className="li" key={p.id} style={{ minHeight: 48 }}>
                <span className="num" style={{ fontSize: 20 }}>{i + 4}</span><b className="grow ell">{p.name}</b>
                <span className="chip volt">⚽ {p.goals}</span><span className="chip ice">🅰 {p.assists}</span>
              </div>
            ))}
          </div>
        </Reveal>
      )}

      <Reveal i={2} className="slab">
        <div className="kicker"><BarChart3 size={13} /> המשחקים</div>
        <div className="list">
          {pitch.games.map((g, i) => {
            if (!allGames && i < pitch.games.length - GAMES_FOLDED) return null;
            const a = teamById.get(g.team_a_id); const b = teamById.get(g.team_b_id);
            if (!a || !b) return null;
            const aWon = g.team_a_goals > g.team_b_goals || g.penalty_winner_id === a.id;
            const bWon = g.team_b_goals > g.team_a_goals || g.penalty_winner_id === b.id;
            return (
              <div className="li game-li" key={g.id}>
                <span className="num" style={{ fontSize: 16 }}>{i + 1}</span>
                <span className="grow row side" style={{ fontWeight: aWon ? 800 : 500 }}><Shirt color={a.color_hex} size={20} /><span className="ell">{a.color_name}</span></span>
                <span className="score" dir="ltr">{g.team_b_goals}:{g.team_a_goals}</span>
                <span className="grow row side end" style={{ fontWeight: bWon ? 800 : 500 }}><span className="ell">{b.color_name}</span><Shirt color={b.color_hex} size={20} /></span>
                {g.penalty_winner_id && <span className="chip gold" title="הוכרע בפנדלים">פנ׳</span>}
              </div>
            );
          })}
        </div>
        {pitch.games.length > GAMES_FOLDED && (
          <button className="btn ghost block" onClick={() => setAllGames(!allGames)}>
            {allGames ? "הצגת האחרונים בלבד" : `כל ${pitch.games.length} המשחקים`}
          </button>
        )}
      </Reveal>

      {bundle.standouts?.length > 0 && (
        <Reveal i={3} className="slab" style={{ background: "linear-gradient(160deg, var(--gold-dim), var(--slab) 60%)" }}>
          <div className="kicker" style={{ color: "var(--gold)" }}><Star size={13} /> המצטיינים</div>
          <div className="hscroll" style={{ marginTop: 12 }} tabIndex={0} role="region" aria-label="מצטיינים — גלילה לצדדים">
            {bundle.standouts.map((s, i) => (
              <motion.div key={s.player_id} className="kpi" style={{ width: 130, display: "grid", justifyItems: "center", gap: 6, textAlign: "center" }}
                initial={{ rotateY: 90, opacity: 0 }} animate={{ rotateY: 0, opacity: 1 }} transition={{ delay: 0.15 * i }}>
                <Avatar src={s.avatar_url} name={s.full_name} size="lg" team="var(--gold)" />
                <b style={{ fontSize: 14 }}>{s.full_name}</b>
                {s.reason && <small>{s.reason}</small>}
              </motion.div>
            ))}
          </div>
        </Reveal>
      )}
    </>
  );
}

function History({ onOpen }) {
  const { data } = useApp();
  const [stats, setStats] = useState(null);
  useEffect(() => { api(`/api/players/${data.user.id}/stats`).then(setStats).catch(() => {}); }, [data.user.id]);
  if (!stats?.history?.length) return null;
  return (
    <Reveal i={4} className="slab">
      <div className="kicker">המחזורים שלי</div>
      <div className="list">
        {stats.history.map((h) => (
          <button key={h.match_id} className="li tap" style={{ width: "100%", textAlign: "start" }} onClick={() => onOpen(h.match_id)}>
            <span className="num" style={{ fontSize: 22, width: 46 }}>{shortDate(h.match_date)}</span>
            <span className="grow"><b>{h.title}</b><small>{h.label} · {h.color_name}</small></span>
            {h.goals > 0 && <span className="chip volt">⚽ {h.goals}</span>}
            {h.assists > 0 && <span className="chip ice">🅰 {h.assists}</span>}
          </button>
        ))}
      </div>
    </Reveal>
  );
}

function FixtureSheet({ matchId, onClose }) {
  const { data } = useApp();
  const [bundle, setBundle] = useState(null);
  useEffect(() => { setBundle(null); if (matchId) api(`/api/matches/${matchId}/bundle`).then(setBundle).catch(() => {}); }, [matchId]);
  return (
    <Sheet open={Boolean(matchId)} onClose={onClose} full kicker={bundle ? displayDate(bundle.match.match_date) : ""} title={bundle?.match.title || "טוען…"}>
      {bundle && (statsVisible(bundle.match.status)
        ? <div className="stack"><FixtureStats bundle={bundle} me={data.user.id} /></div>
        : <Empty icon={<Lock size={28} />} title="התוצאות של המחזור הזה לא פורסמו" />)}
    </Sheet>
  );
}

export function PlayerStatsSheet({ player, onClose }) {
  const [stats, setStats] = useState(null);
  useEffect(() => { setStats(null); if (player) api(`/api/players/${player.id}/stats`).then(setStats).catch(() => {}); }, [player]);
  return (
    <Sheet open={Boolean(player)} onClose={onClose} kicker="כרטיס שחקן" title={player?.full_name}>
      <div className="stack lg">
        <div className="row" style={{ justifyContent: "center" }}><Avatar src={player?.avatar_url} name={player?.full_name} size="xl" team="var(--volt)" /></div>
        <div className="kpis">
          {[["שערים", stats?.totals.goals], ["בישולים", stats?.totals.assists], ["הופעות", stats?.totals.appearances]].map(([l, v]) => (
            <div className="kpi good" key={l}><b><Flip value={v ?? "–"} plain /></b><small>{l}</small></div>
          ))}
        </div>
        {stats?.history?.slice(0, 6).map((h) => (
          <div className="li" key={h.match_id} style={{ minHeight: 48 }}>
            <span className="num" style={{ fontSize: 20, width: 46 }}>{shortDate(h.match_date)}</span>
            <span className="chip"><span className="swatch" style={{ background: h.color_hex }} />{h.color_name}</span>
            <span className="grow" />
            {h.goals > 0 && <span className="chip volt">⚽ {h.goals}</span>}
            {h.assists > 0 && <span className="chip ice">🅰 {h.assists}</span>}
          </div>
        ))}
      </div>
    </Sheet>
  );
}
