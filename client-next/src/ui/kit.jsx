import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useMotionValue, useTransform, animate, useDragControls, useIsPresent } from "motion/react";
import confetti from "canvas-confetti";
import { Check, ChevronLeft, Goal as GoalIcon, Loader2, X, AlertTriangle } from "lucide-react";
import { haptic, useApp } from "../lib/store.jsx";
import { openSheet } from "../lib/backstack.js";

/* ─── Atmosphere ─── */
export function Stadium() {
  return (
    <div className="stadium" aria-hidden="true">
      <div className="glow a" />
      <div className="glow b" />
      <svg className="lines" viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="20" y="20" width="360" height="760" rx="4" />
        <line x1="20" y1="400" x2="380" y2="400" />
        <circle cx="200" cy="400" r="70" />
        <circle cx="200" cy="400" r="4" fill="currentColor" />
        <rect x="110" y="20" width="180" height="110" />
        <rect x="110" y="670" width="180" height="110" />
        <path d="M150 130 A60 60 0 0 0 250 130" />
        <path d="M150 670 A60 60 0 0 1 250 670" />
      </svg>
      <div className="grain" />
    </div>
  );
}

export function Logo({ size = 40 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <rect width="512" height="512" rx="128" fill="var(--volt)" />
      <path d="M316 172 A64 64 0 1 0 256 256 A64 64 0 1 1 196 340" fill="none" stroke="var(--volt-ink)" strokeWidth="44" strokeLinecap="round" />
      <circle cx="316" cy="172" r="30" fill="var(--volt-ink)" />
      <circle cx="196" cy="340" r="30" fill="var(--volt-ink)" />
    </svg>
  );
}

/* ─── Split-flap number ─── */
function FlipCell({ ch }) {
  return (
    <span className="cell">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={ch}
          initial={{ rotateX: -90, opacity: 0 }}
          animate={{ rotateX: 0, opacity: 1 }}
          exit={{ rotateX: 90, opacity: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 26 }}
        >
          {ch}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
export function Flip({ value, plain = false, size, className = "" }) {
  const chars = String(value ?? "").split("");
  return (
    <span className={`flip ${plain ? "plain" : ""} ${className}`} style={size ? { fontSize: size } : undefined} aria-label={String(value)}>
      {chars.map((ch, i) => <FlipCell key={`${chars.length}-${i}`} ch={ch} />)}
    </span>
  );
}

/* ─── Swipe to commit: drag the ball into the goal ─── */
export function SwipeCommit({ label, onCommit, danger = false, disabled = false, icon }) {
  const track = useRef(null);
  const x = useMotionValue(0);
  const [max, setMax] = useState(240);
  const [busy, setBusy] = useState(false);
  const rtl = typeof document !== "undefined" && document.dir !== "ltr";
  const fillWidth = useTransform(x, (v) => Math.abs(v) + 62);
  const rotate = useTransform(x, (v) => (v / 56) * 180);
  useEffect(() => {
    const measure = () => setMax((track.current?.offsetWidth || 300) - 66);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  async function end() {
    const progress = Math.abs(x.get()) / max;
    if (progress > 0.82 && !busy) {
      animate(x, rtl ? -max : max, { type: "spring", stiffness: 400, damping: 30 });
      haptic([10, 30, 20]);
      setBusy(true);
      try { await onCommit?.(); } finally {
        setBusy(false);
        animate(x, 0, { type: "spring", stiffness: 300, damping: 26, delay: 0.25 });
      }
    } else {
      animate(x, 0, { type: "spring", stiffness: 500, damping: 30 });
    }
  }
  return (
    <div className={`swipe ${danger ? "danger" : ""}`} ref={track} style={disabled ? { opacity: 0.4, pointerEvents: "none" } : undefined}>
      <motion.div className="fill" style={{ width: fillWidth }} />
      <div className="label"><b>{busy ? "רגע…" : label}</b></div>
      <span className="goal"><GoalIcon size={26} /></span>
      <motion.button
        type="button"
        className="knob"
        drag="x"
        dragConstraints={rtl ? { left: -max, right: 0 } : { left: 0, right: max }}
        dragElastic={0.04}
        dragMomentum={false}
        style={{ x }}
        onDragEnd={end}
        aria-label={label}
        disabled={disabled || busy}
        // Keyboard (Enter / Space) and assistive tech (VoiceOver, TalkBack)
        // activate the button without a pointer — that is the same deliberate
        // act as the swipe. A finger tap (detail ≥ 1) still has to swipe.
        onClick={(e) => { if (e.detail === 0 && !disabled && !busy) { x.set(rtl ? -max : max); end(); } }}
        whileTap={{ scale: 1.08 }}
      >
        {busy ? <Loader2 className="spin" size={24} /> : <motion.span style={{ rotate, display: "grid" }}>{icon || <Ball />}</motion.span>}
      </motion.button>
    </div>
  );
}

export function Ball({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="14.5" fill="#fff" stroke="currentColor" strokeWidth="1.5" />
      <path d="M16 9.5l5.2 3.8-2 6.1h-6.4l-2-6.1z" fill="currentColor" />
      <path d="M16 9.5V3M21.2 13.3l6-2M19.2 19.4l3.8 5.2M12.8 19.4L9 24.6M10.8 13.3l-6-2" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

/* ─── Bottom sheet ─── */
// A sheet that is closing stays on screen for its slide-out. During that
// moment it must not take taps or be read out: its buttons would act on
// whatever opened next (e.g. the next confirmation). Found in Batch 8 (a01).
function ClosingGuard({ target }) {
  const present = useIsPresent();
  useLayoutEffect(() => {
    const el = target.current;
    if (!el) return;
    const scrim = el.previousElementSibling?.classList.contains("scrim") ? el.previousElementSibling : null;
    // A closing sheet that is opened again (the next confirmation re-uses it)
    // must be fully usable again.
    if (present) {
      el.removeAttribute("aria-hidden");
      el.style.pointerEvents = "";
      if (scrim) scrim.style.pointerEvents = "";
      return;
    }
    el.setAttribute("inert", "");
    el.setAttribute("aria-hidden", "true");
    el.style.pointerEvents = "none";
    if (scrim) scrim.style.pointerEvents = "none";
  }, [present, target]);
  return null;
}

export function Sheet({ open, onClose, title, kicker, children, full = false, actions }) {
  const controls = useDragControls();
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const titleId = useId();
  // History, Back button, Escape, focus and the inert background are owned
  // by one shared stack (lib/backstack.js), so nested sheets can never close
  // each other and Back closes only the topmost one.
  useEffect(() => {
    if (!open) return undefined;
    return openSheet({ close: () => closeRef.current?.(), node: () => ref.current });
  }, [open]);
  // Portaled to <body>: an animated ancestor (transform/filter) would
  // otherwise trap position:fixed and clip the sheet under the dock.
  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.section
            ref={ref}
            className={`sheet ${full ? "full" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            aria-label={title ? undefined : kicker || "חלון"}
            tabIndex={-1}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 340, damping: 34 }}
            drag="y"
            dragListener={false}
            dragControls={controls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => { if (info.offset.y > 120 || info.velocity.y > 600) onClose?.(); }}
          >
            <ClosingGuard target={ref} />
            <div className="grab" onPointerDown={(e) => controls.start(e)} style={{ touchAction: "none", cursor: "grab" }} />
            <div className="sheet-head" onPointerDown={(e) => { if (!e.target.closest("button")) controls.start(e); }} style={{ touchAction: "none" }}>
              <div className="grow">
                {kicker && <div className="kicker">{kicker}</div>}
                {title && <h2 className="title md" id={titleId}>{title}</h2>}
              </div>
              {actions}
              <button className="round-btn" onClick={onClose} aria-label="סגירה"><X size={20} /></button>
            </div>
            <div className="sheet-body">{children}</div>
          </motion.section>
        </>
      )}
    </AnimatePresence>,
    document.body
  );
}

/* ─── Global layers: toasts, celebration, confirm ─── */
export function Layers() {
  const { toasts, celebration, confirmState, setConfirmState } = useApp();
  return (
    <>
      {/* Errors are announced at once (assertive); other toasts politely. */}
      <div className="sr" aria-live="assertive" aria-atomic="true">{toasts.filter((t) => t.type === "error").map((t) => t.text).at(-1) || ""}</div>
      <div className="toasts" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              className={`toast ${t.type}`}
              aria-hidden={t.type === "error" ? true : undefined}
              initial={{ y: -40, opacity: 0, scale: 0.9 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: -30, opacity: 0, scale: 0.95 }}
              transition={{ type: "spring", stiffness: 420, damping: 30 }}
            >
              <span className="ic">{t.type === "error" ? <AlertTriangle size={18} /> : <Check size={18} />}</span>
              <span>{t.text}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <AnimatePresence>
        {celebration && (
          <motion.div className="celebrate" key={celebration.key} initial={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div
              className="wash"
              style={{ background: `radial-gradient(circle at 50% 50%, ${celebration.color || "var(--volt)"} 0%, transparent 70%)` }}
              initial={{ scale: 0, opacity: 0.9 }}
              animate={{ scale: 2.4, opacity: 0.55 }}
              transition={{ duration: 0.7, ease: "easeOut" }}
            />
            <motion.div
              className="word"
              initial={{ scale: 3, opacity: 0, rotate: -8 }}
              animate={{ scale: 1, opacity: 1, rotate: -4 }}
              transition={{ type: "spring", stiffness: 420, damping: 14 }}
            >
              {celebration.word}
            </motion.div>
            {celebration.sub && (
              <motion.div className="sub" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 }}>
                {celebration.sub}
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <ConfirmSheet state={confirmState} close={(answer) => { confirmState?.resolve(answer); setConfirmState(null); }} />
    </>
  );
}

function ConfirmSheet({ state: current, close }) {
  const [text, setText] = useState("");
  useEffect(() => { setText(""); }, [current]);
  // While closing, keep showing the question that was answered (not an empty
  // default confirmation).
  const last = useRef(current);
  if (current) last.current = current;
  const state = current || last.current;
  return (
    <Sheet open={Boolean(current)} onClose={() => close(false)} kicker={state?.kicker || "אישור"} title={state?.title}>
      <div className="stack lg">
        {state?.text && <p className="muted" style={{ margin: 0, whiteSpace: "pre-line" }}>{state.text}</p>}
        {state?.input && <Field label={state.input} value={text} onChange={setText} />}
        {state?.swipe === false ? (
          <div className="stack" style={{ gap: 8 }}>
            {/* An optional safer alternative (e.g. pause instead of delete) resolves "alt". */}
            {state?.altLabel && <button className="btn primary block" onClick={() => close("alt")}>{state.altLabel}</button>}
            <div className="row">
              <button className="btn ghost grow" onClick={() => close(false)}>{state?.cancelLabel || "ביטול"}</button>
              <button className={`btn grow ${state?.danger ? "danger" : "primary"}`} onClick={() => close(state?.input ? text || true : true)}>
                {state?.confirmLabel || "אישור"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <SwipeCommit danger={state?.danger} label={state?.confirmLabel || "החליקו לאישור"} onCommit={() => close(state?.input ? text || true : true)} />
            <button className="btn ghost block" onClick={() => close(false)}>{state?.cancelLabel || "לא עכשיו"}</button>
          </>
        )}
      </div>
    </Sheet>
  );
}

export function burst(color) {
  const colors = color ? [color, "#ffffff"] : ["#c8ff2e", "#ffffff", "#5be3ff"];
  confetti({ particleCount: 90, spread: 80, startVelocity: 42, origin: { y: 0.75 }, colors, scalar: 1.1, disableForReducedMotion: true });
}

/* ─── Form controls ─── */
export function Field({ label, value, onChange, type = "text", hint, inputMode, maxLength, autoFocus, onEnter, as, children, suffix, ...rest }) {
  const id = useId();
  const filled = value !== undefined && value !== null && String(value) !== "";
  const hintId = hint ? `${id}-hint` : undefined;
  const common = {
    id, value: value ?? "", autoFocus, "aria-describedby": hintId,
    onChange: (e) => onChange?.(e.target.value),
    onKeyDown: (e) => { if (e.key === "Enter" && onEnter) onEnter(); },
    ...rest
  };
  return (
    <label className={`field ${filled ? "filled" : ""}`} htmlFor={id}>
      {as === "select" ? <select {...common}>{children}</select>
        : as === "textarea" ? <textarea {...common} />
          : <input {...common} type={type} inputMode={inputMode} maxLength={maxLength} placeholder=" " />}
      <span>{label}</span>
      {suffix && <div className="suffix">{suffix}</div>}
      {hint && <small className="hint" id={hintId}>{hint}</small>}
    </label>
  );
}

// `ariaLabel` names a switch that has no visible label (e.g. "שולם · <name>" in a list row).
export function Toggle({ on, onChange, label, sub, ariaLabel }) {
  return (
    <button type="button" className={`toggle ${on ? "on" : ""}`} onClick={() => { haptic(8); onChange(!on); }} role="switch" aria-checked={Boolean(on)} aria-label={ariaLabel || undefined}>
      <span className="grow" style={{ textAlign: "start" }}>
        <b style={{ display: "block", fontWeight: 700 }}>{label}</b>
        {sub && <small className="muted">{sub}</small>}
      </span>
      <span className="track" />
    </button>
  );
}

export function Seg({ value, onChange, options, layoutId }) {
  const lid = useId();
  return (
    <div className="seg" role="tablist">
      {options.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={value === id} className={value === id ? "on" : ""} onClick={() => { haptic(6); onChange(id); }}>
          {value === id && <motion.span layoutId={layoutId || lid} className="seg-pill" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
          {label}
        </button>
      ))}
    </div>
  );
}

// `label` says what is being counted, so the buttons are announced as
// "הוספה · התקפה" rather than a bare "הוספה" (A1-18).
export function Stepper({ value, onChange, min = 0, max = 99, label }) {
  const named = (verb) => (label ? `${verb} · ${label}` : verb);
  return (
    <div className="stepper" role="group" aria-label={label || undefined}>
      <button type="button" disabled={value <= min} onClick={() => { haptic(6); onChange(Math.max(min, value - 1)); }} aria-label={named("הפחתה")}>−</button>
      <output aria-live="polite"><Flip value={value} plain /></output>
      <button type="button" disabled={value >= max} onClick={() => { haptic(6); onChange(Math.min(max, value + 1)); }} aria-label={named("הוספה")}>+</button>
    </div>
  );
}

export function Btn({ onClick, children, className = "", disabled, ...rest }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={`btn ${className}`}
      disabled={disabled || busy}
      onClick={async (e) => {
        haptic(8);
        if (!onClick) return;
        setBusy(true);
        try { await onClick(e); } finally { setBusy(false); }
      }}
      {...rest}
    >
      {busy ? <Loader2 className="spin" size={18} /> : children}
    </button>
  );
}

/* ─── People ─── */
export function Avatar({ src, name, size = "", team, className = "" }) {
  const fallback = initialsAvatar(name);
  return (
    <span className={`ava ${size} ${team ? "ring" : ""} ${className}`} style={team ? { "--team": team } : undefined}>
      <img src={src || fallback} alt="" loading="lazy" onError={(e) => { e.currentTarget.src = fallback; }} />
    </span>
  );
}

// Generated locally — names never leave the device for a placeholder.
function initialsAvatar(name) {
  const letters = String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#1e262b"/><text x="32" y="41" font-family="Rubik,Arial" font-size="24" font-weight="700" fill="#c8ff2e" text-anchor="middle">${letters.replace(/[<&>"]/g, "")}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function Jersey({ player, color, me = false, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag className={`jersey ${me ? "me" : ""}`} onClick={onClick} style={{ "--team": color }}>
      <span className="shirt"><Avatar src={player.avatar_url} name={player.full_name} /></span>
      <span className="nm">{player.full_name}</span>
    </Tag>
  );
}

export function Shirt({ color = "#fff", size = 46 }) {
  const dark = isDark(color);
  return (
    <svg className="shirt-ic" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M22 6l-14 8 5 13 6-3v34h26V24l6 3 5-13-14-8c-1 5-5 8-10 8s-9-3-10-8z" fill={color} stroke={dark ? "rgba(255,255,255,.35)" : "rgba(0,0,0,.25)"} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}
export function isDark(hex) {
  const v = String(hex || "#fff").replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45;
}

/* ─── Seat ring: dots around a circle, one per seat ─── */
export function SeatRing({ total, filled, mine, label = "מקומות" }) {
  const n = Math.max(1, total);
  const r = 58;
  return (
    <div className="seat-ring">
      <svg viewBox="-66 -66 132 132">
        {Array.from({ length: n }).map((_, i) => {
          const a = (i / n) * Math.PI * 2 - Math.PI / 2;
          const isMine = mine === i + 1;
          const on = i < filled;
          return (
            <motion.circle
              key={i}
              cx={Math.cos(a) * r}
              cy={Math.sin(a) * r}
              r={isMine ? 7 : 5}
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ delay: i * 0.025, type: "spring", stiffness: 500, damping: 20 }}
              fill={isMine ? "var(--gold)" : on ? "var(--volt)" : "var(--slab-2)"}
              stroke={isMine ? "var(--bg)" : "none"}
              strokeWidth="2"
            />
          );
        })}
      </svg>
      <div className="mid">
        <div>
          <b>{filled}<span style={{ fontSize: 22, color: "var(--mute)" }}>/{total}</span></b>
          <small>{label}</small>
        </div>
      </div>
    </div>
  );
}

export function Path({ steps }) {
  return (
    <div className="path" style={{ "--n": steps.length }}>
      {steps.map((s, i) => (
        <div key={i} className={`step ${s.state}`}>
          <span className="bar">
            <motion.i
              initial={{ scaleX: 0 }}
              animate={{ scaleX: s.state === "done" || s.state === "now" || s.state === "off" ? 1 : 0 }}
              transition={{ delay: i * 0.12, duration: 0.5, ease: "easeOut" }}
            />
          </span>
          <span className="lbl">{s.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Empty({ icon, title, text, children }) {
  return (
    <div className="empty">
      <span className="big">{icon}</span>
      <b style={{ color: "var(--ink)", fontSize: 17 }}>{title}</b>
      {text && <span className="small">{text}</span>}
      {children}
    </div>
  );
}

export function Reveal({ children, i = 0, className = "", as = "div", ...rest }) {
  const M = motion[as] || motion.div;
  return (
    <M
      className={className}
      initial={{ opacity: 0, y: 26, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 26, delay: i * 0.06 }}
      {...rest}
    >
      {children}
    </M>
  );
}

export function NavRow({ icon, title, sub, onClick, end }) {
  return (
    <button className="li tap" onClick={onClick} style={{ width: "100%", textAlign: "start" }}>
      {icon && <span className="round-btn" style={{ width: 42, height: 42 }}>{icon}</span>}
      <span className="grow"><b>{title}</b>{sub && <small>{sub}</small>}</span>
      {end}
      <ChevronLeft size={18} className="muted" />
    </button>
  );
}
