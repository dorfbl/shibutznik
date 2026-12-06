// Thin API client. Same backend as the original app; this client keeps its
// own session under "sq:" keys so the two apps never clobber each other.
export const API = import.meta.env.VITE_API_URL || "";
const SESSION_KEY = "sq:session";

export function readSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
}
export function writeSession(session) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

export class ApiError extends Error {
  constructor(message, status, payload) { super(message); this.status = status; this.payload = payload; }
}

// A write that is already on its way is not sent a second time: a double
// tap, or two components firing the same action, share one request and one
// result. (Different bodies are different requests and still go out.)
const inFlight = new Map();

export function api(path, opts = {}) {
  const method = opts.method || "GET";
  if (method === "GET" || opts.form) return send(path, opts);
  const key = `${method} ${path} ${JSON.stringify(opts.body ?? null)}`;
  if (inFlight.has(key)) return inFlight.get(key);
  const pending = send(path, opts).finally(() => inFlight.delete(key));
  inFlight.set(key, pending);
  return pending;
}

async function send(path, { method = "GET", body, form } = {}) {
  const session = readSession();
  const headers = {};
  if (!form) headers["Content-Type"] = "application/json";
  if (session?.token) headers.Authorization = `Bearer ${session.token}`;
  if (session?.orgId) headers["x-org-id"] = session.orgId;
  let response;
  try {
    response = await fetch(`${API}${path}`, { method, headers, body: form || (body === undefined ? undefined : JSON.stringify(body)) });
  } catch {
    throw new ApiError("אין חיבור לשרת. נסו שוב בעוד רגע", 0);
  }
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(payload.error || `הפעולה נכשלה (${response.status})`, response.status, payload);
  return payload;
}

export const post = (path, body) => api(path, { method: "POST", body: body ?? {} });
export const patch = (path, body) => api(path, { method: "PATCH", body: body ?? {} });
export const del = (path) => api(path, { method: "DELETE" });
