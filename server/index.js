import express from "express";
import cors from "cors";
import morgan from "morgan";
import dotenv from "dotenv";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import multer from "multer";
import webpush from "web-push";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { query, withClient } from "./db.js";
import { hashPassword, verifyPassword } from "./passwords.js";
import { createLimiter, detectImageType, UPLOAD_NAME, acceptableAvatarUrl, TRUSTED_PROXIES } from "./security.js";
import { pushUrl } from "./push-links.js";

dotenv.config();

const app = express();
const port = Number(process.env.API_PORT || 3015);
// req.ip = the real client address behind the host nginx (see security.js).
app.set("trust proxy", TRUSTED_PROXIES);

app.use(cors({ origin: process.env.WEB_ORIGIN || true }));
app.use(express.json());
app.use(morgan("dev"));

// Admin push notifications (see db/migrations/013_push_notifications.sql).
// Keys are generated once and live in the deploy environment, same as every
// other secret this app already keeps in compose.yml rather than a vault.
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:admin@example.com",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
}

// Profile photos, uploaded during signup or from the profile screen. Served
// under /api/uploads so the existing /api/ reverse-proxy rule covers it too —
// no separate proxy location needed on the host.
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(process.cwd(), "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
// Who may upload (release preparation 2026-12-08): a signed-in active
// player (profile photo), or someone in the middle of signing up who holds
// the club's join code (?code=) — the same proof /api/players itself asks
// for. The type is decided from the file's own bytes; the stored name is
// always server-generated, so nothing the uploader sends reaches the path.
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
const uploadAvatar = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: AVATAR_MAX_BYTES, files: 1, fields: 5, parts: 6 }
});
const parseAvatar = (req, res) => new Promise((resolve) => uploadAvatar.single("avatar")(req, res, (err) => resolve(err || null)));
const uploadLimiter = createLimiter({ windowMs: 60 * 60_000, max: 30 });
// Wrong join codes (signup, organization lookup, phone check, uploads) —
// per address, so guessing codes is slow while real signups never notice.
const joinCodeFailures = createLimiter({ windowMs: 15 * 60_000, max: 20 });
const TOO_MANY_TRIES = (seconds) => `יותר מדי ניסיונות. נסו שוב בעוד ${Math.max(1, Math.ceil(seconds / 60))} דקות.`;
function refuseTooMany(res, limiter, key) {
  res.set("Retry-After", String(limiter.retryAfter(key)));
  return res.status(429).json({ error: TOO_MANY_TRIES(limiter.retryAfter(key)), code: "rate_limited" });
}
// A wrong join code from this address.
function joinCodeMiss(req) {
  joinCodeFailures.hit(`ip:${req.ip}`);
}
const ownHosts = (req) => [req.get("host"), process.env.WEB_ORIGIN && new URL(process.env.WEB_ORIGIN).host].filter(Boolean);

app.post("/api/uploads/avatar", asyncRoute(async (req, res) => {
  const user = await currentUser(req);
  let bucket;
  if (user) {
    bucket = `user:${user.id}`;
  } else {
    const code = String(req.query.code || "").trim();
    if (!code) return res.status(401).json({ error: "כדי להעלות תמונה יש להתחבר, או להזין קודם את קוד הארגון בטופס ההרשמה", code: "auth_required" });
    if (joinCodeFailures.blocked(`ip:${req.ip}`)) return refuseTooMany(res, joinCodeFailures, `ip:${req.ip}`);
    const { rows } = await query("SELECT id FROM organizations WHERE is_active AND upper(join_code) = upper($1)", [code]);
    if (!rows[0]) {
      joinCodeMiss(req);
      return res.status(403).json({ error: "קוד ארגון לא תקין", code: "bad_join_code" });
    }
    bucket = `ip:${req.ip}`;
  }
  if (uploadLimiter.blocked(bucket)) return refuseTooMany(res, uploadLimiter, bucket);
  const err = await parseAvatar(req, res);
  if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "התמונה גדולה מדי — עד 5MB", code: "too_large" });
  if (err || !req.file) return res.status(400).json({ error: "יש להעלות תמונה (jpg/png/webp/gif) עד 5MB", code: "no_image" });
  const type = detectImageType(req.file.buffer);
  if (!type) return res.status(400).json({ error: "הקובץ אינו תמונה תקינה (jpg/png/webp/gif)", code: "not_an_image" });
  uploadLimiter.hit(bucket);
  const name = `${crypto.randomUUID()}.${type}`;
  await fs.promises.writeFile(path.join(UPLOAD_DIR, name), req.file.buffer, { flag: "wx", mode: 0o644 });
  res.status(201).json({ url: `/api/uploads/${name}` });
}));
// Served only under the names the upload above creates, never sniffed or
// run as anything but an image.
app.use("/api/uploads", (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  if (!UPLOAD_NAME.test(req.path.slice(1))) return res.status(404).end();
  res.set({ "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" });
  next();
}, express.static(UPLOAD_DIR, { dotfiles: "deny", index: false, redirect: false }));

const playerFields = `
  id, full_name, phone, role, status, avatar_url, joined_at,
  is_monthly_member, is_senior_pitch, tags
`;

const publicPlayerSelect = (alias = "p") => `
  ${alias}.id,
  ${alias}.full_name,
  ${alias}.phone,
  ${alias}.role,
  ${alias}.status,
  ${alias}.avatar_url,
  ${alias}.joined_at,
  ${alias}.is_monthly_member,
  ${alias}.is_senior_pitch,
  ${alias}.tags
`;

const FIXED_TEAM_COLORS = [
  ["לבן", "#f8fafc"],
  ["שחור", "#111827"],
  ["ירוק", "#22c55e"],
  ["כחול", "#3b82f6"],
  ["צהוב", "#facc15"],
  ["כתום", "#f97316"],
  ["סגול", "#8b5cf6"],
  ["אדום", "#ef4444"],
  ["אפור", "#94a3b8"],
  ["ורוד", "#ec4899"]
];

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

// Israeli mobile numbers only, validated against the real numbering plan
// (not just digit count) via libphonenumber-js — a landline, an invalid or
// incomplete number, or a non-Israeli number are all rejected. Accepts
// local (05XXXXXXXX) or international (+9725XXXXXXXX) input; spaces,
// hyphens and parentheses are stripped first. Returns the E.164 form
// ("+972501234567") to store, or null if the input doesn't qualify.
function normalizeIsraeliMobile(raw) {
  const cleaned = String(raw || "").replace(/[\s\-()]/g, "");
  if (!cleaned) return null;
  const phoneNumber = parsePhoneNumberFromString(cleaned, "IL");
  if (!phoneNumber || !phoneNumber.isValid() || phoneNumber.country !== "IL") return null;
  const type = phoneNumber.getType();
  if (type !== "MOBILE" && type !== "FIXED_LINE_OR_MOBILE") return null;
  return phoneNumber.number;
}

// Accounts created before E.164 normalization kept whatever string was
// typed at signup (usually local "05XXXXXXXX"); accounts created after
// store E.164. Building every plausible stored form lets a phone lookup
// (login, duplicate checks) match either era without a data migration.
function phoneLookupCandidates(raw) {
  const trimmed = String(raw || "").trim();
  const candidates = new Set([trimmed]);
  const cleaned = trimmed.replace(/[\s\-()]/g, "");
  if (cleaned) candidates.add(cleaned);
  const e164 = normalizeIsraeliMobile(cleaned);
  if (e164) {
    candidates.add(e164);
    candidates.add(`0${e164.slice(4)}`); // +972XXXXXXXXX -> 0XXXXXXXXX
  }
  candidates.delete("");
  return [...candidates];
}

// Sessions: login hands the client a signed token, and every request proves
// who it is with `Authorization: Bearer <token>`. The token is
// base64url(JSON {sub, exp}) + "." + HMAC-SHA256 of that part, keyed by
// SESSION_SECRET — the server never trusts a bare user id from the client.
// Stateless, so logging out is client-side; rotating SESSION_SECRET signs
// everyone out at once.
const SESSION_SECRET = process.env.SESSION_SECRET || "";
if (SESSION_SECRET.length < 32) {
  throw new Error("SESSION_SECRET must be set (at least 32 characters). See .env");
}
const SESSION_TTL_MS = 60 * 24 * 60 * 60 * 1000; // 60 days

function signSession(payloadPart) {
  return crypto.createHmac("sha256", SESSION_SECRET).update(payloadPart).digest("base64url");
}

function createSessionToken(userId) {
  const payloadPart = Buffer.from(JSON.stringify({ sub: userId, exp: Date.now() + SESSION_TTL_MS })).toString("base64url");
  return `${payloadPart}.${signSession(payloadPart)}`;
}

// Returns the user id the token was issued for, or null if it is missing,
// malformed, tampered with or expired.
function verifySessionToken(token) {
  const [payloadPart, signature, extra] = String(token || "").split(".");
  if (!payloadPart || !signature || extra !== undefined) return null;
  const expected = Buffer.from(signSession(payloadPart));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const { sub, exp } = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
    if (typeof sub !== "string" || typeof exp !== "number" || exp < Date.now()) return null;
    return sub;
  } catch {
    return null;
  }
}

async function currentUser(req) {
  const bearer = /^Bearer\s+(.+)$/i.exec(req.header("authorization") || "");
  const id = verifySessionToken(bearer?.[1]);
  if (!id) return null;
  // credits is deliberately not on publicPlayerSelect (shared with rosters
  // visible to teammates) — it's only ever added here, on the caller's own
  // private user record.
  const { rows } = await query(
    `SELECT ${publicPlayerSelect("players")}, players.org_id, players.credits FROM players WHERE id = $1 AND status = 'active'`,
    [id]
  );
  const user = rows[0];
  if (!user) return null;

  // Org-independent: a platform admin manages organizations themselves, not
  // any one org's data, so this is keyed by phone rather than derived from
  // any org membership below.
  const { rows: platformAdminRows } = await query(
    "SELECT 1 FROM platform_admins WHERE phone = $1",
    [user.phone]
  );
  user.is_platform_admin = platformAdminRows.length > 0;

  // Every org this player belongs to, with the role that applies there.
  const { rows: memberships } = await query(
    `SELECT m.org_id, m.role, m.status, m.is_monthly_member, m.is_senior_pitch,
            o.name AS org_name, o.slug AS org_slug
     FROM player_organizations m
     JOIN organizations o ON o.id = m.org_id
     WHERE m.player_id = $1 AND m.status = 'active' AND o.is_active
     ORDER BY o.name`,
    [id]
  );
  user.organizations = memberships;

  // Active org: the one requested via header if the player is a member of it,
  // otherwise their home org. Never trust the header without checking membership.
  const requested = req.header("x-org-id");
  const match = requested && memberships.find((row) => row.org_id === requested);
  const active = match || memberships.find((row) => row.org_id === user.org_id) || memberships[0];
  if (active) {
    user.org_id = active.org_id;
    user.org_name = active.org_name;
    user.org_slug = active.org_slug;
    // The role that applies in the ACTIVE org governs this request.
    user.role = active.role;
    user.is_monthly_member = active.is_monthly_member;
    user.is_senior_pitch = active.is_senior_pitch;
  }
  return user;
}

// Guard: every admin-scoped resource must belong to the caller's active org.
async function assertOrgOwns(table, id, orgId) {
  const allowed = new Set([
    "matches", "players", "registrations", "pitches", "teams",
    "game_results", "goal_events", "match_standouts"
  ]);
  if (!allowed.has(table)) throw new Error(`unsupported table: ${table}`);
  const { rows } = await query(`SELECT 1 FROM ${table} WHERE id = $1 AND org_id = $2`, [id, orgId]);
  return rows.length > 0;
}

function requireRole(user, roles) {
  return user && roles.includes(user.role);
}

// Flips is_monthly_member on BOTH players and player_organizations — the
// same dual-write PATCH /api/admin/players/:playerId does inline (see below)
// — for one or more players in one org at once. Plain UPDATE, not an upsert:
// every active player already has a player_organizations row from signup.
// Used only by the monthly-subscription flows below, which never touch any
// other player field in the same statement.
async function setMonthlyMembership(client, orgId, playerIds, value) {
  if (!playerIds.length) return;
  await client.query(
    `UPDATE players SET is_monthly_member = $3 WHERE org_id = $1 AND id = ANY($2::uuid[])`,
    [orgId, playerIds, value]
  );
  await client.query(
    `UPDATE player_organizations SET is_monthly_member = $3 WHERE org_id = $1 AND player_id = ANY($2::uuid[])`,
    [orgId, playerIds, value]
  );
}

// Every Sunday in a given calendar month, as 'YYYY-MM-DD' strings. Pure UTC
// calendar math (no timezone) — a subscription's match_dates are plain
// calendar dates, same as matches.match_date, never a real-world instant.
function sundaysInMonth(year, month) {
  const dates = [];
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCDay() === 0) dates.push(date.toISOString().slice(0, 10));
  }
  return dates;
}

// No stored total — always recomputed from the current dates/price so it
// can never drift from what's actually shown.
function subscriptionTotal(row) {
  return (Array.isArray(row.match_dates) ? row.match_dates.length : 0) * row.price_per_match;
}

// Who a push notification actually reaches. "player"/single-player targeting
// is just 'custom' with a one-element id list — no separate branch needed.
async function resolveNotificationAudience(orgId, audienceType, params = {}) {
  if (audienceType === "all") {
    const { rows } = await query(
      "SELECT id, full_name, avatar_url FROM players WHERE org_id = $1 AND status = 'active' ORDER BY full_name",
      [orgId]
    );
    return rows;
  }
  if (audienceType === "members" || audienceType === "one_timers") {
    const { rows } = await query(
      "SELECT id, full_name, avatar_url FROM players WHERE org_id = $1 AND status = 'active' AND is_monthly_member = $2 ORDER BY full_name",
      [orgId, audienceType === "members"]
    );
    return rows;
  }
  if (audienceType === "match") {
    if (!params.matchId) return [];
    const { rows } = await query(
      `SELECT p.id, p.full_name, p.avatar_url
       FROM registrations r
       JOIN players p ON p.id = r.player_id
       WHERE r.match_id = $1 AND r.org_id = $2 AND r.status IN ('attending', 'payment_pending', 'standby') AND p.status = 'active'
       ORDER BY p.full_name`,
      [params.matchId, orgId]
    );
    return rows;
  }
  // Payment reminders reach only players whose payment is still open,
  // resolved at send time — so a scheduled or repeating reminder never
  // reaches someone who has paid, left the round, or whose round is over.
  if (audienceType === "unpaid_round") {
    const matchId = params.matchId || (await getActiveMatch(orgId))?.id;
    if (!matchId) return [];
    const { rows } = await query(
      `SELECT p.id, p.full_name, p.avatar_url
       FROM registrations r JOIN players p ON p.id = r.player_id JOIN matches m ON m.id = r.match_id
       WHERE r.match_id = $1 AND r.org_id = $2 AND r.status = 'payment_pending' AND NOT r.payment_confirmed
         AND NOT p.is_monthly_member AND m.status NOT IN ('finished', 'stats_published') AND p.status = 'active'
       ORDER BY p.full_name`,
      [matchId, orgId]
    );
    return rows;
  }
  if (audienceType === "unpaid_subscription") {
    const { rows: subs } = await query(
      "SELECT * FROM monthly_subscriptions WHERE org_id = $1 AND status = 'open' ORDER BY year DESC, month DESC LIMIT 1",
      [orgId]
    );
    const sub = subs[0];
    if (!sub) return [];
    const { rows } = await query(
      `SELECT p.id, p.full_name, p.avatar_url FROM players p
       WHERE p.org_id = $1 AND p.status = 'active'
         AND (EXISTS (SELECT 1 FROM subscription_signups s WHERE s.subscription_id = $2 AND s.player_id = p.id AND NOT s.paid)
              OR (p.is_monthly_member AND $3::boolean AND NOT EXISTS (SELECT 1 FROM subscription_signups s WHERE s.subscription_id = $2 AND s.player_id = p.id)))
       ORDER BY p.full_name`,
      [orgId, sub.id, !sub.transition_at]
    );
    return rows;
  }
  if (audienceType === "custom") {
    const ids = Array.isArray(params.playerIds) ? params.playerIds : [];
    if (!ids.length) return [];
    const { rows } = await query(
      "SELECT id, full_name, avatar_url FROM players WHERE org_id = $1 AND status = 'active' AND id = ANY($2::uuid[]) ORDER BY full_name",
      [orgId, ids]
    );
    return rows;
  }
  return [];
}

// A goal recorded with "scorer unknown" (D2) is named as such everywhere —
// including the classic app — and never counts for any player.
const SCORER_NAME_SQL = "CASE WHEN ge.unknown_scorer THEN 'כובש לא ידוע' ELSE scorer.full_name END";

// The last round whose results were published (N-F03): the Table tab keeps
// showing it while the next round is being prepared or played.
async function getLastPublishedMatch(orgId) {
  const { rows } = await query(
    `SELECT * FROM matches WHERE org_id = $1 AND status = 'stats_published'
     ORDER BY match_date DESC, starts_at DESC LIMIT 1`,
    [orgId]
  );
  return rows[0] || null;
}

async function getActiveMatch(orgId) {
  const { rows } = await query(
    `SELECT * FROM matches
     WHERE org_id = $1
     ORDER BY (status <> 'stats_published') DESC, match_date DESC, starts_at DESC
     LIMIT 1`,
    [orgId]
  );
  return rows[0] || null;
}

async function getMatchById(matchId, orgId) {
  const { rows } = await query("SELECT * FROM matches WHERE id = $1 AND org_id = $2", [matchId, orgId]);
  return rows[0] || null;
}

async function getMatchBundle(matchId, includeRatings = false, orgId = null, viewerId = null) {
  const [matchResult, registrations, pitches, teams, teamPlayers, games, goals, standouts] = await Promise.all([
    query(`SELECT * FROM matches WHERE id = $1 AND ($2::uuid IS NULL OR org_id = $2)`, [matchId, orgId]),
    query(
      `SELECT r.*,
        p.full_name AS player_name,
        p.phone AS player_phone,
        p.role AS player_role,
        p.status AS player_status,
        p.avatar_url AS player_avatar_url,
        p.is_monthly_member,
        p.is_senior_pitch
       FROM registrations r
       JOIN players p ON p.id = r.player_id
       WHERE r.match_id = $1 AND ($2::uuid IS NULL OR r.org_id = $2)
       ORDER BY r.requested_at ASC`,
      [matchId, orgId]
    ),
    query(`SELECT * FROM pitches WHERE match_id = $1 AND ($2::uuid IS NULL OR org_id = $2) ORDER BY pitch_number`, [matchId, orgId]),
    query(
      `SELECT t.*
       FROM teams t
       JOIN pitches p ON p.id = t.pitch_id
       WHERE p.match_id = $1 AND ($2::uuid IS NULL OR t.org_id = $2)
       ORDER BY p.pitch_number, t.sort_order`,
      [matchId, orgId]
    ),
    query(
      `SELECT tp.team_id, ${includeRatings ? "p.*, ROUND((p.attack * 0.5 + p.defense * 0.4 + p.fitness * 0.1)::numeric, 1) AS overall" : publicPlayerSelect("p")}
       FROM team_players tp
       JOIN players p ON p.id = tp.player_id
       JOIN teams t ON t.id = tp.team_id
       JOIN pitches pi ON pi.id = t.pitch_id
       WHERE pi.match_id = $1 AND ($2::uuid IS NULL OR tp.org_id = $2)
       ORDER BY p.full_name`,
      [matchId, orgId]
    ),
    query(
      `SELECT * FROM game_results
       WHERE pitch_id IN (SELECT id FROM pitches WHERE match_id = $1)
         AND ($2::uuid IS NULL OR org_id = $2)
       ORDER BY sort_order`,
      [matchId, orgId]
    ),
    query(
      `SELECT ge.*, ${SCORER_NAME_SQL} AS scorer_name, assist.full_name AS assist_name
       FROM goal_events ge
       LEFT JOIN players scorer ON scorer.id = ge.scorer_id
       LEFT JOIN players assist ON assist.id = ge.assist_id
       WHERE ge.game_id IN (
         SELECT gr.id FROM game_results gr
         JOIN pitches p ON p.id = gr.pitch_id
         WHERE p.match_id = $1
       ) AND ($2::uuid IS NULL OR ge.org_id = $2)
       ORDER BY ge.created_at, ge.id`,
      [matchId, orgId]
    ),
    query(
      `SELECT ms.*, p.full_name, p.avatar_url
       FROM match_standouts ms
       JOIN players p ON p.id = ms.player_id
       WHERE ms.match_id = $1 AND ($2::uuid IS NULL OR ms.org_id = $2)
       ORDER BY ms.sort_order`,
      [matchId, orgId]
    )
  ]);

  const match = matchResult.rows[0];
  const teamMap = new Map(teams.rows.map((team) => [team.id, { ...team, players: [], stats: null }]));
  for (const player of teamPlayers.rows) {
    teamMap.get(player.team_id)?.players.push(player);
  }

  const pitchList = pitches.rows.map((pitch) => ({
    ...pitch,
    teams: teams.rows.filter((team) => team.pitch_id === pitch.id).map((team) => teamMap.get(team.id)),
    games: games.rows.filter((game) => game.pitch_id === pitch.id)
  }));

  const standings = computeStandings(pitchList, goals.rows);

  // Results are the admin's to publish. Until the match reaches
  // 'stats_published' a player's bundle carries no scores, standings, goals or
  // standouts — withheld here rather than merely hidden in the UI, so entering
  // a result mid-match never leaks it through the API.
  // Admin callers (includeRatings) always get the full picture.
  const resultsPublished = includeRatings || match?.status === "stats_published";

  // A flat "who's coming" list, ordered purely by when people registered —
  // usable during the week while registration is still open and no teams
  // have been built. "Playing" reuses rebalanceRegistrationQueue's own
  // verdict (status) rather than re-deriving capacity here — confirmation
  // happens in whole pitch-sized batches (each exactly players_per_team ×
  // teams_per_pitch), which can outrun approved_pitch_count while the group
  // is still filling up, so recomputing a single-pitch capacity here would
  // under-count who's actually confirmed. Only 'standby' is not playing;
  // 'payment_pending' still holds a seat, same as an unpaid one-timer does
  // everywhere else in the app.
  // Membership and payment status are an admin concern, never a fellow
  // player's — withheld from the wire entirely for non-admin callers, not
  // just hidden in the UI, same reasoning as resultsPublished above.
  const rosterPublished = includeRatings || match?.roster_published;
  const roster = rosterPublished
    ? registrations.rows
        .filter((registration) => !["cancelled", "not_attending"].includes(registration.status))
        .map((registration) => ({
          id: registration.id,
          player_id: registration.player_id,
          full_name: registration.player_name,
          avatar_url: registration.player_avatar_url,
          requested_at: registration.requested_at,
          playing: registration.status !== "standby",
          ...(includeRatings ? { is_monthly_member: registration.is_monthly_member, status: registration.status } : {})
        }))
    : null;

  // Counts anyone may see (no names): how full the round is, for "3/15 —
  // the pitch opens at 15" on the ticket, and whether games have started
  // (a seated player can't self-cancel after that).
  const active = registrations.rows.filter((row) => ["attending", "payment_pending", "standby"].includes(row.status));
  const queue = {
    registered: active.length,
    seated: active.filter((row) => row.status !== "standby").length,
    capacity: Number(match?.teams_per_pitch || 3) * Number(match?.players_per_team || 5)
  };

  return {
    match,
    roster,
    queue,
    gamesStarted: games.rows.length > 0,
    // Admins get every registration. A player gets only their OWN row —
    // everyone else's phone, payment and membership state stays off the wire
    // (the public "who's coming" list is `roster` above).
    registrations: includeRatings
      ? registrations.rows
      : registrations.rows.filter((row) => viewerId && row.player_id === viewerId),
    pitches: pitchList.map((pitch) => ({
      ...pitch,
      games: resultsPublished ? pitch.games : [],
      teams: pitch.teams.map((team) => ({
        ...team,
        stats: resultsPublished ? standings.teamStats.get(team.id) : undefined
      })),
      standings: resultsPublished ? (standings.byPitch.get(pitch.id) || []) : []
    })),
    games: resultsPublished ? games.rows : [],
    goals: resultsPublished ? goals.rows : [],
    standouts: resultsPublished ? standouts.rows : []
  };
}

function computeStandings(pitches, goals) {
  const teamStats = new Map();
  const byPitch = new Map();
  const headToHead = new Map();

  for (const pitch of pitches) {
    for (const team of pitch.teams) {
      teamStats.set(team.id, { points: 0, wins: 0, penalty_wins: 0, goals_for: 0, goals_against: 0 });
    }
    for (const game of pitch.games) {
      const a = teamStats.get(game.team_a_id);
      const b = teamStats.get(game.team_b_id);
      a.goals_for += game.team_a_goals;
      a.goals_against += game.team_b_goals;
      b.goals_for += game.team_b_goals;
      b.goals_against += game.team_a_goals;

      if (game.team_a_goals > game.team_b_goals) {
        a.points += 3;
        a.wins += 1;
        headToHead.set(`${game.team_a_id}:${game.team_b_id}`, (headToHead.get(`${game.team_a_id}:${game.team_b_id}`) || 0) + 1);
      } else if (game.team_b_goals > game.team_a_goals) {
        b.points += 3;
        b.wins += 1;
        headToHead.set(`${game.team_b_id}:${game.team_a_id}`, (headToHead.get(`${game.team_b_id}:${game.team_a_id}`) || 0) + 1);
      } else if (game.penalty_winner_id && [game.team_a_id, game.team_b_id].includes(game.penalty_winner_id)) {
        // Level after the game, decided on penalties: still a draw on the
        // scoreline (W-D-L untouched), but the shoot-out winner takes 2
        // points to the loser's 1 and wins the head-to-head.
        const winnerId = game.penalty_winner_id;
        const loserId = winnerId === game.team_a_id ? game.team_b_id : game.team_a_id;
        (winnerId === game.team_a_id ? a : b).points += 2;
        (winnerId === game.team_a_id ? b : a).points += 1;
        (winnerId === game.team_a_id ? a : b).penalty_wins += 1;
        headToHead.set(`${winnerId}:${loserId}`, (headToHead.get(`${winnerId}:${loserId}`) || 0) + 1);
      } else {
        a.points += 1;
        b.points += 1;
      }
    }

    const ranked = pitch.teams
      .map((team) => ({ ...team, stats: teamStats.get(team.id) }))
      .sort((a, b) => {
        const score = b.stats.points - a.stats.points || b.stats.wins - a.stats.wins || b.stats.goals_for - a.stats.goals_for;
        if (score !== 0) return score;
        return (headToHead.get(`${b.id}:${a.id}`) || 0) - (headToHead.get(`${a.id}:${b.id}`) || 0);
      });
    byPitch.set(pitch.id, ranked);
  }

  for (const goal of goals) {
    const stats = teamStats.get(goal.team_id);
    if (stats) stats.goals_for = stats.goals_for;
  }

  return { teamStats, byPitch };
}

app.get("/api/health", asyncRoute(async (_req, res) => {
  const { rows } = await query("SELECT now() AS now");
  res.json({ ok: true, database: rows[0].now });
}));

// There is deliberately NO endpoint that lists organizations: clubs are never
// enumerated publicly, and the login page names none until a code resolves.
//
// Resolve a join code to the club it belongs to — the only way in. A wrong code
// is a flat 404, so this never reveals whether a club merely exists.
app.post("/api/organizations/lookup", asyncRoute(async (req, res) => {
  const code = String(req.body?.joinCode || "").trim();
  if (!code) return res.status(400).json({ error: "יש להזין קוד ארגון" });
  if (joinCodeFailures.blocked(`ip:${req.ip}`)) return refuseTooMany(res, joinCodeFailures, `ip:${req.ip}`);
  const { rows } = await query(
    `SELECT id, name, slug FROM organizations
     WHERE is_active AND upper(join_code) = upper($1)`,
    [code]
  );
  if (!rows[0]) {
    joinCodeMiss(req);
    return res.status(404).json({ error: "קוד ארגון לא נמצא" });
  }
  const org = rows[0];
  // The signup form needs to know, up front, whether there's a second
  // (questionnaire) step to show — fetched here so it's one round trip
  // instead of a second unauthenticated lookup.
  const [settingsRow, questions] = await Promise.all([
    query("SELECT value FROM settings WHERE org_id = $1 AND key = 'registration_questionnaire_enabled'", [org.id]),
    query(
      `SELECT id, label, type, options, scale_min, scale_max, scale_min_label, scale_max_label, required
       FROM registration_questions WHERE org_id = $1 AND active ORDER BY sort_order, created_at`,
      [org.id]
    )
  ]);
  const questionnaireEnabled = settingsRow.rows[0]?.value === true;
  res.json({
    organization: org,
    questionnaireEnabled,
    questions: questionnaireEnabled ? questions.rows : []
  });
}));

// Brute-force protection (release preparation 2026-12-08). Only FAILED
// sign-ins count, in three temporary buckets: this account from this address
// (the tight one), this address across all accounts (one source guessing many
// numbers — generous, since a club may share one Wi-Fi), and this account
// from everywhere (many addresses against one person — needs several
// addresses before it bites, so a stranger cannot lock someone out alone).
// Every block ends by itself after 15 minutes; a successful sign-in clears
// that account-and-address bucket. Used by both the classic and new apps.
const LOGIN_WINDOW_MS = 15 * 60_000;
const loginFailByAccountIp = createLimiter({ windowMs: LOGIN_WINDOW_MS, max: 8 });
const loginFailByIp = createLimiter({ windowMs: LOGIN_WINDOW_MS, max: 40 });
const loginFailByAccount = createLimiter({ windowMs: LOGIN_WINDOW_MS, max: 30 });
function loginBuckets(req, phone) {
  const account = normalizeIsraeliMobile(phone) || String(phone || "").replace(/\D/g, "") || "-";
  return [[loginFailByAccountIp, `${account}|${req.ip}`], [loginFailByIp, req.ip], [loginFailByAccount, account]];
}

app.post("/api/login", asyncRoute(async (req, res) => {
  const { phone, password, orgSlug } = req.body;
  const buckets = loginBuckets(req, phone);
  const full = buckets.find(([limiter, key]) => limiter.blocked(key));
  if (full) {
    const [limiter, key] = full;
    res.set("Retry-After", String(limiter.retryAfter(key)));
    return res.status(429).json({ error: `יותר מדי ניסיונות התחברות שגויים. נסו שוב בעוד ${Math.ceil(limiter.retryAfter(key) / 60)} דקות.`, code: "rate_limited" });
  }
  const failed = () => buckets.forEach(([limiter, key]) => limiter.hit(key));
  // Phone is unique per org, so one number may exist in several organizations.
  // Older accounts were stored exactly as typed at signup (usually local
  // "05XXXXXXXX"); newer ones are stored normalized to E.164 — matching
  // every plausible stored form here means both eras log in the same way,
  // with no data migration. The password hash is salted with whatever
  // string actually ended up in players.phone for that row (not the raw
  // login input), since that's what was used to compute it at signup.
  const { rows } = await query(
    `SELECT ${publicPlayerSelect("players")}, players.password_hash, players.org_id,
            o.name AS org_name, o.slug AS org_slug
     FROM players
     JOIN organizations o ON o.id = players.org_id
     WHERE players.phone = ANY($1::text[]) AND o.is_active
     ORDER BY o.name`,
    [phoneLookupCandidates(phone)]
  );
  // bcrypt (see passwords.js); rows still on an older format are upgraded to
  // bcrypt(password) right here, the one moment the password is known.
  const candidates = [];
  for (const row of rows) {
    if (row.status !== "active") continue;
    const { ok, needsUpgrade } = await verifyPassword(row.phone, password || "", row.password_hash);
    if (!ok) continue;
    if (needsUpgrade) {
      await query("UPDATE players SET password_hash = $1 WHERE id = $2", [await hashPassword(password), row.id]);
    }
    candidates.push(row);
  }

  // An explicit organization was chosen: the account must exist in THAT org.
  // Never silently fall back to a different one.
  if (orgSlug) {
    const match = candidates.find((row) => row.org_slug === orgSlug);
    if (!match) {
      if (!candidates.length) failed();
      return res.status(401).json({
        error: candidates.length
          ? "החשבון הזה לא קיים בארגון שנבחר"
          : "טלפון או סיסמה לא נכונים, או שהחשבון עדיין לא אושר"
      });
    }
    delete match.password_hash;
    buckets[0][0].reset(buckets[0][1]);
    await query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id)
       VALUES ($1, $2, 'login', 'player', $2)`,
      [match.org_id, match.id]
    );
    return res.json({ user: match, token: createSessionToken(match.id) });
  }

  if (!candidates.length) {
    failed();
    return res.status(401).json({ error: "טלפון או סיסמה לא נכונים, או שהחשבון עדיין לא אושר" });
  }

  // Same phone+password valid in several clubs and no choice made — ask which,
  // rather than guessing and signing them into the wrong one. The login screen
  // always sends the org it unlocked, so this is a safety net for other API
  // callers rather than a path that UI reaches.
  if (candidates.length > 1) {
    return res.status(409).json({
      error: "המספר הזה רשום בכמה ארגונים. יש לבחור ארגון",
      needsOrg: true,
      organizations: candidates.map((row) => ({ org_id: row.org_id, name: row.org_name, slug: row.org_slug }))
    });
  }

  const user = candidates[0];
  delete user.password_hash;
  buckets[0][0].reset(buckets[0][1]);
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id)
     VALUES ($1, $2, 'login', 'player', $2)`,
    [user.org_id, user.id]
  );
  res.json({ user, token: createSessionToken(user.id) });
}));

app.get("/api/bootstrap", asyncRoute(async (_req, res) => {
  const user = await currentUser(_req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const orgId = user.org_id;
  const [players, settings, activeMatch, openSubscription] = await Promise.all([
    query(
      `SELECT ${publicPlayerSelect("players")} FROM players
       WHERE org_id = $1 AND status IN ('active', 'pending')
       ORDER BY role DESC, full_name`,
      [orgId]
    ),
    query("SELECT key, value FROM settings WHERE org_id = $1", [orgId]),
    getActiveMatch(orgId),
    // The latest PUBLISHED window — a newly published month naturally
    // supersedes the old one here, no expiry field needed.
    query(
      `SELECT * FROM monthly_subscriptions WHERE org_id = $1 AND status = 'open' ORDER BY year DESC, month DESC LIMIT 1`,
      [orgId]
    )
  ]);
  const bundle = activeMatch ? await getMatchBundle(activeMatch.id, false, orgId, user.id) : null;
  const lastPublishedMatch = activeMatch && activeMatch.status !== "stats_published" ? await getLastPublishedMatch(orgId) : null;
  const lastPublished = lastPublishedMatch ? await getMatchBundle(lastPublishedMatch.id, false, orgId, user.id) : null;
  let subscription = null;
  if (openSubscription.rows[0]) {
    const sub = openSubscription.rows[0];
    const { rows: mySignupRows } = await query(
      "SELECT paid, requested_at, payment_link_sent_at FROM subscription_signups WHERE subscription_id = $1 AND player_id = $2",
      [sub.id, user.id]
    );
    subscription = {
      id: sub.id,
      year: sub.year,
      month: sub.month,
      price_per_match: sub.price_per_match,
      match_dates: sub.match_dates,
      total_price: subscriptionTotal(sub),
      payment_deadline: sub.payment_deadline,
      transition_at: sub.transition_at,
      overdue: Boolean(sub.payment_deadline && new Date(sub.payment_deadline).getTime() <= Date.now()),
      mySignup: mySignupRows[0] || null
    };
  }
  // So a player has somewhere to see a notification again after tapping
  // the OS push (or if they never enabled push at all).
  const { rows: notifications } = await query(
    `SELECT n.id, n.title, n.body, n.created_at, n.kind, n.match_id
     FROM notification_recipients nr
     JOIN notification_log n ON n.id = nr.notification_id
     WHERE nr.player_id = $1
     ORDER BY n.created_at DESC
     LIMIT 20`,
    [user.id]
  );
  // The payment link and payer details reach only a player with an open
  // payment request (link sent, not yet marked paid) — never the general
  // settings everyone receives.
  const settingsMap = Object.fromEntries(settings.rows.map((row) => [row.key, row.value]));
  const paymentLink = settingsMap[PAYMENT_LINK_KEY];
  delete settingsMap[PAYMENT_LINK_KEY];
  // Signing up for the month IS the payment request (N-G01): the amount and
  // the matching link show at once, no separate "send link" step.
  const subscriptionDue = Boolean(subscription?.mySignup && !subscription.mySignup.paid);
  const myRegistration = bundle?.registrations?.find((row) => row.player_id === user.id);
  const roundOver = ["finished", "stats_published"].includes(bundle?.match?.status);
  const matchDue = Boolean(
    myRegistration?.payment_link_sent_at && !myRegistration.payment_confirmed && !roundOver &&
    !["cancelled", "not_attending"].includes(myRegistration.status)
  );
  // Each request gets its own link: the one-time link for a fixture, and
  // for the subscription the link matching the days this player pays for.
  const matchUrl = matchDue ? paymentLink?.url || "" : "";
  const subscriptionUrl = subscriptionDue
    ? paymentLink?.[subscriptionLinkKey(subscriptionBillableDays(openSubscription.rows[0], user.credits))] || ""
    : "";
  // What each open request is for, so the player knows what they're paying:
  // amount, round or month, deadline. Shown even when the club hasn't set a
  // link (the player then knows the amount and that the admin will collect).
  const billableDays = subscriptionDue ? subscriptionBillableDays(openSubscription.rows[0], user.credits) : 0;
  const payment = matchDue || subscriptionDue
    ? {
        matchUrl,
        subscriptionUrl,
        forSubscription: subscriptionDue,
        forMatch: matchDue,
        match: matchDue ? {
          matchId: bundle.match.id, title: bundle.match.title, date: bundle.match.match_date,
          amount: Number(bundle.match.one_time_price || 0), url: matchUrl
        } : null,
        subscription: subscriptionDue ? {
          subscriptionId: subscription.id, year: subscription.year, month: subscription.month,
          amount: billableDays * subscription.price_per_match, days: subscription.match_dates.length,
          deadline: subscription.payment_deadline, overdue: subscription.overdue, url: subscriptionUrl
        } : null
      }
    : null;
  res.json({
    user,
    organization: { id: orgId, name: user.org_name, slug: user.org_slug },
    organizations: user.organizations || [],
    players: players.rows,
    settings: settingsMap,
    activeMatch: bundle,
    lastPublished,
    subscription,
    notifications,
    payment
  });
}));

// A player-safe read of any single fixture's bundle (any match in their own
// org, past or present) — getMatchBundle already withholds results/roster
// until the admin publishes them (see its own comments), so this is exactly
// as safe as the activeMatch bundle /api/bootstrap already hands out, just
// addressable by id instead of always "whichever match is active." Powers
// the player-facing fixture stats/history views.
app.get("/api/matches/:matchId/bundle", asyncRoute(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  // Any org the caller is a member of, not just the active one: player
  // history (/api/players/:id/stats) lists the player's home-org fixtures,
  // which a multi-org player may open while another org is active.
  const { rows: owner } = await query("SELECT org_id FROM matches WHERE id = $1", [req.params.matchId]);
  const orgId = owner[0]?.org_id;
  if (!orgId || !user.organizations.some((row) => row.org_id === orgId)) {
    return res.status(404).json({ error: "המשחק לא נמצא" });
  }
  const bundle = await getMatchBundle(req.params.matchId, false, orgId, user.id);
  if (!bundle.match) return res.status(404).json({ error: "המשחק לא נמצא" });
  res.json(bundle);
}));

// Platform admin: manages organizations themselves, never their data. Gated
// on is_platform_admin (see currentUser), never on any org role — being a
// platform admin does not by itself make someone an admin of any org.
app.use("/api/platform", asyncRoute(async (req, res, next) => {
  const user = await currentUser(req);
  if (!user?.is_platform_admin) return res.status(403).json({ error: "אין הרשאת מנהל פלטפורמה" });
  req.user = user;
  next();
}));

function slugify(name) {
  const base = String(name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  // A Hebrew-only name (the common case) strips to nothing — fall back to a
  // short random slug rather than every such org colliding on the same base.
  return base || `club-${crypto.randomBytes(3).toString("hex")}`;
}

async function uniqueSlug(base) {
  let slug = base;
  let suffix = 2;
  while ((await query("SELECT 1 FROM organizations WHERE slug = $1", [slug])).rows.length) {
    slug = `${base}-${suffix}`;
    suffix += 1;
  }
  return slug;
}

// No O/0/I/1 — survives being read aloud or copied by hand. Same alphabet as
// db/migrations/003_org_join_codes.sql, generated in JS instead of SQL here.
const JOIN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomJoinCode() {
  return Array.from({ length: 6 }, () => JOIN_CODE_ALPHABET[crypto.randomInt(JOIN_CODE_ALPHABET.length)]).join("");
}

async function uniqueJoinCode() {
  let code = randomJoinCode();
  while ((await query("SELECT 1 FROM organizations WHERE upper(join_code) = $1", [code])).rows.length) {
    code = randomJoinCode();
  }
  return code;
}

app.get("/api/platform/organizations", asyncRoute(async (_req, res) => {
  const { rows } = await query(
    `SELECT o.id, o.name, o.slug, o.join_code, o.is_active, o.created_at,
       (SELECT COUNT(*)::int FROM players p WHERE p.org_id = o.id) AS player_count,
       COALESCE(
         (SELECT json_agg(json_build_object('id', a.player_id, 'full_name', ap.full_name, 'phone', ap.phone) ORDER BY ap.full_name)
          FROM player_organizations a
          JOIN players ap ON ap.id = a.player_id
          WHERE a.org_id = o.id AND a.role = 'admin' AND a.status = 'active'),
         '[]'
       ) AS admins
     FROM organizations o
     ORDER BY o.created_at DESC`
  );
  res.json({ organizations: rows });
}));

app.post("/api/platform/organizations", asyncRoute(async (req, res) => {
  const { name, slug, joinCode } = req.body;
  if (!name || !String(name).trim()) return res.status(400).json({ error: "יש להזין שם ארגון" });
  const resolvedSlug = await uniqueSlug(slug ? slugify(slug) : slugify(name));
  const resolvedCode = joinCode ? String(joinCode).trim().toUpperCase() : await uniqueJoinCode();
  const { rows } = await query(
    `INSERT INTO organizations (name, slug, join_code) VALUES ($1, $2, $3) RETURNING *`,
    [String(name).trim(), resolvedSlug, resolvedCode]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $2, 'platform_create_org', 'organization', $1, $3)`,
    [rows[0].id, req.user.id, JSON.stringify(rows[0])]
  );
  res.status(201).json({ organization: rows[0] });
}));

app.post("/api/platform/organizations/:orgId/admins", asyncRoute(async (req, res) => {
  const { orgId } = req.params;
  const { phone, fullName } = req.body;
  if (!phone || !String(phone).trim()) return res.status(400).json({ error: "יש להזין טלפון" });
  const { rows: orgRows } = await query("SELECT id FROM organizations WHERE id = $1", [orgId]);
  if (!orgRows[0]) return res.status(404).json({ error: "ארגון לא נמצא" });

  // Look across every org, not just this one — an admin being assigned here
  // may already be a player somewhere else, and that is the same person.
  const { rows: existing } = await query("SELECT id, full_name FROM players WHERE phone = $1 LIMIT 1", [phone]);

  let playerId;
  let playerName;
  if (existing[0]) {
    playerId = existing[0].id;
    playerName = existing[0].full_name;
  } else {
    if (!fullName || !String(fullName).trim()) {
      return res.status(400).json({ error: "שחקן עם הטלפון הזה לא נמצא. יש להזין שם מלא ליצירת משתמש חדש" });
    }
    const { rows: created } = await query(
      `INSERT INTO players (org_id, full_name, phone, password_hash, status, role, avatar_url)
       VALUES ($1, $2, $3, $4, 'active', 'admin', $5)
       RETURNING id, full_name`,
      [orgId, String(fullName).trim(), phone, await hashPassword("123456"), `https://i.pravatar.cc/120?u=${encodeURIComponent(phone)}`]
    );
    playerId = created[0].id;
    playerName = created[0].full_name;
  }

  await query(
    `INSERT INTO player_organizations (player_id, org_id, role, status)
     VALUES ($1, $2, 'admin', 'active')
     ON CONFLICT (player_id, org_id) DO UPDATE SET role = 'admin', status = 'active'`,
    [playerId, orgId]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $2, 'platform_assign_admin', 'player', $3, $4)`,
    [orgId, req.user.id, playerId, JSON.stringify({ phone, fullName: playerName })]
  );
  res.status(201).json({ playerId, fullName: playerName });
}));

app.use("/api/admin", asyncRoute(async (req, res, next) => {
  const user = await currentUser(req);
  if (!requireRole(user, ["admin", "stats_admin"])) return res.status(403).json({ error: "אין הרשאה לפעולה הזו" });
  req.user = user;
  next();
}));

app.get("/api/admin", asyncRoute(async (_req, res) => {
  const orgId = _req.user.org_id;
  const requestedMatchId = _req.query.matchId;
  const selectedMatch = requestedMatchId
    ? await getMatchById(requestedMatchId, orgId)
    : await getActiveMatch(orgId);
  if (requestedMatchId && !selectedMatch) return res.status(404).json({ error: "מחזור לא נמצא" });
  // Read-only: loading (or auto-refreshing) admin screens never changes who
  // holds a seat. The queue is re-derived by the business events themselves.
  const requestedSubscriptionId = _req.query.subscriptionId;
  const [pendingPlayers, payments, cancellations, players, audit, fixtures, pendingJoinRequests, pendingCancellations, pendingPayments, settings, orgRow, registrationQuestions, subscriptions, notifications, scheduledNotifications] = await Promise.all([
    query("SELECT COUNT(*)::int AS count FROM players WHERE org_id = $1 AND status = 'pending'", [orgId]),
    query("SELECT COUNT(*)::int AS count FROM registrations WHERE org_id = $1 AND status = 'payment_pending'", [orgId]),
    query("SELECT COUNT(*)::int AS count FROM registrations WHERE org_id = $1 AND status = 'cancelled' AND cancellation_review IS NULL", [orgId]),
    query(`SELECT *, ROUND((attack * 0.5 + defense * 0.4 + fitness * 0.1)::numeric, 1) AS overall FROM players WHERE org_id = $1 ORDER BY status, full_name`, [orgId]),
    query(`SELECT a.*, p.full_name AS actor_name FROM audit_log a LEFT JOIN players p ON p.id = a.actor_id WHERE a.org_id = $1 ORDER BY a.created_at DESC LIMIT 30`, [orgId]),
    query(
      `SELECT m.*,
        COUNT(DISTINCT pi.id)::int AS pitch_count,
        COUNT(DISTINCT t.id)::int AS team_count,
        COUNT(DISTINCT r.id) FILTER (WHERE r.status IN ('attending', 'payment_pending', 'standby'))::int AS registration_count
       FROM matches m
       LEFT JOIN pitches pi ON pi.match_id = m.id
       LEFT JOIN teams t ON t.pitch_id = pi.id
       LEFT JOIN registrations r ON r.match_id = m.id
       WHERE m.org_id = $1
       GROUP BY m.id
       ORDER BY m.match_date DESC, m.starts_at DESC`,
      [orgId]
    ),
    // The actual join requests awaiting approval — a count alone gave the admin
    // no way to act on them.
    query(
      `SELECT id, full_name, phone, avatar_url, admin_note, created_at
       FROM players
       WHERE org_id = $1 AND status = 'pending'
       ORDER BY created_at DESC`,
      [orgId]
    ),
    // The actual cancellation requests still awaiting an admin decision, across
    // every fixture — the dashboard count alone gave no way to act on them.
    query(
      `SELECT r.id, r.match_id, r.player_id, r.cancellation_reason, r.requested_at,
              r.payment_confirmed, r.paid_with_credit, r.reconfirm_state, r.payment_link_sent_at,
              p.full_name AS player_name, p.avatar_url AS player_avatar_url,
              p.is_monthly_member, p.credits AS player_credits,
              m.title AS match_title, m.match_date, m.one_time_price, m.status AS match_status
       FROM registrations r
       JOIN players p ON p.id = r.player_id
       JOIN matches m ON m.id = r.match_id
       WHERE r.org_id = $1 AND r.status = 'cancelled' AND r.cancellation_review IS NULL
       ORDER BY m.match_date DESC, r.requested_at DESC`,
      [orgId]
    ),
    // The actual one-timers waiting on payment, across every fixture — the
    // dashboard count alone gave no way to confirm them without switching tabs.
    query(
      `SELECT r.id, r.match_id, r.player_id, r.requested_at,
              p.full_name AS player_name, p.avatar_url AS player_avatar_url,
              m.title AS match_title, m.match_date, m.one_time_price, m.payment_link
       FROM registrations r
       JOIN players p ON p.id = r.player_id
       JOIN matches m ON m.id = r.match_id
       WHERE r.org_id = $1 AND r.status = 'payment_pending'
       ORDER BY m.match_date DESC, r.requested_at ASC`,
      [orgId]
    ),
    query("SELECT key, value FROM settings WHERE org_id = $1", [orgId]),
    // join_code isn't on the session user (currentUser only selects public
    // player fields) — needed here so an org admin can share their own
    // invite link without a platform admin having to hand it to them.
    query("SELECT join_code FROM organizations WHERE id = $1", [orgId]),
    query("SELECT * FROM registration_questions WHERE org_id = $1 ORDER BY sort_order, created_at", [orgId]),
    // Light list for the history row — full detail (signups, computed
    // totals) only for the one selected below, via subscriptionWithSignups.
    query(
      `SELECT id, year, month, status, price_per_match, jsonb_array_length(match_dates) AS day_count, published_at,
              payment_deadline, transition_at
       FROM monthly_subscriptions WHERE org_id = $1 ORDER BY year DESC, month DESC LIMIT 12`,
      [orgId]
    ),
    query(
      `SELECT n.*, p.full_name AS sender_name
       FROM notification_log n LEFT JOIN players p ON p.id = n.sender_id
       WHERE n.org_id = $1 ORDER BY n.created_at DESC LIMIT 20`,
      [orgId]
    ),
    query(
      `SELECT * FROM scheduled_notifications WHERE org_id = $1 ORDER BY created_at DESC`,
      [orgId]
    )
  ]);
  // Teams left short of players_per_team — usually because someone cancelled
  // after the lineups were built. The admin needs to slot in a replacement.
  const understaffed = [];
  // Only meaningful once lineups have been built — an empty draft is not "short".
  const lineupsExist = ["teams_draft", "teams_published", "finished", "stats_published"]
    .includes(selectedMatch?.status);
  if (selectedMatch && lineupsExist) {
    const perTeam = Number(selectedMatch.players_per_team || 5);
    const { rows: teamCounts } = await query(
      `SELECT t.id AS team_id, t.color_name, t.color_hex,
              p.id AS pitch_id, p.label AS pitch_label,
              COUNT(tp.player_id)::int AS player_count
       FROM teams t
       JOIN pitches p ON p.id = t.pitch_id
       LEFT JOIN team_players tp ON tp.team_id = t.id
       WHERE p.match_id = $1 AND t.org_id = $2
       GROUP BY t.id, t.color_name, t.color_hex, p.id, p.label, t.sort_order
       ORDER BY p.pitch_number, t.sort_order`,
      [selectedMatch.id, orgId]
    );
    for (const team of teamCounts) {
      if (team.player_count < perTeam) {
        understaffed.push({ ...team, needed: perTeam - team.player_count, players_per_team: perTeam });
      }
    }
  }

  // Default to the newest draft (what an admin mid-setup wants to come back
  // to), else the newest one overall — same "most recently relevant" spirit
  // as getActiveMatch above.
  // A stale id (e.g. from another org the admin just switched away from)
  // falls back to the default pick rather than showing nothing.
  const selectedSubscriptionId = subscriptions.rows.find((row) => row.id === requestedSubscriptionId)?.id
    || subscriptions.rows.find((row) => row.status === "draft")?.id
    || subscriptions.rows[0]?.id
    || null;

  const { rows: financialItems } = await query(
    "SELECT * FROM financial_items WHERE org_id = $1 AND resolved_at IS NULL ORDER BY created_at DESC",
    [orgId]
  );
  res.json({
    financialItems,
    organization: { id: orgId, name: _req.user.org_name, slug: _req.user.org_slug, join_code: orgRow.rows[0]?.join_code },
    pendingJoinRequests: pendingJoinRequests.rows,
    pendingCancellations: pendingCancellations.rows,
    pendingPayments: pendingPayments.rows,
    understaffedTeams: understaffed,
    activeMatch: selectedMatch ? await getMatchBundle(selectedMatch.id, true, orgId) : null,
    fixtures: fixtures.rows,
    metrics: {
      pendingPlayers: pendingPlayers.rows[0].count,
      payments: payments.rows[0].count,
      cancellations: cancellations.rows[0].count
    },
    players: players.rows,
    audit: audit.rows,
    settings: Object.fromEntries(settings.rows.map((row) => [row.key, row.value])),
    registrationQuestions: registrationQuestions.rows,
    subscriptions: subscriptions.rows,
    subscription: selectedSubscriptionId ? await subscriptionWithSignups(selectedSubscriptionId, orgId) : null,
    notifications: notifications.rows,
    scheduledNotifications: scheduledNotifications.rows
  });
}));

// Freeform org-level preferences (settings table), keyed by name — e.g.
// whether players can tap another player to see their stats. Upserts so the
// caller never needs to know whether a row already exists.
app.patch("/api/admin/settings/:key", asyncRoute(async (req, res) => {
  if (!requireFullAdminOnly(req, res, "שינוי הגדרות המועדון")) return;
  const { key } = req.params;
  let { value } = req.body;
  const orgId = req.user.org_id;
  if (value === undefined) return res.status(400).json({ error: "חסר ערך" });
  // The external payment links: full admins only, and each must be a real
  // https address. Only the link keys are kept.
  if (key === PAYMENT_LINK_KEY) {
    if (req.user.role !== "admin") return res.status(403).json({ error: "אין הרשאה לשנות את קישור התשלום" });
    const clean = (text) => String(text ?? "").trim().slice(0, 300);
    value = Object.fromEntries(
      PAYMENT_LINK_URL_KEYS.map((field) => [field, clean(value?.[field])])
    );
    if (PAYMENT_LINK_URL_KEYS.some((field) => value[field] && !/^https:\/\/[^\s]+$/i.test(value[field]))) {
      return res.status(400).json({ error: "קישורי התשלום חייבים להתחיל ב-https://" });
    }
  }
  await query(
    `INSERT INTO settings (org_id, key, value) VALUES ($1, $2, $3)
     ON CONFLICT (org_id, key) DO UPDATE SET value = EXCLUDED.value`,
    [orgId, key, JSON.stringify(value)]
  );
  res.json({ key, value });
}));

// ---- Monthly subscription billing cycle ----
// See db/migrations/012_monthly_subscriptions.sql for the full rationale.
// Total and amount-due are never stored — always days*price and
// total-credits, computed here and sent to the client already resolved.

async function subscriptionWithSignups(subscriptionId, orgId) {
  const { rows } = await query(
    "SELECT * FROM monthly_subscriptions WHERE id = $1 AND org_id = $2",
    [subscriptionId, orgId]
  );
  const subscription = rows[0];
  if (!subscription) return null;
  const total = subscriptionTotal(subscription);
  const { rows: signups } = await query(
    `SELECT s.id, s.player_id, s.paid, s.paid_at, s.requested_at, s.payment_link_sent_at, s.paid_days, s.credits_used, s.rain_credits,
            p.full_name AS player_name, p.avatar_url AS player_avatar_url, p.phone AS player_phone, p.credits
     FROM subscription_signups s
     JOIN players p ON p.id = s.player_id
     WHERE s.subscription_id = $1
     ORDER BY s.requested_at ASC`,
    [subscriptionId]
  );
  // Paid / pending / overdue (D3): overdue once the payment deadline passed.
  const overdue = Boolean(subscription.payment_deadline && new Date(subscription.payment_deadline).getTime() <= Date.now());
  const state = (paid) => (paid ? "paid" : overdue ? "overdue" : "pending");
  // Current members who haven't even signed up for a published month —
  // they keep membership until the deadline, then lose it unless they pay.
  const { rows: notSigned } = subscription.status === "open" && !subscription.transition_at ? await query(
    `SELECT p.id AS player_id, p.full_name AS player_name, p.avatar_url AS player_avatar_url, p.phone AS player_phone, p.role, p.credits
     FROM players p
     WHERE p.org_id = $1 AND p.is_monthly_member AND p.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM subscription_signups s WHERE s.subscription_id = $2 AND s.player_id = p.id)
       AND NOT EXISTS (SELECT 1 FROM subscription_signups s JOIN monthly_subscriptions m ON m.id = s.subscription_id
                       WHERE s.player_id = p.id AND s.paid AND m.status = 'open' AND (m.year, m.month) > ($3, $4))
     ORDER BY p.full_name`,
    [orgId, subscriptionId, subscription.year, subscription.month]
  ) : { rows: [] };
  const signupRows = signups.map((row) => ({
    ...row,
    payment_state: state(row.paid),
    amount_due: Math.max(total - row.credits * subscription.price_per_match, 0)
  }));
  return {
    ...subscription,
    total_price: total,
    overdue,
    // players.credits counts free MATCHES (see db/schema.sql), not shekels —
    // each credit knocks one price_per_match off what's owed, not ₪1.
    signups: signupRows,
    members_not_signed: notSigned.map((row) => ({ ...row, payment_state: overdue ? "overdue" : "pending", amount_due: Math.max(total - row.credits * subscription.price_per_match, 0) })),
    counts: {
      paid: signupRows.filter((r) => r.paid).length,
      pending: signupRows.filter((r) => !r.paid && !overdue).length + (overdue ? 0 : notSigned.length),
      overdue: overdue ? signupRows.filter((r) => !r.paid).length + notSigned.length : 0,
      not_signed: notSigned.length,
      lapsed: subscription.transition_summary?.lapsed?.length || 0
    }
  };
}

// Rain-outs on an already-paid month. Each paid signup is owed one credit
// per day it paid for that no longer happens (paid_days − current days).
// Removing a day grants the difference; adding a replacement day takes it
// back — but only credits still unspent, never driving a balance negative.
// Recomputed from the totals every time, so re-saving the same dates is a
// no-op and nothing is ever granted twice.
async function settleRainCredits(subscriptionId, orgId, currentDays, actorId) {
  await withClient(async (client) => {
    const { rows: signups } = await client.query(
      `SELECT s.id, s.player_id, s.paid_days, s.rain_credits, p.credits
       FROM subscription_signups s JOIN players p ON p.id = s.player_id
       WHERE s.subscription_id = $1 AND s.org_id = $2 AND s.paid AND s.paid_days IS NOT NULL
       FOR UPDATE OF s, p`,
      [subscriptionId, orgId]
    );
    for (const signup of signups) {
      const owed = Math.max(0, signup.paid_days - currentDays);
      let delta = owed - signup.rain_credits;
      if (delta < 0) delta = -Math.min(-delta, signup.credits);
      if (!delta) continue;
      await client.query("UPDATE players SET credits = credits + $2 WHERE id = $1", [signup.player_id, delta]);
      await client.query("UPDATE subscription_signups SET rain_credits = rain_credits + $2 WHERE id = $1", [signup.id, delta]);
      await client.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
         VALUES ($1, $2, $3, 'player', $4, $5)`,
        [orgId, actorId, delta > 0 ? "rain_credit_granted" : "rain_credit_revoked", signup.player_id,
         JSON.stringify({ subscriptionId, delta, paidDays: signup.paid_days, currentDays })]
      );
    }
  });
}

app.post("/api/admin/subscriptions", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const { year, month, pricePerMatch } = req.body;
  const orgId = req.user.org_id;
  if (!year || !month) return res.status(400).json({ error: "חסר חודש/שנה" });
  const { rows: existing } = await query(
    "SELECT id FROM monthly_subscriptions WHERE org_id = $1 AND year = $2 AND month = $3",
    [orgId, year, month]
  );
  if (existing[0]) return res.status(409).json({ error: "כבר קיים מנוי לחודש הזה" });
  const { rows } = await query(
    `INSERT INTO monthly_subscriptions (org_id, year, month, price_per_match, match_dates)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [orgId, year, month, Number(pricePerMatch) || 39, JSON.stringify(sundaysInMonth(year, month))]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $2, 'admin_create_subscription', 'monthly_subscription', $3, $4)`,
    [orgId, req.user.id, rows[0].id, JSON.stringify(rows[0])]
  );
  res.status(201).json(await subscriptionWithSignups(rows[0].id, orgId));
}));

app.patch("/api/admin/subscriptions/:id", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const { id } = req.params;
  const { pricePerMatch, matchDates, paymentDeadline } = req.body;
  const orgId = req.user.org_id;
  const { rows: before } = await query("SELECT * FROM monthly_subscriptions WHERE id = $1 AND org_id = $2", [id, orgId]);
  if (!before[0]) return res.status(404).json({ error: "מנוי לא נמצא" });
  // Moving the payment deadline: only while it hasn't been applied yet, and
  // only to a future moment (the change-over runs once, at the deadline).
  let deadline = null;
  if (paymentDeadline !== undefined) {
    if (before[0].transition_at) return res.status(409).json({ error: "המועד לתשלום כבר עבר ויושם — אי אפשר לשנות אותו", code: "transition_done" });
    deadline = new Date(paymentDeadline);
    if (Number.isNaN(deadline.getTime()) || deadline.getTime() <= Date.now()) return res.status(400).json({ error: "יש לבחור מועד עתידי" });
  }
  const { rows } = await query(
    `UPDATE monthly_subscriptions SET
       price_per_match = COALESCE($3, price_per_match),
       match_dates = COALESCE($4, match_dates),
       payment_deadline = COALESCE($5, payment_deadline)
     WHERE id = $1 AND org_id = $2
     RETURNING *`,
    [id, orgId, pricePerMatch === undefined ? null : Number(pricePerMatch), matchDates === undefined ? null : JSON.stringify(matchDates), deadline ? deadline.toISOString() : null]
  );
  if (matchDates !== undefined) await settleRainCredits(id, orgId, rows[0].match_dates.length, req.user.id);
  // An already-open month gets its first deadline (months published before
  // deadlines existed): the members who still have to pay are told once —
  // nothing changes for them until the deadline itself.
  if (deadline && rows[0].status === "open" && !before[0].payment_deadline) {
    const { rows: members } = await query(
      `SELECT p.id FROM players p WHERE p.org_id = $1 AND p.is_monthly_member AND p.status = 'active'
         AND NOT EXISTS (SELECT 1 FROM subscription_signups s WHERE s.subscription_id = $2 AND s.player_id = p.id AND s.paid)`,
      [orgId, id]
    );
    const item = await recordNotification({ query }, {
      orgId, playerIds: members.map((m) => m.id), kind: "subscription_open", subscriptionId: id, dedupeKey: `subscription_open:${id}`,
      senderId: req.user.id, title: `מועד לתשלום המנוי ל־${rows[0].month}/${rows[0].year}`,
      body: `${rows[0].match_dates.length} משחקים · ${subscriptionTotal(rows[0])} ₪. כדי להישאר מנוי צריך לשלם עד ${heDeadline(deadline)}. המנוי הנוכחי שלך בתוקף עד אז.`
    });
    pushRecorded([item]);
  }
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
     VALUES ($1, $2, 'admin_update_subscription', 'monthly_subscription', $3, $4, $5)`,
    [orgId, req.user.id, id, JSON.stringify(before[0]), JSON.stringify(rows[0])]
  );
  res.json(await subscriptionWithSignups(id, orgId));
}));

app.delete("/api/admin/subscriptions/:id", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const { id } = req.params;
  const orgId = req.user.org_id;
  const { rows: before } = await query("SELECT * FROM monthly_subscriptions WHERE id = $1 AND org_id = $2", [id, orgId]);
  if (!before[0]) return res.status(404).json({ error: "מנוי לא נמצא" });
  if (before[0].status !== "draft") return res.status(400).json({ error: "אפשר למחוק רק טיוטה שטרם פורסמה" });
  await query("DELETE FROM monthly_subscriptions WHERE id = $1 AND org_id = $2", [id, orgId]);
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value)
     VALUES ($1, $2, 'admin_delete_subscription', 'monthly_subscription', $3, $4)`,
    [orgId, req.user.id, id, JSON.stringify(before[0])]
  );
  res.status(204).end();
}));

// D3 — publishing a month changes nobody's membership. It opens sign-ups
// and payment for the month with a payment deadline; current members are
// told what they owe and by when. At the deadline (processSubscriptionDeadlines
// below) the existing rule is applied once: members who haven't paid for
// this month (or a later one) become one-time players. Admin roles are never
// touched — role and membership are independent, and admins pay like anyone.
async function publishPreview(sub, orgId) {
  const { rows: members } = await query(
    `SELECT p.id, p.full_name, p.role, p.credits,
            s.id AS signup_id, s.paid,
            EXISTS (SELECT 1 FROM subscription_signups s2 JOIN monthly_subscriptions m2 ON m2.id = s2.subscription_id
                    WHERE s2.player_id = p.id AND s2.paid AND m2.status = 'open' AND (m2.year, m2.month) > ($3, $4)) AS paid_later
     FROM players p
     LEFT JOIN subscription_signups s ON s.player_id = p.id AND s.subscription_id = $2
     WHERE p.org_id = $1 AND p.is_monthly_member AND p.status = 'active'
     ORDER BY p.full_name`,
    [orgId, sub.id, sub.year, sub.month]
  );
  const { rows: others } = await query(
    `SELECT s.id, s.paid, p.full_name FROM subscription_signups s JOIN players p ON p.id = s.player_id
     WHERE s.subscription_id = $1 AND NOT p.is_monthly_member ORDER BY p.full_name`,
    [sub.id]
  );
  const total = subscriptionTotal(sub);
  const atRisk = members.filter((m) => !m.paid && !m.paid_later);
  return {
    month: sub.month, year: sub.year, price_per_match: sub.price_per_match, days: sub.match_dates.length, total_price: total,
    first_game: [...sub.match_dates].sort()[0] || null,
    members: members.map((m) => ({ id: m.id, name: m.full_name, role: m.role, credits: m.credits, signed_up: Boolean(m.signup_id), paid: Boolean(m.paid || m.paid_later) })),
    at_risk: atRisk.map((m) => ({ id: m.id, name: m.full_name, role: m.role })),
    already_paid: members.filter((m) => m.paid || m.paid_later).length + others.filter((o) => o.paid).length,
    non_member_signups: others.map((o) => ({ id: o.id, name: o.full_name, paid: o.paid }))
  };
}

app.get("/api/admin/subscriptions/:id/publish-preview", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const { rows } = await query("SELECT * FROM monthly_subscriptions WHERE id = $1 AND org_id = $2", [req.params.id, req.user.org_id]);
  if (!rows[0]) return res.status(404).json({ error: "מנוי לא נמצא" });
  res.json(await publishPreview(rows[0], req.user.org_id));
}));

app.post("/api/admin/subscriptions/:id/publish", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const { id } = req.params;
  const orgId = req.user.org_id;
  const deadline = req.body.deadline ? new Date(req.body.deadline) : null;
  if (!req.body.deadline) return res.status(428).json({ error: "פרסום חודש נעשה באפליקציה החדשה — שם רואים מי צריך לשלם וקובעים מועד אחרון לתשלום", code: "deadline_required", nextUrl: NEXT_APP_URL });
  if (!deadline || Number.isNaN(deadline.getTime())) return res.status(400).json({ error: "יש לבחור מועד אחרון לתשלום" });
  if (deadline.getTime() <= Date.now()) return res.status(400).json({ error: "המועד האחרון לתשלום כבר עבר — בחרו מועד עתידי" });
  const outcome = await withClient(async (client) => {
    const { rows: before } = await client.query("SELECT * FROM monthly_subscriptions WHERE id = $1 AND org_id = $2 FOR UPDATE", [id, orgId]);
    if (!before[0]) return { status: 404, error: "מנוי לא נמצא" };
    if (before[0].status !== "draft") return { status: 400, error: "המנוי כבר פורסם" };
    if (!before[0].match_dates?.length) return { status: 400, error: "אין ימי משחק בחודש הזה" };
    if (before[0].transition_at) return { status: 400, error: "מועד התשלום של החודש הזה כבר עבר ויושם — אי אפשר לפרסם אותו מחדש עם מועד חדש" };
    const { rows: updated } = await client.query(
      `UPDATE monthly_subscriptions SET status = 'open', published_at = now(), payment_deadline = $3
       WHERE id = $1 AND org_id = $2 RETURNING *`,
      [id, orgId, deadline.toISOString()]
    );
    const sub = updated[0];
    const { rows: members } = await client.query(
      `SELECT p.id FROM players p WHERE p.org_id = $1 AND p.is_monthly_member AND p.status = 'active'
         AND NOT EXISTS (SELECT 1 FROM subscription_signups s WHERE s.subscription_id = $2 AND s.player_id = p.id AND s.paid)`,
      [orgId, id]
    );
    const label = `${sub.month}/${sub.year}`;
    const pushItem = await recordNotification(client, {
      orgId, playerIds: members.map((m) => m.id), kind: "subscription_open", subscriptionId: id, dedupeKey: `subscription_open:${id}`,
      senderId: req.user.id,
      title: `המנוי ל־${label} פתוח לתשלום`,
      body: `${sub.match_dates.length} משחקים · ${subscriptionTotal(sub)} ₪. כדי להישאר מנוי צריך לשלם עד ${heDeadline(deadline)}. המנוי הנוכחי שלך בתוקף עד אז.`
    });
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, 'admin_publish_subscription', 'monthly_subscription', $3, $4)`,
      [orgId, req.user.id, id, JSON.stringify({ ...sub, notifiedMembers: members.length })]
    );
    return { status: 200, pushes: [pushItem] };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error });
  pushRecorded(outcome.pushes);
  res.json({ subscription: await subscriptionWithSignups(id, orgId), resetCount: 0 });
}));

// Delayed pushes (queue notices before lineups, migration 022): each due
// notice is claimed once (`pushed_at`) and pushed if it still exists —
// a notice withdrawn because the seat flipped back is simply gone.
const QUEUE_PUSH_DELAY_MS = Number(process.env.QUEUE_PUSH_DELAY_MS) || 10 * 60_000;
let delayedPushesRunning = false;
async function processDelayedPushes() {
  if (delayedPushesRunning) return;
  delayedPushesRunning = true;
  try {
    const { rows } = await query(
      `UPDATE notification_log n SET pushed_at = now()
       WHERE n.push_after IS NOT NULL AND n.push_after <= now() AND n.pushed_at IS NULL
       RETURNING n.id, n.title, n.body, n.kind,
         ARRAY(SELECT player_id FROM notification_recipients r WHERE r.notification_id = n.id) AS player_ids`
    );
    await pushRecorded(rows.map((row) => ({ id: row.id, title: row.title, body: row.body, playerIds: row.player_ids, url: pushUrl(row.kind) })));
  } catch (error) {
    console.error("delayed push failed", error.message);
  } finally {
    delayedPushesRunning = false;
  }
}

// The deadline change-over (D3). Runs at start-up and once a minute, and
// claims each month with a conditional UPDATE before doing anything, so it
// happens exactly once — never twice (two processes, a retry) and never
// missed (a restart just runs it on the next tick, late but once).
// Keeps membership for anyone who paid this month or a later published one.
let subscriptionDeadlinesRunning = false;
async function processSubscriptionDeadlines() {
  if (subscriptionDeadlinesRunning) return;
  subscriptionDeadlinesRunning = true;
  try {
    const { rows: due } = await query(
      `SELECT id, org_id FROM monthly_subscriptions
       WHERE status = 'open' AND payment_deadline IS NOT NULL AND payment_deadline <= now() AND transition_at IS NULL
       ORDER BY year, month`
    );
    for (const row of due) {
      try {
        const result = await withClient(async (client) => {
          const { rows: claimed } = await client.query(
            `UPDATE monthly_subscriptions SET transition_at = now()
             WHERE id = $1 AND transition_at IS NULL AND status = 'open' AND payment_deadline <= now() RETURNING *`,
            [row.id]
          );
          const sub = claimed[0];
          if (!sub) return null;
          // Lock the members first (by id), so a payment being approved at
          // this moment commits before we look at who paid — otherwise a
          // player who just paid could be lapsed. NO KEY UPDATE: it waits for
          // the approval's row lock but not for foreign-key checks (e.g. the
          // activity log naming an admin), which would deadlock.
          await client.query("SELECT id FROM players WHERE org_id = $1 AND is_monthly_member ORDER BY id FOR NO KEY UPDATE", [sub.org_id]);
          const { rows: lapsed } = await client.query(
            `SELECT p.id, p.full_name, p.role FROM players p
             WHERE p.org_id = $1 AND p.is_monthly_member
               AND NOT EXISTS (
                 SELECT 1 FROM subscription_signups s JOIN monthly_subscriptions m ON m.id = s.subscription_id
                 WHERE s.player_id = p.id AND s.paid AND m.status = 'open' AND (m.year, m.month) >= ($2, $3))`,
            [sub.org_id, sub.year, sub.month]
          );
          const ids = lapsed.map((p) => p.id);
          await setMonthlyMembership(client, sub.org_id, ids, false);
          const summary = { lapsed: lapsed.map((p) => ({ id: p.id, name: p.full_name, role: p.role })), at: new Date().toISOString() };
          await client.query("UPDATE monthly_subscriptions SET transition_summary = $2 WHERE id = $1", [sub.id, JSON.stringify(summary)]);
          await client.query(
            `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
             VALUES ($1, NULL, 'subscription_deadline_transition', 'monthly_subscription', $2, $3)`,
            [sub.org_id, sub.id, JSON.stringify({ ...summary, deadline: sub.payment_deadline })]
          );
          const label = `${sub.month}/${sub.year}`;
          const pushItem = await recordNotification(client, {
            orgId: sub.org_id, playerIds: ids, kind: "subscription_lapsed", subscriptionId: sub.id, dedupeKey: `subscription_lapsed:${sub.id}`,
            title: `המנוי ל־${label} לא שולם`,
            body: "המועד לתשלום עבר, אז מעכשיו נרשמים למחזורים כשחקן חד־פעמי. אפשר עדיין לשלם על החודש — והמנוי יחזור מיד."
          });
          return { orgId: sub.org_id, pushes: [pushItem], changed: ids.length > 0 };
        });
        if (result) {
          pushRecorded(result.pushes);
          if (result.changed) {
            await reconcileSubscriptionCoverage(result.orgId);
            await rebalanceOpenRounds(result.orgId);
          }
        }
      } catch (error) {
        console.error("subscription deadline failed", row.id, error);
      }
    }
    // Recovery: a coverage change interrupted by a crash or restart is completed here.
    await reconcileSubscriptionCoverage().catch((error) => console.error("subscription coverage reconcile failed", error));
  } finally {
    subscriptionDeadlinesRunning = false;
  }
}

// Pulls a published month back to draft: hidden from players again, no new
// sign-ups accepted, but every sign-up/payment already on it is untouched —
// re-publishing later picks up right where it left off. Does not reverse the
// membership reset that may have happened when THIS was originally
// published (that reset was about an earlier month, not this one).
app.post("/api/admin/subscriptions/:id/unpublish", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const { id } = req.params;
  const orgId = req.user.org_id;
  const { rows: before } = await query("SELECT * FROM monthly_subscriptions WHERE id = $1 AND org_id = $2", [id, orgId]);
  if (!before[0]) return res.status(404).json({ error: "מנוי לא נמצא" });
  if (before[0].status !== "open") return res.status(400).json({ error: "המנוי אינו פורסם" });
  await query(
    `UPDATE monthly_subscriptions SET status = 'draft', published_at = NULL WHERE id = $1 AND org_id = $2`,
    [id, orgId]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value)
     VALUES ($1, $2, 'admin_unpublish_subscription', 'monthly_subscription', $3, $4)`,
    [orgId, req.user.id, id, JSON.stringify(before[0])]
  );
  res.json(await subscriptionWithSignups(id, orgId));
}));

app.patch("/api/admin/subscriptions/:subId/signups/:signupId", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const { subId, signupId } = req.params;
  const paid = Boolean(req.body.paid);
  const orgId = req.user.org_id;
  // One transaction with the signup and the player locked: two admins (or a
  // double tap) approving at once mark it paid once and spend credits once.
  const outcome = await withClient(async (client) => {
    const { rows: before } = await client.query(
      "SELECT * FROM subscription_signups WHERE id = $1 AND subscription_id = $2 AND org_id = $3 FOR UPDATE",
      [signupId, subId, orgId]
    );
    if (!before[0]) return { status: 404, error: "הרשמה לא נמצאה" };
    const signup = before[0];
    const { rows: subRows } = await client.query("SELECT * FROM monthly_subscriptions WHERE id = $1", [subId]);
    const sub = subRows[0];
    const monthDays = Array.isArray(sub?.match_dates) ? sub.match_dates.length : 0;
    const { rows: playerRows } = await client.query("SELECT credits, is_monthly_member FROM players WHERE id = $1 FOR UPDATE", [signup.player_id]);
    if (paid === Boolean(signup.paid)) return { status: 200, changed: false };
    if (!paid && req.body.reverse !== true) {
      return { status: 428, error: "ביטול תשלום מנוי נעשה באפליקציה החדשה — היא מסבירה מה יקרה למנוי ולזיכויים ומבקשת אישור", code: "confirm_reversal", nextUrl: NEXT_APP_URL };
    }
    let membership;
    if (paid) {
      // The payment covers this month's days, and the player's credits were
      // knocked off what they owed (see amount_due) — so spend them now, or
      // the same credit would discount every month forever.
      const used = Math.min(Number(playerRows[0]?.credits || 0), monthDays);
      if (used) await client.query("UPDATE players SET credits = credits - $2 WHERE id = $1", [signup.player_id, used]);
      await client.query(
        `UPDATE subscription_signups SET paid = true, paid_at = now(), paid_days = $2, credits_used = $3, rain_credits = 0, member_before_paid = $4 WHERE id = $1`,
        [signupId, monthDays, used, Boolean(playerRows[0]?.is_monthly_member)]
      );
      membership = true;
      if (used) {
        await client.query(
          `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
           VALUES ($1, $2, 'credit_used', 'player', $3, $4)`,
          [orgId, req.user.id, signup.player_id, JSON.stringify({ subscriptionId: subId, credits: used, reason: "subscription_payment" })]
        );
      }
    } else {
      // Undo it all: refund the credits the payment used, take back any
      // rain-out credits it earned (only what's still unspent).
      await client.query(
        `UPDATE players SET credits = GREATEST(0, credits + $2 - $3) WHERE id = $1`,
        [signup.player_id, signup.credits_used || 0, signup.rain_credits || 0]
      );
      await client.query(
        `UPDATE subscription_signups SET paid = false, paid_at = NULL, paid_days = NULL, credits_used = 0, rain_credits = 0, member_before_paid = NULL WHERE id = $1`,
        [signupId]
      );
      // Membership goes back to what it would be without this payment (D3):
      // before the deadline, what the player had before it was marked; after
      // the change-over, only another paid month keeps it.
      const { rows: other } = await client.query(
        `SELECT 1 FROM subscription_signups s JOIN monthly_subscriptions m ON m.id = s.subscription_id
         WHERE s.player_id = $1 AND s.org_id = $2 AND s.paid AND s.id <> $3 AND m.status = 'open'
           AND (m.year, m.month) >= ($4, $5) LIMIT 1`,
        [signup.player_id, orgId, signupId, sub.year, sub.month]
      );
      membership = Boolean(other[0]) || (!sub.transition_at && signup.member_before_paid === true);
      if (signup.credits_used || signup.rain_credits) {
        await client.query(
          `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
           VALUES ($1, $2, 'credit_restored', 'player', $3, $4)`,
          [orgId, req.user.id, signup.player_id, JSON.stringify({ subscriptionId: subId, restored: signup.credits_used || 0, rainCreditsTakenBack: signup.rain_credits || 0, reason: "subscription_payment_reversed" })]
        );
      }
    }
    await setMonthlyMembership(client, orgId, [signup.player_id], membership);
    if (paid) {
      // Paid for a round AND now for the subscription that covers it: one
      // review item per round for the admin — never an automatic refund or
      // credit (decision of 2026-12-08). Unique per round and player.
      const { rows: both } = await client.query(
        `SELECT r.id, r.match_id, r.paid_with_credit, m.title, m.match_date, m.one_time_price, p.full_name
         FROM registrations r JOIN matches m ON m.id = r.match_id JOIN players p ON p.id = r.player_id
         WHERE r.player_id = $1 AND r.org_id = $2 AND r.payment_confirmed AND (r.paid_cash OR r.paid_with_credit)
           AND r.status IN ('attending', 'payment_pending', 'standby') AND m.status = ANY($3::match_status[]) AND m.match_date >= ${TODAY_IL_SQL}`,
        [signup.player_id, orgId, OPEN_ROUND_STATUSES]
      );
      for (const r of both) {
        await client.query(
          `INSERT INTO financial_items (org_id, player_id, player_name, kind, amount, match_id, match_title, match_date, details)
           VALUES ($1, $2, $3, 'double_payment', $4, $5, $6, $7, $8)
           ON CONFLICT (org_id, kind, match_id, player_id) DO NOTHING`,
          [orgId, signup.player_id, r.full_name, r.paid_with_credit ? 0 : Number(r.one_time_price || 0), r.match_id, r.title, r.match_date,
            JSON.stringify({ registrationId: r.id, subscriptionId: subId, paidWith: r.paid_with_credit ? "credit" : "cash" })]
        );
      }
    }
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, $3, 'subscription_signup', $4, $5)`,
      [orgId, req.user.id, paid ? "admin_mark_signup_paid" : "admin_mark_signup_unpaid", signupId,
       JSON.stringify({ playerId: signup.player_id, subId, amount: Math.max(0, monthDays * sub.price_per_match), membershipAfter: membership })]
    );
    return { status: 200, changed: true };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code, nextUrl: outcome.nextUrl });
  if (outcome.changed) {
    await reconcileSubscriptionCoverage(orgId);
    await rebalanceOpenRounds(orgId);
  }
  res.json(await subscriptionWithSignups(subId, orgId));
}));

// ---- Payment links (see db/migrations/016_payment_links.sql) ----
// The setting holds one link per kind of payment: "url" for a one-time
// fixture, and "days1".."days5" for a monthly subscription of that many
// days (the admin can change any of them at any time).
const PAYMENT_LINK_KEY = "payment_link";
const MAX_SUBSCRIPTION_LINK_DAYS = 5;
const PAYMENT_LINK_URL_KEYS = ["url", ...Array.from({ length: MAX_SUBSCRIPTION_LINK_DAYS }, (_, index) => `days${index + 1}`)];

function subscriptionLinkKey(days) {
  return days >= 1 && days <= MAX_SUBSCRIPTION_LINK_DAYS ? `days${days}` : null;
}

// The days a player actually pays for: the month's game days minus their
// credits, matching amount_due in subscriptionWithSignups.
function subscriptionBillableDays(subscription, credits) {
  const days = Array.isArray(subscription?.match_dates) ? subscription.match_dates.length : 0;
  return Math.max(days - (Number(credits) || 0), 0);
}

async function paymentLinkFor(orgId, linkKey) {
  const { rows } = await query("SELECT value FROM settings WHERE org_id = $1 AND key = $2", [orgId, PAYMENT_LINK_KEY]);
  return (linkKey && rows[0]?.value?.[linkKey]) || null;
}

// Two separate steps, so a push is never sent as a side effect: without
// `notify` this stamps the request time (their home screen then shows the
// payment card until the admin marks them paid) and returns the push it
// would send; the admin is then asked, and only `notify: true` sends it.
async function sendPaymentLink(req, res, { table, rowId, playerId, body, linkKey, linkLabel, matchId = null, subscriptionId = null }) {
  if (req.user.role !== "admin") return res.status(403).json({ error: "אין הרשאה לשלוח קישור תשלום" });
  const orgId = req.user.org_id;
  if (!(await paymentLinkFor(orgId, linkKey))) {
    return res.status(400).json({ error: `לא הוגדר קישור תשלום ${linkLabel}. אפשר להגדיר אותו בלשונית הגדרות.` });
  }
  const notification = { title: "קישור לתשלום", body };
  if (req.body?.notify !== true) {
    await query(`UPDATE ${table} SET payment_link_sent_at = now() WHERE id = $1 AND org_id = $2`, [rowId, orgId]);
    return res.status(201).json({ ok: true, notification });
  }
  // At most one payment push per request per day (unique dedupe key in the
  // database): a double tap, a retry or a second admin can't spam the player.
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  const pushItem = await recordNotification({ query }, {
    orgId, playerIds: [playerId], kind: "payment_request", senderId: req.user.id,
    matchId: matchId || null, subscriptionId: subscriptionId || null,
    dedupeKey: `payment_request:${table}:${rowId}:${day}`,
    title: notification.title, body: notification.body
  });
  if (!pushItem) return res.status(409).json({ error: "כבר נשלחה היום בקשת תשלום לשחקן הזה", code: "already_sent" });
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $2, 'admin_send_payment_link', 'notification_log', $3, $4)`,
    [orgId, req.user.id, pushItem.id, JSON.stringify({ playerId, table, rowId })]
  );
  pushRecorded([pushItem]);
  res.status(201).json({ ok: true, recipientCount: 1 });
}

app.post("/api/admin/subscriptions/:subId/signups/:signupId/payment-link", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const { subId, signupId } = req.params;
  const { rows } = await query(
    `SELECT s.id, s.player_id, s.paid, m.year, m.month, m.match_dates, p.credits
     FROM subscription_signups s
     JOIN monthly_subscriptions m ON m.id = s.subscription_id
     JOIN players p ON p.id = s.player_id
     WHERE s.id = $1 AND s.subscription_id = $2 AND s.org_id = $3`,
    [signupId, subId, req.user.org_id]
  );
  const signup = rows[0];
  if (!signup) return res.status(404).json({ error: "ההרשמה למנוי לא נמצאה" });
  if (signup.paid) return res.status(400).json({ error: "המנוי כבר סומן כשולם" });
  const days = subscriptionBillableDays(signup, signup.credits);
  if (days === 0) return res.status(400).json({ error: "אין סכום לתשלום על המנוי" });
  if (days > MAX_SUBSCRIPTION_LINK_DAYS) {
    return res.status(400).json({ error: `יש קישורי תשלום למנוי של עד ${MAX_SUBSCRIPTION_LINK_DAYS} ימים` });
  }
  return sendPaymentLink(req, res, {
    linkKey: subscriptionLinkKey(days),
    linkLabel: days === 1 ? "למנוי של יום אחד" : `למנוי של ${days} ימים`,
    table: "subscription_signups",
    rowId: signup.id,
    playerId: signup.player_id,
    subscriptionId: subId,
    body: `קישור לתשלום המנוי לחודש ${signup.month}/${signup.year} מחכה לך בעמוד הראשי באפליקציה.`
  });
}));

app.post("/api/admin/registrations/:registrationId/payment-link", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const { rows } = await query(
    `SELECT r.id, r.player_id, r.match_id, r.status, r.payment_confirmed, p.is_monthly_member, m.status AS match_status, m.one_time_price, m.title
     FROM registrations r JOIN players p ON p.id = r.player_id JOIN matches m ON m.id = r.match_id
     WHERE r.id = $1 AND r.org_id = $2`,
    [req.params.registrationId, req.user.org_id]
  );
  const registration = rows[0];
  if (!registration) return res.status(404).json({ error: "ההרשמה לא נמצאה" });
  if (registration.is_monthly_member) return res.status(400).json({ error: "שחקן מנוי לא משלם על מחזור בודד" });
  if (registration.payment_confirmed) return res.status(400).json({ error: "התשלום כבר אושר" });
  if (["cancelled", "not_attending"].includes(registration.status)) return res.status(400).json({ error: "השחקן לא רשום למחזור" });
  if (["finished", "stats_published"].includes(registration.match_status)) return res.status(400).json({ error: "המשחק כבר הסתיים" });
  return sendPaymentLink(req, res, {
    linkKey: "url",
    linkLabel: "למשחק בודד",
    table: "registrations",
    rowId: registration.id,
    playerId: registration.player_id,
    matchId: registration.match_id,
    body: `${registration.one_time_price} ₪ על ${registration.title} — הקישור לתשלום מחכה לך בעמוד הראשי באפליקציה.`
  });
}));

app.delete("/api/admin/subscriptions/:subId/signups/:signupId", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const { subId, signupId } = req.params;
  const orgId = req.user.org_id;
  const { rows: before } = await query(
    "SELECT * FROM subscription_signups WHERE id = $1 AND subscription_id = $2 AND org_id = $3",
    [signupId, subId, orgId]
  );
  if (!before[0]) return res.status(404).json({ error: "הרשמה לא נמצאה" });
  await query("DELETE FROM subscription_signups WHERE id = $1", [signupId]);
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value)
     VALUES ($1, $2, 'admin_delete_subscription_signup', 'subscription_signup', $3, $4)`,
    [orgId, req.user.id, signupId, JSON.stringify(before[0])]
  );
  res.json(await subscriptionWithSignups(subId, orgId));
}));

// ---- Push notifications ----
// Reaches every player's device, unlike the rest of /api/admin (which
// stats_admin shares full access to) — worth the one extra role check.
// Money, credits and subscriptions are full-admin only (D1); assistants
// keep the matchday. Checked per endpoint and per field.
// Full-admin-only operations outside money (D1): club settings, roles,
// player identity, deleting pitches/rounds, the registration questionnaire.
function requireFullAdminOnly(req, res, what = "פעולה זו") {
  if (req.user.role !== "admin") {
    res.status(403).json({ error: `${what} שמור/ה למנהל הראשי`, code: "full_admin_only" });
    return false;
  }
  return true;
}
// Field-level check for endpoints assistants may use: refuses (403) when an
// assistant sends any of the given fields — nothing else in the request is
// applied either, so no partial save.
function refuseFieldsForAssistant(req, res, fields, what) {
  if (req.user.role === "admin") return false;
  const sent = fields.filter((field) => req.body?.[field] !== undefined);
  if (!sent.length) return false;
  res.status(403).json({ error: `${what} שמור/ה למנהל הראשי`, code: "full_admin_only", fields: sent });
  return true;
}

// Where an outdated classic tab sends people for flows only the new app has
// (the new app is served at / since 2026-12-09; /next/ still serves it too).
const NEXT_APP_URL = "/";
function requireFinancialAdmin(req, res) {
  if (req.user.role !== "admin") {
    res.status(403).json({ error: "פעולה כספית שמורה למנהל ראשי", code: "full_admin_only" });
    return false;
  }
  return true;
}
function requireFullAdmin(req, res) {
  if (req.user.role !== "admin") {
    res.status(403).json({ error: "אין הרשאה לשלוח התראות" });
    return false;
  }
  return true;
}

app.post("/api/admin/notifications/preview", asyncRoute(async (req, res) => {
  if (!requireFullAdmin(req, res)) return;
  const { audienceType, audienceParams } = req.body;
  const players = await resolveNotificationAudience(req.user.org_id, audienceType, audienceParams);
  res.json({ count: players.length, sample: players.slice(0, 6) });
}));

// Shared by the immediate-send route and the scheduler tick below — sends
// the push, logs it, and records exactly who was targeted (notification_recipients
// covers the WHOLE audience, not just those with a live push subscription,
// so a player can see it in-app even without push enabled).
// ---- System notifications (standby promotion, postponement, late cancellation) ----
// The in-app (inbox) copy is written inside the caller's transaction, so it
// exists exactly once for every event that actually committed — a retried
// or concurrent request that changes nothing writes nothing. Push is
// best-effort and goes out only after the commit (pushRecorded), never
// inside a transaction, and only when push keys are configured.
const PUSH_ENABLED = Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
const NOTIFICATION_KIND_LABEL = {
  promotion: "קידום מההמתנה", postponed: "שינוי מועד", late_cancel: "ביטול אחרי פרסום הרכבים",
  lineup_change: "שינוי בהרכב", reconfirm_declined: "לא מגיע במועד החדש", demotion: "חזרה להמתנה",
  reconfirm_deadline: "מועד אישור הגעה", payment_request: "בקשת תשלום", subscription_open: "מנוי חודשי נפתח",
  subscription_lapsed: "מנוי לא חודש", round_deleted: "מחזור בוטל"
};
// `dedupeKey`: a notice with the same key is written at most once per club
// (unique index, see migration 021) — a retry, a refresh or two admins at
// the same moment never create a second copy. Returns null when nothing new
// was written, so nothing is pushed either.
// `pushAfter`: write the in-app notice now but push it only later (see
// processDelayedPushes) — it may still be withdrawn before then.
async function recordNotification(db, { orgId, playerIds, title, body, kind, matchId = null, subscriptionId = null, dedupeKey = null, senderId = null, push = true, pushAfter = null }) {
  const ids = [...new Set(playerIds.filter(Boolean))];
  if (!ids.length) return null;
  const { rows } = await db.query(
    `INSERT INTO notification_log (org_id, sender_id, title, body, audience_type, audience_label, recipient_count, kind, match_id, subscription_id, dedupe_key, push_after)
     VALUES ($1, $2, $3, $4, 'system', $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (org_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
     RETURNING id`,
    [orgId, senderId, title, body, NOTIFICATION_KIND_LABEL[kind] || kind, ids.length, kind, matchId, subscriptionId, dedupeKey, pushAfter]
  );
  if (!rows[0]) return null;
  if (pushAfter) push = false;
  await db.query(
    "INSERT INTO notification_recipients (notification_id, player_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING",
    [rows[0].id, ids]
  );
  return push ? { id: rows[0].id, playerIds: ids, title, body, url: pushUrl(kind) } : null;
}
async function pushRecorded(list) {
  if (!PUSH_ENABLED) return;
  for (const item of (list || []).filter(Boolean)) {
    try {
      // Archived and blocked players get no pushes (decision of 2026-12-08).
      const { rows: subs } = await query("SELECT s.id, s.endpoint, s.p256dh, s.auth FROM push_subscriptions s JOIN players p ON p.id = s.player_id AND p.status = 'active' WHERE s.player_id = ANY($1::uuid[])", [item.playerIds]);
      const payload = JSON.stringify({ title: item.title, body: item.body, url: item.url || pushUrl(null) });
      const results = await Promise.allSettled(subs.map((sub) => webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload)
        .catch((error) => {
          if (error.statusCode === 404 || error.statusCode === 410) return query("DELETE FROM push_subscriptions WHERE id = $1", [sub.id]).then(() => { throw error; });
          throw error;
        })));
      const sent = results.filter((r) => r.status === "fulfilled").length;
      await query("UPDATE notification_log SET sent_count = $2, failed_count = $3 WHERE id = $1", [item.id, sent, results.length - sent]);
    } catch (error) {
      console.error("push failed", error.message);
    }
  }
}
// Everyone who runs matchday (admins and assistants) — told about late
// cancellations that leave a published team short.
async function staffIds(db, orgId) {
  const { rows } = await db.query("SELECT id FROM players WHERE org_id = $1 AND role IN ('admin', 'stats_admin') AND status = 'active'", [orgId]);
  return rows.map((row) => row.id);
}
const heDate = (value) => {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  return `${d.getDate()}.${d.getMonth() + 1}`;
};
const heTime = (value) => String(value || "").slice(0, 5);
const heDeadline = (value) => new Date(value).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });

// The round's row lock. Every operation that decides who holds a seat or a
// team place (queue rebalance, filling a team from standby, postponement,
// reconfirmation) takes it first, inside its transaction, so they run one
// at a time per round in the database itself — not just in this process.
// NO KEY UPDATE: blocks other seat decisions on the same round, but not
// inserts that merely reference the round (pitches, registrations).
async function lockMatch(client, matchId) {
  const { rows } = await client.query("SELECT * FROM matches WHERE id = $1 FOR NO KEY UPDATE", [matchId]);
  return rows[0] || null;
}

async function deliverNotification(orgId, senderId, players, title, body, audienceType, audienceLabel, actionName = "admin_send_notification") {
  const { rows: subs } = await query(
    "SELECT s.id, s.endpoint, s.p256dh, s.auth FROM push_subscriptions s JOIN players p ON p.id = s.player_id AND p.status = 'active' WHERE s.player_id = ANY($1::uuid[])",
    [players.map((p) => p.id)]
  );

  const payload = JSON.stringify({ title: title.trim(), body: body.trim(), url: pushUrl(null) });
  const results = await Promise.allSettled(
    subs.map((sub) =>
      webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload
      ).catch((error) => {
        // A device that revoked permission or uninstalled — clean it up
        // rather than retrying it forever on every future send.
        if (error.statusCode === 404 || error.statusCode === 410) {
          return query("DELETE FROM push_subscriptions WHERE id = $1", [sub.id]).then(() => { throw error; });
        }
        throw error;
      })
    )
  );
  const sentCount = results.filter((r) => r.status === "fulfilled").length;
  const failedCount = results.length - sentCount;

  const { rows: logRows } = await query(
    `INSERT INTO notification_log (org_id, sender_id, title, body, audience_type, audience_label, recipient_count, sent_count, failed_count)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [orgId, senderId, title.trim(), body.trim(), audienceType, audienceLabel || audienceType, players.length, sentCount, failedCount]
  );
  await query(
    `INSERT INTO notification_recipients (notification_id, player_id)
     SELECT $1, unnest($2::uuid[])`,
    [logRows[0].id, players.map((p) => p.id)]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $2, $3, 'notification_log', $4, $5)`,
    [orgId, senderId, actionName, logRows[0].id, JSON.stringify({ audienceType, audienceLabel, recipientCount: players.length, sentCount, failedCount })]
  );
  return { recipientCount: players.length, sentCount, failedCount, log: logRows[0] };
}

app.post("/api/admin/notifications/send", asyncRoute(async (req, res) => {
  if (!requireFullAdmin(req, res)) return;
  const { audienceType, audienceParams, title, body, audienceLabel } = req.body;
  const orgId = req.user.org_id;
  if (!title?.trim() || !body?.trim()) return res.status(400).json({ error: "חסרה כותרת או תוכן להודעה" });
  const players = await resolveNotificationAudience(orgId, audienceType, audienceParams);
  if (!players.length) return res.status(400).json({ error: "אין נמענים להודעה הזו" });
  const result = await deliverNotification(orgId, req.user.id, players, title, body, audienceType, audienceLabel);
  res.status(201).json(result);
}));

// ---- Scheduled & recurring notifications ----
// See db/migrations/015_scheduled_notifications.sql for the full rationale.

app.post("/api/admin/notifications/schedule", asyncRoute(async (req, res) => {
  if (!requireFullAdmin(req, res)) return;
  const { title, body, audienceType, audienceParams, audienceLabel, sendAt, repeatEveryHours } = req.body;
  const orgId = req.user.org_id;
  if (!title?.trim() || !body?.trim()) return res.status(400).json({ error: "חסרה כותרת או תוכן להודעה" });
  const nextSendAt = new Date(sendAt);
  if (Number.isNaN(nextSendAt.getTime())) return res.status(400).json({ error: "תאריך/שעה לא תקינים" });
  const { rows } = await query(
    `INSERT INTO scheduled_notifications (org_id, sender_id, title, body, audience_type, audience_params, audience_label, next_send_at, repeat_every_hours)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [orgId, req.user.id, title.trim(), body.trim(), audienceType, JSON.stringify(audienceParams || {}), audienceLabel || audienceType, nextSendAt.toISOString(), repeatEveryHours || null]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $2, 'admin_schedule_notification', 'scheduled_notification', $3, $4)`,
    [orgId, req.user.id, rows[0].id, JSON.stringify(rows[0])]
  );
  res.status(201).json(rows[0]);
}));

app.patch("/api/admin/notifications/schedule/:id", asyncRoute(async (req, res) => {
  if (!requireFullAdmin(req, res)) return;
  const { id } = req.params;
  const { active, sendAt, repeatEveryHours } = req.body;
  const orgId = req.user.org_id;
  const { rows: before } = await query("SELECT * FROM scheduled_notifications WHERE id = $1 AND org_id = $2", [id, orgId]);
  if (!before[0]) return res.status(404).json({ error: "התזמון לא נמצא" });
  const nextSendAt = sendAt === undefined ? null : new Date(sendAt);
  if (nextSendAt && Number.isNaN(nextSendAt.getTime())) return res.status(400).json({ error: "תאריך/שעה לא תקינים" });
  const { rows } = await query(
    `UPDATE scheduled_notifications SET
       active = COALESCE($3, active),
       next_send_at = COALESCE($4, next_send_at),
       repeat_every_hours = CASE WHEN $5 THEN $6 ELSE repeat_every_hours END
     WHERE id = $1 AND org_id = $2
     RETURNING *`,
    [id, orgId, active === undefined ? null : active, nextSendAt ? nextSendAt.toISOString() : null, repeatEveryHours !== undefined, repeatEveryHours || null]
  );
  res.json(rows[0]);
}));

app.delete("/api/admin/notifications/schedule/:id", asyncRoute(async (req, res) => {
  if (!requireFullAdmin(req, res)) return;
  const { id } = req.params;
  const orgId = req.user.org_id;
  const { rows: before } = await query("SELECT * FROM scheduled_notifications WHERE id = $1 AND org_id = $2", [id, orgId]);
  if (!before[0]) return res.status(404).json({ error: "התזמון לא נמצא" });
  await query("DELETE FROM scheduled_notifications WHERE id = $1", [id]);
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value)
     VALUES ($1, $2, 'admin_cancel_scheduled_notification', 'scheduled_notification', $3, $4)`,
    [orgId, req.user.id, id, JSON.stringify(before[0])]
  );
  res.status(204).end();
}));

const REGISTRATION_QUESTION_TYPES = ["scale", "dropdown", "radio", "multiselect", "text"];

// Custom questions an admin defines for the signup form's second step (see
// registration_questionnaire_enabled in settings for the on/off switch).
app.get("/api/admin/registration-questions", asyncRoute(async (req, res) => {
  if (!requireFullAdminOnly(req, res, "שאלון ההרשמה")) return;
  const { rows } = await query(
    "SELECT * FROM registration_questions WHERE org_id = $1 ORDER BY sort_order, created_at",
    [req.user.org_id]
  );
  res.json(rows);
}));

app.post("/api/admin/registration-questions", asyncRoute(async (req, res) => {
  if (!requireFullAdminOnly(req, res, "שאלון ההרשמה")) return;
  const { label, type, options, required, scaleMin, scaleMax, scaleMinLabel, scaleMaxLabel } = req.body;
  const orgId = req.user.org_id;
  if (!label || !String(label).trim()) return res.status(400).json({ error: "יש להזין טקסט לשאלה" });
  if (!REGISTRATION_QUESTION_TYPES.includes(type)) return res.status(400).json({ error: "סוג שאלה לא תקין" });
  const isScale = type === "scale";
  const cleanOptions = Array.isArray(options) ? options.map((item) => String(item || "").trim()).filter(Boolean) : [];
  const { rows: maxRows } = await query(
    "SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM registration_questions WHERE org_id = $1",
    [orgId]
  );
  const { rows } = await query(
    `INSERT INTO registration_questions
      (org_id, label, type, options, scale_min, scale_max, scale_min_label, scale_max_label, required, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [
      orgId, label.trim(), type, JSON.stringify(cleanOptions),
      isScale ? Number(scaleMin ?? 1) : null,
      isScale ? Number(scaleMax ?? 5) : null,
      isScale ? (scaleMinLabel || null) : null,
      isScale ? (scaleMaxLabel || null) : null,
      Boolean(required),
      maxRows[0].next
    ]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $2, 'admin_add_registration_question', 'registration_question', $3, $4)`,
    [orgId, req.user.id, rows[0].id, JSON.stringify(rows[0])]
  );
  res.status(201).json(rows[0]);
}));

app.patch("/api/admin/registration-questions/:id", asyncRoute(async (req, res) => {
  if (!requireFullAdminOnly(req, res, "שאלון ההרשמה")) return;
  const { id } = req.params;
  const orgId = req.user.org_id;
  const { label, type, options, required, active, scaleMin, scaleMax, scaleMinLabel, scaleMaxLabel } = req.body;
  if (type !== undefined && !REGISTRATION_QUESTION_TYPES.includes(type)) {
    return res.status(400).json({ error: "סוג שאלה לא תקין" });
  }
  const { rows: before } = await query("SELECT * FROM registration_questions WHERE id = $1 AND org_id = $2", [id, orgId]);
  if (!before[0]) return res.status(404).json({ error: "שאלה לא נמצאה" });
  const cleanOptions = options !== undefined
    ? JSON.stringify(Array.isArray(options) ? options.map((item) => String(item || "").trim()).filter(Boolean) : [])
    : null;
  const { rows } = await query(
    `UPDATE registration_questions SET
      label = COALESCE($3, label),
      type = COALESCE($4::registration_question_type, type),
      options = COALESCE($5::jsonb, options),
      scale_min = COALESCE($6, scale_min),
      scale_max = COALESCE($7, scale_max),
      scale_min_label = COALESCE($8, scale_min_label),
      scale_max_label = COALESCE($9, scale_max_label),
      required = COALESCE($10, required),
      active = COALESCE($11, active)
     WHERE id = $1 AND org_id = $2
     RETURNING *`,
    [
      id, orgId,
      label != null ? String(label).trim() : null,
      type || null,
      cleanOptions,
      scaleMin ?? null, scaleMax ?? null, scaleMinLabel ?? null, scaleMaxLabel ?? null,
      required ?? null, active ?? null
    ]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
     VALUES ($1, $2, 'admin_update_registration_question', 'registration_question', $3, $4, $5)`,
    [orgId, req.user.id, id, JSON.stringify(before[0]), JSON.stringify(rows[0])]
  );
  res.json(rows[0]);
}));

app.delete("/api/admin/registration-questions/:id", asyncRoute(async (req, res) => {
  if (!requireFullAdminOnly(req, res, "שאלון ההרשמה")) return;
  const { id } = req.params;
  const orgId = req.user.org_id;
  const { rows: deleted } = await query(
    "DELETE FROM registration_questions WHERE id = $1 AND org_id = $2 RETURNING *",
    [id, orgId]
  );
  if (!deleted[0]) return res.status(404).json({ error: "שאלה לא נמצאה" });
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value)
     VALUES ($1, $2, 'admin_delete_registration_question', 'registration_question', $3, $4)`,
    [orgId, req.user.id, id, JSON.stringify(deleted[0])]
  );
  res.json({ ok: true });
}));

// Swap this question's position with its neighbor — the list is short
// (a handful of questions per org), so a full reorder payload is overkill.
app.post("/api/admin/registration-questions/:id/move", asyncRoute(async (req, res) => {
  if (!requireFullAdminOnly(req, res, "שאלון ההרשמה")) return;
  const { id } = req.params;
  const { direction } = req.body;
  const orgId = req.user.org_id;
  const { rows } = await query(
    "SELECT id, sort_order FROM registration_questions WHERE org_id = $1 ORDER BY sort_order, created_at",
    [orgId]
  );
  const index = rows.findIndex((row) => row.id === id);
  if (index === -1) return res.status(404).json({ error: "שאלה לא נמצאה" });
  const swapWith = direction === "up" ? index - 1 : index + 1;
  if (swapWith >= 0 && swapWith < rows.length) {
    const a = rows[index];
    const b = rows[swapWith];
    await query("UPDATE registration_questions SET sort_order = $1 WHERE id = $2", [b.sort_order, a.id]);
    await query("UPDATE registration_questions SET sort_order = $1 WHERE id = $2", [a.sort_order, b.id]);
  }
  const { rows: updated } = await query(
    "SELECT * FROM registration_questions WHERE org_id = $1 ORDER BY sort_order, created_at",
    [orgId]
  );
  res.json(updated);
}));

// What a player answered on the signup questionnaire — shown on their
// profile alongside the freeform admin notes.
app.get("/api/admin/players/:playerId/registration-answers", asyncRoute(async (req, res) => {
  if (!requireFullAdminOnly(req, res, "צפייה בתשובות ההרשמה")) return;
  const { playerId } = req.params;
  const orgId = req.user.org_id;
  const { rows } = await query(
    `SELECT q.id AS question_id, q.label, q.type, a.value, a.value_list
     FROM registration_answers a
     JOIN registration_questions q ON q.id = a.question_id
     WHERE a.player_id = $1 AND a.org_id = $2
     ORDER BY q.sort_order`,
    [playerId, orgId]
  );
  res.json(rows);
}));

// Whether this phone (in any stored format) already belongs to the org —
// either as an account whose home org it is, or as an account from another
// org that is a member here. Checking only the home org let a member from
// another club sign up again and end up with a second, separate account.
async function phoneRegisteredInOrg(orgId, phone) {
  const { rows } = await query(
    `SELECT 1 FROM players p
     WHERE p.phone = ANY($2::text[])
       AND (p.org_id = $1 OR EXISTS (
         SELECT 1 FROM player_organizations m WHERE m.player_id = p.id AND m.org_id = $1
       ))
     LIMIT 1`,
    [orgId, phoneLookupCandidates(phone)]
  );
  return rows.length > 0;
}

// Unauthenticated, checked between the signup form's two steps: no point
// walking someone through the (possibly long) questionnaire only to reject
// their phone number at the very end.
// Answers "is this number already a member" — limited per address so it
// cannot be used to walk through phone numbers.
const phoneChecks = createLimiter({ windowMs: 15 * 60_000, max: 60 });
app.post("/api/players/check-phone", asyncRoute(async (req, res) => {
  if (phoneChecks.blocked(`ip:${req.ip}`) || joinCodeFailures.blocked(`ip:${req.ip}`)) {
    return refuseTooMany(res, phoneChecks.blocked(`ip:${req.ip}`) ? phoneChecks : joinCodeFailures, `ip:${req.ip}`);
  }
  phoneChecks.hit(`ip:${req.ip}`);
  const phone = String(req.body?.phone || "").trim();
  const joinCode = String(req.body?.joinCode || "").trim();
  if (!phone || !joinCode) return res.status(400).json({ error: "חסרים פרטים" });
  if (!normalizeIsraeliMobile(phone)) {
    return res.status(400).json({ error: "מספר טלפון לא תקין. יש להזין מספר סלולרי ישראלי תקין" });
  }
  const { rows: orgRows } = await query(
    "SELECT id FROM organizations WHERE is_active AND upper(join_code) = upper($1)",
    [joinCode]
  );
  const org = orgRows[0];
  if (!org) {
    joinCodeMiss(req);
    return res.status(404).json({ error: "ארגון לא נמצא" });
  }
  res.json({ exists: await phoneRegisteredInOrg(org.id, phone) });
}));

app.post("/api/players", asyncRoute(async (req, res) => {
  const { fullName, phone, password, avatarUrl, referral, orgSlug, joinCode, answers } = req.body;
  if (!fullName || !phone) {
    return res.status(400).json({ error: "שם וטלפון הם שדות חובה" });
  }
  // The client already blocks this, but that's UI, not enforcement. Only a
  // real Israeli mobile number is accepted — not just any 10 digits, and
  // not a landline — and it's normalized to E.164 for storage from here on.
  const normalizedPhone = normalizeIsraeliMobile(phone);
  if (!normalizedPhone) {
    return res.status(400).json({ error: "מספר טלפון לא תקין. יש להזין מספר סלולרי ישראלי תקין" });
  }
  // Unauthenticated request. Slugs are guessable, so the join code — not the
  // slug — is what proves the applicant was actually invited to this club.
  const supplied = String(joinCode || "").trim();
  if (!supplied) return res.status(400).json({ error: "יש להזין קוד ארגון" });
  if (joinCodeFailures.blocked(`ip:${req.ip}`)) return refuseTooMany(res, joinCodeFailures, `ip:${req.ip}`);
  if (avatarUrl && !acceptableAvatarUrl(avatarUrl, ownHosts(req))) return res.status(400).json({ error: "תמונת הפרופיל לא תקינה — העלו אותה שוב", code: "bad_avatar" });
  const { rows: orgRows } = await query(
    `SELECT id FROM organizations
     WHERE is_active AND upper(join_code) = upper($1)
       AND ($2::text IS NULL OR slug = $2)`,
    [supplied, orgSlug || null]
  );
  const org = orgRows[0];
  if (!org) {
    joinCodeMiss(req);
    return res.status(404).json({ error: "ארגון לא נמצא" });
  }
  const orgId = org.id;

  if (await phoneRegisteredInOrg(orgId, phone)) {
    return res.status(409).json({ error: "מספר הטלפון כבר רשום בארגון הזה" });
  }

  // Validate the questionnaire (if any) before creating anything — a
  // missing required answer should never leave behind a half-created player.
  const { rows: activeQuestions } = await query(
    "SELECT * FROM registration_questions WHERE org_id = $1 AND active ORDER BY sort_order, created_at",
    [orgId]
  );
  const answerMap = answers && typeof answers === "object" ? answers : {};
  const isAnswerEmpty = (question) => {
    const value = answerMap[question.id];
    return question.type === "multiselect"
      ? !Array.isArray(value) || value.length === 0
      : value === undefined || value === null || String(value).trim() === "";
  };
  for (const question of activeQuestions) {
    if (question.required && isAnswerEmpty(question)) {
      return res.status(400).json({ error: `יש למלא את השאלה: ${question.label}` });
    }
  }

  const { rows } = await query(
    `INSERT INTO players (org_id, full_name, phone, password_hash, avatar_url, status, tags, admin_note)
     VALUES ($1, $2, $3, $4, $5, 'pending', ARRAY['חדש'], $6)
     RETURNING ${playerFields}`,
    [orgId, fullName, normalizedPhone, await hashPassword(password || "123456"), avatarUrl || `https://i.pravatar.cc/120?u=${encodeURIComponent(normalizedPhone)}`, referral ? `דרך ${referral}` : null]
  );
  const playerId = rows[0].id;
  // Pending membership in that org; an admin approves it.
  await query(
    `INSERT INTO player_organizations (player_id, org_id, role, status)
     VALUES ($1, $2, 'player', 'pending')
     ON CONFLICT (player_id, org_id) DO NOTHING`,
    [playerId, orgId]
  );
  for (const question of activeQuestions) {
    if (isAnswerEmpty(question)) continue;
    const value = answerMap[question.id];
    if (question.type === "multiselect") {
      await query(
        `INSERT INTO registration_answers (org_id, player_id, question_id, value_list) VALUES ($1, $2, $3, $4)`,
        [orgId, playerId, question.id, value]
      );
    } else {
      await query(
        `INSERT INTO registration_answers (org_id, player_id, question_id, value) VALUES ($1, $2, $3, $4)`,
        [orgId, playerId, question.id, String(value)]
      );
    }
  }
  await query(
    `INSERT INTO audit_log (org_id, action, entity_type, entity_id, after_value)
     VALUES ($1, 'player_signup', 'player', $2, $3)`,
    [orgId, playerId, JSON.stringify({ fullName, phone })]
  );
  res.status(201).json(rows[0]);
}));

// Self-service: a player editing their own name/photo. Deliberately narrow —
// role, status, ratings and membership stay admin-only via the /api/admin
// route below, this one only ever touches the caller's own row.
app.patch("/api/players/me", asyncRoute(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const { full_name, avatar_url } = req.body;
  // Only the caller's own row; and only a photo uploaded here (or the
  // default one) — unless it is the one already on the profile.
  if (avatar_url && avatar_url !== user.avatar_url && !acceptableAvatarUrl(avatar_url, ownHosts(req))) {
    return res.status(400).json({ error: "תמונת הפרופיל לא תקינה — העלו אותה שוב", code: "bad_avatar" });
  }
  const { rows } = await query(
    `UPDATE players SET
      full_name = COALESCE($2, full_name),
      avatar_url = COALESCE($3, avatar_url)
     WHERE id = $1
     RETURNING ${playerFields}`,
    [user.id, full_name || null, avatar_url || null]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $2, 'player_update_profile', 'player', $2, $3)`,
    [user.org_id, user.id, JSON.stringify({ full_name, avatar_url })]
  );
  res.json(rows[0]);
}));

// What a player leaves behind in the club (decision of 2026-12-08): their
// history (goals, assists, games, registrations, standouts, subscriptions,
// financial items) and what is still open now (registrations in rounds not
// yet played, unresolved financial items, subscription months still open,
// credits, monthly membership). A player with any history is archived, never
// deleted — removing someone from the club must not change past results or
// records — and archiving never cancels or settles anything by itself: the
// open items are shown to the full admin, who decides.
async function playerFootprint(db, orgId, playerId) {
  const { rows: [h] } = await db.query(
    `SELECT
       (SELECT COUNT(*) FROM goal_events WHERE scorer_id = $1)::int AS goals,
       (SELECT COUNT(*) FROM goal_events WHERE assist_id = $1)::int AS assists,
       (SELECT COUNT(*) FROM team_players WHERE player_id = $1)::int AS games,
       (SELECT COUNT(*) FROM registrations WHERE player_id = $1)::int AS registrations,
       (SELECT COUNT(*) FROM match_standouts WHERE player_id = $1)::int AS standouts,
       (SELECT COUNT(*) FROM subscription_signups WHERE player_id = $1)::int AS subscriptions,
       (SELECT COUNT(*) FROM financial_items WHERE player_id = $1)::int AS financial`,
    [playerId]
  );
  const { rows: regs } = await db.query(
    `SELECT m.title, m.match_date, r.status, r.payment_confirmed
     FROM registrations r JOIN matches m ON m.id = r.match_id
     WHERE r.player_id = $1 AND r.org_id = $2 AND r.status IN ('attending', 'payment_pending', 'standby')
       AND m.status NOT IN ('finished', 'stats_published')
     ORDER BY m.match_date`,
    [playerId, orgId]
  );
  const { rows: items } = await db.query(
    "SELECT match_title, match_date, amount FROM financial_items WHERE player_id = $1 AND org_id = $2 AND resolved_at IS NULL ORDER BY created_at",
    [playerId, orgId]
  );
  const { rows: subs } = await db.query(
    `SELECT ms.year, ms.month, s.paid FROM subscription_signups s JOIN monthly_subscriptions ms ON ms.id = s.subscription_id
     WHERE s.player_id = $1 AND s.org_id = $2 AND ms.status = 'open' ORDER BY ms.year, ms.month`,
    [playerId, orgId]
  );
  const { rows: [p] } = await db.query("SELECT credits, is_monthly_member FROM players WHERE id = $1", [playerId]);
  const open = { registrations: regs, financialItems: items, subscriptions: subs, credits: p?.credits || 0, monthlyMember: Boolean(p?.is_monthly_member) };
  return {
    history: h,
    hasHistory: Object.values(h).some((n) => n > 0),
    open,
    hasOpen: regs.length > 0 || items.length > 0 || subs.length > 0 || open.credits > 0 || open.monthlyMember
  };
}

app.get("/api/admin/players/:playerId/removal", asyncRoute(async (req, res) => {
  if (req.user.role !== "admin") return res.status(403).json({ error: "הסרת שחקן מהמועדון שמורה למנהל הראשי", code: "full_admin_only" });
  const { rows } = await query("SELECT id FROM players WHERE id = $1 AND org_id = $2", [req.params.playerId, req.user.org_id]);
  if (!rows[0]) return res.status(404).json({ error: "שחקן לא נמצא" });
  res.json(await playerFootprint({ query }, req.user.org_id, req.params.playerId));
}));

app.patch("/api/admin/players/:playerId", asyncRoute(async (req, res) => {
  const { playerId } = req.params;
  const {
    full_name,
    phone,
    role,
    status,
    is_monthly_member,
    is_senior_pitch,
    attack,
    defense,
    fitness,
    admin_note,
    credits
  } = req.body;
  const orgId = req.user.org_id;
  const creditsDelta = req.body.creditsDelta;
  const touchesCredits = (credits !== undefined && credits !== null) || (creditsDelta !== undefined && creditsDelta !== null);
  if ((touchesCredits || (is_monthly_member !== undefined && is_monthly_member !== null)) && !requireFinancialAdmin(req, res)) return;
  const { rows: before } = await query("SELECT * FROM players WHERE id = $1 AND org_id = $2", [playerId, orgId]);
  if (!before[0]) return res.status(404).json({ error: "שחקן לא נמצא" });
  // D1: assistants may rate players, keep notes and approve/reject join
  // requests. Identity, role, any other status change and the permanent
  // senior-pitch classification (decision of 2026-12-07) are the full
  // admin's — refused only when the value really changes (the classic app
  // resends unchanged fields), never partially applied. Placing a player on
  // a pitch or team for one round stays with assistants (team endpoints).
  if (req.user.role !== "admin") {
    const changes = (field, value) => value !== undefined && value !== null && String(value) !== String(before[0][field] ?? "");
    const joinDecision = before[0].status === "pending" && ["active", "blocked"].includes(status);
    const refused = [
      changes("full_name", full_name) && "שם", changes("phone", phone) && "טלפון", changes("role", role) && "תפקיד",
      changes("status", status) && !joinDecision && "סטטוס",
      is_senior_pitch !== undefined && is_senior_pitch !== null && Boolean(is_senior_pitch) !== Boolean(before[0].is_senior_pitch) && "סיווג שחקן מגרש בכיר"
    ].filter(Boolean);
    if (refused.length) return res.status(403).json({ error: `שינוי ${refused.join(", ")} שמור למנהל הראשי`, code: "full_admin_only" });
  }
  // Archiving (inactive) or blocking an active player keeps everything they
  // have — registrations, payments owed, subscription months, credits — and
  // never cancels or settles any of it. When something is still open the
  // full admin must have seen it first (the app shows the list and resends
  // with confirmArchive).
  const leaving = status && ["inactive", "blocked"].includes(status) && before[0].status === "active";
  const returning = status === "active" && ["inactive", "blocked"].includes(before[0].status);
  let footprint = null;
  if (leaving) {
    footprint = await playerFootprint({ query }, orgId, playerId);
    if (footprint.hasOpen && req.body.confirmArchive !== true) {
      return res.status(428).json({ error: "לשחקן יש פריטים פתוחים — יש לאשר את ההעברה לארכיון אחרי שבודקים אותם", code: "confirm_archive", ...footprint });
    }
  }
  // Never leave the club without a full admin (demoting or blocking the last one).
  const losesAdmin = before[0].role === "admin" && ((role && role !== "admin") || (status && status !== "active"));
  if (losesAdmin) {
    const { rows: admins } = await query("SELECT COUNT(*)::int AS n FROM players WHERE org_id = $1 AND role = 'admin' AND status = 'active' AND id <> $2", [orgId, playerId]);
    if (!admins[0].n) return res.status(400).json({ error: "זה המנהל הראשי האחרון במועדון — קודם הגדירו מנהל ראשי נוסף" });
  }
  // Credits change in their own transaction under the player's row lock:
  // `creditsDelta` adds/removes relative to the balance at that moment, so a
  // credit spent by a registration meanwhile is never overwritten; an
  // absolute `credits` may carry `expectCredits` (the balance the admin
  // saw) and is refused if it has changed since. Never below zero (also a
  // CHECK in the database). Every change is logged with its reason.
  if (touchesCredits) {
    const outcome = await withClient(async (client) => {
      const { rows: cur } = await client.query("SELECT credits FROM players WHERE id = $1 AND org_id = $2 FOR UPDATE", [playerId, orgId]);
      const current = Number(cur[0].credits);
      if (req.body.expectCredits !== undefined && Number(req.body.expectCredits) !== current) {
        return { status: 409, error: `היתרה השתנתה בינתיים (עכשיו ${current}) — בדקו ונסו שוב`, code: "conflict" };
      }
      const next = creditsDelta !== undefined && creditsDelta !== null ? current + Math.trunc(Number(creditsDelta)) : Math.trunc(Number(credits));
      if (!Number.isFinite(next) || next < 0) return { status: 400, error: "אי אפשר להוריד זיכויים מתחת לאפס" };
      if (next === current) return { status: 200 };
      await client.query("UPDATE players SET credits = $2 WHERE id = $1", [playerId, next]);
      await client.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
         VALUES ($1, $2, 'credit_adjusted', 'player', $3, $4)`,
        [orgId, req.user.id, playerId, JSON.stringify({ before: current, after: next, delta: next - current, reason: String(req.body.creditReason || "עדכון ידני") })]
      );
      return { status: 200 };
    });
    if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
  }
  // Only validate when the phone is actually changing — the players list's
  // inline editor resubmits every field (including an untouched phone) on
  // every save, and a pre-existing number that predates this validation
  // shouldn't block edits to unrelated fields.
  let normalizedPhone = phone;
  if (phone !== undefined && phone !== null && phone !== before[0].phone) {
    normalizedPhone = normalizeIsraeliMobile(phone);
    if (!normalizedPhone) {
      return res.status(400).json({ error: "מספר טלפון לא תקין. יש להזין מספר סלולרי ישראלי תקין" });
    }
  }
  const { rows } = await query(
    `UPDATE players SET
       full_name = COALESCE($2, full_name),
       phone = COALESCE($3, phone),
       role = COALESCE($4::player_role, role),
       status = COALESCE($5::player_status, status),
       is_monthly_member = COALESCE($6, is_monthly_member),
       is_senior_pitch = COALESCE($7, is_senior_pitch),
       attack = COALESCE($8, attack),
       defense = COALESCE($9, defense),
       fitness = COALESCE($10, fitness),
       admin_note = COALESCE($11, admin_note),
       credits = credits
     WHERE id = $1 AND org_id = $12
     RETURNING *`,
    [playerId, full_name, normalizedPhone, role, status, is_monthly_member, is_senior_pitch, attack, defense, fitness, admin_note, orgId]
  );
  // Keep the membership row in step with whatever THIS request actually
  // changed — each COALESCEs against its own table's current value, never
  // the other table's. Deriving these from the just-updated `players` row
  // (as this used to) meant any edit that didn't touch role/status still
  // pushed players' possibly-stale value into player_organizations,
  // silently reverting an org-scoped change (e.g. an admin grant) made
  // through a path that only ever touched one of the two tables.
  await query(
    `INSERT INTO player_organizations (player_id, org_id, role, status, is_monthly_member, is_senior_pitch)
     VALUES ($1, $2, COALESCE($3::player_role, 'player'), COALESCE($4::player_status, 'active'), COALESCE($5, false), COALESCE($6, false))
     ON CONFLICT (player_id, org_id) DO UPDATE SET
       role = COALESCE($3::player_role, player_organizations.role),
       status = COALESCE($4::player_status, player_organizations.status),
       is_monthly_member = COALESCE($5, player_organizations.is_monthly_member),
       is_senior_pitch = COALESCE($6, player_organizations.is_senior_pitch)`,
    [playerId, orgId, role, status, is_monthly_member, is_senior_pitch]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
     VALUES ($1, $5, 'admin_update_player', 'player', $2, $3, $4)`,
    [orgId, playerId, JSON.stringify(before[0]), JSON.stringify(rows[0]), req.user.id]
  );
  if (leaving || returning) {
    await query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, $3, 'player', $4, $5)`,
      [orgId, req.user.id, leaving ? "admin_archive_player" : "admin_restore_player", playerId,
        JSON.stringify(leaving ? { name: before[0].full_name, to: status, open: footprint.open } : { name: before[0].full_name, from: before[0].status })]
    );
  }
  if (Boolean(before[0].is_monthly_member) !== Boolean(rows[0].is_monthly_member)) {
    await reconcileSubscriptionCoverage(orgId);
    await rebalanceOpenRounds(orgId);
  }
  res.json(rows[0]);
}));

// The activity log, readable: newest first, 50 at a time, who did it and
// what it was about. Logins and the queue's automatic seat changes are
// left out unless asked for, so they don't drown the admins' own actions.
const ACTIVITY_GROUPS = {
  money: ["payment_confirmed", "payment_reversed", "credit_used", "credit_granted", "credit_restored", "credit_adjusted",
    "rain_credit_granted", "rain_credit_revoked", "admin_mark_signup_paid", "admin_mark_signup_unpaid", "admin_create_subscription",
    "admin_update_subscription", "admin_publish_subscription", "admin_unpublish_subscription", "admin_delete_subscription",
    "admin_delete_subscription_signup", "subscription_deadline_transition", "financial_item_resolved", "admin_send_payment_link",
    "cancellation_auto_resolved", "player_subscribe", "player_cancel_subscription_signup", "credit_correction"],
  round: ["admin_create_match", "admin_update_match", "admin_postpone_match", "admin_reconfirm_deadline", "admin_release_unconfirmed",
    "admin_autobalance", "admin_place_bench", "admin_assign_player", "admin_swap_players", "admin_fill_from_standby", "admin_move_to_standby",
    "admin_replace_registration", "admin_reorder_registration", "admin_add_registration", "admin_update_registration", "player_left_team",
    "player_attending", "player_not_attending", "stats_add_game", "player_add_game", "admin_update_game", "admin_add_goal", "admin_remove_goal",
    "admin_delete_match", "queue_status_changed", "set_penalty_winner", "goal_removed", "goal_restored", "goal_updated", "game_ended",
    "game_reopened", "admin_delete_game", "admin_publish_results", "admin_reopen_results"],
  players: ["player_signup", "admin_update_player", "admin_delete_player", "admin_archive_player", "admin_restore_player", "admin_add_player_note", "player_update_profile"],
  destructive: ["admin_delete_match", "admin_delete_player", "admin_delete_subscription", "admin_delete_subscription_signup",
    "admin_release_unconfirmed", "admin_remove_goal", "payment_reversed", "admin_mark_signup_unpaid", "goal_removed", "admin_delete_game",
    "admin_reopen_results", "credit_correction"]
};
// Assistants see the operational history of the matchday (decision of
// 2026-12-07): registrations, attendance, standby, teams, postponements,
// games, goals and results — filtered here, not just hidden in the UI. Money,
// credits, refunds, subscriptions, roles/players and club configuration stay
// with the full admin, and amounts are never sent to assistants.
const ASSISTANT_ACTIVITY = ["admin_create_match", "admin_update_match", "admin_postpone_match", "admin_reconfirm_deadline",
  "admin_release_unconfirmed", "admin_autobalance", "admin_place_bench", "admin_assign_player", "admin_swap_players",
  "admin_fill_from_standby", "admin_move_to_standby", "admin_replace_registration", "admin_reorder_registration",
  "admin_add_registration", "admin_update_registration", "player_left_team", "player_attending", "player_not_attending",
  "queue_status_changed", "stats_add_game", "player_add_game", "admin_update_game", "admin_add_goal", "admin_remove_goal",
  "admin_delete_game", "set_penalty_winner", "goal_removed", "goal_restored", "game_ended", "game_reopened", "goal_updated",
  "admin_publish_results", "admin_reopen_results"];
app.get("/api/admin/activity", asyncRoute(async (req, res) => {
  const orgId = req.user.org_id;
  const full = req.user.role === "admin";
  const group = ACTIVITY_GROUPS[req.query.group] ? req.query.group : null;
  let only = group ? ACTIVITY_GROUPS[group] : null;
  if (!full) {
    only = (only || ASSISTANT_ACTIVITY).filter((action) => ASSISTANT_ACTIVITY.includes(action));
    if (!only.length) return res.status(403).json({ error: "היסטוריה זו שמורה למנהל הראשי", code: "full_admin_only" });
  }
  const hidden = req.query.logins === "1" && full ? [] : ["login"];
  if (group !== "round") hidden.push("queue_status_changed");
  const before = req.query.before && !Number.isNaN(Date.parse(req.query.before)) ? new Date(req.query.before).toISOString() : null;
  const { rows } = await query(
    `SELECT a.id, a.action, a.entity_type, a.created_at, a.after_value, a.before_value IS NOT NULL AS has_before,
            actor.full_name AS actor_name, actor.role AS actor_role,
            subject.full_name AS player_name,
            COALESCE(m.title, a.before_value->'match'->>'title', a.after_value->>'title') AS match_title
     FROM audit_log a
     LEFT JOIN players actor ON actor.id = a.actor_id
     LEFT JOIN players subject ON subject.id = COALESCE(
       CASE WHEN a.entity_type = 'player' THEN a.entity_id END,
       CASE WHEN a.after_value->>'playerId' ~ '^[0-9a-f-]{36}$' THEN (a.after_value->>'playerId')::uuid END)
     LEFT JOIN matches m ON m.id = COALESCE(
       CASE WHEN a.entity_type = 'match' THEN a.entity_id END,
       CASE WHEN a.after_value->>'matchId' ~ '^[0-9a-f-]{36}$' THEN (a.after_value->>'matchId')::uuid END)
     WHERE a.org_id = $1 AND NOT (a.action = ANY($2::text[]))
       AND ($3::text[] IS NULL OR a.action = ANY($3::text[]))
       AND ($4::timestamptz IS NULL OR a.created_at < $4)
     ORDER BY a.created_at DESC LIMIT 50`,
    [orgId, hidden, only, before]
  );
  res.json(rows.map((row) => ({
    ...row,
    // Only what the list needs from the stored values (no amounts for assistants).
    after_value: undefined,
    detail: full
      ? { amount: row.after_value?.amount, delta: row.after_value?.delta, from: row.after_value?.from, to: row.after_value?.to, reason: row.after_value?.reason }
      : { from: row.after_value?.from, to: row.after_value?.to },
    money: ACTIVITY_GROUPS.money.includes(row.action),
    destructive: ACTIVITY_GROUPS.destructive.includes(row.action)
  })));
}));

// Why a player has the credits they have: every grant, use, restoration and
// manual change, newest first, with the round or month it was about.
app.get("/api/admin/players/:playerId/credit-history", asyncRoute(async (req, res) => {
  const orgId = req.user.org_id;
  const { rows } = await query(
    `SELECT a.id, a.action, a.after_value, a.created_at, actor.full_name AS actor_name,
            m.title AS match_title, m.match_date
     FROM audit_log a
     LEFT JOIN players actor ON actor.id = a.actor_id
     LEFT JOIN matches m ON m.id::text = a.after_value->>'matchId'
     WHERE a.org_id = $1 AND a.entity_type = 'player' AND a.entity_id = $2
       AND a.action IN ('credit_used', 'credit_granted', 'credit_restored', 'credit_adjusted', 'rain_credit_granted', 'rain_credit_revoked')
     ORDER BY a.created_at DESC LIMIT 50`,
    [orgId, req.params.playerId]
  );
  res.json(rows);
}));

// Append-only log an admin can add to freely — distinct from the single
// admin_note column above, which doubles as the signup-time referral text.
// Permanent removal, only for a player with no history (see playerFootprint):
// the database then removes their notes, join answers, push devices and
// inbox. Guarded so one club's admin can never remove a
// player another club also has, nor themselves; stats admins can't delete.
app.delete("/api/admin/players/:playerId", asyncRoute(async (req, res) => {
  const { playerId } = req.params;
  const orgId = req.user.org_id;
  if (req.user.role !== "admin") return res.status(403).json({ error: "אין הרשאה למחוק שחקנים" });
  if (playerId === req.user.id) return res.status(400).json({ error: "אי אפשר למחוק את החשבון שלך" });
  const { rows } = await query(
    "SELECT id, full_name, phone, avatar_url FROM players WHERE id = $1 AND org_id = $2",
    [playerId, orgId]
  );
  const player = rows[0];
  if (!player) return res.status(404).json({ error: "שחקן לא נמצא" });
  const { rows: otherOrgs } = await query(
    "SELECT 1 FROM player_organizations WHERE player_id = $1 AND org_id <> $2",
    [playerId, orgId]
  );
  if (otherOrgs.length) {
    return res.status(409).json({ error: "השחקן רשום גם בארגון אחר, ולכן אי אפשר למחוק אותו לצמיתות" });
  }
  // History is never deleted with the player (decision of 2026-12-08): someone
  // who played, registered, paid or subscribed is archived instead. Only a
  // player with no record at all (e.g. a join request added by mistake) can be
  // removed for good. The database refuses it too (migration 024).
  const footprint = await playerFootprint({ query }, orgId, playerId);
  if (footprint.hasHistory) {
    return res.status(409).json({ error: "לשחקן יש היסטוריה במועדון, ולכן אפשר רק להעביר אותו לארכיון", code: "has_history", ...footprint });
  }
  // One transaction (withClient): the log entry and the delete land together.
  await withClient(async (client) => {
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value)
       VALUES ($1, $2, 'admin_delete_player', 'player', $3, $4)`,
      [orgId, req.user.id, playerId, JSON.stringify({ full_name: player.full_name, phone: player.phone })]
    );
    await client.query("DELETE FROM players WHERE id = $1 AND org_id = $2", [playerId, orgId]);
  });
  // Their uploaded photo, if it lives in our own uploads folder.
  // Kept when another profile points at the same file.
  const fileName = String(player.avatar_url || "").match(/^\/api\/uploads\/([\w-]+\.(?:jpg|png|webp|gif))$/)?.[1];
  const shared = fileName && (await query("SELECT 1 FROM players WHERE avatar_url LIKE '%/api/uploads/' || $1 LIMIT 1", [fileName])).rows.length;
  if (fileName && !shared) fs.promises.unlink(path.join(UPLOAD_DIR, fileName)).catch(() => {});
  res.json({ ok: true });
}));

app.get("/api/admin/players/:playerId/notes", asyncRoute(async (req, res) => {
  const { playerId } = req.params;
  const orgId = req.user.org_id;
  const { rows } = await query(
    `SELECT n.*, p.full_name AS author_name
     FROM player_notes n
     LEFT JOIN players p ON p.id = n.author_id
     WHERE n.player_id = $1 AND n.org_id = $2
     ORDER BY n.created_at DESC`,
    [playerId, orgId]
  );
  res.json(rows);
}));

app.post("/api/admin/players/:playerId/notes", asyncRoute(async (req, res) => {
  const { playerId } = req.params;
  const { body } = req.body;
  const orgId = req.user.org_id;
  if (!body || !body.trim()) return res.status(400).json({ error: "יש להזין תוכן להערה" });
  const { rows: playerRows } = await query("SELECT 1 FROM players WHERE id = $1 AND org_id = $2", [playerId, orgId]);
  if (!playerRows[0]) return res.status(404).json({ error: "שחקן לא נמצא" });
  const { rows } = await query(
    `INSERT INTO player_notes (org_id, player_id, author_id, body)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [orgId, playerId, req.user.id, body.trim()]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $2, 'admin_add_player_note', 'player', $3, $4)`,
    [orgId, req.user.id, playerId, JSON.stringify({ body: body.trim() })]
  );
  res.status(201).json({ ...rows[0], author_name: req.user.full_name });
}));

app.post("/api/admin/matches", asyncRoute(async (req, res) => {
  const { title, matchDate, startsAt, location, pitchCount, teamsPerPitch, playersPerTeam, oneTimePrice, paymentLink, banner, membersCanRegister, oneTimersCanRegister } = req.body;
  const orgId = req.user.org_id;
  // Assistants create rounds with the club's current price and payment
  // setup (D1): they can't send price or payment-link fields.
  if (refuseFieldsForAssistant(req, res, ["oneTimePrice", "paymentLink"], "קביעת מחיר וקישור תשלום")) return;
  // Default price = the club's most recent round (its current price), else 39.
  const { rows: lastPrice } = await query("SELECT one_time_price FROM matches WHERE org_id = $1 ORDER BY created_at DESC LIMIT 1", [orgId]);
  const price = oneTimePrice !== undefined && oneTimePrice !== null && oneTimePrice !== "" ? Number(oneTimePrice) : Number(lastPrice[0]?.one_time_price ?? 39);
  // Registration can be opened right away from the creation form (N-A01);
  // it stays closed unless the admin chose that.
  const { rows } = await query(
    `INSERT INTO matches (org_id, title, match_date, starts_at, location, approved_pitch_count, teams_per_pitch, players_per_team, one_time_price, payment_link, banner, status,
       members_can_register, one_timers_can_register)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'draft', $12, $13)
     RETURNING *`,
    [orgId, title || "מחזור חדש", matchDate, startsAt || "21:30", location || "", Number(pitchCount || 0), teamsPerPitch || 3, playersPerTeam || 5, price, paymentLink || null, banner || null,
     membersCanRegister === true, oneTimersCanRegister === true]
  );
  await setupPitches(rows[0].id, rows[0].approved_pitch_count, rows[0].teams_per_pitch, orgId);
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $3, 'admin_create_match', 'match', $2, $4)`,
    [orgId, rows[0].id, req.user.id, JSON.stringify(rows[0])]
  );
  res.status(201).json(await getMatchBundle(rows[0].id, true, orgId));
}));

// Sent when a request lacks the guard fields every current client sends —
// i.e. a page loaded before an update. Reloading fetches the current app.
const OUTDATED_CLIENT_ERROR = "האפליקציה התעדכנה — רעננו את הדף ונסו שוב";

// Fields an edit may guard with "expect" (see the PATCH below), read back in
// the same text form the client edits them in.
const MATCH_EXPECT_FIELDS = {
  title: "title",
  match_date: "to_char(match_date, 'YYYY-MM-DD')",
  starts_at: "to_char(starts_at, 'HH24:MI')",
  location: "location",
  status: "status::text",
  members_can_register: "members_can_register::text",
  one_timers_can_register: "one_timers_can_register::text",
  roster_published: "roster_published::text",
  teams_per_pitch: "teams_per_pitch::text",
  players_per_team: "players_per_team::text",
  one_time_price: "one_time_price::text",
  payment_link: "COALESCE(payment_link, '')",
  banner: "COALESCE(banner, '')"
};

app.patch("/api/admin/matches/:matchId", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const { title, match_date, starts_at, location, status, members_can_register, one_timers_can_register, roster_published, approved_pitch_count, teams_per_pitch, players_per_team, one_time_price, payment_link, banner } = req.body;
  if (refuseFieldsForAssistant(req, res, ["one_time_price", "payment_link"], "שינוי מחיר וקישור תשלום")) return;
  // Optional optimistic-concurrency guard: { field: value-the-editor-saw }.
  // If another admin changed any of those fields since, nothing is written
  // and the caller gets 409 with the current values, so a second editor can
  // never silently undo the first one's change. Fields not listed are not
  // checked, so two admins editing different fields both succeed.
  const expect = req.body.expect && typeof req.body.expect === "object" ? req.body.expect : null;
  // Mandatory for every guarded field being changed: a client can't skip
  // the check (and silently overwrite another admin) by leaving it out.
  const unguarded = Object.keys(MATCH_EXPECT_FIELDS)
    .filter((key) => req.body[key] !== undefined && req.body[key] !== null && !(expect && Object.prototype.hasOwnProperty.call(expect, key)));
  if (unguarded.length) return res.status(428).json({ error: OUTDATED_CLIENT_ERROR, code: "client_outdated", fields: unguarded });
  const orgId = req.user.org_id;
  const outcome = await withClient(async (client) => {
    const { rows: before } = await client.query("SELECT * FROM matches WHERE id = $1 AND org_id = $2 FOR UPDATE", [matchId, orgId]);
    if (!before[0]) return { status: 404 };
    if (expect) {
      const keys = Object.keys(expect).filter((key) => MATCH_EXPECT_FIELDS[key]);
      if (keys.length) {
        const { rows: current } = await client.query(
          `SELECT ${keys.map((key) => `${MATCH_EXPECT_FIELDS[key]} AS "${key}"`).join(", ")} FROM matches WHERE id = $1`,
          [matchId]
        );
        // match_date is compared as the same Date the API sends out (the
        // client echoes back exactly what it received), so time zones can't
        // produce a false conflict.
        const same = (key) => (key === "match_date"
          ? new Date(expect[key]).getTime() === new Date(before[0].match_date).getTime()
            || String(current[0][key]) === String(expect[key])
          : String(current[0][key] ?? "") === String(expect[key] ?? ""));
        const changed = keys.filter((key) => !same(key));
        if (changed.length) return { status: 409, changed, current: Object.fromEntries(changed.map((key) => [key, current[0][key]])) };
      }
    }
    // Un-publishing results (N-F01) takes an explicit, informed confirmation:
    // players lose this round's table until it is published again. Nothing
    // is deleted — games, goals and standouts stay as they are.
    if (before[0].status === "stats_published" && status && status !== "stats_published" && req.body.confirmReopenResults !== true) {
      return { status: 428 };
    }
    const { rows } = await client.query(
      `UPDATE matches SET
        -- Set on publishing. Reopening a round published before this was
        -- recorded keeps a mark that it had been published (the reopen time).
        results_published_at = CASE WHEN $6::match_status = 'stats_published' AND status <> 'stats_published' THEN now()
          WHEN status = 'stats_published' AND $6::match_status IS NOT NULL AND $6::match_status <> 'stats_published' THEN COALESCE(results_published_at, now())
          ELSE results_published_at END,
        title = COALESCE($2, title),
        match_date = COALESCE($3, match_date),
        starts_at = COALESCE($4, starts_at),
        location = COALESCE($5, location),
        status = COALESCE($6::match_status, status),
        -- Independent of status: an admin may open either audience at any stage.
        members_can_register = COALESCE($7::boolean, members_can_register),
        one_timers_can_register = COALESCE($8::boolean, one_timers_can_register),
        roster_published = COALESCE($9::boolean, roster_published),
        approved_pitch_count = COALESCE($10, approved_pitch_count),
        teams_per_pitch = COALESCE($11, teams_per_pitch),
        players_per_team = COALESCE($12, players_per_team),
        one_time_price = COALESCE($13, one_time_price),
        payment_link = COALESCE($14, payment_link),
        banner = COALESCE($15, banner)
       WHERE id = $1 AND org_id = $16
       RETURNING *`,
      [matchId, title, match_date, starts_at, location, status,
       members_can_register ?? null, one_timers_can_register ?? null, roster_published ?? null,
       approved_pitch_count, teams_per_pitch, players_per_team, one_time_price, payment_link, banner, orgId]
    );
    // Moved by a plain edit (e.g. the classic app): players are still told,
    // in-app, and the ticket shows what it was. No reconfirmation here —
    // that is the postpone operation's job.
    const moved = isoDay(before[0].match_date) !== isoDay(rows[0].match_date)
      || heTime(before[0].starts_at) !== heTime(rows[0].starts_at)
      || String(before[0].location || "") !== String(rows[0].location || "");
    const pushes = moved ? [await recordReschedule(client, before[0], rows[0], { push: false, actorId: req.user.id })] : [];
    return { status: 200, before, rows, pushes };
  });
  if (outcome.status === 404) return res.status(404).json({ error: "משחק לא נמצא" });
  if (outcome.status === 428) {
    return res.status(428).json({
      error: "התוצאות כבר פורסמו. פתיחה מחדש מסתירה מהשחקנים את הטבלה של המחזור עד פרסום מחדש — זה נעשה באפליקציה החדשה, עם אישור",
      code: "confirm_reopen_results", nextUrl: NEXT_APP_URL
    });
  }
  if (outcome.status === 409) {
    return res.status(409).json({
      error: "מנהל אחר עדכן את המחזור בינתיים — השינוי שלך לא נשמר. המסך התעדכן, בדקו ונסו שוב",
      code: "conflict", changed: outcome.changed, current: outcome.current
    });
  }
  const { before, rows } = outcome;
  if (approved_pitch_count || teams_per_pitch) await setupPitches(matchId, rows[0].approved_pitch_count, rows[0].teams_per_pitch, orgId);
  // Any capacity change re-derives the queue (fewer pitches = fewer seats;
  // whoever loses a seat is told, see rebalanceInTransaction).
  if (approved_pitch_count || teams_per_pitch || players_per_team) await rebalanceRegistrationQueue(matchId);
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
     VALUES ($1, $5, 'admin_update_match', 'match', $2, $3, $4)`,
    [orgId, matchId, JSON.stringify(before[0]), JSON.stringify(rows[0]), req.user.id]
  );
  // Publishing and un-publishing results get their own readable entries.
  const resultsMove = before[0].status !== "stats_published" && rows[0].status === "stats_published" ? "admin_publish_results"
    : before[0].status === "stats_published" && rows[0].status !== "stats_published" ? "admin_reopen_results" : null;
  if (resultsMove) {
    const { rows: counts } = await query(
      `SELECT COUNT(DISTINCT g.id)::int AS games, COUNT(ge.id)::int AS goals FROM game_results g
       JOIN pitches p ON p.id = g.pitch_id LEFT JOIN goal_events ge ON ge.game_id = g.id WHERE p.match_id = $1`,
      [matchId]
    );
    await query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, $3, 'match', $4, $5)`,
      [orgId, req.user.id, resultsMove, matchId, JSON.stringify({ matchId, to: rows[0].status, games: counts[0].games, goals: counts[0].goals, republish: resultsMove === "admin_publish_results" && Boolean(before[0].results_published_at) })]
    );
  }
  res.json(await getMatchBundle(matchId, true, orgId));
}));

// "When/where" of a round in Hebrew, for notices.
const jerusalemDeadline = (value) => new Intl.DateTimeFormat("he-IL", {
  timeZone: "Asia/Jerusalem", weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit"
}).format(new Date(value));
function isoDay(value) {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const dayLabel = (iso) => { const [, m, d] = String(iso).split("-"); return `${Number(d)}.${Number(m)}`; };
const whenWhere = (date, time, place) => `${dayLabel(isoDay(date))} ${heTime(time)}${place ? ` · ${place}` : ""}`;

// Date / time / place changed with people registered: remember what it was
// (shown on every ticket as "היה …") and put a notice in every registered
// player's inbox — always, whether or not a push is also sent.
async function recordReschedule(client, before, after, { reconfirm = false, deadline = null, push = false, actorId = null }) {
  const { rows: regs } = await client.query(
    "SELECT player_id FROM registrations WHERE match_id = $1 AND status IN ('attending', 'payment_pending', 'standby')",
    [after.id]
  );
  // Nobody registered yet: correcting the date is just an edit, not a postponement.
  if (!regs.length) return null;
  await client.query(
    `UPDATE matches SET previous_match_date = $2, previous_starts_at = $3, previous_location = $4, rescheduled_at = now()
     WHERE id = $1`,
    [after.id, before.match_date, before.starts_at, before.location]
  );
  const was = whenWhere(before.match_date, before.starts_at, before.location);
  const now = whenWhere(after.match_date, after.starts_at, after.location);
  const ask = reconfirm
    ? `אשרו באפליקציה אם אתם מגיעים במועד החדש${deadline ? ` — עד ${jerusalemDeadline(deadline)}` : ""}. התשלום שלכם נשמר.`
    : "ההרשמה והתשלום שלכם נשארים בתוקף. אם לא תוכלו להגיע, אפשר לבטל באפליקציה.";
  return recordNotification(client, {
    orgId: after.org_id,
    playerIds: regs.map((row) => row.player_id),
    kind: "postponed",
    matchId: after.id,
    senderId: actorId,
    push,
    title: `${after.title} — שינוי מועד`,
    body: `היה: ${was}. עכשיו: ${now}. ${ask}`
  });
}

// Postponement as its own operation (D4): new date / time / place, the old
// ones kept for display, an inbox notice for everyone registered, and —
// if the admin asks — a reconfirmation round with a deadline. Payments,
// credits and team places are not touched. Nothing is released when the
// deadline passes; the admin sees who hasn't answered and decides.
app.post("/api/admin/matches/:matchId/postpone", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const { match_date, starts_at, location, reconfirm, deadline, push } = req.body;
  const expect = req.body.expect && typeof req.body.expect === "object" ? req.body.expect : null;
  const orgId = req.user.org_id;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(match_date || "")) || !/^\d{2}:\d{2}/.test(String(starts_at || ""))) {
    return res.status(400).json({ error: "יש לבחור תאריך ושעה" });
  }
  if (!expect || !["match_date", "starts_at", "location"].every((key) => Object.prototype.hasOwnProperty.call(expect, key))) {
    return res.status(428).json({ error: OUTDATED_CLIENT_ERROR, code: "client_outdated" });
  }
  if (reconfirm && deadline && Number.isNaN(Date.parse(deadline))) return res.status(400).json({ error: "מועד אחרון לא תקין" });
  const outcome = await withClient(async (client) => {
    const before = await lockMatch(client, matchId);
    if (!before || before.org_id !== orgId) return { status: 404, error: "מחזור לא נמצא" };
    if (["finished", "stats_published"].includes(before.status)) return { status: 400, error: "המחזור כבר הסתיים" };
    const { rows: cur } = await client.query(
      "SELECT to_char(match_date, 'YYYY-MM-DD') AS d, to_char(starts_at, 'HH24:MI') AS t, location FROM matches WHERE id = $1",
      [matchId]
    );
    const dateSame = cur[0].d === String(expect.match_date).slice(0, 10) || new Date(expect.match_date).getTime() === new Date(before.match_date).getTime();
    if (!dateSame || cur[0].t !== String(expect.starts_at).slice(0, 5) || String(cur[0].location || "") !== String(expect.location ?? "")) {
      return { status: 409, error: "מנהל אחר עדכן את המחזור בינתיים — המסך התעדכן, בדקו ונסו שוב", code: "conflict" };
    }
    const nextLocation = location === undefined || location === null ? before.location : String(location);
    if (cur[0].d === match_date && cur[0].t === String(starts_at).slice(0, 5) && String(before.location || "") === nextLocation) {
      return { status: 400, error: "המועד והמקום לא השתנו" };
    }
    const { rows } = await client.query(
      `UPDATE matches SET match_date = $2, starts_at = $3, location = $4, reconfirm_deadline = $5
       WHERE id = $1 RETURNING *`,
      [matchId, match_date, starts_at, nextLocation, reconfirm && deadline ? deadline : null]
    );
    await client.query(
      `UPDATE registrations SET reconfirm_state = $2
       WHERE match_id = $1 AND status IN ('attending', 'payment_pending', 'standby')`,
      [matchId, reconfirm ? "pending" : null]
    );
    const pushItem = await recordReschedule(client, before, rows[0], {
      reconfirm: Boolean(reconfirm), deadline, push: Boolean(push) && req.user.role === "admin", actorId: req.user.id
    });
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
       VALUES ($1, $2, 'admin_postpone_match', 'match', $3, $4, $5)`,
      [orgId, req.user.id, matchId,
       JSON.stringify({ match_date: before.match_date, starts_at: before.starts_at, location: before.location }),
       JSON.stringify({ match_date, starts_at, location: nextLocation, reconfirm: Boolean(reconfirm), deadline: deadline || null })]
    );
    return { status: 200, pushes: [pushItem] };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
  pushRecorded(outcome.pushes);
  res.json(await getMatchBundle(matchId, true, orgId));
}));

// Move the reconfirmation deadline (or clear it) without touching anyone's
// answer. Players who still haven't answered are told the new deadline once.
app.post("/api/admin/matches/:matchId/reconfirm/deadline", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const orgId = req.user.org_id;
  const { deadline } = req.body;
  if (deadline && Number.isNaN(Date.parse(deadline))) return res.status(400).json({ error: "מועד אחרון לא תקין" });
  const outcome = await withClient(async (client) => {
    const match = await lockMatch(client, matchId);
    if (!match || match.org_id !== orgId) return { status: 404, error: "מחזור לא נמצא" };
    const before = match.reconfirm_deadline ? new Date(match.reconfirm_deadline).toISOString() : null;
    const next = deadline ? new Date(deadline).toISOString() : null;
    if (before === next) return { status: 200, pushes: [] };
    await client.query("UPDATE matches SET reconfirm_deadline = $2 WHERE id = $1", [matchId, next]);
    const { rows: waiting } = await client.query(
      "SELECT player_id FROM registrations WHERE match_id = $1 AND reconfirm_state = 'pending' AND status IN ('attending', 'payment_pending', 'standby')",
      [matchId]
    );
    const pushItem = await recordNotification(client, {
      orgId, playerIds: waiting.map((r) => r.player_id), kind: "reconfirm_deadline", matchId, senderId: req.user.id,
      title: "עדכון: מועד אישור ההגעה",
      body: `${match.title} · ${heDate(match.match_date)} ${heTime(match.starts_at)}: ${next ? `אשרו הגעה עד ${heDeadline(next)}` : "אין יותר מועד אחרון לאישור — אבל עדיין חשוב לאשר"}.`
    });
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
       VALUES ($1, $2, 'admin_reconfirm_deadline', 'match', $3, $4, $5)`,
      [orgId, req.user.id, matchId, JSON.stringify({ deadline: before }), JSON.stringify({ deadline: next, notified: waiting.length })]
    );
    return { status: 200, pushes: [pushItem] };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error });
  pushRecorded(outcome.pushes);
  res.json(await getMatchBundle(matchId, true, orgId));
}));

// Release players who haven't reconfirmed after a postponement — chosen
// ones, or all of them at once. Always an explicit admin action (never on a
// timer). Like any cancellation it frees seats and team places; payments
// stay as they were and land in the cancellation review for the admin.
app.post("/api/admin/matches/:matchId/reconfirm/release", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const { registrationIds, all } = req.body;
  const orgId = req.user.org_id;
  if (!all && !(Array.isArray(registrationIds) && registrationIds.length)) return res.status(400).json({ error: "לא נבחרו שחקנים" });
  const outcome = await withClient(async (client) => {
    const match = await lockMatch(client, matchId);
    if (!match || match.org_id !== orgId) return { status: 404 };
    const { rows: regs } = await client.query(
      `SELECT r.*, p.full_name FROM registrations r JOIN players p ON p.id = r.player_id
       WHERE r.match_id = $1 AND r.reconfirm_state = 'pending' AND r.status IN ('attending', 'payment_pending', 'standby')
         AND ($2::boolean OR r.id = ANY($3::uuid[]))`,
      [matchId, Boolean(all), all ? [] : registrationIds]
    );
    const pushes = [];
    for (const registration of regs) {
      pushes.push(...await leaveRound(client, match, registration, {
        reason: "לא אישר הגעה למועד החדש", actorId: req.user.id, reconfirmState: "declined", notifyStaff: false
      }));
    }
    if (regs.length) {
      pushes.push(await recordNotification(client, {
        orgId, playerIds: regs.map((r) => r.player_id), kind: "reconfirm_declined", matchId, senderId: req.user.id,
        title: `${match.title} — שוחררת מהמחזור`,
        body: "לא אישרת הגעה למועד החדש, ולכן המקום שלך שוחרר. אם שילמת, המנהל יטפל בזיכוי. רוצה בכל זאת לבוא? אפשר להירשם שוב אם ההרשמה פתוחה."
      }));
      await client.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
         VALUES ($1, $2, 'admin_release_unconfirmed', 'match', $3, $4)`,
        [orgId, req.user.id, matchId, JSON.stringify({ released: regs.map((r) => r.id), all: Boolean(all) })]
      );
    }
    return { status: 200, released: regs.length, pushes };
  });
  if (outcome.status === 404) return res.status(404).json({ error: "מחזור לא נמצא" });
  pushRecorded(outcome.pushes);
  res.json({ released: outcome.released, ...(await getMatchBundle(matchId, true, orgId)) });
}));

// Fill a short team from standby (after a late cancellation), without
// touching any other team. Under the round lock: refused if the team is
// already full, or the player is no longer waiting / already on a team.
// The player gets the seat by the usual payment rule (ready → attending,
// otherwise payment_pending) and an inbox notice naming their team.
// Archived or blocked players keep what they already hold but never get a new
// seat or team place (decision of 2026-12-08) — the same answer on every path.
const NOT_ACTIVE_ERROR = "השחקן לא פעיל במועדון (בארכיון או חסום) — אי אפשר לשבץ אותו";

app.post("/api/admin/teams/:teamId/fill", asyncRoute(async (req, res) => {
  const { teamId } = req.params;
  const { registrationId } = req.body;
  const orgId = req.user.org_id;
  if (!registrationId) return res.status(400).json({ error: "לא נבחר שחקן" });
  const outcome = await withClient(async (client) => {
    const { rows: teamRows } = await client.query(
      `SELECT t.id, t.color_name, pi.label AS pitch_label, pi.match_id FROM teams t JOIN pitches pi ON pi.id = t.pitch_id
       WHERE t.id = $1 AND t.org_id = $2`,
      [teamId, orgId]
    );
    const team = teamRows[0];
    if (!team) return { status: 404, error: "קבוצה לא נמצאה" };
    const match = await lockMatch(client, team.match_id);
    const { rows: countRows } = await client.query("SELECT COUNT(*)::int AS n FROM team_players WHERE team_id = $1", [teamId]);
    if (countRows[0].n >= Number(match.players_per_team)) return { status: 409, error: "הקבוצה כבר מלאה — המסך התעדכן", code: "team_full" };
    const { rows: regRows } = await client.query(
      `SELECT r.*, p.full_name, p.is_monthly_member, p.status AS player_status FROM registrations r JOIN players p ON p.id = r.player_id
       WHERE r.id = $1 AND r.match_id = $2`,
      [registrationId, match.id]
    );
    const registration = regRows[0];
    if (!registration || registration.status !== "standby") return { status: 409, error: "השחקן כבר לא ברשימת ההמתנה — המסך התעדכן", code: "not_standby" };
    if (registration.player_status !== "active") return { status: 409, error: NOT_ACTIVE_ERROR, code: "player_not_active" };
    const { rows: onTeam } = await client.query(
      `SELECT 1 FROM team_players tp JOIN teams t ON t.id = tp.team_id JOIN pitches pi ON pi.id = t.pitch_id
       WHERE pi.match_id = $1 AND tp.player_id = $2`,
      [match.id, registration.player_id]
    );
    if (onTeam[0]) return { status: 409, error: "השחקן כבר משובץ בקבוצה", code: "already_on_team" };
    const ready = Boolean(registration.is_monthly_member || registration.payment_confirmed);
    await client.query(
      `UPDATE registrations SET status = $2::registration_status, payment_confirmed = $3, held_on_standby = false
       WHERE id = $1`,
      [registration.id, ready ? "attending" : "payment_pending", ready]
    );
    await client.query("INSERT INTO team_players (org_id, team_id, player_id) VALUES ($1, $2, $3)", [orgId, teamId, registration.player_id]);
    const pushItem = await recordNotification(client, {
      orgId, playerIds: [registration.player_id], kind: "lineup_change", matchId: match.id, senderId: req.user.id,
      title: "נכנסת להרכב!",
      body: `${match.title} · ${heDate(match.match_date)} ${heTime(match.starts_at)}: אתה משחק ב${team.color_name} (${team.pitch_label}).${ready ? "" : ` כדי לשמור את המקום צריך לשלם ${match.one_time_price} ₪ — היכנסו לאפליקציה לתשלום.`}`
    });
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, 'admin_fill_from_standby', 'team', $3, $4)`,
      [orgId, req.user.id, teamId, JSON.stringify({ matchId: match.id, registrationId, playerId: registration.player_id })]
    );
    return { status: 200, matchId: match.id, name: registration.full_name, team: team.color_name, pushes: [pushItem] };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
  pushRecorded(outcome.pushes);
  res.json(await getMatchBundle(outcome.matchId, true, orgId));
}));

// An admin picking anyone off the full roster and dropping them straight
// onto this fixture — bypassing members_can_register / one_timers_can_register
// entirely (those gate the player-facing self-serve endpoint, not this one)
// and reactivating a previously cancelled registration if one exists.
app.post("/api/admin/matches/:matchId/registrations", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const { playerId, status } = req.body;
  const orgId = req.user.org_id;
  if (!playerId) return res.status(400).json({ error: "לא נבחר שחקן" });
  const nextStatus = status === "standby" ? "standby" : "attending";
  const { rows: matchRows } = await query("SELECT id FROM matches WHERE id = $1 AND org_id = $2", [matchId, orgId]);
  if (!matchRows[0]) return res.status(404).json({ error: "מחזור לא נמצא" });
  const { rows: playerRows } = await query(
    "SELECT id, is_monthly_member, credits FROM players WHERE id = $1 AND org_id = $2 AND status = 'active'",
    [playerId, orgId]
  );
  if (!playerRows[0]) return res.status(404).json({ error: "שחקן לא נמצא" });
  // A one-timer placed straight into "attending" with a credit available
  // spends it here instead of needing a manual payment confirmation. The
  // player row is locked and the credit is taken by a conditional UPDATE, so
  // a double tap or two admins adding the same player spend at most one.
  const pushes = await withClient(async (client) => {
    await lockMatch(client, matchId);
    await client.query("SELECT id FROM players WHERE id = $1 FOR UPDATE", [playerId]);
    const { rows: existingRows } = await client.query(
      "SELECT status, payment_confirmed, paid_with_credit FROM registrations WHERE org_id = $1 AND match_id = $2 AND player_id = $3",
      [orgId, matchId, playerId]
    );
    const existing = existingRows[0];
    const alreadyPaid = Boolean(existing?.payment_confirmed) && ["attending", "payment_pending", "standby"].includes(existing?.status);
    const useCredit = nextStatus === "attending" && !playerRows[0].is_monthly_member && !alreadyPaid
      && await spendCredit(client, playerId);
    const paymentConfirmed = Boolean(playerRows[0].is_monthly_member) || alreadyPaid || useCredit;
    const paidWithCredit = useCredit || (alreadyPaid && Boolean(existing?.paid_with_credit));
    await client.query(
      `INSERT INTO registrations (org_id, match_id, player_id, status, payment_confirmed, paid_with_credit)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (org_id, match_id, player_id)
       DO UPDATE SET status = EXCLUDED.status, payment_confirmed = EXCLUDED.payment_confirmed, paid_with_credit = EXCLUDED.paid_with_credit,
         requested_at = now(), cancellation_reason = NULL, cancellation_review = NULL, held_on_standby = false, reconfirm_state = NULL`,
      [orgId, matchId, playerId, nextStatus, paymentConfirmed, paidWithCredit]
    );
    if (useCredit) {
      await client.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
         VALUES ($1, $2, 'credit_used', 'player', $3, $4)`,
        [orgId, req.user.id, playerId, JSON.stringify({ matchId })]
      );
    }
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, 'admin_add_registration', 'registration', $3, $4)`,
      [orgId, req.user.id, playerId, JSON.stringify({ matchId, playerId, status: nextStatus })]
    );
    return rebalanceRegistrationQueue(matchId, { db: client });
  });
  pushRecorded(pushes);
  res.status(201).json(await getMatchBundle(matchId, true, orgId));
}));

// Team builder's "add to bench": same one-step "admin's explicit
// confirmation they're playing" the team-assign endpoint below uses, just
// without landing on a team. Deliberately skips rebalanceRegistrationQueue —
// unlike the plain /registrations endpoint above, this must never quietly
// bump the player back to standby just because the fairness queue considers
// capacity already full (which, by the time an admin is in the team
// builder, it almost always is).
app.post("/api/admin/matches/:matchId/bench", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const { playerId } = req.body;
  const orgId = req.user.org_id;
  if (!playerId) return res.status(400).json({ error: "לא נבחר שחקן" });
  const { rows: matchRows } = await query("SELECT id FROM matches WHERE id = $1 AND org_id = $2", [matchId, orgId]);
  if (!matchRows[0]) return res.status(404).json({ error: "מחזור לא נמצא" });
  const { rows: playerRows } = await query("SELECT id FROM players WHERE id = $1 AND org_id = $2 AND status = 'active'", [playerId, orgId]);
  if (!playerRows[0]) return res.status(404).json({ error: "שחקן לא נמצא" });
  await withClient(async (client) => {
    await lockMatch(client, matchId); // seat/team decisions run one at a time per round
    await client.query(
      `INSERT INTO registrations (org_id, match_id, player_id, status, payment_confirmed)
       VALUES ($1, $2, $3, 'attending', false)
       ON CONFLICT (org_id, match_id, player_id)
       DO UPDATE SET status = 'attending', held_on_standby = false`,
      [orgId, matchId, playerId]
    );
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, 'admin_add_registration', 'registration', $3, $4)`,
      [orgId, req.user.id, playerId, JSON.stringify({ matchId, playerId, status: "attending", bench: true })]
    );
  });
  res.status(201).json(await getMatchBundle(matchId, true, orgId));
}));

app.patch("/api/admin/registrations/:registrationId", asyncRoute(async (req, res) => {
  const { registrationId } = req.params;
  const { status, payment_confirmed, cancellation_reason, cancellation_review, credited, reconfirm_state } = req.body;
  const orgId = req.user.org_id;
  // Money is full-admin only (D1): approving or reversing a payment, and
  // deciding a cancellation's credit.
  if ((payment_confirmed !== undefined || cancellation_review !== undefined || credited !== undefined) && !requireFinancialAdmin(req, res)) return;
  // One transaction under the round lock: no rebalance or other seat
  // decision on this round can interleave with this change.
  let done;
  try {
  done = await withClient(async (client) => {
    { const { rows: lockRows } = await client.query("SELECT match_id FROM registrations WHERE id = $1 AND org_id = $2", [registrationId, orgId]); if (lockRows[0]) await lockMatch(client, lockRows[0].match_id); }
    const pushes = [];
    const { rows: before } = await client.query(
      `SELECT r.*, p.is_monthly_member, p.status AS player_status, m.one_time_price FROM registrations r
       JOIN players p ON p.id = r.player_id JOIN matches m ON m.id = r.match_id
       WHERE r.id = $1 AND r.org_id = $2`,
      [registrationId, orgId]
    );
    if (!before[0]) { res.status(404).json({ error: "הרשמה לא נמצאה" }); return null; }
    // An archived/blocked player keeps their place but isn't put back into the
    // round (seat or waiting list) by a status change.
    if (["attending", "payment_pending", "standby"].includes(status) && !["attending", "payment_pending", "standby"].includes(before[0].status) && before[0].player_status !== "active") {
      res.status(409).json({ error: NOT_ACTIVE_ERROR, code: "player_not_active" }); return null;
    }
    if (reconfirm_state !== undefined && !["confirmed", null].includes(reconfirm_state)) {
      { res.status(400).json({ error: "מצב אישור לא תקין" }); return null; }
    }
    // Payment: approving twice changes nothing (and logs nothing); reversing
    // must be asked for explicitly and is refused for monthly members, whose
    // rounds are covered by the subscription, not by a payment.
    let paymentChange = payment_confirmed === undefined || payment_confirmed === null ? null : Boolean(payment_confirmed);
    if (paymentChange === Boolean(before[0].payment_confirmed)) paymentChange = null;
    if (paymentChange === false) {
      if (before[0].is_monthly_member) { res.status(400).json({ error: "שחקן מנוי — אין תשלום על המחזור לבטל" }); return null; }
      if (req.body.reverse !== true) {
        res.status(428).json({ error: "ביטול תשלום נעשה באפליקציה החדשה — היא מסבירה מה יקרה למקום ולזיכוי ומבקשת אישור", code: "confirm_reversal", nextUrl: NEXT_APP_URL }); return null;
      }
    }
    const { rows } = await client.query(
      `UPDATE registrations SET
        status = COALESCE($2::registration_status, status),
        payment_confirmed = COALESCE($3, payment_confirmed),
        cancellation_reason = COALESCE($4, cancellation_reason),
        cancellation_review = COALESCE($5, cancellation_review),
        -- Any explicit status change by an admin replaces an earlier hold.
        held_on_standby = CASE WHEN $2::registration_status IS NULL THEN held_on_standby ELSE $2::registration_status = 'standby' AND held_on_standby END,
        -- An admin confirming for a player ("אישר בטלפון") after a postponement.
        reconfirm_state = CASE WHEN $7::boolean THEN $8::text ELSE reconfirm_state END
       WHERE id = $1 AND org_id = $6
       RETURNING *`,
      [registrationId, status, paymentChange, cancellation_reason, cancellation_review, orgId,
       reconfirm_state !== undefined, reconfirm_state ?? null]
    );
    if (paymentChange === true) {
      // An actual payment for this round (025): never confused with the subscription.
      await client.query("UPDATE registrations SET paid_cash = true WHERE id = $1", [registrationId]);
      await client.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
         VALUES ($1, $2, 'payment_confirmed', 'registration', $3, $4)`,
        [orgId, req.user.id, registrationId, JSON.stringify({ playerId: rows[0].player_id, matchId: rows[0].match_id, amount: before[0].one_time_price })]
      );
    }
    if (paymentChange === false) {
      // Reversing a seat that was paid with a credit gives the credit back —
      // the payment it stood for no longer exists. Cash is never refunded here.
      const creditBack = Boolean(before[0].paid_with_credit);
      await client.query("UPDATE registrations SET paid_cash = false WHERE id = $1", [registrationId]);
      if (creditBack) {
        await client.query("UPDATE players SET credits = credits + 1 WHERE id = $1", [rows[0].player_id]);
        await client.query("UPDATE registrations SET paid_with_credit = false WHERE id = $1", [registrationId]);
      }
      await client.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
         VALUES ($1, $2, 'payment_reversed', 'registration', $3, $4)`,
        [orgId, req.user.id, registrationId, JSON.stringify({
          playerId: rows[0].player_id, matchId: rows[0].match_id, amount: creditBack ? 0 : before[0].one_time_price, creditRestored: creditBack
        })]
      );
      if (creditBack) {
        await client.query(
          `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
           VALUES ($1, $2, 'credit_restored', 'player', $3, $4)`,
          [orgId, req.user.id, rows[0].player_id, JSON.stringify({ registrationId, matchId: rows[0].match_id, reason: "payment_reversed" })]
        );
      }
    }
    // Granted only the first time this cancellation is reviewed (before[0]
    // had no review yet) — reusing the button after the fact, or any retry,
    // must never grant a second credit for the same cancellation.
    if (credited === true && before[0].cancellation_review === null) {
      await client.query("UPDATE players SET credits = credits + 1 WHERE id = $1", [rows[0].player_id]);
      await client.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
         VALUES ($1, $2, 'credit_granted', 'player', $3, $4)`,
        [orgId, req.user.id, rows[0].player_id, JSON.stringify({ registrationId, matchId: rows[0].match_id })]
      );
    }
    // If this update took the player out of the match, free their team slot too.
    const droppedOut = ["cancelled", "not_attending"].includes(rows[0].status)
      && !["cancelled", "not_attending"].includes(before[0].status);
    if (droppedOut) {
      const vacated = await releaseFromTeams(rows[0].match_id, rows[0].player_id, client);
      if (vacated.length) {
        await client.query(
          `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
           VALUES ($1, $2, 'player_left_team', 'team', $3, $4)`,
          [orgId, req.user.id, vacated[0].team_id, JSON.stringify({ matchId: rows[0].match_id, playerId: rows[0].player_id, vacated })]
        );
      }
    }
    pushes.push(...await rebalanceRegistrationQueue(rows[0].match_id, { db: client }));
    // An admin asking to seat a waiting player when every seat is taken: the
    // queue (capacity rule unchanged) keeps them waiting — say so instead of
    // answering "done" while nothing changed. Nothing is saved.
    const SEATS = ["attending", "payment_pending"];
    if (SEATS.includes(status) && !SEATS.includes(before[0].status)) {
      const { rows: after } = await client.query("SELECT status FROM registrations WHERE id = $1", [registrationId]);
      if (!SEATS.includes(after[0].status)) throw Object.assign(new Error("no free seat"), { noFreeSeat: true });
    }
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
       VALUES ($1, $5, 'admin_update_registration', 'registration', $2, $3, $4)`,
      [orgId, registrationId, JSON.stringify(before[0]), JSON.stringify(rows[0]), req.user.id]
    );
    return { matchId: rows[0].match_id, pushes };
  });
  } catch (error) {
    if (!error.noFreeSeat) throw error;
    return res.status(409).json({ error: "אין מקום פנוי — כל המקומות במגרשים תפוסים, אז השחקן נשאר בהמתנה. כדי להכניס אותו: ״מחליף מישהו״, השלמה לקבוצה חסרה, או מגרש נוסף.", code: "no_free_seat" });
  }
  if (!done) return;
  pushRecorded(done.pushes);
  res.json(await getMatchBundle(done.matchId, true, orgId));
}));

// Bench a registration — confirmed or already out (cancelled/not_attending)
// — without fully removing it. The registration is marked held_on_standby:
// the automatic queue (rebalanceRegistrationQueue) never seats a held
// registration by itself, so the admin's decision sticks even for monthly
// members and players who already paid (they used to be pulled straight
// back as "ready" players). requested_at moves to "now" so they also sit at
// the back of the line. Payment is kept as it was: being benched is not a
// refund, and the admin still needs to see who paid.
app.post("/api/admin/registrations/:registrationId/standby", asyncRoute(async (req, res) => {
  const { registrationId } = req.params;
  const orgId = req.user.org_id;
  // One transaction under the round lock: no rebalance or other seat
  // decision on this round can interleave with this change.
  const done = await withClient(async (client) => {
    { const { rows: lockRows } = await client.query("SELECT match_id FROM registrations WHERE id = $1 AND org_id = $2", [registrationId, orgId]); if (lockRows[0]) await lockMatch(client, lockRows[0].match_id); }
    const pushes = [];
    const { rows } = await client.query(
      `SELECT r.*, p.is_monthly_member FROM registrations r
       JOIN players p ON p.id = r.player_id
       WHERE r.id = $1 AND r.org_id = $2`,
      [registrationId, orgId]
    );
    const registration = rows[0];
    if (!registration) { res.status(404).json({ error: "הרשמה לא נמצאה" }); return null; }
    if (registration.status === "standby") { res.status(400).json({ error: "השחקן כבר ברשימת ההמתנה" }); return null; }

    const wasOnFixture = ["attending", "payment_pending"].includes(registration.status);
    const { rows: updated } = await client.query(
      `UPDATE registrations SET
        status = 'standby',
        held_on_standby = true,
        requested_at = now(),
        cancellation_reason = NULL,
        cancellation_review = NULL
       WHERE id = $1
       RETURNING *`,
      [registrationId]
    );
    if (wasOnFixture) await releaseFromTeams(registration.match_id, registration.player_id, client);
    // The freed seat goes to the next in line by the normal rules.
    pushes.push(...await rebalanceRegistrationQueue(registration.match_id, { db: client }));

    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
       VALUES ($1, $2, 'admin_move_to_standby', 'registration', $3, $4, $5)`,
      [orgId, req.user.id, registrationId, JSON.stringify(registration), JSON.stringify(updated[0])]
    );
    return { matchId: registration.match_id, pushes };
  });
  if (!done) return;
  pushRecorded(done.pushes);
  res.json(await getMatchBundle(done.matchId, true, orgId));
}));

// Game-day replacement: someone from standby takes an approved player's
// exact spot (same queue position), and the admin explicitly decides what
// happens to the outgoing approved player — dropped to standby, or removed
// from the match outright (lands under "יצאו מהרשימה").
//
// Deliberately does NOT call rebalanceRegistrationQueue. That function is
// designed to never auto-promote anyone once teams are already built (a
// cancellation there just leaves an understaffed team for the admin to
// backfill on purpose — see its own comments) — exactly the opposite of
// what this explicit two-tap admin action is for. It also always re-derives
// status from requested_at order alone, so a later call (triggered by any
// *other* unrelated change on this match) would ignore whatever status we
// set here. Both statuses are written directly instead, and requested_at is
// swapped between the two rows so the trade is baked into the ordering data
// itself — any future rebalance for something else independently reaches
// the same conclusion instead of undoing this one.
app.post("/api/admin/matches/:matchId/registrations/replace-with-standby", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const { approvedRegistrationId, standbyRegistrationId, outgoingOutcome } = req.body;
  const orgId = req.user.org_id;
  // One transaction under the round lock: no rebalance or other seat
  // decision on this round can interleave with this change.
  const done = await withClient(async (client) => {
    await lockMatch(client, matchId);
    const pushes = [];
    if (!approvedRegistrationId || !standbyRegistrationId || approvedRegistrationId === standbyRegistrationId) {
      { res.status(400).json({ error: "יש לבחור שתי הרשמות שונות" }); return null; }
    }
    if (!["standby", "removed"].includes(outgoingOutcome)) {
      { res.status(400).json({ error: "יש לבחור מה קורה עם השחקן שיוצא" }); return null; }
    }
    const { rows } = await client.query(
      `SELECT r.id, r.status, r.requested_at, r.player_id, r.payment_confirmed, p.is_monthly_member, p.status AS player_status
       FROM registrations r JOIN players p ON p.id = r.player_id
       WHERE r.id = ANY($1::uuid[]) AND r.match_id = $2 AND r.org_id = $3`,
      [[approvedRegistrationId, standbyRegistrationId], matchId, orgId]
    );
    const approved = rows.find((row) => row.id === approvedRegistrationId);
    const standby = rows.find((row) => row.id === standbyRegistrationId);
    if (!approved || !standby) { res.status(404).json({ error: "הרשמה לא נמצאה" }); return null; }
    if (!["attending", "payment_pending"].includes(approved.status)) {
      { res.status(400).json({ error: "השחקן הראשון אינו מאושר כרגע" }); return null; }
    }
    if (standby.status !== "standby") {
      { res.status(400).json({ error: "השחקן השני אינו ברשימת ההמתנה" }); return null; }
    }
    if (standby.player_status !== "active") { res.status(409).json({ error: NOT_ACTIVE_ERROR, code: "player_not_active" }); return null; }

    // The incoming player takes the exact spot (approved's requested_at), but
    // whether it's actually PAID FOR is recomputed for them — same rule the
    // normal queue uses for anyone newly moving into a confirmed seat: a
    // monthly member goes straight to attending, a one-timer goes to
    // payment_pending rather than silently inheriting "confirmed, unpaid".
    // (A standby player who already paid — e.g. with a credit — keeps that.)
    const incomingReady = Boolean(standby.is_monthly_member || standby.payment_confirmed);
    const incomingStatus = incomingReady ? "attending" : "payment_pending";
    await client.query(
      `UPDATE registrations SET status = $2::registration_status, payment_confirmed = $3, requested_at = $4, held_on_standby = false
       WHERE id = $1`,
      [standby.id, incomingStatus, incomingReady, approved.requested_at]
    );

    if (outgoingOutcome === "removed") {
      await client.query(
        `UPDATE registrations SET status = 'cancelled', cancellation_reason = $2, cancellation_review = NULL WHERE id = $1`,
        [approved.id, "הוחלף בשחקן מרשימת ההמתנה"]
      );
    } else {
      // Dropping to standby, not cancelling — held there (held_on_standby),
      // so no later, unrelated rebalance pulls them back into a seat as a
      // "ready" player. Payment is kept: benching is not a refund.
      await client.query(
        `UPDATE registrations SET status = 'standby', held_on_standby = true, requested_at = $2 WHERE id = $1`,
        [approved.id, standby.requested_at]
      );
    }
    // Whoever ends up not holding a confirmed slot loses any team seat too —
    // and the incoming player steps straight into it, so the team isn't left
    // one short waiting for a second drag-and-drop.
    const vacated = await releaseFromTeams(matchId, approved.player_id, client);
    if (vacated[0]) {
      await client.query(
        "INSERT INTO team_players (org_id, team_id, player_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        [orgId, vacated[0].team_id, standby.player_id]
      );
    }

    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
       VALUES ($1, $2, 'admin_replace_registration', 'registration', $3, $4, $5)`,
      [
        orgId, req.user.id, approved.id,
        JSON.stringify({ approvedRegistrationId, standbyRegistrationId, outgoingOutcome }),
        JSON.stringify({ promotedRegistrationId: standby.id, incomingStatus, outgoingOutcome })
      ]
    );
    return { matchId: matchId, pushes };
  });
  if (!done) return;
  pushRecorded(done.pushes);
  res.json(await getMatchBundle(done.matchId, true, orgId));
}));

// Manual override of queue placement: dragging a registration to a new spot
// just rewrites requested_at for the whole active queue to match the new
// order, so every existing consumer of requested_at (rebalance, the roster,
// this same list) picks it up automatically — no separate "priority" column
// or duplicated sort logic to keep in sync.
app.patch("/api/admin/matches/:matchId/registrations/reorder", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const { registrationId, toIndex } = req.body;
  const orgId = req.user.org_id;
  // One transaction under the round lock: no rebalance or other seat
  // decision on this round can interleave with this change.
  const done = await withClient(async (client) => {
    await lockMatch(client, matchId);
    const pushes = [];
    if (!(await assertOrgOwns("matches", matchId, orgId))) { res.status(404).json({ error: "מחזור לא נמצא" }); return null; }
    const { rows: registrations } = await client.query(
      `SELECT id FROM registrations
       WHERE match_id = $1 AND org_id = $2 AND status NOT IN ('cancelled', 'not_attending')
       ORDER BY requested_at ASC, id ASC`,
      [matchId, orgId]
    );
    const ids = registrations.map((registration) => registration.id);
    const fromIndex = ids.indexOf(registrationId);
    if (fromIndex === -1) { res.status(404).json({ error: "הרשמה לא נמצאה" }); return null; }
    ids.splice(fromIndex, 1);
    ids.splice(Math.max(0, Math.min(ids.length, Number(toIndex))), 0, registrationId);

    const base = Date.now() - ids.length * 1000;
    await (async () => {
      for (let index = 0; index < ids.length; index += 1) {
        await client.query("UPDATE registrations SET requested_at = $2 WHERE id = $1", [ids[index], new Date(base + index * 1000)]);
      }
      // Moving someone by hand is a new explicit decision: it replaces an
      // earlier "keep on standby".
      await client.query("UPDATE registrations SET held_on_standby = false WHERE id = $1", [registrationId]);
    })();
    pushes.push(...await rebalanceRegistrationQueue(matchId, { db: client }));
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id)
       VALUES ($1, $2, 'admin_reorder_registration', 'registration', $3)`,
      [orgId, req.user.id, registrationId]
    );
    return { matchId: matchId, pushes };
  });
  if (!done) return;
  pushRecorded(done.pushes);
  res.json(await getMatchBundle(done.matchId, true, orgId));
}));

// Deleting a round (full admin only). Nothing financial is lost:
//  - every credit spent on the round comes back to its player, exactly once
//    (unless it was already given back through a cancellation review);
//  - cash payments are never refunded automatically — each becomes an open
//    item ("financial_items") for the admin to resolve;
//  - registered players are told, including about a returned credit;
//  - all of it, and the deletion itself, happen in one transaction.
// A round with recorded results can't be deleted this way.
async function deletionSummary(db, match) {
  const { rows: regs } = await db.query(
    `SELECT r.id, r.player_id, r.status, r.payment_confirmed, r.paid_with_credit, r.paid_cash, r.cancellation_review,
            p.full_name, p.is_monthly_member,
            EXISTS (SELECT 1 FROM audit_log a WHERE a.action = 'credit_granted' AND a.after_value->>'registrationId' = r.id::text) AS credited_back
     FROM registrations r JOIN players p ON p.id = r.player_id
     WHERE r.match_id = $1 ORDER BY p.full_name`,
    [match.id]
  );
  const { rows: counts } = await db.query(
    `SELECT
       (SELECT COUNT(*)::int FROM pitches WHERE match_id = $1) AS pitches,
       (SELECT COUNT(*)::int FROM teams t JOIN pitches p ON p.id = t.pitch_id WHERE p.match_id = $1) AS teams,
       (SELECT COUNT(*)::int FROM game_results g JOIN pitches p ON p.id = g.pitch_id WHERE p.match_id = $1) AS games,
       (SELECT COUNT(*)::int FROM match_standouts WHERE match_id = $1) AS standouts`,
    [match.id]
  );
  const active = regs.filter((r) => ["attending", "payment_pending", "standby"].includes(r.status));
  const paidByCredit = regs.filter((r) => r.payment_confirmed && r.paid_with_credit && !r.is_monthly_member && !r.credited_back);
  // Only money an admin actually confirmed (025) — subscription coverage is
  // never a payment, so it never becomes a refund to resolve.
  const paidCash = regs.filter((r) => r.payment_confirmed && r.paid_cash && !r.paid_with_credit && !r.credited_back);
  const pick = (r) => ({ registrationId: r.id, playerId: r.player_id, name: r.full_name, status: r.status });
  return {
    match: { id: match.id, title: match.title, match_date: match.match_date, status: match.status, one_time_price: match.one_time_price },
    registrations: regs.length,
    affected: active.map(pick),
    credits_restored: paidByCredit.map(pick),
    cash_payments: paidCash.map((r) => ({ ...pick(r), amount: Number(match.one_time_price || 0) })),
    ...counts[0],
    blocked: match.status === "stats_published" || (match.status === "finished" && counts[0].games > 0)
      ? "במחזור יש תוצאות שנרשמו — אי אפשר למחוק אותו. אפשר להחזיר אותו לשלב קודם או להשאיר אותו בהיסטוריה."
      : null
  };
}

app.get("/api/admin/matches/:matchId/delete-preview", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const match = await getMatchById(req.params.matchId, req.user.org_id);
  if (!match) return res.status(404).json({ error: "מחזור לא נמצא" });
  res.json(await deletionSummary({ query }, match));
}));

app.delete("/api/admin/matches/:matchId", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const { matchId } = req.params;
  const orgId = req.user.org_id;
  const outcome = await withClient(async (client) => {
    const match = await lockMatch(client, matchId);
    if (!match || match.org_id !== orgId) return { status: 404, error: "מחזור לא נמצא" };
    const summary = await deletionSummary(client, match);
    if (summary.blocked) return { status: 409, error: summary.blocked, code: "has_results" };
    // Explicit confirmation of exactly what will happen.
    if (req.body?.confirm !== true) return { status: 428, error: "מחיקת מחזור נעשית באפליקציה החדשה — היא מראה קודם מה יקרה לתשלומים ולזיכויים, ומבקשת אישור", code: "confirm_delete", summary, nextUrl: NEXT_APP_URL };
    const when = `${match.title} · ${heDate(match.match_date)} ${heTime(match.starts_at)}`;
    const pushes = [];
    for (const r of summary.credits_restored) {
      await client.query("UPDATE players SET credits = credits + 1 WHERE id = $1", [r.playerId]);
      await client.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
         VALUES ($1, $2, 'credit_restored', 'player', $3, $4)`,
        [orgId, req.user.id, r.playerId, JSON.stringify({ registrationId: r.registrationId, matchId, reason: "round_deleted", matchTitle: match.title, matchDate: match.match_date })]
      );
    }
    for (const r of summary.cash_payments) {
      await client.query(
        `INSERT INTO financial_items (org_id, player_id, player_name, kind, amount, match_id, match_title, match_date, details)
         SELECT $1, $2, $3, 'deleted_round_payment', $4, $5, $6, $7, $8
         -- the same money already waits for the admin as "paid twice": one item, not two
         WHERE NOT EXISTS (SELECT 1 FROM financial_items f WHERE f.org_id = $1 AND f.match_id = $5 AND f.player_id = $2 AND f.kind = 'double_payment' AND f.resolved_at IS NULL)
         ON CONFLICT (org_id, kind, match_id, player_id) DO NOTHING`,
        [orgId, r.playerId, r.name, r.amount, matchId, match.title, match.match_date, JSON.stringify({ registrationId: r.registrationId, status: r.status })]
      );
    }
    const creditIds = new Set(summary.credits_restored.map((r) => r.playerId));
    const cashIds = new Set(summary.cash_payments.map((r) => r.playerId));
    const plain = summary.affected.filter((r) => !creditIds.has(r.playerId) && !cashIds.has(r.playerId)).map((r) => r.playerId);
    pushes.push(await recordNotification(client, {
      orgId, playerIds: plain, kind: "round_deleted", senderId: req.user.id, dedupeKey: `round_deleted:${matchId}`,
      title: "המחזור בוטל", body: `${when} בוטל ולא יתקיים.`
    }));
    for (const r of summary.credits_restored) {
      pushes.push(await recordNotification(client, {
        orgId, playerIds: [r.playerId], kind: "round_deleted", senderId: req.user.id, dedupeKey: `round_deleted:${matchId}:${r.playerId}`,
        title: "המחזור בוטל — הזיכוי חזר אליך", body: `${when} בוטל. הזיכוי ששילמת בו חזר לחשבון שלך ואפשר להשתמש בו במחזור הבא.`
      }));
    }
    for (const r of summary.cash_payments) {
      pushes.push(await recordNotification(client, {
        orgId, playerIds: [r.playerId], kind: "round_deleted", senderId: req.user.id, dedupeKey: `round_deleted:${matchId}:${r.playerId}`,
        title: "המחזור בוטל", body: `${when} בוטל. התשלום שלך (${r.amount} ₪) רשום אצל המנהל, שיחליט על החזר או זיכוי.`
      }));
    }
    await client.query("DELETE FROM matches WHERE id = $1 AND org_id = $2", [matchId, orgId]);
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
       VALUES ($1, $2, 'admin_delete_match', 'match', $3, $4, $5)`,
      [orgId, req.user.id, matchId, JSON.stringify({ match }), JSON.stringify({
        deleted: { registrations: summary.registrations, pitches: summary.pitches, teams: summary.teams, games: summary.games, standouts: summary.standouts },
        creditsRestored: summary.credits_restored, cashPaymentsPending: summary.cash_payments, notified: summary.affected.length
      })]
    );
    return { status: 200, summary, pushes };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code, summary: outcome.summary, nextUrl: outcome.nextUrl });
  pushRecorded(outcome.pushes);
  res.json({ ok: true, deleted: outcome.summary });
}));

// Open money items (cash paid for a deleted round): the admin decides —
// a credit for a future round, or handled outside the app (refunded / kept).
// Resolved exactly once.
app.post("/api/admin/financial-items/:id/resolve", asyncRoute(async (req, res) => {
  if (!requireFinancialAdmin(req, res)) return;
  const { credit, note } = req.body;
  const orgId = req.user.org_id;
  const outcome = await withClient(async (client) => {
    const { rows } = await client.query(
      `UPDATE financial_items SET resolved_at = now(), resolved_by = $3, resolution = $4
       WHERE id = $1 AND org_id = $2 AND resolved_at IS NULL RETURNING *`,
      [req.params.id, orgId, req.user.id, credit ? "זיכוי למחזור הבא" : String(note || "טופל מחוץ לאפליקציה")]
    );
    if (!rows[0]) return { status: 409, error: "הפריט כבר טופל", code: "already_resolved" };
    if (credit && rows[0].player_id) {
      await client.query("UPDATE players SET credits = credits + 1 WHERE id = $1", [rows[0].player_id]);
      await client.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
         VALUES ($1, $2, 'credit_granted', 'player', $3, $4)`,
        [orgId, req.user.id, rows[0].player_id, JSON.stringify({ financialItemId: rows[0].id, matchId: rows[0].match_id, reason: "deleted_round_payment" })]
      );
    }
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, 'financial_item_resolved', 'financial_item', $3, $4)`,
      [orgId, req.user.id, rows[0].id, JSON.stringify({ playerId: rows[0].player_id, amount: rows[0].amount, resolution: rows[0].resolution })]
    );
    return { status: 200 };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
  res.json({ ok: true });
}));

app.post("/api/admin/matches/:matchId/pitches", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const { label, isSenior } = req.body;
  const orgId = req.user.org_id;
  const { rows: matchRows } = await query("SELECT teams_per_pitch FROM matches WHERE id = $1 AND org_id = $2", [matchId, orgId]);
  if (!matchRows[0]) return res.status(404).json({ error: "מחזור לא נמצא" });
  const { rows: nextRows } = await query("SELECT COALESCE(MAX(pitch_number), 0) + 1 AS next_number FROM pitches WHERE match_id = $1", [matchId]);
  const nextNumber = Number(nextRows[0].next_number);
  const { rows } = await query(
    `INSERT INTO pitches (org_id, match_id, pitch_number, label, is_senior)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [orgId, matchId, nextNumber, label || `מגרש ${nextNumber}`, Boolean(isSenior)]
  );
  await createTeamsForPitch(rows[0].id, Number(matchRows[0].teams_per_pitch || 3), orgId);
  await query("UPDATE matches SET approved_pitch_count = (SELECT COUNT(*) FROM pitches WHERE match_id = $1) WHERE id = $1", [matchId]);
  res.status(201).json(await getMatchBundle(matchId, true, orgId));
}));

app.patch("/api/admin/pitches/:pitchId", asyncRoute(async (req, res) => {
  const { pitchId } = req.params;
  const { label, is_senior } = req.body;
  const orgId = req.user.org_id;
  const { rows } = await query(
    `UPDATE pitches SET
      label = COALESCE($2, label),
      is_senior = COALESCE($3, is_senior)
     WHERE id = $1 AND org_id = $4
     RETURNING match_id`,
    [pitchId, label, is_senior, orgId]
  );
  if (!rows[0]) return res.status(404).json({ error: "מגרש לא נמצא" });
  res.json(await getMatchBundle(rows[0].match_id, true, orgId));
}));

// Closing a pitch drops its teams (and, with them, any recorded games/goals)
// via ON DELETE CASCADE — team_players goes with it, so whoever was on this
// pitch simply stops being assigned anywhere and reappears in the unassigned
// pool on the client, with no separate "move to bench" step needed.
//
// Deliberately does NOT lower approved_pitch_count to match the new, smaller
// physical count: rebalanceRegistrationQueue re-opens pitches automatically
// whenever registrations justify more of them than approved_pitch_count
// currently allows, so lowering it here would just have the very next admin
// page load recreate the pitch that was just closed. Leaving the ceiling
// where it was means it only grows again once genuinely more players
// register than it already accounted for.
app.delete("/api/admin/pitches/:pitchId", asyncRoute(async (req, res) => {
  if (!requireFullAdminOnly(req, res, "סגירת מגרש (מוחקת קבוצות ותוצאות)")) return;
  const { pitchId } = req.params;
  const orgId = req.user.org_id;
  const { rows } = await query("DELETE FROM pitches WHERE id = $1 AND org_id = $2 RETURNING match_id", [pitchId, orgId]);
  if (!rows[0]) return res.status(404).json({ error: "מגרש לא נמצא" });
  const matchId = rows[0].match_id;
  res.json(await getMatchBundle(matchId, true, orgId));
}));

app.patch("/api/admin/teams/:teamId", asyncRoute(async (req, res) => {
  const { teamId } = req.params;
  const { color_name, color_hex, summary } = req.body;
  if (color_name || color_hex) {
    const allowed = FIXED_TEAM_COLORS.some(([name, hex]) => name === color_name && hex.toLowerCase() === String(color_hex).toLowerCase());
    if (!allowed) return res.status(400).json({ error: "צבע קבוצה חייב להיות מתוך הפלטה הקבועה" });
  }
  const orgId = req.user.org_id;
  const { rows } = await query(
    `UPDATE teams SET
      color_name = COALESCE($2, color_name),
      color_hex = COALESCE($3, color_hex),
      summary = COALESCE($4, summary)
     WHERE id = $1 AND org_id = $5
     RETURNING pitch_id`,
    [teamId, color_name, color_hex, summary, orgId]
  );
  if (!rows[0]) return res.status(404).json({ error: "קבוצה לא נמצאה" });
  const match = await matchIdForPitch(rows[0].pitch_id);
  res.json(await getMatchBundle(match, true, orgId));
}));

app.post("/api/admin/teams/:teamId/players", asyncRoute(async (req, res) => {
  const { teamId } = req.params;
  const { playerId, action } = req.body;
  const orgId = req.user.org_id;
  if (!playerId) return res.status(400).json({ error: "לא נבחר שחקן" });
  const { rows } = await query(
    `SELECT pi.match_id FROM teams t JOIN pitches pi ON pi.id = t.pitch_id
     WHERE t.id = $1 AND t.org_id = $2`,
    [teamId, orgId]
  );
  if (!rows[0]) return res.status(404).json({ error: "קבוצה לא נמצאה" });
  const matchId = rows[0].match_id;
  if (action !== "remove") {
    const { rows: who } = await query("SELECT status FROM players WHERE id = $1 AND org_id = $2", [playerId, orgId]);
    if (!who[0]) return res.status(404).json({ error: "שחקן לא נמצא" });
    if (who[0].status !== "active") return res.status(409).json({ error: NOT_ACTIVE_ERROR, code: "player_not_active" });
  }
  await withClient(async (client) => {
    await lockMatch(client, matchId); // seat/team decisions run one at a time per round
    if (action !== "remove") {
      // Assigning a player straight onto a team is the admin's own explicit
      // confirmation that they're playing — register them as attending in
      // the same step instead of requiring a separate registration action
      // first. Skipped entirely when already attending, so an existing
      // payment_confirmed/requested_at is never reset by re-assigning someone
      // who was already eligible.
      // Already seated (paid or not) — their status and payment stay exactly
      // as they are. Otherwise they take a seat: "attending" when a member or
      // already paid, else "payment pending", so the payment owed stays visible.
      const { rows: eligibleRows } = await client.query(
        `SELECT 1 FROM registrations WHERE match_id = $1 AND player_id = $2 AND status IN ('attending', 'payment_pending')`,
        [matchId, playerId]
      );
      if (!eligibleRows[0]) {
        await client.query(
          `INSERT INTO registrations (org_id, match_id, player_id, status, payment_confirmed)
           SELECT $1, $2, $3, CASE WHEN p.is_monthly_member THEN 'attending' ELSE 'payment_pending' END::registration_status, p.is_monthly_member
           FROM players p WHERE p.id = $3
           ON CONFLICT (org_id, match_id, player_id)
           DO UPDATE SET status = CASE WHEN registrations.payment_confirmed OR EXCLUDED.payment_confirmed THEN 'attending' ELSE 'payment_pending' END::registration_status,
             held_on_standby = false`,
          [orgId, matchId, playerId]
        );
      }
    }
    await client.query(
      `DELETE FROM team_players
       WHERE player_id = $1 AND team_id IN (
        SELECT t.id FROM teams t JOIN pitches p ON p.id = t.pitch_id WHERE p.match_id = $2
       )`,
      [playerId, matchId]
    );
    if (action !== "remove") {
      await client.query("INSERT INTO team_players (org_id, team_id, player_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [orgId, teamId, playerId]);
    }
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $4, 'admin_assign_player', 'team', $2, $3)`,
      [orgId, teamId, JSON.stringify({ playerId, action: action || "add" }), req.user.id]
    );
  });
  res.json(await getMatchBundle(matchId, true, orgId));
}));

// Swap two players' placements in one shot — each takes the other's team
// (or pool slot), rather than the caller doing two separate assign calls
// that would briefly overfill the target team and could interleave badly.
app.post("/api/admin/matches/:matchId/swap-players", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const { playerAId, playerBId } = req.body;
  const orgId = req.user.org_id;
  if (!playerAId || !playerBId || playerAId === playerBId) {
    return res.status(400).json({ error: "יש לבחור שני שחקנים שונים" });
  }
  const { rows: matchRows } = await query("SELECT id FROM matches WHERE id = $1 AND org_id = $2", [matchId, orgId]);
  if (!matchRows[0]) return res.status(404).json({ error: "מחזור לא נמצא" });

  const { rows: currentRows } = await query(
    `SELECT tp.player_id, tp.team_id FROM team_players tp
     JOIN teams t ON t.id = tp.team_id
     JOIN pitches p ON p.id = t.pitch_id
     WHERE p.match_id = $1 AND tp.player_id = ANY($2::uuid[])`,
    [matchId, [playerAId, playerBId]]
  );
  const teamOf = Object.fromEntries(currentRows.map((row) => [row.player_id, row.team_id]));
  const aTeam = teamOf[playerAId] || null;
  const bTeam = teamOf[playerBId] || null;

  const { rows: regRows } = await query(
    `SELECT r.id, r.player_id, r.status, r.requested_at, r.payment_confirmed, p.is_monthly_member
     FROM registrations r JOIN players p ON p.id = r.player_id
     WHERE r.match_id = $1 AND r.player_id = ANY($2::uuid[])`,
    [matchId, [playerAId, playerBId]]
  );
  // Whoever ends up on a team they weren't on must be an active player.
  const { rows: statusRows } = await query("SELECT id, status FROM players WHERE id = ANY($1::uuid[]) AND org_id = $2", [[playerAId, playerBId], orgId]);
  const inactive = (id) => statusRows.find((row) => row.id === id)?.status !== "active";
  if ((bTeam && aTeam !== bTeam && inactive(playerAId)) || (aTeam && aTeam !== bTeam && inactive(playerBId))) {
    return res.status(409).json({ error: NOT_ACTIVE_ERROR, code: "player_not_active" });
  }
  const regOf = Object.fromEntries(regRows.map((row) => [row.player_id, row]));
  const holdsSeat = (playerId) => ["attending", "payment_pending"].includes(regOf[playerId]?.status);
  // A seat-less player (standby, out, or never registered) traded for someone
  // on a team is a substitution, not a reshuffle: the newcomer takes the
  // outgoing player's seat and queue spot, the outgoing player drops to
  // standby in the newcomer's old spot — so nobody ends up "confirmed" but
  // stranded off every team. Two seat holders just trade places as before.
  const outgoingId = aTeam && !bTeam && !holdsSeat(playerBId) ? playerAId
    : bTeam && !aTeam && !holdsSeat(playerAId) ? playerBId
    : null;
  const incomingId = outgoingId && (outgoingId === playerAId ? playerBId : playerAId);

  const { rows: incomingPlayer } = incomingId
    ? await query("SELECT is_monthly_member FROM players WHERE id = $1", [incomingId])
    : { rows: [] };

  await withClient(async (client) => {
    await lockMatch(client, matchId); // seat/team decisions run one at a time per round
    if (outgoingId) {
      const out = regOf[outgoingId];
      const inc = regOf[incomingId];
      const incomingReady = Boolean(incomingPlayer[0]?.is_monthly_member || inc?.payment_confirmed);
      await client.query(
        `INSERT INTO registrations (org_id, match_id, player_id, status, payment_confirmed, requested_at)
         VALUES ($1, $2, $3, $4::registration_status, $5, $6)
         ON CONFLICT (org_id, match_id, player_id) DO UPDATE SET
           status = EXCLUDED.status, payment_confirmed = EXCLUDED.payment_confirmed,
           requested_at = EXCLUDED.requested_at, cancellation_reason = NULL, cancellation_review = NULL`,
        [orgId, matchId, incomingId, incomingReady ? "attending" : "payment_pending", incomingReady, out?.requested_at || new Date()]
      );
      if (out) {
        await client.query(
          "UPDATE registrations SET status = 'standby', requested_at = $2 WHERE id = $1",
          [out.id, inc && inc.status === "standby" ? inc.requested_at : new Date()]
        );
      }
    } else {
      // Same as the single-player assign endpoint: swapping either player onto
      // a team is the admin's explicit confirmation they're playing, so
      // register whichever one isn't already attending in the same step.
      for (const playerId of [playerAId, playerBId]) {
        if (holdsSeat(playerId)) continue;
        await client.query(
          `INSERT INTO registrations (org_id, match_id, player_id, status, payment_confirmed)
           VALUES ($1, $2, $3, 'attending', false)
           ON CONFLICT (org_id, match_id, player_id)
           DO UPDATE SET status = 'attending'`,
          [orgId, matchId, playerId]
        );
      }
    }

    await client.query(
      `DELETE FROM team_players WHERE player_id = ANY($1::uuid[]) AND team_id IN (
        SELECT t.id FROM teams t JOIN pitches p ON p.id = t.pitch_id WHERE p.match_id = $2
      )`,
      [[playerAId, playerBId], matchId]
    );
    if (bTeam) {
      await client.query("INSERT INTO team_players (org_id, team_id, player_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [orgId, bTeam, playerAId]);
    }
    if (aTeam) {
      await client.query("INSERT INTO team_players (org_id, team_id, player_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [orgId, aTeam, playerBId]);
    }
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $4, 'admin_swap_players', 'match', $2, $3)`,
      [orgId, matchId, JSON.stringify({ playerAId, playerBId, aTeam, bTeam }), req.user.id]
    );
  });

  res.json(await getMatchBundle(matchId, true, orgId));
}));

app.post("/api/admin/matches/:matchId/autobalance", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const orgId = req.user.org_id;
  if (!(await assertOrgOwns("matches", matchId, orgId))) return res.status(404).json({ error: "מחזור לא נמצא" });

  // Without pitches/teams there is nothing to fill, and without confirmed
  // players there is nobody to place. Say so instead of silently doing nothing.
  const { rows: teamRows } = await query(
    `SELECT COUNT(t.id)::int AS count
     FROM teams t JOIN pitches p ON p.id = t.pitch_id
     WHERE p.match_id = $1 AND t.org_id = $2`,
    [matchId, orgId]
  );
  if (!teamRows[0].count) {
    return res.status(400).json({ error: "אין מגרשים או קבוצות במחזור. צריך ליצור מגרשים לפני חלוקה" });
  }
  const { rows: playerRows } = await query(
    `SELECT COUNT(*)::int AS count FROM registrations
     WHERE match_id = $1 AND org_id = $2 AND status IN ('attending', 'payment_pending')`,
    [matchId, orgId]
  );
  if (!playerRows[0].count) {
    return res.status(400).json({ error: "אין שחקנים מאושרים לחלוקה" });
  }

  const outcome = await withClient(async (client) => {
    const match = await lockMatch(client, matchId);
    // Published lineups are never redistributed silently: rebuilding them
    // needs the admin's explicit consent (the players already saw them).
    if (match.status === "teams_published" && req.body?.confirmPublished !== true) {
      return { status: 409, error: "ההרכבים כבר פורסמו לשחקנים. בנייה מחדש תשנה אותם — אשרו במפורש.", code: "teams_published" };
    }
    if (["finished", "stats_published"].includes(match.status)) return { status: 400, error: "המחזור הסתיים — אי אפשר לבנות קבוצות מחדש" };
    const result = await autoBalance(matchId, orgId, client);
    // Only advance the progress axis, and only from 'draft' — building teams must
    // not reopen a published fixture, and must never touch registration openness.
    await client.query("UPDATE matches SET status = 'teams_draft' WHERE id = $1 AND org_id = $2 AND status = 'draft'", [matchId, orgId]);
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, 'admin_autobalance', 'match', $3, $4)`,
      [orgId, req.user.id, matchId, JSON.stringify({ ...result, published: match.status === "teams_published" })]
    );
    return { status: 200, result };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
  res.json({ ...(await getMatchBundle(matchId, true, orgId)), balance: outcome.result });
}));

// The bench → one pitch: everyone seated without a team goes onto that
// pitch's teams (balanced, never above team size), or onto a new pitch the
// admin opens for them ("מגרש חסר"). Teams already on the pitch keep their
// players; nobody else moves.
app.post("/api/admin/matches/:matchId/place-bench", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const orgId = req.user.org_id;
  const outcome = await withClient(async (client) => {
    const match = await lockMatch(client, matchId);
    if (!match || match.org_id !== orgId) return { status: 404, error: "מחזור לא נמצא" };
    if (["finished", "stats_published"].includes(match.status)) return { status: 400, error: "המחזור הסתיים" };
    let pitchId = req.body.pitchId;
    if (req.body.newPitch === true) {
      const { rows: nextRows } = await client.query("SELECT COALESCE(MAX(pitch_number), 0) + 1 AS n FROM pitches WHERE match_id = $1", [matchId]);
      const n = Number(nextRows[0].n);
      const { rows: created } = await client.query(
        "INSERT INTO pitches (org_id, match_id, pitch_number, label, is_senior) VALUES ($1, $2, $3, $4, false) RETURNING id",
        [orgId, matchId, n, `מגרש ${n}`]
      );
      pitchId = created[0].id;
      await createTeamsForPitch(pitchId, Number(match.teams_per_pitch || 3), orgId, client);
      await client.query("UPDATE matches SET approved_pitch_count = (SELECT COUNT(*) FROM pitches WHERE match_id = $1) WHERE id = $1", [matchId]);
    }
    const { rows: pitchRows } = await client.query("SELECT id FROM pitches WHERE id = $1 AND match_id = $2", [pitchId, matchId]);
    if (!pitchRows[0]) return { status: 404, error: "מגרש לא נמצא" };
    const { rows: bench } = await client.query(
      `SELECT p.*, ROUND((p.attack * 0.5 + p.defense * 0.4 + p.fitness * 0.1)::numeric, 1) AS overall
       FROM registrations r JOIN players p ON p.id = r.player_id
       WHERE r.match_id = $1 AND r.status IN ('attending', 'payment_pending') AND p.status = 'active'
         AND NOT EXISTS (SELECT 1 FROM team_players tp JOIN teams t ON t.id = tp.team_id JOIN pitches pi ON pi.id = t.pitch_id
                         WHERE pi.match_id = $1 AND tp.player_id = r.player_id)
       ORDER BY overall DESC, p.full_name`,
      [matchId]
    );
    if (!bench.length) return { status: 400, error: "אין שחקנים על הספסל" };
    const { rows: buckets } = await client.query(
      `SELECT t.id, COUNT(tp.player_id)::int AS count,
              COALESCE(SUM(ROUND((pl.attack * 0.5 + pl.defense * 0.4 + pl.fitness * 0.1)::numeric, 1)), 0)::float AS score
       FROM teams t LEFT JOIN team_players tp ON tp.team_id = t.id LEFT JOIN players pl ON pl.id = tp.player_id
       WHERE t.pitch_id = $1 GROUP BY t.id, t.sort_order ORDER BY t.sort_order`,
      [pitchId]
    );
    const left = await fillTeamsBalanced(client, orgId, buckets, bench, Number(match.players_per_team || 5));
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, 'admin_place_bench', 'match', $3, $4)`,
      [orgId, req.user.id, matchId, JSON.stringify({ pitchId, placed: bench.length - left.length, stillOnBench: left.length, newPitch: req.body.newPitch === true })]
    );
    return { status: 200, placed: bench.length - left.length, bench: left.length };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error });
  res.json({ ...(await getMatchBundle(matchId, true, orgId)), balance: { placed: outcome.placed, bench: outcome.bench } });
}));

// Admin: a whole game typed in after the fact (or back-filled during the
// round). Every goal on the scoreline gets a record (D2): a row without a
// scorer becomes "scorer unknown", never a player. Typed games are complete
// (ended). If a live game is in progress on the pitch, the typed game goes
// in before it, so the phones keep recording into the game being played.
app.post("/api/admin/pitches/:pitchId/games", asyncRoute(async (req, res) => {
  const { pitchId } = req.params;
  const { teamAId, teamBId, teamAGoals, teamBGoals, endedBy, events, penaltyWinnerId } = req.body;
  const orgId = req.user.org_id;
  const goalsA = Math.max(0, Math.trunc(Number(teamAGoals || 0)));
  const goalsB = Math.max(0, Math.trunc(Number(teamBGoals || 0)));
  if (!teamAId || !teamBId || teamAId === teamBId) return res.status(400).json({ error: "יש לבחור שתי קבוצות שונות" });
  if (penaltyWinnerId && goalsA !== goalsB) {
    return res.status(400).json({ error: "הכרעה בפנדלים אפשרית רק בתיקו" });
  }
  if (penaltyWinnerId && ![teamAId, teamBId].includes(penaltyWinnerId)) {
    return res.status(400).json({ error: "המנצחת בפנדלים חייבת להיות אחת משתי הקבוצות" });
  }
  const { rows: pitchRows } = await query("SELECT match_id FROM pitches WHERE id = $1 AND org_id = $2", [pitchId, orgId]);
  if (!pitchRows[0]) return res.status(404).json({ error: "מגרש לא נמצא" });
  const { rows: teamRows } = await query("SELECT id FROM teams WHERE pitch_id = $1 AND id = ANY($2::uuid[])", [pitchId, [teamAId, teamBId]]);
  if (teamRows.length !== 2) return res.status(400).json({ error: "הקבוצות חייבות להיות מהמגרש הזה" });
  const listed = (Array.isArray(events) ? events : []).filter((e) => e && [teamAId, teamBId].includes(e.teamId));
  const perSide = { [teamAId]: [], [teamBId]: [] };
  for (const e of listed) perSide[e.teamId].push(e);
  if (perSide[teamAId].length > goalsA || perSide[teamBId].length > goalsB) {
    return res.status(400).json({ error: "יש יותר כובשים מאשר שערים בתוצאה" });
  }
  const outcome = await withClient(async (client) => {
    await client.query("SELECT id FROM pitches WHERE id = $1 FOR UPDATE", [pitchId]);
    const clientKey = typeof req.body.clientKey === "string" && req.body.clientKey ? req.body.clientKey.slice(0, 80) : null;
    if (clientKey) {
      const { rows: same } = await client.query("SELECT * FROM game_results WHERE pitch_id = $1 AND client_key = $2", [pitchId, clientKey]);
      if (same[0]) return { game: same[0], existing: true };
    }
    const { rows: latest } = await client.query("SELECT * FROM game_results WHERE pitch_id = $1 ORDER BY sort_order DESC LIMIT 1", [pitchId]);
    const live = latest[0] && !latest[0].ended_at && ["teams_published"].includes((await client.query("SELECT status FROM matches WHERE id = $1", [pitchRows[0].match_id])).rows[0].status);
    let sortOrder;
    if (live) {
      sortOrder = latest[0].sort_order;
      await client.query("UPDATE game_results SET sort_order = sort_order + 1 WHERE id = $1", [latest[0].id]);
    } else {
      sortOrder = (latest[0]?.sort_order || 0) + 1;
    }
    const { rows } = await client.query(
      `INSERT INTO game_results (org_id, pitch_id, team_a_id, team_b_id, team_a_goals, team_b_goals, ended_by, sort_order, penalty_winner_id, ended_at, client_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10)
       RETURNING *`,
      [orgId, pitchId, teamAId, teamBId, goalsA, goalsB, endedBy || "time", sortOrder, penaltyWinnerId || null, clientKey]
    );
    let unknownCount = 0;
    for (const [teamId, total] of [[teamAId, goalsA], [teamBId, goalsB]]) {
      for (let i = 0; i < total; i += 1) {
        const e = perSide[teamId][i] || {};
        const own = Boolean(e.ownGoal);
        const unknown = !own && !e.scorerId;
        if (unknown) unknownCount += 1;
        await client.query(
          `INSERT INTO goal_events (org_id, game_id, scorer_id, assist_id, team_id, own_goal, unknown_scorer, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, now() + ($8 || ' milliseconds')::interval)`,
          [orgId, rows[0].id, own || unknown ? null : e.scorerId, own || unknown || !e.assistId || e.assistId === e.scorerId ? null : e.assistId, teamId, own, unknown, String(i)]
        );
      }
    }
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, 'stats_add_game', 'game', $3, $4)`,
      [orgId, req.user.id, rows[0].id, JSON.stringify({ ...rows[0], matchId: pitchRows[0].match_id, unknownScorers: unknownCount, beforeLiveGame: Boolean(live) })]
    );
    return { game: rows[0] };
  });
  res.json(await getMatchBundle(pitchRows[0].match_id, true, orgId));
}));

// Edit an already-recorded game: which teams played (a wrong pairing typed
// at entry), how it ended, the shoot-out winner. The score itself changes
// only through its goals (D2) — a request that changes it is refused with a
// pointer to /next/ (the classic app's score field). `expect` (the values
// the editor saw) refuses a stale save instead of overwriting another admin.
app.patch("/api/admin/games/:gameId", asyncRoute(async (req, res) => {
  const { gameId } = req.params;
  const { teamAId, teamBId, teamAGoals, teamBGoals, endedBy, penaltyWinnerId } = req.body;
  const orgId = req.user.org_id;
  const outcome = await withClient(async (client) => {
    const locked = await lockGameForAdmin(client, gameId, orgId);
    if (!locked) return { status: 404, error: "משחק לא נמצא" };
    const before = locked.game;
    const scoreChange = (teamAGoals !== undefined && teamAGoals !== null && Number(teamAGoals) !== before.team_a_goals)
      || (teamBGoals !== undefined && teamBGoals !== null && Number(teamBGoals) !== before.team_b_goals);
    if (scoreChange) {
      return { status: 428, error: "שינוי תוצאה נעשה דרך השערים (מי הבקיע / מה למחוק), כדי שהכובשים והתוצאה יתאימו — באפליקציה החדשה", code: "score_by_goals", nextUrl: NEXT_APP_URL };
    }
    const expect = req.body.expect && typeof req.body.expect === "object" ? req.body.expect : null;
    if (expect) {
      const cur = { teamAId: before.team_a_id, teamBId: before.team_b_id, endedBy: before.ended_by, penaltyWinnerId: before.penalty_winner_id, teamAGoals: before.team_a_goals, teamBGoals: before.team_b_goals };
      const changed = Object.keys(expect).filter((k) => k in cur && String(cur[k] ?? "") !== String(expect[k] ?? ""));
      if (changed.length) return { status: 409, error: "המשחק עודכן בינתיים ממכשיר אחר — המסך התעדכן, בדקו ונסו שוב", code: "conflict" };
    }
    const nextTeamAId = teamAId || before.team_a_id;
    const nextTeamBId = teamBId || before.team_b_id;
    if (nextTeamAId === nextTeamBId) return { status: 400, error: "יש לבחור שתי קבוצות שונות" };
    if (nextTeamAId !== before.team_a_id || nextTeamBId !== before.team_b_id) {
      const { rows: teamRows } = await client.query("SELECT id FROM teams WHERE pitch_id = $1 AND id = ANY($2::uuid[])", [before.pitch_id, [nextTeamAId, nextTeamBId]]);
      if (teamRows.length !== 2) return { status: 400, error: "הקבוצות חייבות להיות מהמגרש הזה" };
      const { rows: goals } = await client.query("SELECT COUNT(*)::int AS n FROM goal_events WHERE game_id = $1", [gameId]);
      if (goals[0].n) return { status: 409, error: "למשחק יש שערים רשומים לקבוצות האלה — כדי להחליף קבוצות, מחקו קודם את השערים", code: "has_goals" };
    }
    const { rows } = await client.query(
      `UPDATE game_results SET team_a_id = $2, team_b_id = $3, ended_by = COALESCE($4, ended_by), penalty_winner_id = $5
       WHERE id = $1 RETURNING *`,
      [gameId, nextTeamAId, nextTeamBId, ["time", "two_goals"].includes(endedBy) ? endedBy : null,
        resolvePenaltyWinner(penaltyWinnerId, before.penalty_winner_id, nextTeamAId, nextTeamBId, before.team_a_goals, before.team_b_goals)]
    );
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
       VALUES ($1, $2, 'admin_update_game', 'game', $3, $4, $5)`,
      [orgId, req.user.id, gameId, JSON.stringify(before), JSON.stringify({ ...rows[0], matchId: locked.matchId, published: locked.matchStatus === "stats_published" })]
    );
    return { status: 200, matchId: locked.matchId };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code, nextUrl: outcome.nextUrl });
  res.json(await getMatchBundle(outcome.matchId, true, orgId));
}));

app.delete("/api/admin/games/:gameId", asyncRoute(async (req, res) => {
  const { gameId } = req.params;
  const orgId = req.user.org_id;
  const outcome = await withClient(async (client) => {
    const locked = await lockGameForAdmin(client, gameId, orgId);
    if (!locked) return null;
    await deleteGameLocked(client, { gameId, pitchId: locked.game.pitch_id, orgId, actorId: req.user.id, matchId: locked.matchId });
    return locked;
  });
  if (!outcome) return res.status(404).json({ error: "המשחק כבר נמחק או לא נמצא" });
  res.json(await getMatchBundle(outcome.matchId, true, orgId));
}));

// Admin: add a goal record to a recorded game (D2).
//   mode "raise"    — the score goes up by one (the "+" on the score);
//   mode "backfill" — names one of the game's goals without a record (old
//                     games typed as a score only); the score doesn't move.
// Without a mode (the classic app) it backfills while such goals exist and
// raises otherwise, so the score and the records never drift apart.
// The scorer may be unknown (counts for no player) or an own goal.
app.post("/api/admin/games/:gameId/goals", asyncRoute(async (req, res) => {
  const { gameId } = req.params;
  const { scorerId, assistId, teamId, ownGoal } = req.body;
  const unknown = !ownGoal && req.body.unknown === true;
  const orgId = req.user.org_id;
  if (!teamId) return res.status(400).json({ error: "יש לבחור קבוצה" });
  if (!ownGoal && !unknown && !scorerId) return res.status(400).json({ error: "יש לבחור כובש (או ״לא ידוע״)" });
  if (!ownGoal && !unknown && assistId && assistId === scorerId) {
    return res.status(400).json({ error: "כובש לא יכול לבשל לעצמו" });
  }
  const clientKey = typeof req.body.clientKey === "string" && req.body.clientKey ? req.body.clientKey.slice(0, 80) : null;
  const outcome = await withClient(async (client) => {
    const locked = await lockGameForAdmin(client, gameId, orgId);
    if (!locked) return { status: 404, error: "המשחק לא נמצא — אולי נמחק" };
    const { game } = locked;
    if (![game.team_a_id, game.team_b_id].includes(teamId)) return { status: 400, error: "הקבוצה חייבת להיות אחת משתי הקבוצות במשחק" };
    if (clientKey) {
      const { rows: same } = await client.query("SELECT 1 FROM goal_events WHERE game_id = $1 AND client_key = $2", [gameId, clientKey]);
      if (same[0]) return { status: 200, matchId: locked.matchId };
    }
    const gap = sideScore(game, teamId) - (await recordsFor(client, gameId, teamId));
    const mode = ["raise", "backfill"].includes(req.body.mode) ? req.body.mode : gap > 0 ? "backfill" : "raise";
    if (mode === "backfill" && gap <= 0) return { status: 409, error: "לקבוצה הזו אין שער בלי כובש — המסך התעדכן", code: "conflict" };
    const { rows } = await client.query(
      `INSERT INTO goal_events (org_id, game_id, scorer_id, assist_id, team_id, own_goal, unknown_scorer, client_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [orgId, gameId, ownGoal || unknown ? null : scorerId, ownGoal || unknown ? null : (assistId || null), teamId, Boolean(ownGoal), unknown, clientKey]
    );
    const updated = mode === "raise" ? await shiftScore(client, gameId, teamId, 1) : game;
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, 'admin_add_goal', 'goal', $3, $4)`,
      [orgId, req.user.id, rows[0].id, JSON.stringify({ ...rows[0], matchId: locked.matchId, mode, score: [updated.team_a_goals, updated.team_b_goals], published: locked.matchStatus === "stats_published" })]
    );
    return { status: 200, matchId: locked.matchId };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
  res.json(await getMatchBundle(outcome.matchId, true, orgId));
}));

// Admin: correct who scored / assisted (or "unknown" / own goal) on one goal
// record. The team the goal counts for, and so the score, don't change.
app.patch("/api/admin/games/:gameId/goals/:goalId", asyncRoute(async (req, res) => {
  const { gameId, goalId } = req.params;
  const { scorerId, assistId, ownGoal } = req.body;
  const unknown = !ownGoal && req.body.unknown === true;
  const orgId = req.user.org_id;
  if (!ownGoal && !unknown && !scorerId) return res.status(400).json({ error: "יש לבחור כובש (או ״לא ידוע״)" });
  if (!ownGoal && !unknown && assistId && assistId === scorerId) return res.status(400).json({ error: "כובש לא יכול לבשל לעצמו" });
  const outcome = await withClient(async (client) => {
    const locked = await lockGameForAdmin(client, gameId, orgId);
    if (!locked) return { status: 404, error: "המשחק לא נמצא — אולי נמחק" };
    const { rows: before } = await client.query("SELECT * FROM goal_events WHERE id = $1 AND game_id = $2", [goalId, gameId]);
    if (!before[0]) return { status: 409, error: "השער נמחק בינתיים — המסך התעדכן", code: "conflict" };
    const { rows } = await client.query(
      "UPDATE goal_events SET scorer_id = $2, assist_id = $3, own_goal = $4, unknown_scorer = $5 WHERE id = $1 RETURNING *",
      [goalId, ownGoal || unknown ? null : scorerId, ownGoal || unknown ? null : (assistId || null), Boolean(ownGoal), unknown]
    );
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
       VALUES ($1, $2, 'goal_updated', 'goal', $3, $4, $5)`,
      [orgId, req.user.id, goalId, JSON.stringify(before[0]), JSON.stringify({ ...rows[0], matchId: locked.matchId, published: locked.matchStatus === "stats_published" })]
    );
    return { status: 200, matchId: locked.matchId };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
  res.json(await getMatchBundle(outcome.matchId, true, orgId));
}));

// Admin: remove a goal record — its side's score goes down by one (D2), with
// undo (A1-16). Answer = the bundle + { undo: { undoId, goalId, gameId } }.
app.delete("/api/admin/games/:gameId/goals/:goalId", asyncRoute(async (req, res) => {
  const { gameId, goalId } = req.params;
  const orgId = req.user.org_id;
  const outcome = await withClient(async (client) => {
    const locked = await lockGameForAdmin(client, gameId, orgId);
    if (!locked) return { status: 404, error: "המשחק לא נמצא — אולי נמחק" };
    const r = await removeGoalLocked(client, { game: locked.game, goalId, orgId, actorId: req.user.id, matchId: locked.matchId, via: "admin" });
    return { ...r, matchId: locked.matchId };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error });
  res.json({ ...(await getMatchBundle(outcome.matchId, true, orgId)), undo: outcome.undoId ? { undoId: outcome.undoId, goalId, gameId } : null, alreadyGone: Boolean(outcome.alreadyGone) });
}));

app.post("/api/admin/games/:gameId/goals/:goalId/restore", asyncRoute(async (req, res) => {
  const { gameId, goalId } = req.params;
  const orgId = req.user.org_id;
  const outcome = await withClient(async (client) => {
    const locked = await lockGameForAdmin(client, gameId, orgId);
    if (!locked) return { status: 409, error: "המשחק נמחק בינתיים — אין לאן להחזיר את השער" };
    const r = await restoreGoalLocked(client, { game: locked.game, goalId, undoId: req.body?.undoId, orgId, actorId: req.user.id, matchId: locked.matchId, via: "admin" });
    return { ...r, matchId: locked.matchId };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
  res.json({ ...(await getMatchBundle(outcome.matchId, true, orgId)), existing: Boolean(outcome.existing) });
}));

// Admin: lower the score of an old game by one of its goals WITHOUT a record
// (typed before D2) — the only way a score goes down without removing a record.
app.post("/api/admin/games/:gameId/unrecorded/remove", asyncRoute(async (req, res) => {
  const { gameId } = req.params;
  const { teamId } = req.body;
  const orgId = req.user.org_id;
  const outcome = await withClient(async (client) => {
    const locked = await lockGameForAdmin(client, gameId, orgId);
    if (!locked) return { status: 404, error: "המשחק לא נמצא — אולי נמחק" };
    const { game } = locked;
    if (![game.team_a_id, game.team_b_id].includes(teamId)) return { status: 400, error: "הקבוצה חייבת להיות אחת משתי הקבוצות במשחק" };
    if (sideScore(game, teamId) - (await recordsFor(client, gameId, teamId)) <= 0) return { status: 409, error: "אין לקבוצה הזו שער בלי רישום — בחרו איזה שער למחוק", code: "conflict" };
    const updated = await shiftScore(client, gameId, teamId, -1);
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
       VALUES ($1, $2, 'admin_update_game', 'game', $3, $4, $5)`,
      [orgId, req.user.id, gameId, JSON.stringify(game), JSON.stringify({ ...updated, matchId: locked.matchId, removedUnrecordedGoalFor: teamId })]
    );
    return { status: 200, matchId: locked.matchId };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
  res.json(await getMatchBundle(outcome.matchId, true, orgId));
}));

app.post("/api/admin/matches/:matchId/standouts", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const { standouts } = req.body;
  if (!Array.isArray(standouts) || standouts.length !== 5 || new Set(standouts.map((item) => item.playerId)).size !== 5) {
    return res.status(400).json({ error: "חובה לבחור בדיוק חמישה מצטיינים שונים" });
  }
  const orgId = req.user.org_id;
  if (!(await assertOrgOwns("matches", matchId, orgId))) return res.status(404).json({ error: "מחזור לא נמצא" });
  await withClient(async (client) => {
    await client.query("DELETE FROM match_standouts WHERE match_id = $1 AND org_id = $2", [matchId, orgId]);
    for (let index = 0; index < standouts.length; index += 1) {
      await client.query(
        `INSERT INTO match_standouts (org_id, match_id, player_id, reason, sort_order)
         VALUES ($1, $2, $3, $4, $5)`,
        [orgId, matchId, standouts[index].playerId, standouts[index].reason || null, index + 1]
      );
    }
  });
  res.json(await getMatchBundle(matchId, true, orgId));
}));

// A shoot-out winner only means something while the game is level and the
// team is actually in it. Validates a requested winner (undefined = leave as
// is, null/"" = clear) and returns the value to store.
function resolvePenaltyWinner(requested, current, teamAId, teamBId, goalsA, goalsB) {
  const next = requested === undefined ? current : (requested || null);
  if (!next) return null;
  if (Number(goalsA) !== Number(goalsB)) return null;
  if (next !== teamAId && next !== teamBId) return null;
  return next;
}

async function setupPitches(matchId, pitchCount, teamsPerPitch = 3, orgId = null, db = { query }) {
  const resolvedOrg = orgId || (await matchOrgId(matchId));
  await db.query("DELETE FROM pitches WHERE match_id = $1 AND pitch_number > $2", [matchId, pitchCount]);
  for (let index = 1; index <= pitchCount; index += 1) {
    const { rows } = await db.query(
      `INSERT INTO pitches (org_id, match_id, pitch_number, label, is_senior)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (org_id, match_id, pitch_number)
       DO UPDATE SET label = EXCLUDED.label
       RETURNING id`,
      [resolvedOrg, matchId, index, index === 1 ? "מגרש בכיר" : `מגרש ${index}`, index === 1]
    );
    await db.query("DELETE FROM teams WHERE pitch_id = $1 AND sort_order > $2", [rows[0].id, teamsPerPitch]);
    await createTeamsForPitch(rows[0].id, teamsPerPitch, resolvedOrg, db);
  }
}

// Look up the owning org for a match — used when a caller has no org context.
async function matchOrgId(matchId) {
  const { rows } = await query("SELECT org_id FROM matches WHERE id = $1", [matchId]);
  return rows[0]?.org_id || null;
}

async function createTeamsForPitch(pitchId, teamsPerPitch = 3, orgId = null, db = { query }) {
  for (let teamIndex = 0; teamIndex < teamsPerPitch; teamIndex += 1) {
    const color = FIXED_TEAM_COLORS[teamIndex % FIXED_TEAM_COLORS.length];
    await db.query(
      `INSERT INTO teams (org_id, pitch_id, color_name, color_hex, sort_order)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (pitch_id, sort_order) DO NOTHING`,
      [orgId, pitchId, color[0], color[1], teamIndex + 1]
    );
  }
}

// Pitch allocation (D5, approved 2026-12-07): pitches are filled one after
// another, never spread thin.
//  1. Who is placed follows registration priority (earliest first). The
//     first pitch always gets everyone up to its size; every further pitch
//     is used only if there are enough players to fill it completely.
//  2. Players left over (fewer than a full extra pitch) stay on the bench —
//     still registered and seated with their payment status unchanged, just
//     without a team — and the admin decides: put them on teams by hand, or
//     open an incomplete pitch for them (placeBench below).
//  3. Which pitch a placed player goes to keeps today's rule: senior pitches
//     first, seniors first, then by rating; inside each pitch the existing
//     balancing (fewest players first, then lowest total rating) is unchanged.
// It rebuilds every team of the round, so it only runs on the admin's
// explicit "איזון" — and on published lineups only with explicit consent.
async function autoBalance(matchId, orgId = null, client) {
  const resolvedOrg = orgId || (await matchOrgId(matchId));
  const { rows: teams } = await client.query(
    `SELECT t.id, p.id AS pitch_id, p.is_senior, p.pitch_number FROM teams t JOIN pitches p ON p.id = t.pitch_id
     WHERE p.match_id = $1 ORDER BY p.is_senior DESC, p.pitch_number, t.sort_order`,
    [matchId]
  );
  const { rows: players } = await client.query(
    `SELECT p.*, r.requested_at, ROUND((p.attack * 0.5 + p.defense * 0.4 + p.fitness * 0.1)::numeric, 1) AS overall
     FROM registrations r JOIN players p ON p.id = r.player_id
     -- Everyone holding a seat, paid or not: an unpaid one-timer still plays,
     -- they just owe the money (the payments list chases that separately).
     -- Archived/blocked players keep their seat but are never placed on a
     -- team (they stay on the bench for the admin to decide).
     WHERE r.match_id = $1 AND r.status IN ('attending', 'payment_pending') AND p.status = 'active'
     ORDER BY r.requested_at, r.id`,
    [matchId]
  );
  const { rows: matchRows } = await client.query("SELECT players_per_team FROM matches WHERE id = $1", [matchId]);
  const playersPerTeam = Number(matchRows[0]?.players_per_team || 5);

  const pitches = [];
  for (const team of teams) {
    let pitch = pitches.find((p) => p.id === team.pitch_id);
    if (!pitch) { pitch = { id: team.pitch_id, teams: [] }; pitches.push(pitch); }
    pitch.teams.push(team);
  }
  // 1. How many players each pitch takes, in registration order.
  let remaining = players.length;
  const sizes = pitches.map((pitch, index) => {
    const cap = pitch.teams.length * playersPerTeam;
    const take = index === 0 ? Math.min(remaining, cap) : remaining >= cap ? cap : 0;
    remaining -= take;
    return take;
  });
  const placedCount = players.length - remaining;
  const placed = players.slice(0, placedCount);
  // 3. Distribute the placed players over the pitches: seniors and rating.
  const ranked = [...placed].sort((a, b) => Number(b.is_senior_pitch) - Number(a.is_senior_pitch) || Number(b.overall) - Number(a.overall) || a.full_name.localeCompare(b.full_name));

  await client.query(
    `DELETE FROM team_players WHERE team_id IN (
      SELECT t.id FROM teams t JOIN pitches p ON p.id = t.pitch_id WHERE p.match_id = $1
    )`,
    [matchId]
  );
  let cursor = 0;
  for (let index = 0; index < pitches.length; index += 1) {
    const squad = ranked.slice(cursor, cursor + sizes[index]);
    cursor += sizes[index];
    await fillTeamsBalanced(client, resolvedOrg, pitches[index].teams.map((t) => ({ id: t.id, score: 0, count: 0 })), squad, playersPerTeam);
  }
  return { placed: placedCount, bench: remaining };
}

// Fewest players first, then lowest total rating, never above the team
// size — the existing balancing, shared by the full rebuild and by placing
// the bench onto one pitch. Returns who didn't fit.
async function fillTeamsBalanced(client, orgId, buckets, squad, playersPerTeam) {
  const unplaced = [];
  for (const player of squad) {
    const open = buckets.filter((bucket) => bucket.count < playersPerTeam);
    if (!open.length) { unplaced.push(player); continue; }
    open.sort((a, b) => a.count - b.count || a.score - b.score);
    const bucket = open[0];
    await client.query("INSERT INTO team_players (org_id, team_id, player_id) VALUES ($1, $2, $3)", [orgId, bucket.id, player.id]);
    bucket.score += Number(player.overall);
    bucket.count += 1;
  }
  return unplaced;
}

// Re-derive who holds a seat on this round. Runs only on business events
// (registration, cancellation, payment, capacity change, admin queue moves)
// — never on a read. One transaction under the round lock (lockMatch), so
// concurrent events are applied one after another against committed state:
// the same seat can't be handed out twice and capacity can't be exceeded.
// Every standby → seat move found here is recorded as an in-app
// notification in the same transaction (exactly once per real promotion);
// `quiet` skips the player whose own request caused the move (they see the
// result on screen at once). Pass `db` to run inside an existing transaction.
// Membership changed (subscription published / paid / un-paid, player edited):
// whether a seat holder counts as "ready" may have changed on every open round.
async function rebalanceOpenRounds(orgId) {
  const { rows } = await query("SELECT id FROM matches WHERE org_id = $1 AND status IN ('draft', 'teams_draft', 'teams_published')", [orgId]);
  for (const row of rows) await rebalanceRegistrationQueue(row.id);
}

// Subscription lapse (decision of 2026-12-08). A seat that was covered only
// by the monthly subscription is not a payment: when the player is no longer
// a member (the payment deadline passed, a payment was un-marked, or an admin
// changed it) their seat and team in every open round are kept, but the
// coverage goes — the round now needs the one-time payment, and they're told
// once with the payment request. Actual payments (paid_cash) and credits are
// never touched; finished/published rounds are never touched. Runs under the
// round lock, only on rows still in that state (idempotent), and on every
// deadline tick too, so a crash between steps is repaired by the next tick.
// Paying the subscription later restores the coverage through the normal
// queue (members are covered), which also removes the open payment request.
const OPEN_ROUND_STATUSES = ["draft", "teams_draft", "teams_published"];
// A round whose date has passed is history even if nobody closed it (found in
// the production rehearsal: an October round still in "teams_draft").
const TODAY_IL_SQL = "(now() AT TIME ZONE 'Asia/Jerusalem')::date";
async function reconcileSubscriptionCoverage(orgId = null) {
  const { rows } = await query(
    `SELECT DISTINCT r.match_id FROM registrations r
     JOIN players p ON p.id = r.player_id JOIN matches m ON m.id = r.match_id
     WHERE ($1::uuid IS NULL OR r.org_id = $1) AND r.payment_confirmed AND NOT r.paid_cash AND NOT r.paid_with_credit
       AND NOT p.is_monthly_member AND r.status IN ('attending', 'payment_pending', 'standby')
       AND m.status = ANY($2::match_status[]) AND m.match_date >= ${TODAY_IL_SQL}`,
    [orgId, OPEN_ROUND_STATUSES]
  );
  for (const { match_id: matchId } of rows) {
    try {
      const pushes = await withClient(async (client) => {
        const match = await lockMatch(client, matchId);
        if (!match || !OPEN_ROUND_STATUSES.includes(match.status)) return [];
        const { rows: current } = await client.query(`SELECT $1::date >= ${TODAY_IL_SQL} AS ok`, [match.match_date]);
        if (!current[0].ok) return [];
        // A payment an admin approved is money received, whichever app version
        // approved it (e.g. the old app during a rollback): mark it as such
        // before deciding what was only subscription coverage (same evidence
        // rule as migration 025).
        await client.query(
          `UPDATE registrations r SET paid_cash = true
           WHERE r.match_id = $1 AND r.payment_confirmed AND NOT r.paid_cash AND NOT r.paid_with_credit
             AND EXISTS (SELECT 1 FROM audit_log a WHERE a.entity_id = r.id
               AND (a.action = 'payment_confirmed' OR (a.action = 'admin_update_registration'
                    AND (a.after_value->>'payment_confirmed') = 'true' AND (a.before_value->>'payment_confirmed') = 'false')))`,
          [matchId]
        );
        const { rows: lost } = await client.query(
          `UPDATE registrations r SET payment_confirmed = false
           FROM players p
           WHERE p.id = r.player_id AND r.match_id = $1 AND r.payment_confirmed AND NOT r.paid_cash AND NOT r.paid_with_credit
             AND NOT p.is_monthly_member AND r.status IN ('attending', 'payment_pending', 'standby')
           RETURNING r.id, r.player_id, r.status`,
          [matchId]
        );
        const out = [];
        const when = `${match.title} · ${heDate(match.match_date)} ${heTime(match.starts_at)}`;
        for (const r of lost) {
          await client.query(
            `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
             VALUES ($1, NULL, 'subscription_coverage_removed', 'registration', $2, $3)`,
            [match.org_id, r.id, JSON.stringify({ matchId, playerId: r.player_id, status: r.status, amount: match.one_time_price })]
          );
          if (r.status === "standby") continue; // nothing to pay unless they get a seat
          out.push(await recordNotification(client, {
            orgId: match.org_id, playerIds: [r.player_id], kind: "payment_request", matchId,
            title: "המנוי לא שולם — יש לשלם על המחזור",
            body: `${when}: המקום שלך נשמר. המנוי לחודש לא שולם, אז על המחזור הזה צריך לשלם ${match.one_time_price} ₪ — הקישור לתשלום באפליקציה. אם תשלמו את המנוי, המחזור יכוסה בו.`
          }));
        }
        out.push(...await rebalanceInTransaction(client, matchId, null));
        return out;
      });
      pushRecorded(pushes);
    } catch (error) {
      console.error("subscription coverage reconcile failed", matchId, error);
    }
  }
}

async function rebalanceRegistrationQueue(matchId, { quiet = null, db = null } = {}) {
  const run = async (client) => rebalanceInTransaction(client, matchId, quiet);
  const pushes = db ? await run(db) : await withClient(run);
  if (!db) pushRecorded(pushes);
  return pushes;
}

async function rebalanceInTransaction(client, matchId, quiet) {
  const match = await lockMatch(client, matchId);
  if (!match) return [];

  const capacity = Number(match.teams_per_pitch || 3) * Number(match.players_per_team || 5);
  if (!capacity) return [];

  const { rows: registrations } = await client.query(
    `SELECT r.id, r.player_id, r.status, r.payment_confirmed, r.paid_with_credit, r.requested_at, r.held_on_standby, p.is_monthly_member, p.status AS player_status
     FROM registrations r
     JOIN players p ON p.id = r.player_id
     WHERE r.match_id = $1
       AND r.status NOT IN ('cancelled', 'not_attending')
     ORDER BY r.requested_at ASC, r.id ASC`,
    [matchId]
  );
  // An archived (or blocked) player keeps a seat they already hold — archiving
  // cancels nothing (decision of 2026-12-08) — but is never handed a new one,
  // and a waiting archived player doesn't count towards opening a pitch.
  const canWait = (registration) => registration.player_status === "active" || ["attending", "payment_pending"].includes(registration.status);
  const countable = registrations.filter(canWait).length;

  // Pitches open automatically as complete groups accumulate — one full
  // pitch's worth of interest justifies a physical pitch on its own, without
  // waiting for an admin to notice and bump the count. They never CLOSE
  // automatically: shrinking cascades away teams/results, which must stay a
  // deliberate admin action.
  const neededPitches = Math.floor(countable / capacity);
  if (neededPitches > Number(match.approved_pitch_count || 0)) {
    await client.query("UPDATE matches SET approved_pitch_count = $2 WHERE id = $1", [matchId, neededPitches]);
    await setupPitches(matchId, neededPitches, match.teams_per_pitch, match.org_id, client);
    match.approved_pitch_count = neededPitches;
  }
  const totalCapacity = Number(match.approved_pitch_count || 0) * capacity;

  // Before teams are built, confirmation only happens in a COMPLETE pitch's
  // worth of players — a partial turnout books nothing. Once teams exist
  // (teams_draft or later), players already confirmed (or already queued for
  // payment) keep their seat, up to however much real pitch capacity now
  // exists — a cancellation just leaves an understaffed team for the admin to
  // backfill, rather than bumping everyone else back to standby. Crucially
  // this must never GROW past who was already confirmed: approved_pitch_count
  // only ever increases automatically (never shrinks on its own), so once
  // teams are built it can be stale relative to the current headcount — using
  // it directly here would silently promote standby players into attending
  // (and onto a team on the next "suggest teams") with no admin ever
  // approving the extra capacity.
  const teamsBuilt = match.status !== "draft";
  const previouslyConfirmedCount = registrations
    .filter((registration) => ["attending", "payment_pending"].includes(registration.status)).length;
  const completeGroupSlots = teamsBuilt
    ? Math.min(totalCapacity, previouslyConfirmedCount)
    : Math.floor(countable / capacity) * capacity;
  // Seats already held (attending or payment_pending) are kept: someone who
  // was told "you're in" — maybe already sent a payment link — is never
  // bumped because a later registrant happens to be paid up. Only seats that
  // are actually free get handed out, ready players (members / already paid)
  // first, then unpaid one-timers, each group first-come-first-served — a
  // member registering late does not jump ahead of an earlier member.
  // Keeping existing seats AND adding new ready ones used to let the queue
  // hold more seats than the pitch has.
  const isReady = (registration) => Boolean(registration.is_monthly_member || registration.payment_confirmed);
  const byRequested = (a, b) => new Date(a.requested_at) - new Date(b.requested_at);
  const holders = registrations
    .filter((registration) => ["attending", "payment_pending"].includes(registration.status))
    // If capacity shrank below the current holders, ready ones keep priority.
    .sort((a, b) => Number(isReady(b)) - Number(isReady(a)) || byRequested(a, b))
    .slice(0, completeGroupSlots);
  // Players an admin explicitly parked on standby are never seated
  // automatically — only another admin action moves them.
  const waiting = registrations.filter((registration) => !holders.includes(registration) && !registration.held_on_standby && registration.player_status === "active");
  const freeSlots = Math.max(0, completeGroupSlots - holders.length);
  const newcomers = [
    ...waiting.filter(isReady).sort(byRequested),
    ...waiting.filter((registration) => !isReady(registration)).sort(byRequested)
  ].slice(0, freeSlots);
  const seated = new Set([...holders, ...newcomers].map((registration) => registration.id));

  const promoted = [];
  const demoted = [];
  for (const registration of registrations) {
    const nextStatus = !seated.has(registration.id)
      ? "standby"
      : isReady(registration) ? "attending" : "payment_pending";
    const nextPaymentConfirmed = Boolean(registration.is_monthly_member || registration.payment_confirmed);

    if (registration.status !== nextStatus || registration.payment_confirmed !== nextPaymentConfirmed) {
      await client.query(
        "UPDATE registrations SET status = $2::registration_status, payment_confirmed = $3 WHERE id = $1",
        [registration.id, nextStatus, nextPaymentConfirmed]
      );
    }
    // History of every automatic seat change, whether or not anyone is told.
    if (registration.status !== nextStatus) {
      await client.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
         VALUES ($1, NULL, 'queue_status_changed', 'registration', $2, $3)`,
        [match.org_id, registration.id, JSON.stringify({ matchId, playerId: registration.player_id, from: registration.status, to: nextStatus, matchStatus: match.status })]
      );
    }
    if (registration.status === "standby" && nextStatus !== "standby" && registration.player_id !== quiet) {
      promoted.push({ ...registration, nextStatus });
    }
    // Lost a seat they held (capacity went down, or — before lineups — the
    // pitch is no longer complete). Told once per real transition.
    if (["attending", "payment_pending"].includes(registration.status) && nextStatus === "standby" && registration.player_id !== quiet) {
      demoted.push(registration);
    }
  }

  const pushes = [];
  for (const registration of promoted) {
    const when = `${match.title} · ${heDate(match.match_date)} ${heTime(match.starts_at)}`;
    pushes.push(await queueNotice(client, match, registration.player_id, {
      kind: "promotion",
      title: registration.nextStatus === "payment_pending" ? "יש לך מקום — נשאר לשלם" : "יש לך מקום במחזור!",
      body: registration.nextStatus === "payment_pending"
        ? `התפנה מקום ב${when}. כדי לשמור אותו צריך לשלם ${match.one_time_price} ₪ — היכנסו לאפליקציה לתשלום.`
        : `התפנה מקום ב${when} ואתם רשומים למגרש. נתראה!`
    }));
  }
  // A seat that needs paying opens a payment request: the player sees the
  // amount and the club's payment link on their home screen right away
  // (N-G01 pattern for rounds) — no separate "send link" step needed.
  await client.query(
    `UPDATE registrations SET payment_link_sent_at = now()
     WHERE match_id = $1 AND status = 'payment_pending' AND NOT payment_confirmed AND payment_link_sent_at IS NULL`,
    [matchId]
  );
  const pitchIncomplete = !teamsBuilt && completeGroupSlots === 0;
  for (const registration of demoted) {
    // A seat lost means its team place goes too (never a standby player on a team).
    await releaseFromTeams(matchId, registration.player_id, client);
    const when = `${match.title} · ${heDate(match.match_date)} ${heTime(match.starts_at)}`;
    const kept = registration.is_monthly_member ? ""
      : registration.paid_with_credit && registration.payment_confirmed ? " הזיכוי ששילמת בו נשאר על ההרשמה."
        : registration.payment_confirmed ? " התשלום שלך נשמר." : "";
    pushes.push(await queueNotice(client, match, registration.player_id, {
      kind: "demotion",
      title: pitchIncomplete ? "חזרת להמתנה — המגרש כבר לא מלא" : "חזרת לרשימת ההמתנה",
      body: pitchIncomplete
        ? `${when}: מישהו ביטל ויש עכשיו ${registrations.length}/${capacity} נרשמים. כשיצטרף עוד שחקן המקום יחזור אליך אוטומטית.${kept}`
        : `${when}: מספר המקומות במחזור ירד ל־${completeGroupSlots}. נשארת רשום/ה בהמתנה ותקבל/י הודעה אם יתפנה מקום.${kept}`
    }));
  }
  return pushes;
}

// A seat change made by the queue. Once lineups are published it is told
// (and pushed) at once. Before that, seats can flip back and forth as people
// join and cancel, so the in-app notice is written now but pushed only after
// QUEUE_PUSH_DELAY_MS; if the same player's seat flips back before that, the
// pending notice is withdrawn and nothing new is written (net: no change, no
// message). The history (queue_status_changed) keeps every transition.
async function queueNotice(client, match, playerId, { kind, title, body }) {
  if (["teams_published", "finished", "stats_published"].includes(match.status)) {
    return recordNotification(client, { orgId: match.org_id, playerIds: [playerId], kind, matchId: match.id, title, body });
  }
  const { rows } = await client.query(
    `SELECT n.id, n.kind FROM notification_log n JOIN notification_recipients r ON r.notification_id = n.id
     WHERE r.player_id = $1 AND n.match_id = $2 AND n.kind IN ('promotion', 'demotion')
       AND n.pushed_at IS NULL AND n.push_after > now()
     ORDER BY n.created_at DESC LIMIT 1`,
    [playerId, match.id]
  );
  if (rows[0]) {
    await client.query("DELETE FROM notification_log WHERE id = $1", [rows[0].id]);
    if (rows[0].kind !== kind) return null; // flipped back: nothing changed for the player
  }
  return recordNotification(client, {
    orgId: match.org_id, playerIds: [playerId], kind, matchId: match.id, title, body,
    pushAfter: new Date(Date.now() + QUEUE_PUSH_DELAY_MS)
  });
}

// Drop a player from whatever team they hold on this match, if any — used
// whenever a registration leaves the attending pool (self-cancel, admin
// cancel/not-attending) so a vacated seat never lingers on a built lineup.
async function releaseFromTeams(matchId, playerId, db = { query }) {
  const { rows } = await db.query(
    `DELETE FROM team_players
     WHERE player_id = $2 AND team_id IN (
       SELECT t.id FROM teams t JOIN pitches p ON p.id = t.pitch_id WHERE p.match_id = $1
     )
     RETURNING team_id, player_id`,
    [matchId, playerId]
  );
  return rows;
}

// Spend one of the player's credits inside the caller's transaction.
// True only if a credit was actually there to take: the conditional UPDATE
// is the single source of truth, so two concurrent spends can never both
// succeed on the same credit.
async function spendCredit(client, playerId) {
  const { rowCount } = await client.query(
    "UPDATE players SET credits = credits - 1 WHERE id = $1 AND credits > 0",
    [playerId]
  );
  return rowCount === 1;
}

async function matchIdForPitch(pitchId) {
  const { rows } = await query("SELECT match_id FROM pitches WHERE id = $1", [pitchId]);
  return rows[0]?.match_id;
}

app.post("/api/matches/:matchId/register", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  // Always the signed-in player — never a playerId from the request body.
  const playerId = user.id;
  const { attending } = req.body;
  const status = attending ? "standby" : "not_attending";
  // The match and the player must belong to the SAME organization.
  const { rows: guardRows } = await query(
    `SELECT m.members_can_register, m.one_timers_can_register, m.org_id, m.status AS match_status, p.is_monthly_member, p.credits
     FROM matches m
     JOIN players p ON p.org_id = m.org_id
     WHERE m.id = $1 AND p.id = $2`,
    [matchId, playerId]
  );
  const guard = guardRows[0];
  if (!guard) return res.status(404).json({ error: "מחזור או שחקן לא נמצאו" });
  const orgId = guard.org_id;
  if (["finished", "stats_published"].includes(guard.match_status)) {
    return res.status(400).json({ error: "המשחק כבר הסתיים" });
  }
  // Each audience is gated by its own flag, so "one-timers only" is expressible.
  if (attending) {
    const gate = guard.is_monthly_member ? guard.members_can_register : guard.one_timers_can_register;
    if (!gate) {
      return res.status(guard.members_can_register || guard.one_timers_can_register ? 403 : 400).json({
        error: guard.members_can_register
          ? "ההרשמה פתוחה כרגע למנויים בלבד"
          : guard.one_timers_can_register
            ? "ההרשמה פתוחה כרגע לשחקנים חד־פעמיים בלבד"
            : "ההרשמה למחזור הזה סגורה"
      });
    }
  }
  // A one-timer with a credit (granted earlier from an approved
  // cancellation) spends it here instead of going through payment_pending —
  // the registration is marked paid immediately, same as a monthly member.
  //
  // Concurrency: the player row is locked for the whole transaction, so two
  // registrations racing (two rounds at once, a double tap, a retry) are
  // serialised. The credit is only counted as spent when the conditional
  // decrement actually succeeds — never from a balance read earlier.
  // Lock order everywhere: round, then player.
  const changed = await withClient(async (client) => {
    await lockMatch(client, matchId);
    await client.query("SELECT id FROM players WHERE id = $1 FOR UPDATE", [playerId]);
    const { rows: existingRows } = await client.query(
      "SELECT status, payment_confirmed FROM registrations WHERE org_id = $1 AND match_id = $2 AND player_id = $3",
      [orgId, matchId, playerId]
    );
    const existing = existingRows[0];
    // Repeating the same answer is a no-op: an active registration keeps its
    // place in line and its payment, and a second credit is never spent.
    const active = existing && ["attending", "payment_pending", "standby"].includes(existing.status);
    if (attending ? active : existing?.status === "not_attending") return false;
    const useCredit = attending && !guard.is_monthly_member && await spendCredit(client, playerId);
    await client.query(
      `INSERT INTO registrations (org_id, match_id, player_id, status, payment_confirmed, paid_with_credit)
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT (org_id, match_id, player_id)
       DO UPDATE SET status = EXCLUDED.status, payment_confirmed = EXCLUDED.payment_confirmed, paid_with_credit = EXCLUDED.paid_with_credit,
         requested_at = now(), payment_link_sent_at = NULL, held_on_standby = false, reconfirm_state = NULL`,
      [orgId, matchId, playerId, status, useCredit]
    );
    if (useCredit) {
      await client.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
         VALUES ($1, $2, 'credit_used', 'player', $2, $3)`,
        [orgId, playerId, JSON.stringify({ matchId })]
      );
    }
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, $3, 'registration', $4, $5)`,
      [orgId, playerId, attending ? "player_attending" : "player_not_attending", matchId, JSON.stringify({ status })]
    );
    return { pushes: await rebalanceRegistrationQueue(matchId, { quiet: playerId, db: client }) };
  });
  if (changed) pushRecorded(changed.pushes);
  res.json(await getMatchBundle(matchId, false, orgId, playerId));
}));

// A seat holder leaves the round (self-cancel, or declining a postponed
// date). Inside the caller's transaction, under the round lock: frees any
// team place, tells the staff when a PUBLISHED team is now short (they
// must slot in a replacement — nothing is rebuilt automatically), then
// re-derives the queue. Returns push items for after the commit.
async function leaveRound(client, match, registration, { reason, actorId, reconfirmState = null, notifyStaff = true }) {
  await client.query(
    `UPDATE registrations SET status = 'cancelled', cancellation_reason = $2,
       reconfirm_state = COALESCE($3, reconfirm_state)
     WHERE id = $1`,
    [registration.id, reason, reconfirmState]
  );
  await autoResolveCancellation(client, match, registration, actorId);
  const vacated = await releaseFromTeams(match.id, registration.player_id, client);
  const pushes = [];
  if (vacated.length) {
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, 'player_left_team', 'team', $3, $4)`,
      [match.org_id, actorId, vacated[0].team_id, JSON.stringify({ matchId: match.id, playerId: registration.player_id, vacated })]
    );
    if (match.status === "teams_published" && notifyStaff) {
      const { rows: teamRows } = await client.query(
        "SELECT t.color_name, pi.label FROM teams t JOIN pitches pi ON pi.id = t.pitch_id WHERE t.id = $1",
        [vacated[0].team_id]
      );
      const team = teamRows[0] || {};
      pushes.push(await recordNotification(client, {
        orgId: match.org_id,
        playerIds: await staffIds(client, match.org_id),
        kind: "late_cancel",
        matchId: match.id,
        title: `${registration.full_name} לא מגיע — ${team.color_name || "קבוצה"} חסרה שחקן`,
        body: `${match.title} · ${heDate(match.match_date)}${team.label ? ` · ${team.label}` : ""}. ההרכבים כבר פורסמו: הכניסו מחליף מההמתנה במסך המחזור.`
      }));
    }
  }
  pushes.push(...await rebalanceRegistrationQueue(match.id, { db: client }));
  return pushes;
}

// A cancellation the admin has nothing to decide about is closed on the
// spot, with the reason kept in the activity log. The only decision a
// cancellation review carries is "credit or no credit", so it is closed only
// when there is provably no money involved: not a monthly member, nothing
// paid or paid with a credit, and no payment was ever requested (the seat
// never reached "payment pending", where the player might have paid outside
// the app without the admin confirming it yet). Everything else stays for
// the admin exactly as before.
async function autoResolveCancellation(client, match, registration, actorId) {
  const { rows } = await client.query(
    `SELECT r.payment_confirmed, r.paid_with_credit, r.payment_link_sent_at, r.cancellation_review, p.is_monthly_member
     FROM registrations r JOIN players p ON p.id = r.player_id WHERE r.id = $1`,
    [registration.id]
  );
  const row = rows[0];
  if (!row || row.cancellation_review !== null) return false;
  if (row.is_monthly_member || row.payment_confirmed || row.paid_with_credit || row.payment_link_sent_at) return false;
  const review = "נסגר אוטומטית — לא שולם ולא התבקש תשלום";
  await client.query("UPDATE registrations SET cancellation_review = $2 WHERE id = $1 AND cancellation_review IS NULL", [registration.id, review]);
  await client.query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $2, 'cancellation_auto_resolved', 'registration', $3, $4)`,
    [match.org_id, actorId, registration.id, JSON.stringify({
      matchId: match.id, playerId: registration.player_id, previousStatus: registration.status,
      reason: "not a member, nothing paid, no credit used, no payment requested"
    })]
  );
  return true;
}

// After a postponement with reconfirmation: the player confirms the new
// date, or declines it. Declining leaves the round like a cancellation
// (seat and team place freed) but is marked as caused by the date change, so
// the admin's review shows it isn't the player's doing; payment and credit
// are resolved by the admin as usual — nothing is refunded automatically.
app.post("/api/matches/:matchId/reconfirm", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const attending = req.body.attending === true;
  const outcome = await withClient(async (client) => {
    const match = await lockMatch(client, matchId);
    const { rows } = await client.query(
      "SELECT r.*, p.full_name FROM registrations r JOIN players p ON p.id = r.player_id WHERE r.match_id = $1 AND r.player_id = $2",
      [matchId, user.id]
    );
    const registration = rows[0];
    if (!match || !registration || match.org_id !== registration.org_id) return { status: 404, error: "הרשמה לא נמצאה" };
    if (!registration.reconfirm_state) return { status: 400, error: "לא התבקש אישור מחדש למחזור הזה" };
    if (attending) {
      if (registration.reconfirm_state === "declined") return { status: 400, error: "כבר סימנת שלא תגיע. כדי לחזור — הירשמו שוב" };
      if (registration.reconfirm_state === "pending") {
        await client.query("UPDATE registrations SET reconfirm_state = 'confirmed' WHERE id = $1", [registration.id]);
      }
      return { status: 200, orgId: match.org_id, pushes: [] };
    }
    if (registration.reconfirm_state === "declined" || !["attending", "payment_pending", "standby"].includes(registration.status)) {
      return { status: 200, orgId: match.org_id, pushes: [] };
    }
    const pushes = await leaveRound(client, match, registration, {
      reason: "לא יכול להגיע במועד החדש (המחזור נדחה)", actorId: user.id, reconfirmState: "declined"
    });
    return { status: 200, orgId: match.org_id, pushes };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error });
  pushRecorded(outcome.pushes);
  res.json(await getMatchBundle(matchId, false, outcome.orgId, user.id));
}));

// Have any games been recorded on this round yet? Once they have, a seated
// player can no longer cancel from the app (an admin still can).
async function gamesStarted(db, matchId) {
  const { rows } = await db.query(
    "SELECT 1 FROM game_results g JOIN pitches p ON p.id = g.pitch_id WHERE p.match_id = $1 LIMIT 1",
    [matchId]
  );
  return Boolean(rows[0]);
}

app.post("/api/matches/:matchId/cancel", asyncRoute(async (req, res) => {
  const { matchId } = req.params;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const playerId = user.id;
  const { reason } = req.body;
  const outcome = await withClient(async (client) => {
    const match = await lockMatch(client, matchId);
    const { rows } = await client.query(
      `SELECT r.*, p.full_name FROM registrations r JOIN players p ON p.id = r.player_id
       WHERE r.match_id = $1 AND r.player_id = $2 AND r.org_id = p.org_id`,
      [matchId, playerId]
    );
    const registration = rows[0];
    if (!match || !registration || match.org_id !== registration.org_id) return { status: 404, error: "הרשמה לא נמצאה" };
    if (["finished", "stats_published"].includes(match.status)) {
      return { status: 400, error: "המשחק כבר הסתיים, ואי אפשר לבטל השתתפות" };
    }
    // Already out: a repeated or double-sent cancel changes nothing.
    if (["cancelled", "not_attending"].includes(registration.status)) return { status: 200, orgId: match.org_id, pushes: [] };
    const seated = ["attending", "payment_pending"].includes(registration.status);
    if (seated && await gamesStarted(client, matchId)) {
      return { status: 409, code: "games_started", error: "המשחקים כבר התחילו — אי אפשר לבטל מהאפליקציה. דברו עם המנהל" };
    }
    const pushes = await leaveRound(client, match, registration, { reason: reason || "לא צוינה סיבה", actorId: playerId });
    return { status: 200, orgId: match.org_id, pushes };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
  pushRecorded(outcome.pushes);
  res.json(await getMatchBundle(matchId, false, outcome.orgId, playerId));
}));

// ---- Player-facing monthly subscription signup ----
// Signed-in only, and always for the caller themselves (currentUser), same
// as the match register/cancel routes above.

app.post("/api/subscriptions/:id/signup", asyncRoute(async (req, res) => {
  const { id } = req.params;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const playerId = user.id;
  const { rows: subRows } = await query("SELECT * FROM monthly_subscriptions WHERE id = $1", [id]);
  const subscription = subRows[0];
  if (!subscription) return res.status(404).json({ error: "מנוי לא נמצא" });
  const { rows: playerRows } = await query(
    "SELECT id FROM players WHERE id = $1 AND org_id = $2 AND status = 'active'",
    [playerId, subscription.org_id]
  );
  if (!playerRows[0]) return res.status(404).json({ error: "שחקן לא נמצא" });
  if (subscription.status !== "open") return res.status(400).json({ error: "המנוי לא פתוח להרשמה" });
  await query(
    `INSERT INTO subscription_signups (org_id, subscription_id, player_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (subscription_id, player_id) DO NOTHING`,
    [subscription.org_id, id, playerId]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id)
     VALUES ($1, $2, 'player_subscribe', 'monthly_subscription', $3)`,
    [subscription.org_id, playerId, id]
  );
  res.status(201).json({ ok: true });
}));

app.post("/api/subscriptions/:id/cancel-signup", asyncRoute(async (req, res) => {
  const { id } = req.params;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const playerId = user.id;
  const { rows: signupRows } = await query(
    "SELECT * FROM subscription_signups WHERE subscription_id = $1 AND player_id = $2",
    [id, playerId]
  );
  const signup = signupRows[0];
  if (!signup) return res.status(404).json({ error: "הרשמה לא נמצאה" });
  if (signup.paid) return res.status(400).json({ error: "כבר סומן כשולם. יש לפנות למנהל" });
  await query("DELETE FROM subscription_signups WHERE id = $1", [signup.id]);
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id)
     VALUES ($1, $2, 'player_cancel_subscription_signup', 'monthly_subscription', $3)`,
    [signup.org_id, playerId, id]
  );
  res.json({ ok: true });
}));

// ---- Push notification opt-in ----
// A player can have several subscriptions (phone, laptop, ...) — endpoint is
// globally unique per device/browser, so re-subscribing upserts cleanly.

// A player clearing a notification from their own bell: removes only their
// recipient row. The sent notification (notification_log, the admin's
// history) and every other player's copy stay as they are.
app.delete("/api/notifications/:id", asyncRoute(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).json({ error: "ההתראה לא נמצאה" });
  await query(
    "DELETE FROM notification_recipients WHERE notification_id = $1 AND player_id = $2",
    [req.params.id, user.id]
  );
  res.json({ ok: true });
}));

app.post("/api/push/subscribe", asyncRoute(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const playerId = user.id;
  const { subscription } = req.body;
  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
    return res.status(400).json({ error: "מנוי התראות לא תקין" });
  }
  const { rows: playerRows } = await query("SELECT org_id FROM players WHERE id = $1 AND status = 'active'", [playerId]);
  if (!playerRows[0]) return res.status(404).json({ error: "שחקן לא נמצא" });
  await query(
    `INSERT INTO push_subscriptions (org_id, player_id, endpoint, p256dh, auth, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (endpoint) DO UPDATE SET
       player_id = EXCLUDED.player_id, org_id = EXCLUDED.org_id,
       p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent`,
    [playerRows[0].org_id, playerId, subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth, req.header("user-agent") || null]
  );
  res.status(201).json({ ok: true });
}));

app.post("/api/push/unsubscribe", asyncRoute(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const { endpoint } = req.body;
  if (!endpoint) return res.status(400).json({ error: "חסר endpoint" });
  // Only your own device's subscription.
  await query("DELETE FROM push_subscriptions WHERE endpoint = $1 AND player_id = $2", [endpoint, user.id]);
  res.json({ ok: true });
}));


// ---- Goals and games: one set of rules for the live screen and the admin
// results (D2 / N-F02, A1-16). The score of each side equals its goal
// records; raising a score adds a record (scorer, unknown scorer or own
// goal), lowering it removes a chosen record. Games recorded before D2 may
// carry a score higher than their records ("goals without a record"): those
// are shown as such and can be named later (backfill) — nothing is invented.
const UNDO_WINDOW_MS = 15 * 60 * 1000;

// One side's score ±1; a game that is no longer level loses its shoot-out winner.
async function shiftScore(client, gameId, teamId, delta) {
  const { rows } = await client.query(
    `UPDATE game_results SET
       team_a_goals = GREATEST(0, team_a_goals + CASE WHEN team_a_id = $2 THEN $3::int ELSE 0 END),
       team_b_goals = GREATEST(0, team_b_goals + CASE WHEN team_b_id = $2 THEN $3::int ELSE 0 END)
     WHERE id = $1 RETURNING *`,
    [gameId, teamId, delta]
  );
  if (rows[0].penalty_winner_id && rows[0].team_a_goals !== rows[0].team_b_goals) {
    const { rows: cleared } = await client.query("UPDATE game_results SET penalty_winner_id = NULL WHERE id = $1 RETURNING *", [gameId]);
    return cleared[0];
  }
  return rows[0];
}

const sideScore = (game, teamId) => (teamId === game.team_a_id ? game.team_a_goals : game.team_b_goals);
async function recordsFor(client, gameId, teamId) {
  const { rows } = await client.query("SELECT COUNT(*)::int AS n FROM goal_events WHERE game_id = $1 AND team_id = $2", [gameId, teamId]);
  return rows[0].n;
}

// Caller holds the pitch lock and the game row. Removing a record lowers its
// side's score — unless it was an extra record beyond the score (old data),
// which then only disappears. The removal keeps everything undo needs.
async function removeGoalLocked(client, { game, goalId, orgId, actorId, matchId, via }) {
  const { rows } = await client.query("SELECT * FROM goal_events WHERE id = $1 AND game_id = $2", [goalId, game.id]);
  const goal = rows[0];
  if (!goal) return { status: 200, alreadyGone: true, game };
  const lowered = (await recordsFor(client, game.id, goal.team_id)) <= sideScore(game, goal.team_id);
  await client.query("DELETE FROM goal_events WHERE id = $1", [goalId]);
  const updated = lowered ? await shiftScore(client, game.id, goal.team_id, -1) : game;
  const { rows: audit } = await client.query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
     VALUES ($1, $2, 'goal_removed', 'goal', $3, $4, $5) RETURNING id`,
    [orgId, actorId, goalId,
      JSON.stringify({ goal, penaltyWinnerId: game.penalty_winner_id, score: [game.team_a_goals, game.team_b_goals] }),
      JSON.stringify({ matchId, gameId: game.id, lowered, via, score: [updated.team_a_goals, updated.team_b_goals] })]
  );
  return { status: 200, game: updated, removed: goal, undoId: audit[0].id };
}

// Undo of one removal: puts back the same record (same id, scorer, assist,
// team, time), the score it lowered and the shoot-out winner it cleared (if
// the game is level again). Exactly once: a second undo finds the goal back
// (no-op); an undo of an older removal after the goal was removed again is
// refused. Other changes made meanwhile are left as they are.
async function restoreGoalLocked(client, { game, goalId, undoId, orgId, actorId, matchId, via }) {
  if (!undoId || !/^[0-9a-f-]{36}$/.test(String(undoId))) return { status: 400, error: "חסר מזהה לביטול" };
  const { rows: found } = await client.query(
    "SELECT * FROM audit_log WHERE id = $1 AND org_id = $2 AND action = 'goal_removed' AND entity_id = $3",
    [undoId, orgId, goalId]
  );
  const removal = found[0];
  if (!removal) return { status: 404, error: "אין מה לבטל" };
  const { rows: exists } = await client.query("SELECT 1 FROM goal_events WHERE id = $1", [goalId]);
  if (exists[0]) return { status: 200, game, existing: true };
  // Compared inside the database (JS dates drop the microseconds, which
  // made a removal look "later" than itself).
  const { rows: later } = await client.query(
    `SELECT 1 FROM audit_log WHERE org_id = $1 AND action = 'goal_removed' AND entity_id = $2 AND id <> $3
       AND created_at > (SELECT created_at FROM audit_log WHERE id = $3)`,
    [orgId, goalId, undoId]
  );
  if (later[0]) return { status: 409, error: "השער נמחק שוב מאוחר יותר — המסך התעדכן", code: "conflict" };
  const { rows: age } = await client.query("SELECT EXTRACT(EPOCH FROM now() - $1::timestamptz) * 1000 AS ms", [removal.created_at]);
  if (Number(age[0].ms) > UNDO_WINDOW_MS) return { status: 409, error: "עבר יותר מדי זמן לביטול — הוסיפו את השער מחדש", code: "undo_expired" };
  const goal = removal.before_value.goal;
  if (goal.game_id !== game.id) return { status: 409, error: "השער שייך למשחק אחר" };
  const { rows: team } = await client.query("SELECT 1 FROM teams WHERE id = $1 AND id IN ($2, $3)", [goal.team_id, game.team_a_id, game.team_b_id]);
  if (!team[0]) return { status: 409, error: "הקבוצות במשחק השתנו — הוסיפו את השער מחדש" };
  await client.query(
    `INSERT INTO goal_events (id, org_id, game_id, scorer_id, assist_id, team_id, own_goal, unknown_scorer, client_key, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10::timestamptz, now()))
     ON CONFLICT (id) DO NOTHING`,
    [goal.id, goal.org_id, goal.game_id, goal.scorer_id, goal.assist_id, goal.team_id, Boolean(goal.own_goal), Boolean(goal.unknown_scorer), goal.client_key, goal.created_at || null]
  );
  let updated = removal.after_value?.lowered === false ? game : await shiftScore(client, game.id, goal.team_id, 1);
  const pen = removal.before_value.penaltyWinnerId;
  if (pen && !updated.penalty_winner_id && updated.team_a_goals === updated.team_b_goals && [updated.team_a_id, updated.team_b_id].includes(pen)) {
    const { rows } = await client.query("UPDATE game_results SET penalty_winner_id = $2 WHERE id = $1 RETURNING *", [game.id, pen]);
    updated = rows[0];
  }
  await client.query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $2, 'goal_restored', 'goal', $3, $4)`,
    [orgId, actorId, goalId, JSON.stringify({ matchId, gameId: game.id, undoId, via, score: [updated.team_a_goals, updated.team_b_goals] })]
  );
  return { status: 200, game: updated };
}

// Caller holds the pitch lock. The game and its goals are kept in the
// activity log before they go.
async function deleteGameLocked(client, { gameId, pitchId, orgId, actorId, matchId }) {
  const { rows } = await client.query("SELECT * FROM game_results WHERE id = $1 AND pitch_id = $2 AND org_id = $3", [gameId, pitchId, orgId]);
  if (!rows[0]) return false;
  const { rows: goals } = await client.query("SELECT * FROM goal_events WHERE game_id = $1 ORDER BY created_at", [gameId]);
  await client.query("DELETE FROM game_results WHERE id = $1", [gameId]);
  await client.query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
     VALUES ($1, $2, 'admin_delete_game', 'game', $3, $4, $5)`,
    [orgId, actorId, gameId, JSON.stringify({ game: rows[0], goals }), JSON.stringify({ matchId, goals: goals.length })]
  );
  return true;
}

// Admin results routes: the game, locked together with its pitch (the same
// lock the live screen takes), and its round.
async function lockGameForAdmin(client, gameId, orgId) {
  const { rows: found } = await client.query(
    `SELECT g.pitch_id, p.match_id, m.status AS match_status FROM game_results g
     JOIN pitches p ON p.id = g.pitch_id JOIN matches m ON m.id = p.match_id
     WHERE g.id = $1 AND g.org_id = $2`,
    [gameId, orgId]
  );
  if (!found[0]) return null;
  await client.query("SELECT id FROM pitches WHERE id = $1 FOR UPDATE", [found[0].pitch_id]);
  const { rows } = await client.query("SELECT * FROM game_results WHERE id = $1 FOR UPDATE", [gameId]);
  return rows[0] ? { game: rows[0], matchId: found[0].match_id, matchStatus: found[0].match_status } : null;
}

// ---- Player-recorded results ----
// A player may record results only for a pitch they are actually on — checked
// here, not just hidden in the UI, same principle as the results/goals
// withheld from getMatchBundle above until an admin publishes them. This is
// deliberately separate from that shared bundle: it always shows the ONE
// pitch's own games regardless of match.status (as long as it's currently
// playable), without touching the broader "nothing leaks before publish"
// behavior everyone else's bundle relies on.
async function pitchForResultEntry(pitchId, user) {
  const { rows } = await query(
    `SELECT p.*, m.status AS match_status
     FROM pitches p JOIN matches m ON m.id = p.match_id
     WHERE p.id = $1 AND p.org_id = $2`,
    [pitchId, user.org_id]
  );
  const pitch = rows[0];
  if (!pitch) return null;
  // Only while the match is actually being (or was just) played — not before
  // lineups exist, and not once an admin has already published final stats.
  if (!["teams_published", "finished"].includes(pitch.match_status)) return null;
  if (requireRole(user, ["admin", "stats_admin"])) return pitch;
  const { rows: memberRows } = await query(
    `SELECT 1 FROM team_players tp JOIN teams t ON t.id = tp.team_id
     WHERE t.pitch_id = $1 AND tp.player_id = $2`,
    [pitchId, user.id]
  );
  return memberRows[0] ? pitch : null;
}

// Once a match is marked finished, its pitch's games can still be read here
// but no longer changed — by anyone. Corrections go through the admin
// results routes (/api/admin/games/...), which this doesn't touch.
function resultsLockedFor(pitch) {
  return pitch.match_status === "finished";
}

// The scoreline is never typed in — it's always exactly the goal_events
// count, recomputed after every add/remove so game_results.team_a_goals /
// team_b_goals (what everything else already reads) stays in sync.
async function recomputeGameScore(client, gameId) {
  const { rows: gameRows } = await client.query("SELECT team_a_id, team_b_id FROM game_results WHERE id = $1", [gameId]);
  const game = gameRows[0];
  if (!game) return null;
  const { rows: counts } = await client.query(
    "SELECT team_id, COUNT(*)::int AS goals FROM goal_events WHERE game_id = $1 GROUP BY team_id",
    [gameId]
  );
  const byTeam = Object.fromEntries(counts.map((row) => [row.team_id, row.goals]));
  const { rows } = await client.query(
    // A goal that breaks the tie also cancels any shoot-out winner.
    `UPDATE game_results SET team_a_goals = $2::int, team_b_goals = $3::int,
       penalty_winner_id = CASE WHEN $2::int = $3::int THEN penalty_winner_id END
     WHERE id = $1 RETURNING *`,
    [gameId, byTeam[game.team_a_id] || 0, byTeam[game.team_b_id] || 0]
  );
  return rows[0];
}

app.get("/api/pitches/:pitchId/games", asyncRoute(async (req, res) => {
  const { pitchId } = req.params;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const pitch = await pitchForResultEntry(pitchId, user);
  if (!pitch) return res.status(403).json({ error: "אין הרשאה לתעד תוצאות למגרש הזה" });
  const [teams, games, goals] = await Promise.all([
    query(
      `SELECT t.id, t.color_name, t.color_hex,
        COALESCE(json_agg(json_build_object('id', p.id, 'full_name', p.full_name) ORDER BY p.full_name)
          FILTER (WHERE p.id IS NOT NULL), '[]') AS players
       FROM teams t
       LEFT JOIN team_players tp ON tp.team_id = t.id
       LEFT JOIN players p ON p.id = tp.player_id
       WHERE t.pitch_id = $1
       GROUP BY t.id, t.sort_order
       ORDER BY t.sort_order`,
      [pitchId]
    ),
    query("SELECT * FROM game_results WHERE pitch_id = $1 ORDER BY sort_order", [pitchId]),
    query(
      `SELECT ge.*, ${SCORER_NAME_SQL} AS scorer_name, assist.full_name AS assist_name
       FROM goal_events ge
       LEFT JOIN players scorer ON scorer.id = ge.scorer_id
       LEFT JOIN players assist ON assist.id = ge.assist_id
       WHERE ge.game_id IN (SELECT id FROM game_results WHERE pitch_id = $1)
       ORDER BY ge.created_at, ge.id`,
      [pitchId]
    )
  ]);
  res.json({
    pitch: { id: pitch.id, label: pitch.label },
    match: { id: pitch.match_id, status: pitch.match_status },
    teams: teams.rows,
    games: games.rows,
    goals: goals.rows
  });
}));

app.post("/api/pitches/:pitchId/games", asyncRoute(async (req, res) => {
  const { pitchId } = req.params;
  const { teamAId, teamBId } = req.body;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const pitch = await pitchForResultEntry(pitchId, user);
  if (!pitch) return res.status(403).json({ error: "אין הרשאה לתעד תוצאות למגרש הזה" });
  if (resultsLockedFor(pitch)) return res.status(403).json({ error: "המשחק הסתיים, ותיעוד התוצאות נסגר" });
  if (!teamAId || !teamBId || teamAId === teamBId) {
    return res.status(400).json({ error: "יש לבחור שתי קבוצות שונות" });
  }
  const { rows: teamRows } = await query(
    "SELECT id FROM teams WHERE pitch_id = $1 AND id = ANY($2::uuid[])",
    [pitchId, [teamAId, teamBId]]
  );
  if (teamRows.length !== 2) return res.status(400).json({ error: "הקבוצות חייבות להיות מהמגרש הזה" });
  // Several phones record the same pitch. Every live client must say which
  // game it is continuing from (afterGameId: the newest game it shows, or
  // null for the first game) — the server refuses a request without it, so
  // no client can bypass the check. Under the pitch lock:
  //  - clientKey already used on this pitch → the game it created (a retry
  //    or double send), never a second game;
  //  - afterGameId isn't the pitch's newest game → 409: another phone
  //    started a game meanwhile; the caller refreshes instead of duplicating.
  // A legitimate new game between the same two teams is always allowed: it
  // just has to be started from the current game.
  if (!Object.prototype.hasOwnProperty.call(req.body, "afterGameId")) {
    return res.status(428).json({ error: OUTDATED_CLIENT_ERROR, code: "client_outdated" });
  }
  const clientKey = typeof req.body.clientKey === "string" && req.body.clientKey ? req.body.clientKey.slice(0, 80) : null;
  const outcome = await withClient(async (client) => {
    await client.query("SELECT id FROM pitches WHERE id = $1 FOR UPDATE", [pitchId]);
    if (clientKey) {
      const { rows: same } = await client.query("SELECT * FROM game_results WHERE pitch_id = $1 AND client_key = $2", [pitchId, clientKey]);
      if (same[0]) return { status: 200, game: same[0], existing: true };
    }
    const { rows: latestRows } = await client.query(
      "SELECT * FROM game_results WHERE pitch_id = $1 ORDER BY sort_order DESC LIMIT 1",
      [pitchId]
    );
    const latest = latestRows[0];
    if ((latest?.id || null) !== (req.body.afterGameId || null)) return { status: 409, game: latest || null };
    // Kicking off the next game ends the previous one.
    if (latest && !latest.ended_at) await client.query("UPDATE game_results SET ended_at = now() WHERE id = $1", [latest.id]);
    const { rows } = await client.query(
      `INSERT INTO game_results (org_id, pitch_id, team_a_id, team_b_id, sort_order, client_key)
       VALUES ($1, $2, $3, $4, COALESCE((SELECT MAX(sort_order) FROM game_results WHERE pitch_id = $2), 0) + 1, $5)
       RETURNING *`,
      [user.org_id, pitchId, teamAId, teamBId, clientKey]
    );
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, 'player_add_game', 'game', $3, $4)`,
      [user.org_id, user.id, rows[0].id, JSON.stringify(rows[0])]
    );
    return { status: 201, game: rows[0] };
  });
  if (outcome.status === 409) {
    return res.status(409).json({ error: "משחק חדש כבר התחיל במגרש הזה מטלפון אחר — המסך התעדכן", code: "game_started", game: outcome.game });
  }
  res.status(outcome.status).json({ game: outcome.game, existing: Boolean(outcome.existing) });
}));

// Deleting a game from the live screen: an in-app confirmation (A1-17) in
// the client; the server keeps a snapshot of the game and its goals in the
// activity log, so what was removed stays on record.
app.delete("/api/pitches/:pitchId/games/:gameId", asyncRoute(async (req, res) => {
  const { pitchId, gameId } = req.params;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const pitch = await pitchForResultEntry(pitchId, user);
  if (!pitch) return res.status(403).json({ error: "אין הרשאה לתעד תוצאות למגרש הזה" });
  if (resultsLockedFor(pitch)) return res.status(403).json({ error: "המשחק הסתיים, ותיעוד התוצאות נסגר" });
  await withClient(async (client) => {
    await client.query("SELECT id FROM pitches WHERE id = $1 FOR UPDATE", [pitchId]);
    await deleteGameLocked(client, { gameId, pitchId, orgId: user.org_id, actorId: user.id, matchId: pitch.match_id });
  });
  res.json({ ok: true });
}));

// Live screen: a level game decided on penalties — name the shoot-out
// winner (or clear it with null). Same who-may-record rules as goals.
app.patch("/api/pitches/:pitchId/games/:gameId", asyncRoute(async (req, res) => {
  const { pitchId, gameId } = req.params;
  const { penaltyWinnerId } = req.body;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const pitch = await pitchForResultEntry(pitchId, user);
  if (!pitch) return res.status(403).json({ error: "אין הרשאה לתעד תוצאות למגרש הזה" });
  if (resultsLockedFor(pitch)) return res.status(403).json({ error: "המשחק הסתיים, ותיעוד התוצאות נסגר" });
  const { rows: gameRows } = await query("SELECT * FROM game_results WHERE id = $1 AND pitch_id = $2", [gameId, pitchId]);
  const game = gameRows[0];
  if (!game) return res.status(404).json({ error: "משחק לא נמצא" });
  if (penaltyWinnerId) {
    if (game.team_a_goals !== game.team_b_goals) return res.status(400).json({ error: "הכרעה בפנדלים אפשרית רק בתיקו" });
    if (![game.team_a_id, game.team_b_id].includes(penaltyWinnerId)) {
      return res.status(400).json({ error: "המנצחת בפנדלים חייבת להיות אחת משתי הקבוצות" });
    }
  }
  const { rows } = await query(
    "UPDATE game_results SET penalty_winner_id = $2 WHERE id = $1 RETURNING *",
    [gameId, penaltyWinnerId || null]
  );
  await query(
    `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
     VALUES ($1, $2, 'set_penalty_winner', 'game', $3, $4)`,
    [user.org_id, user.id, gameId, JSON.stringify({ penaltyWinnerId: penaltyWinnerId || null })]
  );
  res.json({ game: rows[0] });
}));

app.post("/api/pitches/:pitchId/games/:gameId/goals", asyncRoute(async (req, res) => {
  const { pitchId, gameId } = req.params;
  const { scorerId, assistId, ownGoal, teamId } = req.body;
  // D2: a goal whose scorer isn't known still counts for the score (never
  // for a player's statistics); it names only the team, like an own goal.
  const unknown = !ownGoal && req.body.unknown === true;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const pitch = await pitchForResultEntry(pitchId, user);
  if (!pitch) return res.status(403).json({ error: "אין הרשאה לתעד תוצאות למגרש הזה" });
  if (resultsLockedFor(pitch)) return res.status(403).json({ error: "המשחק הסתיים, ותיעוד התוצאות נסגר" });
  // An own goal / unknown-scorer goal names only the team it counts for.
  if (ownGoal || unknown ? !teamId : !scorerId) {
    return res.status(400).json({ error: ownGoal || unknown ? "יש לבחור קבוצה" : "יש לבחור כובש" });
  }
  if (!ownGoal && assistId && assistId === scorerId) {
    return res.status(400).json({ error: "כובש לא יכול לבשל לעצמו" });
  }
  const { rows: gameRows } = await query("SELECT * FROM game_results WHERE id = $1 AND pitch_id = $2", [gameId, pitchId]);
  const game = gameRows[0];
  if (!game) return res.status(404).json({ error: "משחק לא נמצא" });
  // Every client must state its intent: expectLatest (a goal in the game
  // being played — refused with 409 if another phone has started a newer
  // game meanwhile) or backfill (deliberately adding to an earlier game the
  // player opened, as the classic app allows). A request with neither is
  // refused, so no client can silently put a goal into an old game. The
  // check runs again under the pitch lock below, so a kick-off racing this
  // goal can't slip between.
  const expectLatest = req.body.expectLatest === true;
  if (!expectLatest && req.body.backfill !== true) {
    return res.status(428).json({ error: OUTDATED_CLIENT_ERROR, code: "client_outdated" });
  }
  const goalKey = typeof req.body.clientKey === "string" && req.body.clientKey ? req.body.clientKey.slice(0, 80) : null;
  // A goal "in the game being played" must go into the pitch's newest game,
  // and only while it hasn't been ended (by this or another phone).
  const staleGame = async (db) => {
    if (!expectLatest) return null;
    const { rows } = await db.query("SELECT id, ended_at FROM game_results WHERE pitch_id = $1 ORDER BY sort_order DESC LIMIT 1", [pitchId]);
    if (rows[0]?.id !== gameId) return "stale";
    return rows[0].ended_at ? "ended" : null;
  };
  const staleErrors = {
    stale: { error: "התחיל משחק חדש במגרש מטלפון אחר — השער לא נשמר. המסך התעדכן, נסו שוב", code: "stale_game" },
    ended: { error: "המשחק הזה כבר הסתיים — השער לא נשמר. אם הוא הסתיים בטעות: ״חזרה למשחק״", code: "game_ended" }
  };
  let creditedTeamId;
  if (ownGoal || unknown) {
    if (teamId !== game.team_a_id && teamId !== game.team_b_id) {
      return res.status(400).json({ error: "הקבוצה חייבת להיות אחת משתי הקבוצות במשחק" });
    }
    creditedTeamId = teamId;
  } else {
    // The scorer's own team gets the goal.
    const { rows: scorerTeamRows } = await query(
      "SELECT team_id FROM team_players WHERE player_id = $1 AND team_id = ANY($2::uuid[])",
      [scorerId, [game.team_a_id, game.team_b_id]]
    );
    creditedTeamId = scorerTeamRows[0]?.team_id;
    if (!creditedTeamId) return res.status(400).json({ error: "הכובש חייב להיות באחת משתי הקבוצות" });
  }
  const result = await withClient(async (client) => {
    await client.query("SELECT id FROM pitches WHERE id = $1 FOR UPDATE", [pitchId]);
    // The same goal sent twice (retry after a timeout, double send) is
    // recorded once.
    if (goalKey) {
      const { rows: same } = await client.query("SELECT * FROM goal_events WHERE game_id = $1 AND client_key = $2", [gameId, goalKey]);
      if (same[0]) {
        const { rows: current } = await client.query("SELECT * FROM game_results WHERE id = $1", [gameId]);
        return { goal: same[0], updatedGame: current[0], existing: true };
      }
    }
    const stale = await staleGame(client);
    if (stale) return { stale };
    const { rows: goalRows } = await client.query(
      `INSERT INTO goal_events (org_id, game_id, scorer_id, assist_id, team_id, own_goal, unknown_scorer, client_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [user.org_id, gameId, ownGoal || unknown ? null : scorerId, ownGoal || unknown ? null : (assistId || null), creditedTeamId, Boolean(ownGoal), unknown, goalKey]
    );
    const updated = await recomputeGameScore(client, gameId);
    return { goal: goalRows[0], updatedGame: updated };
  });
  if (result.stale) return res.status(409).json(staleErrors[result.stale]);
  res.status(result.existing ? 200 : 201).json({ goal: result.goal, game: result.updatedGame, existing: Boolean(result.existing) });
}));

// Removing a goal: the score updates at once and the removal can be undone
// (A1-16) — the goal, scorer, assist, team and the shoot-out winner it may
// have cleared are kept with the removal, and "undo" puts back exactly that.
// A repeated removal (retry, two phones) is a no-op that says so.
app.delete("/api/pitches/:pitchId/games/:gameId/goals/:goalId", asyncRoute(async (req, res) => {
  const { pitchId, gameId, goalId } = req.params;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const pitch = await pitchForResultEntry(pitchId, user);
  if (!pitch) return res.status(403).json({ error: "אין הרשאה לתעד תוצאות למגרש הזה" });
  if (resultsLockedFor(pitch)) return res.status(403).json({ error: "המשחק הסתיים, ותיעוד התוצאות נסגר" });
  const outcome = await withClient(async (client) => {
    await client.query("SELECT id FROM pitches WHERE id = $1 FOR UPDATE", [pitchId]);
    const { rows } = await client.query("SELECT * FROM game_results WHERE id = $1 AND pitch_id = $2 FOR UPDATE", [gameId, pitchId]);
    if (!rows[0]) return { status: 404, error: "המשחק לא נמצא — אולי נמחק מטלפון אחר" };
    return removeGoalLocked(client, { game: rows[0], goalId, orgId: user.org_id, actorId: user.id, matchId: pitch.match_id, via: "live" });
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error });
  res.json({ game: outcome.game, removed: outcome.removed || null, undoId: outcome.undoId || null, alreadyGone: Boolean(outcome.alreadyGone) });
}));

app.post("/api/pitches/:pitchId/games/:gameId/goals/:goalId/restore", asyncRoute(async (req, res) => {
  const { pitchId, gameId, goalId } = req.params;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const pitch = await pitchForResultEntry(pitchId, user);
  if (!pitch) return res.status(403).json({ error: "אין הרשאה לתעד תוצאות למגרש הזה" });
  if (resultsLockedFor(pitch)) return res.status(403).json({ error: "המשחק הסתיים, ותיעוד התוצאות נסגר — תיקון דרך התוצאות" });
  const outcome = await withClient(async (client) => {
    await client.query("SELECT id FROM pitches WHERE id = $1 FOR UPDATE", [pitchId]);
    const { rows } = await client.query("SELECT * FROM game_results WHERE id = $1 AND pitch_id = $2 FOR UPDATE", [gameId, pitchId]);
    if (!rows[0]) return { status: 409, error: "המשחק נמחק בינתיים — אין לאן להחזיר את השער" };
    return restoreGoalLocked(client, { game: rows[0], goalId, undoId: req.body?.undoId, orgId: user.org_id, actorId: user.id, matchId: pitch.match_id, via: "live" });
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
  res.json({ game: outcome.game, existing: Boolean(outcome.existing) });
}));

// Ending a game on the live screen: from then on a goal from any phone that
// still shows it is refused (409), until someone deliberately reopens it.
// Starting the next game ends the previous one too. Both idempotent.
app.post("/api/pitches/:pitchId/games/:gameId/end", asyncRoute(async (req, res) => {
  const { pitchId, gameId } = req.params;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const pitch = await pitchForResultEntry(pitchId, user);
  if (!pitch) return res.status(403).json({ error: "אין הרשאה לתעד תוצאות למגרש הזה" });
  if (resultsLockedFor(pitch)) return res.status(403).json({ error: "המשחק הסתיים, ותיעוד התוצאות נסגר" });
  const endedBy = ["time", "two_goals"].includes(req.body?.endedBy) ? req.body.endedBy : null;
  const game = await withClient(async (client) => {
    await client.query("SELECT id FROM pitches WHERE id = $1 FOR UPDATE", [pitchId]);
    const { rows: cur } = await client.query("SELECT * FROM game_results WHERE id = $1 AND pitch_id = $2", [gameId, pitchId]);
    if (!cur[0]) return null;
    if (cur[0].ended_at) return cur[0];
    const { rows } = await client.query(
      "UPDATE game_results SET ended_at = now(), ended_by = COALESCE($2, ended_by) WHERE id = $1 RETURNING *",
      [gameId, endedBy]
    );
    {
      await client.query(
        `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
         VALUES ($1, $2, 'game_ended', 'game', $3, $4)`,
        [user.org_id, user.id, gameId, JSON.stringify({ matchId: pitch.match_id, score: [rows[0].team_a_goals, rows[0].team_b_goals], endedBy: rows[0].ended_by })]
      );
    }
    return rows[0];
  });
  if (!game) return res.status(404).json({ error: "המשחק לא נמצא — אולי נמחק מטלפון אחר" });
  res.json({ game });
}));

app.post("/api/pitches/:pitchId/games/:gameId/reopen", asyncRoute(async (req, res) => {
  const { pitchId, gameId } = req.params;
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const pitch = await pitchForResultEntry(pitchId, user);
  if (!pitch) return res.status(403).json({ error: "אין הרשאה לתעד תוצאות למגרש הזה" });
  if (resultsLockedFor(pitch)) return res.status(403).json({ error: "המשחק הסתיים, ותיעוד התוצאות נסגר" });
  const outcome = await withClient(async (client) => {
    await client.query("SELECT id FROM pitches WHERE id = $1 FOR UPDATE", [pitchId]);
    const { rows: latest } = await client.query("SELECT id FROM game_results WHERE pitch_id = $1 ORDER BY sort_order DESC LIMIT 1", [pitchId]);
    if (latest[0]?.id !== gameId) return { status: 409, error: "כבר התחיל משחק אחרי המשחק הזה — תיקונים בו נעשים דרך התוצאות" };
    const { rows } = await client.query("UPDATE game_results SET ended_at = NULL WHERE id = $1 RETURNING *", [gameId]);
    await client.query(
      `INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, after_value)
       VALUES ($1, $2, 'game_reopened', 'game', $3, $4)`,
      [user.org_id, user.id, gameId, JSON.stringify({ matchId: pitch.match_id })]
    );
    return { status: 200, game: rows[0] };
  });
  if (outcome.status !== 200) return res.status(outcome.status).json({ error: outcome.error });
  res.json({ game: outcome.game });
}));

app.get("/api/players/:playerId/stats", asyncRoute(async (req, res) => {
  const { playerId } = req.params;
  // Signed-in members only, and only for players in the caller's own club.
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "נדרשת התחברות" });
  const { rows: ownerRows } = await query("SELECT org_id FROM players WHERE id = $1", [playerId]);
  if (!ownerRows[0]) return res.status(404).json({ error: "שחקן לא נמצא" });
  const orgId = ownerRows[0].org_id;
  if (orgId !== user.org_id) {
    const { rows: shared } = await query(
      "SELECT 1 FROM player_organizations WHERE player_id = $1 AND org_id = $2 AND status = 'active'",
      [playerId, user.org_id]
    );
    if (!shared.length) return res.status(404).json({ error: "שחקן לא נמצא" });
  }
  const [player, goals, assists, appearances, history] = await Promise.all([
    query(`SELECT ${playerFields} FROM players WHERE id = $1 AND org_id = $2`, [playerId, orgId]),
    query("SELECT COUNT(*)::int AS count FROM goal_events WHERE scorer_id = $1 AND org_id = $2 AND NOT own_goal", [playerId, orgId]),
    query("SELECT COUNT(*)::int AS count FROM goal_events WHERE assist_id = $1 AND org_id = $2", [playerId, orgId]),
    query("SELECT COUNT(*)::int AS count FROM team_players WHERE player_id = $1 AND org_id = $2", [playerId, orgId]),
    query(
      // m.id rides along so a history row can link to that fixture's full
      // stats (GET /api/matches/:matchId/bundle) — see PlayerStatsModal.
      `SELECT m.id AS match_id, m.title, m.match_date, pi.label, t.color_name, t.color_hex,
        COUNT(ge.id) FILTER (WHERE ge.scorer_id = $1)::int AS goals,
        COUNT(ge.id) FILTER (WHERE ge.assist_id = $1)::int AS assists
       FROM team_players tp
       JOIN teams t ON t.id = tp.team_id
       JOIN pitches pi ON pi.id = t.pitch_id
       JOIN matches m ON m.id = pi.match_id
       LEFT JOIN goal_events ge ON ge.team_id = t.id AND (ge.scorer_id = $1 OR ge.assist_id = $1)
       WHERE tp.player_id = $1 AND tp.org_id = $2
       GROUP BY m.id, m.title, m.match_date, pi.label, t.color_name, t.color_hex
       ORDER BY m.match_date DESC`,
      [playerId, orgId]
    )
  ]);
  res.json({
    player: player.rows[0],
    totals: {
      goals: goals.rows[0].count,
      assists: assists.rows[0].count,
      appearances: appearances.rows[0].count
    },
    history: history.rows
  });
}));

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: error.message });
});

// This app has no cron/worker process (pm2 only runs the api+web
// processes) — a scheduled or recurring notification's "is it due yet"
// check happens right here, in-process, once a minute. Adding the interval
// to the row's OWN next_send_at (not to now()) after each send keeps a
// recurring schedule's cadence exact rather than drifting by however late
// a given tick happened to run.
let notificationSchedulerRunning = false;
async function processScheduledNotifications() {
  if (notificationSchedulerRunning) return;
  notificationSchedulerRunning = true;
  try {
    const { rows: due } = await query(
      "SELECT * FROM scheduled_notifications WHERE active = true AND next_send_at <= now()"
    );
    for (const row of due) {
      try {
        // Claim this occurrence first (conditional on the exact due time), so
        // two API processes or an overlapping tick can never send it twice.
        // A send that fails after the claim is not retried: a missed
        // reminder is better than a duplicate one.
        const { rowCount } = await query(
          `UPDATE scheduled_notifications SET
             next_send_at = CASE WHEN repeat_every_hours IS NOT NULL THEN next_send_at + (repeat_every_hours || ' hours')::interval ELSE next_send_at END,
             active = repeat_every_hours IS NOT NULL,
             last_sent_at = now()
           WHERE id = $1 AND active AND next_send_at = $2`,
          [row.id, row.next_send_at]
        );
        if (!rowCount) continue;
        const players = await resolveNotificationAudience(row.org_id, row.audience_type, row.audience_params);
        if (players.length) {
          await deliverNotification(
            row.org_id, row.sender_id, players, row.title, row.body,
            row.audience_type, row.audience_label, "scheduled_send_notification"
          );
        }
      } catch (error) {
        // One bad row (e.g. a stale audience reference) shouldn't block
        // every other due notification in the same tick.
        console.error("scheduled notification failed", row.id, error);
      }
    }
  } finally {
    notificationSchedulerRunning = false;
  }
}
setInterval(processScheduledNotifications, 60_000);
setInterval(processSubscriptionDeadlines, Number(process.env.SUBSCRIPTION_DEADLINE_TICK_MS) || 60_000);
setTimeout(processSubscriptionDeadlines, 2_000);
setInterval(processDelayedPushes, Math.min(60_000, Math.max(500, Math.floor(QUEUE_PUSH_DELAY_MS / 4))));

app.listen(port, "0.0.0.0", () => {
  console.log(`SQUADIO API listening on http://0.0.0.0:${port}`);
});
