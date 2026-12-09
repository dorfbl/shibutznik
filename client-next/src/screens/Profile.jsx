import React, { useEffect, useRef, useState } from "react";
import { Camera, LogOut, Moon, Sun, Bell, Building2, Check, Undo2, Loader2 } from "lucide-react";
import { API, api, patch, post } from "../lib/api.js";
import { useApp } from "../lib/store.jsx";
import { Avatar, Btn, Field, Flip, Sheet, Toggle } from "../ui/kit.jsx";
import { ROLE_LABEL } from "../lib/rules.js";
import { displayDate } from "../lib/format.js";

const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY || "";

/* ─── Push helpers ─── */
function b64ToBytes(base64) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && Boolean(VAPID);
async function registration() {
  return (await navigator.serviceWorker.getRegistration("/")) || navigator.serviceWorker.register("/sw.js");
}
export async function pushState() {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  try {
    const reg = await registration();
    return (await reg.pushManager.getSubscription()) ? "on" : "off";
  } catch { return "off"; }
}
export async function enablePush() {
  if (!pushSupported()) throw new Error("הדפדפן הזה לא תומך בהתראות. במכשירי אפל: הוסיפו את האפליקציה למסך הבית");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("ההתראות לא אושרו בדפדפן");
  const reg = await registration();
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID) });
  await post("/api/push/subscribe", { subscription: sub.toJSON() });
}
export async function disablePush() {
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  if (sub) {
    await post("/api/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe();
  }
  localStorage.removeItem("sq:push-dismissed");
}

/* ─── Avatar picker: pick → center-crop to a 512px square → upload ─── */
async function cropSquare(file) {
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = URL.createObjectURL(file);
  });
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  canvas.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 3, side, side, 0, 0, 512, 512);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
}
export function AvatarPicker({ value, name, onChange, joinCode }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useApp();
  async function pick(file) {
    if (!file) return;
    setBusy(true);
    try {
      const blob = await cropSquare(file);
      const form = new FormData();
      form.append("avatar", blob, "avatar.jpg");
      // Signed in: the session proves who uploads; signing up: the invite's join code.
      const res = await api(`/api/uploads/avatar${joinCode ? `?code=${encodeURIComponent(joinCode)}` : ""}`, { method: "POST", form });
      onChange(res.url.startsWith("http") ? res.url : `${API}${res.url}`);
    } catch (e) { toast(e.message || "העלאת התמונה נכשלה", "error"); }
    finally { setBusy(false); }
  }
  return (
    <button type="button" onClick={() => input.current?.click()} style={{ position: "relative" }} aria-label="תמונת פרופיל">
      <Avatar src={value} name={name} size="xl" team="var(--volt)" />
      <span className="round-btn" style={{ position: "absolute", bottom: -4, insetInlineEnd: -4, width: 38, height: 38, background: "var(--volt)", color: "var(--volt-ink)", border: 0 }}>
        {busy ? <Loader2 size={18} className="spin" /> : <Camera size={18} />}
      </span>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
    </button>
  );
}

export function ProfileSheet({ open, onClose }) {
  const { data, session, setSession, run, toast } = useApp();
  const user = data.user;
  const [name, setName] = useState(user.full_name);
  const [push, setPush] = useState("checking");
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "night");
  useEffect(() => { if (open) { setName(user.full_name); pushState().then(setPush); } }, [open, user.full_name]);
  function flipTheme() {
    const next = theme === "day" ? "night" : "day";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("sq:theme", next);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", next === "day" ? "#efeee8" : "#06080a");
    setTheme(next);
  }
  return (
    <Sheet open={open} onClose={onClose} kicker={ROLE_LABEL[user.role]} title="הפרופיל שלי">
      <div className="stack lg">
        <div className="row" style={{ gap: 16 }}>
          <AvatarPicker value={user.avatar_url} name={user.full_name} onChange={(url) => run(() => patch("/api/players/me", { avatar_url: url }), { ok: "התמונה עודכנה" })} />
          <div className="grow">
            <div className="title md">{user.full_name}</div>
            <div className="row wrap" style={{ marginTop: 6 }}>
              {user.is_monthly_member && <span className="chip volt">מנוי</span>}
              {Number(user.credits) > 0 && <span className="chip gold">{user.credits} זיכויים</span>}
              <span className="chip">מאז {displayDate(user.joined_at)}</span>
            </div>
          </div>
        </div>
        <div className="row">
          <div className="grow"><Field label="שם מלא" value={name} onChange={setName} /></div>
          <Btn className="primary icon" disabled={!name.trim() || name === user.full_name} onClick={() => run(() => patch("/api/players/me", { full_name: name.trim() }), { ok: "השם עודכן" })} aria-label="שמירה"><Check size={20} /></Btn>
        </div>
        <div className="slab flat tight">
          <Toggle on={theme === "day"} onChange={flipTheme} label={theme === "day" ? "מצב יום" : "מצב לילה"} sub="מראה בהיר לשמש של המגרש" />
          <Toggle
            on={push === "on"}
            onChange={async (on) => {
              try {
                if (on) { await enablePush(); setPush("on"); toast("התראות הופעלו"); }
                else { await disablePush(); setPush("off"); toast("התראות כובו"); }
              } catch (e) { toast(e.message, "error"); }
            }}
            label="התראות לטלפון"
            sub={push === "denied" ? "חסום בהגדרות הדפדפן" : push === "unsupported" ? "לא נתמך במכשיר הזה" : "הרכבים, הרשמה ותשלומים"}
          />
        </div>
        {data.organizations?.length > 1 && (
          <div className="stack">
            <div className="kicker"><Building2 size={13} /> המועדונים שלי</div>
            <div className="row wrap">
              {data.organizations.map((o) => (
                <button key={o.org_id} className={`chip ${o.org_id === data.organization.id ? "on" : ""}`} style={{ height: 40, padding: "0 16px" }}
                  onClick={() => { onClose(); setSession({ ...session, orgId: o.org_id, orgChosen: true }); }}>
                  {o.org_name}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="row">
          <a className="btn ghost grow" href="/"><Undo2 size={18} /> לגרסה הקלאסית</a>
          <button className="btn danger grow" onClick={() => setSession(null)}><LogOut size={18} /> התנתקות</button>
        </div>
      </div>
    </Sheet>
  );
}
