// Small, dependency-free security helpers (release preparation, 2026-12-08).
// In-memory on purpose: production runs exactly one API process (see
// docs/PRODUCTION_RELEASE_PLAN.md). A restart clears the counters, which is
// acceptable — every limit is a short temporary window, never a lockout.

// Counts events per key inside a fixed window. `blocked(key)` is true once
// `max` events were counted in the current window; the block ends by itself
// when the window does (no permanent lockout, nothing stored in the database).
export function createLimiter({ windowMs, max }) {
  const entries = new Map();
  const live = (key, now = Date.now()) => {
    const entry = entries.get(key);
    if (entry && entry.resetAt > now) return entry;
    if (entry) entries.delete(key);
    return null;
  };
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of entries) if (entry.resetAt <= now) entries.delete(key);
  }, Math.min(windowMs, 5 * 60_000));
  sweep.unref?.();
  return {
    hit(key) {
      const now = Date.now();
      const entry = live(key, now) || { count: 0, resetAt: now + windowMs };
      entry.count += 1;
      entries.set(key, entry);
      return entry.count;
    },
    blocked: (key) => (live(key)?.count || 0) >= max,
    // Seconds until the window of `key` ends (for Retry-After).
    retryAfter: (key) => Math.max(1, Math.ceil(((live(key)?.resetAt || Date.now()) - Date.now()) / 1000)),
    reset: (key) => entries.delete(key)
  };
}

// The real image type from the file's first bytes — never from the file
// name or the browser-supplied Content-Type, which the uploader controls.
export function detectImageType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  const head6 = buffer.toString("latin1", 0, 6);
  if (head6 === "GIF87a" || head6 === "GIF89a") return "gif";
  if (buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

// Uploaded avatars are stored only under server-generated names.
export const UPLOAD_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp|gif)$/;

// What a profile photo may point at: a photo uploaded to this server (stored
// relative, or absolute on one of `ownHosts`), or the default generated
// avatar. Anything else (another site, data:, javascript:) is refused.
export function acceptableAvatarUrl(value, ownHosts) {
  const text = String(value);
  if (/^https:\/\/i\.pravatar\.cc\/[\w./?=&%-]*$/.test(text)) return true;
  const match = /^(?:https?:\/\/([^/\s?#]+))?\/api\/uploads\/([^/?#\s]+)$/.exec(text);
  if (!match || !UPLOAD_NAME.test(match[2])) return false;
  return !match[1] || ownHosts.some((host) => host && host.toLowerCase() === match[1].toLowerCase());
}

// Which proxies may tell us the client's address (X-Forwarded-For): only the
// host itself and Docker's bridge networks — that is where the host nginx
// reaches the API container from (verified: requests through 127.0.0.1:3116
// arrive from the bridge gateway, 172.x). A client that connects to the API
// port directly arrives with its own address and its forwarded header is
// ignored, so it cannot pick its own rate-limit bucket.
export const TRUSTED_PROXIES = process.env.TRUST_PROXY || "loopback, 172.16.0.0/12";
