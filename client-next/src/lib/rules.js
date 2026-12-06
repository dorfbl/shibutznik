// Domain rules mirrored from the server (see docs/SQUADIO-SPEC.md). The
// server stays the authority; these only decide what to offer on screen.

export const TEAM_COLORS = [
  ["לבן", "#f8fafc"], ["שחור", "#111827"], ["ירוק", "#22c55e"], ["כחול", "#3b82f6"], ["צהוב", "#facc15"],
  ["כתום", "#f97316"], ["סגול", "#8b5cf6"], ["אדום", "#ef4444"], ["אפור", "#94a3b8"], ["ורוד", "#ec4899"]
];

export const STAGES = [
  { id: "draft", label: "הרשמה", short: "הרשמה" },
  { id: "teams_draft", label: "בניית קבוצות", short: "קבוצות" },
  { id: "teams_published", label: "הרכבים פורסמו", short: "הרכבים" },
  { id: "finished", label: "המשחק הסתיים", short: "הסתיים" },
  { id: "stats_published", label: "תוצאות פורסמו", short: "תוצאות" }
];
export const stageIndex = (status) => Math.max(0, STAGES.findIndex((s) => s.id === status));

export const isRoundOver = (status) => status === "finished" || status === "stats_published";
export const teamsVisible = (status) => ["teams_published", "finished", "stats_published"].includes(status);
export const statsVisible = (status) => status === "stats_published";
export const liveOpen = (status) => status === "teams_published";

export function canRegister(match, player) {
  if (!match || isRoundOver(match.status)) return false;
  return player?.is_monthly_member ? Boolean(match.members_can_register) : Boolean(match.one_timers_can_register);
}

export function closedReason(match, player) {
  if (!match) return "אין מחזור פתוח כרגע";
  if (match.status === "stats_published") return "המחזור הסתיים · התוצאות בחוץ";
  if (match.status === "finished") return "המחזור הסתיים · התוצאות בדרך";
  if (match.members_can_register && !player?.is_monthly_member) return "ההרשמה פתוחה כרגע למנויים בלבד";
  if (match.one_timers_can_register && player?.is_monthly_member) return "ההרשמה פתוחה כרגע לחד־פעמיים בלבד";
  return "ההרשמה עוד לא נפתחה";
}

export const LIVE_REG = ["attending", "payment_pending", "standby"];
export const SEAT = ["attending", "payment_pending"];

// The player's own path through a fixture. `bundle` (optional) adds the
// round's context: how full it is, whether it was postponed, credit use.
export function myPath(reg, player, bundle = null) {
  const member = Boolean(player?.is_monthly_member);
  const labels = member ? ["נרשמת", "מאושר"] : ["נרשמת", "תשלום", "מאושר"];
  const status = reg?.status;
  const paid = Boolean(reg?.payment_confirmed);
  const mk = (now, nowLabel, off = false) => labels.map((label, i) => ({
    label: i === now ? nowLabel || label : label,
    state: off ? (i === 0 ? "off" : "todo") : i < now ? "done" : i === now ? "now" : "todo"
  }));
  if (!status) return { steps: mk(-1), tone: "", headline: "עוד לא נרשמת", caption: "החליקו את הכדור לשער כדי לשריין מקום." };
  if (status === "not_attending") return { steps: mk(0, "לא מגיע", true), tone: "flare", headline: "לא מגיע הפעם", caption: "סימנת שלא תגיע למחזור הזה." };
  if (status === "cancelled") {
    const byDate = reg.reconfirm_state === "declined";
    return {
      steps: mk(0, "בוטל", true), tone: "flare", headline: byDate ? "לא מגיע במועד החדש" : "ביטלת",
      caption: reg.cancellation_review
        ? `הביטול טופל · ${reg.cancellation_review}`
        : byDate
          ? `המקום שלך שוחרר בגלל שינוי המועד.${paid ? " שילמת — המנהל יחליט על זיכוי." : ""}`
          : "הביטול נשלח וממתין לטיפול המנהל."
    };
  }
  if (status === "standby") {
    const at = !member && paid ? 2 : 1;
    const q = bundle?.queue;
    // Before any pitch is complete, everyone is "waiting" — but not on a
    // waiting list: the pitch opens once enough players have registered (A1-13).
    if (bundle?.match?.status === "draft" && q && q.seated === 0 && !reg.held_on_standby) {
      return {
        steps: mk(Math.min(at, labels.length - 1), "נרשמת"), tone: "ice", headline: "נרשמת!",
        caption: `המגרש נפתח כשיהיו ${q.capacity} נרשמים — כרגע ${q.registered}/${q.capacity}. נעדכן אותך ברגע שהוא נסגר.`
      };
    }
    return {
      steps: mk(Math.min(at, labels.length - 1), paid && !member ? "שולם · ממתין" : "בהמתנה"), tone: "ice", headline: "ברשימת ההמתנה",
      caption: reg.held_on_standby
        ? "המנהל העביר אותך להמתנה. אם יתפנה מקום — המנהל יחליט."
        : paid || member ? "כשיתפנה מקום תאושר אוטומטית ותקבל הודעה." : "כשיתפנה מקום תקבל הודעה ותתבקש לשלם."
    };
  }
  if (status === "payment_pending") return { steps: mk(1, "ממתין לתשלום"), tone: "gold", headline: "יש לך מקום!", caption: "השלם תשלום כדי לסגור אותו סופית." };
  return {
    steps: mk(labels.length), tone: "volt", headline: "אתה בפנים",
    caption: "רשום ומאושר. נתראה על הדשא."
  };
}

// What cancelling means for this player right now — shown before they
// confirm, so nobody cancels on a wrong assumption (N-C03, N-D03). Only
// describes the existing rules; it decides nothing.
export function cancelConsequences(reg, player, bundle) {
  const member = Boolean(player?.is_monthly_member);
  const status = bundle?.match?.status;
  const onTeam = Boolean(findAssignment(bundle, player?.id));
  const lines = [];
  if (reg?.status === "standby") {
    lines.push("אתה ברשימת ההמתנה — תצא ממנה, ואף אחד לא נפגע.");
  } else if (status === "teams_published" || (status === "teams_draft" && onTeam)) {
    lines.push(onTeam
      ? "ההרכבים כבר נבנו: הקבוצה שלך תישאר חסרה עד שהמנהל יכניס מחליף. המנהל יקבל הודעה."
      : "ההרכבים כבר נבנו, והמנהל יקבל הודעה.");
  } else {
    lines.push("המקום שלך יעבור לבא בתור.");
  }
  if (member) lines.push("המנוי החודשי שלך לא משתנה.");
  else if (reg?.paid_with_credit) lines.push("שילמת בזיכוי. הזיכוי לא חוזר אוטומטית — המנהל יחליט אם להחזיר אותו.");
  else if (reg?.payment_confirmed) lines.push("שילמת על המחזור. הכסף לא מוחזר אוטומטית — המנהל יחליט אם לתת זיכוי למחזור הבא.");
  else if (reg?.status === "payment_pending") lines.push("עוד לא שילמת, אז אין מה להחזיר.");
  return lines.join("\n");
}

// Why a standby player isn't seated yet — for the admin's queue.
export function waitReason(reg, bundle, position) {
  if (reg.held_on_standby) return "הועבר להמתנה ע״י מנהל — לא ייכנס אוטומטית";
  const q = bundle.queue;
  const status = bundle.match.status;
  if (status === "draft" && q && q.seated === 0) return `ממתין למגרש מלא: ${q.registered}/${q.capacity} נרשמים`;
  if (status !== "draft") return "ההרכבים נבנו — נכנס רק אם תכניסו אותו";
  if (q && q.registered % q.capacity !== 0) return `מקום ${position} בתור · מגרש נוסף נפתח כשיצטרפו עוד ${q.capacity - (q.registered % q.capacity)}`;
  return `מקום ${position} בתור — ייכנס כשיתפנה מקום`;
}

export function findAssignment(bundle, playerId) {
  for (const pitch of bundle?.pitches || []) {
    for (const team of pitch.teams || []) {
      if (team.players?.some((p) => p.id === playerId)) return { pitch, team };
    }
  }
  return null;
}

export const capacityOf = (match) => Number(match?.teams_per_pitch || 3) * Number(match?.players_per_team || 5);

export function strength(p, w = { attack: 50, defense: 40, stamina: 10 }) {
  return (Number(p.attack || 0) * w.attack + Number(p.defense || 0) * w.defense + Number(p.fitness || 0) * w.stamina) / 100;
}
export function weightsOf(settings) {
  const r = settings?.rank_weights;
  const v = [r?.attack, r?.defense, r?.stamina].map(Number);
  return v.every(Number.isFinite) ? { attack: v[0], defense: v[1], stamina: v[2] } : { attack: 50, defense: 40, stamina: 10 };
}

// Detailed standings rows (server ranks; we add draws/losses etc.)
export function standingsRows(pitch) {
  return (pitch.standings || []).map((team) => {
    const games = (pitch.games || []).filter((g) => g.team_a_id === team.id || g.team_b_id === team.id);
    const draws = games.filter((g) => g.team_a_goals === g.team_b_goals).length;
    return { ...team, mp: games.length, draws, losses: games.length - team.stats.wins - draws, gd: team.stats.goals_for - team.stats.goals_against };
  });
}

export function scorers(goals, players = []) {
  const map = new Map();
  const name = (id, fallback) => fallback || players.find((p) => p.id === id)?.full_name || "";
  for (const g of goals || []) {
    if (g.scorer_id && !g.own_goal) {
      const row = map.get(g.scorer_id) || { id: g.scorer_id, name: name(g.scorer_id, g.scorer_name), goals: 0, assists: 0 };
      row.goals += 1; map.set(g.scorer_id, row);
    }
    if (g.assist_id) {
      const row = map.get(g.assist_id) || { id: g.assist_id, name: name(g.assist_id, g.assist_name), goals: 0, assists: 0 };
      row.assists += 1; map.set(g.assist_id, row);
    }
  }
  return [...map.values()].sort((a, b) => b.goals - a.goals || b.assists - a.assists || a.name.localeCompare(b.name, "he"));
}

export function isValidPhone(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  return /^05\d{8}$/.test(d) || /^9725\d{8}$/.test(d);
}

export function sundaysOf(year, month) {
  const out = [];
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  for (let d = 1; d <= days; d++) {
    const dt = new Date(Date.UTC(year, month - 1, d));
    if (dt.getUTCDay() === 0) out.push(dt.toISOString().slice(0, 10));
  }
  return out;
}

export const ROLE_LABEL = { admin: "מנהל", stats_admin: "עוזר מנהל", player: "שחקן" };
export const STATUS_LABEL = { pending: "ממתין לאישור", active: "פעיל", inactive: "לא פעיל", blocked: "חסום" };
export const REG_LABEL = { attending: "מאושר", payment_pending: "ממתין לתשלום", standby: "המתנה", cancelled: "ביטל", not_attending: "לא מגיע" };
