import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Plus, Shuffle, Trash2, UserPlus, X, Search, Palette, Star } from "lucide-react";
import { del, patch, post } from "../../lib/api.js";
import { haptic, useApp } from "../../lib/store.jsx";
import { Avatar, Btn, Field, Seg, Sheet, Shirt, isDark } from "../../ui/kit.jsx";
import { TEAM_COLORS, strength, weightsOf } from "../../lib/rules.js";

export function TeamsSheet({ open, onClose }) {
  const { admin, run, confirm, toast, data } = useApp();
  const bundle = admin?.activeMatch;
  const [pitchId, setPitchId] = useState(null);
  const [picked, setPicked] = useState(null); // { id, teamId|null }
  const [outsider, setOutsider] = useState(false);
  const [colorTeam, setColorTeam] = useState(null);
  if (!bundle) return <Sheet open={open} onClose={onClose} title="אין מחזור" />;
  const m = bundle.match;
  const w = weightsOf(admin.settings);
  const pitch = bundle.pitches.find((p) => p.id === pitchId) || bundle.pitches[0];
  const playerById = new Map((admin.players || []).map((p) => [p.id, p]));
  const assigned = new Set(bundle.pitches.flatMap((p) => p.teams.flatMap((t) => t.players.map((x) => x.id))));
  const pool = bundle.registrations
    .filter((r) => ["attending", "payment_pending"].includes(r.status) && !assigned.has(r.player_id))
    .sort((a, b) => new Date(a.requested_at) - new Date(b.requested_at))
    .map((r) => ({ ...(playerById.get(r.player_id) || { id: r.player_id, full_name: r.player_name, avatar_url: r.player_avatar_url }), regStatus: r.status }));

  const silent = { reload: false };
  const toTeam = (playerId, teamId) => run(() => post(`/api/admin/teams/${teamId}/players`, { playerId }), silent);
  const toPool = (playerId, teamId) => run(() => post(`/api/admin/teams/${teamId}/players`, { playerId, action: "remove" }), silent);
  const swap = (a, b) => run(() => post(`/api/admin/matches/${m.id}/swap-players`, { playerAId: a, playerBId: b }), { ...silent, ok: "הוחלפו" });

  // Full rebuild (D5): pitches fill in order; whoever doesn't make a full
  // extra pitch stays on the bench. Published lineups need explicit consent.
  async function rebuild() {
    const published = m.status === "teams_published";
    const ok = await confirm({
      title: published ? "לשנות הרכבים שכבר פורסמו?" : "לבנות מחדש את כל הקבוצות?",
      text: `${published ? "השחקנים כבר ראו את ההרכבים — כולם ישתנו.\n" : ""}השיבוץ הנוכחי (כולל שינויים ידניים) יוחלף: המגרשים מתמלאים לפי הסדר ובכל מגרש החלוקה מאוזנת לפי דירוג. מי שלא נכנס למגרש מלא נוסף נשאר על הספסל.`,
      danger: published, confirmLabel: published ? "החליקו לשינוי ההרכבים" : "החליקו לאיזון"
    });
    if (!ok) return;
    const r = await run(() => post(`/api/admin/matches/${m.id}/autobalance`, published ? { confirmPublished: true } : {}), silent);
    if (r?.balance) toast(r.balance.bench ? `אוזן מחדש ⚡ · ${r.balance.bench} על הספסל` : "אוזן מחדש ⚡");
  }
  const capPitch = Number(m.teams_per_pitch) * Number(m.players_per_team);
  // Registration order decides who plays; seniority only decides the pitch.
  // When a senior waits on the bench while non-seniors play on the senior
  // pitch, say so — the admin may swap them by hand (nothing is automatic).
  const seniorPitch = bundle.pitches.find((p) => p.is_senior);
  const benchSeniors = pool.filter((p) => p.is_senior_pitch);
  const juniorsOnSenior = seniorPitch ? seniorPitch.teams.flatMap((t) => t.players).filter((p) => !playerById.get(p.id)?.is_senior_pitch).length : 0;
  const seniorConflict = benchSeniors.length > 0 && juniorsOnSenior > 0;
  const openPitches = bundle.pitches.filter((p) => p.teams.some((t) => t.players.length < m.players_per_team));
  const placeBench = (body, label) => run(() => post(`/api/admin/matches/${m.id}/place-bench`, body), { ...silent, ok: label });

  function tapPlayer(player, teamId) {
    haptic(8);
    if (!picked) { setPicked({ id: player.id, teamId }); return; }
    if (picked.id === player.id) { setPicked(null); return; }
    swap(picked.id, player.id); setPicked(null);
  }
  function tapTeam(team) {
    if (!picked || picked.teamId === team.id) return;
    toTeam(picked.id, team.id); setPicked(null);
  }
  function tapPool() {
    if (!picked?.teamId) return;
    toPool(picked.id, picked.teamId); setPicked(null);
  }

  return (
    <Sheet open={open} onClose={() => { setPicked(null); onClose(); }} full kicker={`${bundle.pitches.length} מגרשים`} title="בונה הקבוצות"
      actions={<Btn className="sm" onClick={rebuild}><Shuffle size={16} /> איזון</Btn>}>
      <div className="stack lg">
        <div className="row">
          <div className="grow">{bundle.pitches.length > 0 && <Seg value={pitch?.id} onChange={setPitchId} layoutId="pitch-seg" options={bundle.pitches.map((p) => [p.id, p.label])} />}</div>
          <Btn className="sm icon" aria-label="מגרש נוסף" onClick={() => run(() => post(`/api/admin/matches/${m.id}/pitches`, {}), { ...silent, ok: "נפתח מגרש" })}><Plus size={18} /></Btn>
        </div>

        <AnimatePresence>
          {picked && (
            <motion.div initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }} className="chip volt" style={{ height: "auto", padding: "10px 14px", whiteSpace: "normal" }}>
              {playerById.get(picked.id)?.full_name || "שחקן"} נבחר · הקישו על קבוצה, על הספסל, או על שחקן להחלפה
              <button onClick={() => setPicked(null)} aria-label="ביטול"><X size={14} /></button>
            </motion.div>
          )}
        </AnimatePresence>

        {pitch && (
          <>
            <div className="row between">
              <PitchName pitch={pitch} />
              <Btn className="ghost xs" onClick={() => run(() => patch(`/api/admin/pitches/${pitch.id}`, { is_senior: !pitch.is_senior }), silent)}>
                <Star size={13} fill={pitch.is_senior ? "currentColor" : "none"} /> {pitch.is_senior ? "בכיר" : "רגיל"}
              </Btn>
              {data.user.role === "admin" && <Btn className="danger xs" onClick={async () => { if (await confirm({ title: `לסגור את ${pitch.label}?`, text: "הקבוצות והתוצאות של המגרש יימחקו; השחקנים יחזרו לספסל.", danger: true, confirmLabel: "החליקו לסגירה" })) run(() => del(`/api/admin/pitches/${pitch.id}`), silent); }}><Trash2 size={13} /> סגירה</Btn>}
            </div>
            <div className="stack">
              {pitch.teams.map((team) => {
                const avg = team.players.length ? team.players.reduce((s, p) => s + strength(p, w), 0) / team.players.length : 0;
                const short = team.players.length < m.players_per_team;
                return (
                  <motion.div layout key={team.id} className={`team-card ${picked && picked.teamId !== team.id ? "drop" : ""}`} style={{ "--team": team.color_hex }} onClick={() => tapTeam(team)}>
                    <div className="row between">
                      <button className="team-name" onClick={(e) => { e.stopPropagation(); setColorTeam(team); }}><Shirt color={team.color_hex} size={30} />{team.color_name}<Palette size={14} className="muted" /></button>
                      <div className="row" style={{ gap: 6 }}>
                        <span className={`chip ${short ? "flare" : ""}`}>{team.players.length}/{m.players_per_team}</span>
                        <span className="chip volt">⚡ {avg.toFixed(1)}</span>
                      </div>
                    </div>
                    <div style={{ height: 6, borderRadius: 3, background: "var(--slab-2)", marginTop: 10, overflow: "hidden" }}>
                      <motion.div animate={{ width: `${Math.min(100, (avg / 20) * 100)}%` }} style={{ height: "100%", background: team.color_hex === "#111827" ? "var(--ink-2)" : team.color_hex }} />
                    </div>
                    <div className="squad">
                      {team.players.map((p) => (
                        <PlayerChip key={p.id} p={p} w={w} picked={picked?.id === p.id} onTap={(e) => { e.stopPropagation(); tapPlayer(p, team.id); }} />
                      ))}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </>
        )}

        <div className={`slab tight ${picked?.teamId ? "team-card drop" : ""}`} onClick={tapPool} style={{ "--team": "var(--mute)" }}>
          <div className="row between">
            <b>ספסל · בלי קבוצה ({pool.length})</b>
            <button className="btn xs" onClick={(e) => { e.stopPropagation(); setOutsider(true); }}><UserPlus size={14} /> מבחוץ</button>
          </div>
          {pool.length > 0 && (
            <div className="stack" style={{ gap: 6, marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
              {/* Not the waiting list: these players hold a seat (status and payment unchanged) — they just have no team yet. */}
              <span className="muted small" id="bench-why">
                {pool.length} רשומים עם מקום ובלי קבוצה{pool.length < capPitch ? ` — לא מספיק למגרש מלא נוסף (${pool.length}/${capPitch})` : ""}. שבצו ידנית, השלימו מגרש עם מקומות פנויים, או פתחו מגרש חסר.
              </span>
              {seniorConflict && (
                <span className="small" id="senior-conflict" style={{ color: "var(--gold)", fontWeight: 700 }}>
                  {benchSeniors.map((p) => p.full_name).join(", ")} — שחקן/י מגרש בכיר על הספסל, כי נרשמו מאוחר יותר. במגרש הבכיר משחקים {juniorsOnSenior} שאינם בכירים. אפשר להחליף ידנית (הקישו על שחקן ואז על שחקן אחר).
                </span>
              )}
              <div className="row wrap" style={{ gap: 6 }}>
                {openPitches.map((p) => <Btn key={p.id} className="xs" onClick={() => placeBench({ pitchId: p.id }, `שובצו ב${p.label}`)}>שיבוץ ב{p.label}</Btn>)}
                <Btn className="xs" onClick={async () => { if (await confirm({ title: `לפתוח מגרש חסר ל־${pool.length} שחקנים?`, text: `ייפתח מגרש חדש עם ${m.teams_per_pitch} קבוצות, והשחקנים מהספסל יחולקו ביניהן לפי דירוג. הקבוצות יהיו חסרות (${pool.length}/${capPitch}).`, swipe: false, confirmLabel: "פתיחת מגרש חסר" })) placeBench({ newPitch: true }, "נפתח מגרש חסר"); }}><Plus size={13} /> מגרש חסר</Btn>
              </div>
            </div>
          )}
          <div className="squad" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
            {pool.map((p) => <PlayerChip key={p.id} p={p} w={w} picked={picked?.id === p.id} unpaid={p.regStatus === "payment_pending"} onTap={(e) => { e.stopPropagation(); tapPlayer(p, null); }} />)}
            {!pool.length && <span className="muted small">כולם משובצים 👌</span>}
          </div>
        </div>
      </div>

      <OutsiderSheet open={outsider} onClose={() => setOutsider(false)} bundle={bundle} assigned={assigned} onBench={(id) => run(() => post(`/api/admin/matches/${m.id}/bench`, { playerId: id }), { ...silent, ok: "נוסף לספסל" })} />
      <Sheet open={Boolean(colorTeam)} onClose={() => setColorTeam(null)} kicker="צבע קבוצה" title={colorTeam?.color_name}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 10 }}>
          {TEAM_COLORS.map(([name, hex]) => (
            <button key={hex} onClick={async () => { await run(() => patch(`/api/admin/teams/${colorTeam.id}`, { color_name: name, color_hex: hex }), silent); setColorTeam(null); }}
              style={{ display: "grid", justifyItems: "center", gap: 4, padding: 8, borderRadius: 16, background: colorTeam?.color_hex === hex ? "var(--volt-dim)" : "var(--bg-2)" }}>
              <Shirt color={hex} size={40} /><small style={{ fontWeight: 700 }}>{name}</small>
            </button>
          ))}
        </div>
      </Sheet>
    </Sheet>
  );
}

function PlayerChip({ p, w, picked, onTap, unpaid }) {
  return (
    <motion.button layout whileTap={{ scale: 0.92 }} onClick={onTap}
      className="row" style={{ gap: 6, padding: "5px 10px 5px 5px", borderRadius: 999, background: picked ? "var(--volt)" : "var(--bg-2)", color: picked ? "var(--volt-ink)" : undefined, border: `1px solid ${unpaid ? "var(--gold)" : "var(--edge)"}` }}>
      <Avatar src={p.avatar_url} name={p.full_name} size="sm" />
      <span style={{ fontWeight: 700, fontSize: 13 }}>{p.full_name}</span>
      {p.attack !== undefined && <small style={{ opacity: 0.7 }}>{strength(p, w).toFixed(1)}</small>}
    </motion.button>
  );
}

function PitchName({ pitch }) {
  const { run } = useApp();
  const [v, setV] = useState(pitch.label);
  return (
    <input value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() && v !== pitch.label && run(() => patch(`/api/admin/pitches/${pitch.id}`, { label: v.trim() }), { reload: false })}
      style={{ background: "transparent", border: 0, borderBottom: "1px dashed var(--edge-2)", fontFamily: "var(--font-display)", fontSize: 26, fontWeight: 700, width: 150, outline: "none" }} aria-label="שם המגרש" />
  );
}

function OutsiderSheet({ open, onClose, bundle, assigned, onBench }) {
  const { admin } = useApp();
  const [q, setQ] = useState("");
  const seat = new Set(bundle.registrations.filter((r) => ["attending", "payment_pending"].includes(r.status)).map((r) => r.player_id));
  const list = useMemo(() => (admin.players || []).filter((p) => p.status === "active" && !assigned.has(p.id) && !seat.has(p.id) && p.full_name.includes(q.trim())).slice(0, 30), [admin.players, q, assigned, seat]);
  return (
    <Sheet open={open} onClose={onClose} kicker="הבאת שחקן" title="מי נכנס לספסל?">
      <div className="stack lg">
        <Field label="חיפוש" value={q} onChange={setQ} suffix={<Search size={18} className="muted" />} />
        <div className="list">
          {list.map((p) => (
            <button key={p.id} className="li tap" style={{ width: "100%", textAlign: "start" }} onClick={() => { onBench(p.id); onClose(); }}>
              <Avatar src={p.avatar_url} name={p.full_name} size="sm" />
              <span className="grow"><b>{p.full_name}</b><small>{bundle.registrations.find((r) => r.player_id === p.id)?.status === "standby" ? "ממתין ברשימה" : "לא רשום"}</small></span>
              <UserPlus size={18} className="muted" />
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
