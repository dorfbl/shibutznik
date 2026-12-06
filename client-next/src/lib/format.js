export const HE_MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
export const HE_DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
export const HE_DAYS_SHORT = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];

// Calendar dates come as 'YYYY-MM-DD' or an ISO instant at UTC midnight —
// read the calendar part only, never shift by timezone.
export function parts(date) {
  if (!date) return null;
  const s = String(date).slice(0, 10);
  const [y, m, d] = s.split("-").map(Number);
  if (!y) return null;
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { y, m, d, weekday, iso: s };
}
export const dayNum = (date) => parts(date)?.d ?? "";
export function monthDay(date) {
  const p = parts(date);
  return p ? `${HE_MONTHS[p.m - 1]} · יום ${HE_DAYS[p.weekday]}` : "";
}
export function shortDate(date) {
  const p = parts(date);
  return p ? `${p.d}.${p.m}` : "";
}
export function displayDate(date) {
  const p = parts(date);
  return p ? `${String(p.d).padStart(2, "0")}/${String(p.m).padStart(2, "0")}/${p.y}` : "";
}
export const hhmm = (t) => String(t || "").slice(0, 5);
export const monthLabel = (y, m) => `${HE_MONTHS[m - 1]} ${y}`;
export function ago(ts) {
  const s = (Date.now() - new Date(ts).getTime()) / 1000;
  if (s < 60) return "עכשיו";
  if (s < 3600) return `לפני ${Math.floor(s / 60)} דק׳`;
  if (s < 86400) return `לפני ${Math.floor(s / 3600)} שע׳`;
  return `לפני ${Math.floor(s / 86400)} ימים`;
}
export const firstName = (name) => String(name || "").split(" ")[0];
export const shekel = (n) => `₪${Number(n || 0).toLocaleString("he-IL")}`;
export function whatsApp(phone, text) {
  const digits = String(phone || "").replace(/\D/g, "").replace(/^0/, "972");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text || "")}`;
}
// +972501234567 → 050-123-4567 (stored E.164, shown the local way)
export function localPhone(phone) {
  const d = String(phone || "").replace(/\D/g, "").replace(/^972/, "0");
  return /^05\d{8}$/.test(d) ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : String(phone || "");
}
