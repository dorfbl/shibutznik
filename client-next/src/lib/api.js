// Thin API client. Same backend as the original app; this client keeps its
// own session under "sq:" keys so the two apps never clobber each other.
export const API = import.meta.env.VITE_API_URL || "";
const SESSION_KEY = "sq:session";
const TIMEOUT_MS = 20_000;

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

// Every message a person sees is Hebrew and says what to do next. The
// server's own message is used when it is already written for people
// (Hebrew); anything else — "Internal Server Error", an HTML proxy page,
// a stack trace — is replaced by a plain explanation for its status.
const HEBREW = /[֐-׿]/;
export function friendlyError(status, serverMessage) {
  if (serverMessage && HEBREW.test(serverMessage)) return serverMessage;
  if (status === 401) return "פג תוקף ההתחברות — התחברו שוב";
  if (status === 403) return "אין לך הרשאה לפעולה הזו";
  if (status === 404) return "לא נמצא — ייתכן שזה נמחק בינתיים. המסך יתעדכן";
  if (status === 409) return "מישהו אחר עדכן את זה בינתיים — המסך התעדכן, נסו שוב";
  if (status === 413) return "הקובץ גדול מדי";
  if (status === 429) return "יותר מדי ניסיונות — חכו רגע ונסו שוב";
  if (status >= 500) return "משהו השתבש בשרת והפעולה לא בוצעה. נסו שוב בעוד רגע";
  return "הפעולה לא בוצעה. נסו שוב";
}

// A write that is already on its way is not sent a second time: a double
// tap, or two components firing the same action, share one request and one
// result. (Different bodies are different requests and still go out.)
const inFlight = new Map();
let writes = 0;
/** Writes currently on their way — background refreshes wait for them. */
export const pendingWrites = () => writes;

export function api(path, opts = {}) {
  const method = opts.method || "GET";
  if (method === "GET") return send(path, opts);
  if (opts.form) return counted(send(path, opts));
  const key = `${method} ${path} ${JSON.stringify(opts.body ?? null)}`;
  if (inFlight.has(key)) return inFlight.get(key);
  const pending = counted(send(path, opts)).finally(() => inFlight.delete(key));
  inFlight.set(key, pending);
  return pending;
}
function counted(promise) {
  writes += 1;
  return promise.finally(() => { writes -= 1; });
}

async function send(path, { method = "GET", body, form, signal } = {}) {
  const session = readSession();
  const headers = {};
  if (!form) headers["Content-Type"] = "application/json";
  if (session?.token) headers.Authorization = `Bearer ${session.token}`;
  if (session?.orgId) headers["x-org-id"] = session.orgId;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), TIMEOUT_MS);
  signal?.addEventListener("abort", () => timeout.abort());
  let response;
  try {
    response = await fetch(`${API}${path}`, { method, headers, signal: timeout.signal, body: form || (body === undefined ? undefined : JSON.stringify(body)) });
  } catch {
    if (signal?.aborted) throw new ApiError("בוטל", -1);
    if (timeout.signal.aborted) {
      throw new ApiError(method === "GET"
        ? "השרת לא ענה בזמן. נסו שוב בעוד רגע"
        : "השרת לא ענה בזמן — ייתכן שהפעולה נשמרה. המסך יתעדכן, בדקו לפני שמנסים שוב", 0);
    }
    throw new ApiError(navigator.onLine === false
      ? "אין חיבור לאינטרנט — הפעולה לא בוצעה. נסו שוב כשהרשת תחזור"
      : "אין חיבור לשרת — הפעולה לא בוצעה. נסו שוב בעוד רגע", 0);
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    // A signed-in request refused as unauthenticated = the session expired
    // or was revoked. The store sends the person to login with an explanation.
    if (response.status === 401 && session?.token && path !== "/api/login") {
      window.dispatchEvent(new CustomEvent("sq:session-expired"));
    }
    throw new ApiError(friendlyError(response.status, payload.error), response.status, payload);
  }
  return payload;
}

export const post = (path, body) => api(path, { method: "POST", body: body ?? {} });
export const patch = (path, body) => api(path, { method: "PATCH", body: body ?? {} });
export const del = (path, body) => api(path, body === undefined ? { method: "DELETE" } : { method: "DELETE", body });
