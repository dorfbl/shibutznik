import React, { useState } from "react";
import { motion } from "motion/react";
import { Hourglass, Shirt as ShirtIcon, Users } from "lucide-react";
import { useApp } from "../lib/store.jsx";
import { Avatar, Empty, Jersey, Reveal, Seg, Shirt } from "../ui/kit.jsx";
import { findAssignment, isRoundOver, teamsVisible } from "../lib/rules.js";
import { PlayerStatsSheet } from "./Stats.jsx";

const CAPTION = {
  draft: "ההרשמה בעיצומה. כשהיא תיסגר — ייבנו הקבוצות.",
  teams_draft: "המנהל בונה עכשיו את הקבוצות. עוד רגע זה פה.",
  teams_published: "ההרכבים בחוץ. נתראה על הדשא.",
  finished: "המשחק הסתיים.",
  stats_published: "המחזור הושלם."
};

export function SquadScreen() {
  const { data } = useApp();
  const bundle = data.activeMatch;
  const [peek, setPeek] = useState(null);
  const canPeek = data.settings?.player_stats_visible !== false;
  if (!bundle) return <Empty icon={<ShirtIcon size={30} />} title="אין מחזור פעיל" text="ההרכבים של המחזור הבא יופיעו כאן כשיתפרסמו." />;
  const status = bundle.match.status;
  return (
    <div className="screen">
      {teamsVisible(status)
        ? <Lineups bundle={bundle} me={data.user.id} onPeek={canPeek ? setPeek : undefined} />
        : (
          <>
            <Reveal className="slab">
              <div className="kicker"><Hourglass size={13} /> ההרכבים</div>
              <div className="title md">עוד לא פורסמו</div>
              <p className="muted" style={{ margin: "6px 0 0" }}>{CAPTION[status]}</p>
            </Reveal>
            {bundle.roster ? <Roster roster={bundle.roster} me={data.user.id} /> : (
              <Reveal i={1} className="slab"><Empty icon={<Users size={30} />} title="רשימת הנרשמים עוד מוסתרת" text="המנהל יפרסם אותה בקרוב" /></Reveal>
            )}
          </>
        )}
      <PlayerStatsSheet player={peek} onClose={() => setPeek(null)} />
    </div>
  );
}

function Roster({ roster, me }) {
  const playing = roster.filter((r) => r.playing).sort((a, b) => a.full_name.localeCompare(b.full_name, "he"));
  const waiting = roster.filter((r) => !r.playing).sort((a, b) => new Date(a.requested_at) - new Date(b.requested_at));
  return (
    <>
      <Reveal i={1} className="slab">
        <div className="slab-head"><div><div className="kicker">מגיעים</div><div className="title md">{playing.length} שחקנים</div></div></div>
        <div className="row wrap" style={{ gap: 10 }}>
          {playing.map((r, i) => (
            <motion.div key={r.id} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: i * 0.02 }}>
              <Jersey player={{ full_name: r.full_name, avatar_url: r.avatar_url }} color="var(--volt)" me={r.player_id === me} />
            </motion.div>
          ))}
          {!playing.length && <span className="muted">עוד אין מאושרים</span>}
        </div>
      </Reveal>
      {waiting.length > 0 && (
        <Reveal i={2} className="slab">
          <div className="kicker">רשימת המתנה · לפי סדר</div>
          <div className="list">
            {waiting.map((r, i) => (
              <div className="li" key={r.id} style={r.player_id === me ? { background: "var(--ice-dim)", borderRadius: 16, paddingInline: 8 } : undefined}>
                <span className="num">{i + 1}</span>
                <Avatar src={r.avatar_url} name={r.full_name} size="sm" />
                <b className="grow">{r.full_name}</b>
              </div>
            ))}
          </div>
        </Reveal>
      )}
    </>
  );
}

export function Lineups({ bundle, me, onPeek }) {
  const mine = findAssignment(bundle, me);
  const pitches = [...bundle.pitches].sort((a, b) => (a.id === mine?.pitch.id ? -1 : b.id === mine?.pitch.id ? 1 : a.pitch_number - b.pitch_number));
  const [pitchId, setPitchId] = useState(pitches[0]?.id);
  const pitch = pitches.find((p) => p.id === pitchId) || pitches[0];
  if (!pitch) return <Empty icon={<ShirtIcon size={30} />} title="אין מגרשים במחזור" />;
  return (
    <>
      <Reveal className="slab">
        <div className="kicker">{isRoundOver(bundle.match.status) ? "ההרכבים ששיחקו" : "ההרכבים"}</div>
        <div className="title md" style={{ marginBottom: pitches.length > 1 ? 12 : 0 }}>{pitch.label}</div>
        {pitches.length > 1 && <Seg value={pitch.id} onChange={setPitchId} options={pitches.map((p) => [p.id, `${p.label}${p.id === mine?.pitch.id ? " ★" : ""}`])} />}
      </Reveal>
      <div className="stack" key={pitch.id}>
        {pitch.teams.map((team, i) => (
          <motion.div
            key={team.id}
            className={`team-card ${mine?.team.id === team.id ? "mine" : ""}`}
            style={{ "--team": team.color_hex }}
            initial={{ opacity: 0, y: 60, rotateX: -35, rotateZ: i % 2 ? 3 : -3 }}
            animate={{ opacity: 1, y: 0, rotateX: 0, rotateZ: 0 }}
            transition={{ delay: i * 0.12, type: "spring", stiffness: 200, damping: 20 }}
          >
            <div className="row between">
              <div className="team-name"><Shirt color={team.color_hex} size={34} />{team.color_name}</div>
              <span className="chip">{team.players.length} שחקנים</span>
            </div>
            <div className="squad">
              {team.players.map((p) => (
                <Jersey key={p.id} player={p} color={team.color_hex} me={p.id === me} onClick={onPeek && p.id !== me ? () => onPeek(p) : undefined} />
              ))}
            </div>
          </motion.div>
        ))}
      </div>
    </>
  );
}
