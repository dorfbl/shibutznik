import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, Building2, Camera, Check, ChevronRight, Loader2 } from "lucide-react";
import { api, post, readSession } from "../lib/api.js";
import { useApp } from "../lib/store.jsx";
import { Btn, Field, Logo, Reveal, burst, Avatar } from "../ui/kit.jsx";
import { ROLE_LABEL, isValidPhone } from "../lib/rules.js";
import { AvatarPicker } from "./Profile.jsx";

const inviteCode = () => new URLSearchParams(location.search).get("code");

export function AuthScreen() {
  const code = inviteCode();
  return (
    <div className="app">
      <Hero />
      {code ? <Join code={code} /> : <Login />}
    </div>
  );
}

function Hero() {
  return (
    <Reveal className="stack" style={{ justifyItems: "center", textAlign: "center", margin: "6vh 0 26px" }}>
      <motion.div initial={{ rotate: -25, scale: 0.4 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: "spring", stiffness: 200, damping: 12 }}>
        <Logo size={76} />
      </motion.div>
      <div style={{ fontFamily: "var(--font-display)", fontSize: 72, lineHeight: 0.8, fontWeight: 700, letterSpacing: ".04em" }}>SQUADIO</div>
      <div className="kicker" style={{ justifyContent: "center" }}>המשחק השבועי שלך · במקום אחד</div>
    </Reveal>
  );
}

function Login() {
  const { setSession } = useApp();
  // Sent here because the session expired? Say so, and keep the phone number.
  const [expired] = useState(() => { try { return JSON.parse(sessionStorage.getItem("sq:expired") || "null"); } catch { return null; } });
  const [phone, setPhone] = useState(expired?.phone || "");
  const [badInvite] = useState(() => { const v = sessionStorage.getItem("sq:bad-invite"); sessionStorage.removeItem("sq:bad-invite"); return v; });
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [choices, setChoices] = useState(null);
  async function login(orgSlug) {
    setError("");
    try {
      const res = await post("/api/login", { phone, password, orgSlug });
      sessionStorage.removeItem("sq:expired");
      setSession({ token: res.token, orgId: res.user.org_id, orgChosen: Boolean(orgSlug), phone });
    } catch (e) {
      if (e.status === 409 && e.payload?.needsOrg) setChoices(e.payload.organizations);
      else setError(e.message);
    }
  }
  if (choices) {
    return (
      <Reveal className="slab stack lg">
        <div><div className="kicker">המספר רשום בכמה מועדונים</div><h1 className="title">לאיזה מועדון?</h1></div>
        <div className="list">
          {choices.map((o) => (
            <button key={o.org_id} className="li tap" onClick={() => login(o.slug)}>
              <span className="round-btn" style={{ width: 42, height: 42 }}><Building2 size={18} /></span>
              <span className="grow"><b>{o.name}</b></span>
              <ChevronRight size={18} className="muted" style={{ transform: "scaleX(-1)" }} />
            </button>
          ))}
        </div>
        <button className="btn ghost" onClick={() => setChoices(null)}>חזרה</button>
      </Reveal>
    );
  }
  const ready = isValidPhone(phone) && password;
  return (
    <Reveal i={1} className="slab stack lg">
      <div><div className="kicker">כניסה</div><h1 className="title">יאללה למגרש</h1></div>
      {badInvite && (
        <div className="chip flare" role="alert" style={{ height: "auto", padding: "10px 14px", whiteSpace: "normal" }}>
          {badInvite === "net" ? "לא הצלחנו לבדוק את קישור ההזמנה — אין חיבור. נסו לפתוח אותו שוב" : "קישור ההזמנה לא תקין או שכבר לא בתוקף — בקשו מהמנהל קישור חדש"}
        </div>
      )}
      {expired && !error && (
        <div className="chip gold" role="status" style={{ height: "auto", padding: "10px 14px", whiteSpace: "normal" }}>
          פג תוקף ההתחברות — התחברו שוב{expired.phone ? " עם הסיסמה שלכם" : ""}
        </div>
      )}
      <Field label="טלפון" value={phone} inputMode="tel" maxLength={10} autoFocus onChange={(v) => setPhone(v.replace(/\D/g, "").slice(0, 10))}
        hint={phone.length === 10 && !isValidPhone(phone) ? "מספר נייד ישראלי בלבד" : ""} />
      <Field label="סיסמה" type="password" value={password} onChange={setPassword} onEnter={() => ready && login()} />
      {error && <div className="chip flare" style={{ height: "auto", padding: "10px 14px", whiteSpace: "normal" }}>{error}</div>}
      <Btn className="primary block big-cta" disabled={!ready} onClick={() => login()}>כניסה <ArrowLeft size={22} /></Btn>
      <p className="muted small center" style={{ margin: 0 }}>חדשים? בקשו מהמנהל קישור הזמנה למועדון.</p>
    </Reveal>
  );
}

function Join({ code }) {
  const [info, setInfo] = useState(null);
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({ fullName: "", phone: "", password: "", referral: "", avatarUrl: "" });
  const [answers, setAnswers] = useState({});
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => {
    post("/api/organizations/lookup", { joinCode: code })
      .then(setInfo)
      // Unknown / expired code: back to login, saying why (A1-11).
      .catch((e) => {
        sessionStorage.setItem("sq:bad-invite", e.status === 0 ? "net" : "code");
        history.replaceState(null, "", location.pathname);
        location.reload();
      });
  }, [code]);
  if (!info) return <div className="center"><Loader2 className="spin" /></div>;

  const questions = info.questionnaireEnabled ? info.questions : [];
  const basicOk = form.fullName.trim() && isValidPhone(form.phone) && form.password.length >= 4;
  const empty = (q) => (q.type === "multiselect" ? !(answers[q.id] || []).length : !String(answers[q.id] ?? "").trim());
  const missing = questions.filter((q) => q.required && empty(q));

  async function next() {
    setError("");
    try {
      const { exists } = await post("/api/players/check-phone", { phone: form.phone, joinCode: code });
      if (exists) { setError("המספר הזה כבר רשום במועדון — אפשר פשוט להתחבר."); return; }
    } catch { /* the final submit enforces it anyway */ }
    if (questions.length) setStep(1); else submit();
  }
  async function submit() {
    setError("");
    try {
      await post("/api/players", { ...form, joinCode: code, orgSlug: new URLSearchParams(location.search).get("org") || undefined, answers });
      setDone(true);
      burst();
    } catch (e) { setError(e.message); }
  }

  if (done) {
    return (
      <Reveal className="slab volt stack lg center" style={{ justifyItems: "center" }}>
        <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 300, damping: 12 }}
          style={{ width: 84, height: 84, borderRadius: "50%", background: "var(--volt-ink)", color: "var(--volt)", display: "grid", placeItems: "center" }}>
          <Check size={44} strokeWidth={3} />
        </motion.span>
        <h1 className="title">הבקשה נשלחה!</h1>
        <p style={{ margin: 0, fontWeight: 600 }}>מנהל {info.organization.name} יאשר אותך בקרוב. אחרי האישור נכנסים עם הטלפון והסיסמה שבחרת.</p>
        <button className="btn block" style={{ background: "var(--volt-ink)", color: "var(--volt)" }} onClick={() => { history.replaceState(null, "", location.pathname); location.reload(); }}>למסך הכניסה</button>
      </Reveal>
    );
  }

  return (
    <Reveal i={1} className="slab stack lg">
      <div>
        <div className="kicker">הזמנה ל־{info.organization.name}</div>
        <h1 className="title">{step === 0 ? "בואו נכיר" : "עוד כמה שאלות"}</h1>
        {questions.length > 0 && (
          <div className="path" style={{ "--n": 2, marginTop: 12 }}>
            {[0, 1].map((i) => <div key={i} className={`step ${i <= step ? "done" : ""}`}><span className="bar"><i style={{ transform: `scaleX(${i <= step ? 1 : 0})` }} /></span></div>)}
          </div>
        )}
      </div>
      <AnimatePresence mode="wait">
        {step === 0 ? (
          <motion.div key="a" className="stack lg" initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 30, opacity: 0 }}>
            <div className="row" style={{ justifyContent: "center" }}>
              <AvatarPicker value={form.avatarUrl} name={form.fullName} joinCode={code} onChange={(url) => setForm({ ...form, avatarUrl: url })} />
            </div>
            <Field label="שם מלא" value={form.fullName} onChange={(v) => setForm({ ...form, fullName: v })} />
            <Field label="טלפון נייד" inputMode="tel" maxLength={10} value={form.phone} onChange={(v) => setForm({ ...form, phone: v.replace(/\D/g, "").slice(0, 10) })}
              hint={form.phone.length === 10 && !isValidPhone(form.phone) ? "מספר נייד ישראלי בלבד" : ""} />
            <Field label="בחרו סיסמה" type="password" value={form.password} onChange={(v) => setForm({ ...form, password: v })}
              hint={form.password && form.password.length < 4 ? "לפחות 4 תווים" : ""} />
            <Field label="מי הביא אותך? (לא חובה)" value={form.referral} onChange={(v) => setForm({ ...form, referral: v })} />
            {error && <div className="chip flare" style={{ height: "auto", padding: "10px 14px", whiteSpace: "normal" }}>{error}</div>}
            <Btn className="primary block big-cta" disabled={!basicOk} onClick={next}>{questions.length ? "המשך" : "שליחת בקשה"} <ArrowLeft size={22} /></Btn>
          </motion.div>
        ) : (
          <motion.div key="b" className="stack lg" initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 30, opacity: 0 }}>
            {questions.map((q) => <Question key={q.id} q={q} value={answers[q.id]} onChange={(v) => setAnswers({ ...answers, [q.id]: v })} />)}
            {error && <div className="chip flare" style={{ height: "auto", padding: "10px 14px", whiteSpace: "normal" }}>{error}</div>}
            <div className="row">
              <button className="btn ghost" onClick={() => setStep(0)}>חזרה</button>
              <Btn className="primary grow" disabled={missing.length > 0} onClick={submit}>שליחת בקשה</Btn>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Reveal>
  );
}

function Question({ q, value, onChange }) {
  const label = `${q.label}${q.required ? " *" : ""}`;
  if (q.type === "text") return <Field label={label} as="textarea" value={value || ""} onChange={onChange} />;
  if (q.type === "dropdown") {
    return (
      <Field label={label} as="select" value={value || ""} onChange={onChange}>
        <option value="" />
        {q.options.map((o) => <option key={o} value={o}>{o}</option>)}
      </Field>
    );
  }
  const opts = q.type === "scale"
    ? Array.from({ length: (q.scale_max ?? 5) - (q.scale_min ?? 1) + 1 }, (_, i) => String((q.scale_min ?? 1) + i))
    : q.options;
  const multi = q.type === "multiselect";
  const list = Array.isArray(value) ? value : [];
  return (
    <div className="stack">
      <b>{label}</b>
      <div className="row wrap">
        {opts.map((o) => {
          const on = multi ? list.includes(o) : value === o;
          return (
            <button key={o} type="button" className={`chip ${on ? "on" : ""}`} style={{ height: 40, padding: "0 16px", fontSize: 15 }}
              onClick={() => onChange(multi ? (on ? list.filter((x) => x !== o) : [...list, o]) : o)}>
              {o}
            </button>
          );
        })}
      </div>
      {q.type === "scale" && (q.scale_min_label || q.scale_max_label) && (
        <div className="row between small muted"><span>{q.scale_min_label}</span><span>{q.scale_max_label}</span></div>
      )}
    </div>
  );
}

export function ClubPicker() {
  const { data, session, setSession } = useApp();
  return (
    <div className="app">
      <Hero />
      <Reveal className="slab stack lg">
        <div><div className="kicker">שלום {data.user.full_name}</div><h1 className="title">לאיזה מועדון נכנסים?</h1></div>
        <div className="list">
          {data.organizations.map((o, i) => (
            <Reveal key={o.org_id} i={i}>
              <button className="li tap" style={{ width: "100%" }} onClick={() => setSession({ ...session, orgId: o.org_id, orgChosen: true })}>
                <span className="round-btn" style={{ width: 42, height: 42 }}><Building2 size={18} /></span>
                <span className="grow" style={{ textAlign: "start" }}><b>{o.org_name}</b><small>{ROLE_LABEL[o.role]}</small></span>
                <ChevronRight size={18} className="muted" style={{ transform: "scaleX(-1)" }} />
              </button>
            </Reveal>
          ))}
        </div>
        <button className="btn ghost" onClick={() => setSession(null)}>התנתקות</button>
      </Reveal>
    </div>
  );
}
