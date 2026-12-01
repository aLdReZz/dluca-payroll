import { useEffect, useRef, useState } from 'react';
import { motion, animate, useReducedMotion } from 'framer-motion';

// Shared easing: slow start, fast middle, soft landing (matches the reveal feel).
const EASE_OUT = [0.22, 1, 0.36, 1];
const EASE_IN_OUT = [0.65, 0, 0.35, 1];

// ─── Count-up number ──────────────────────────────────────────
// Tweens from the previously shown value to `value` and renders it through
// `format`. First mount counts from 0; later changes (date range switch)
// tween from the old number so it never snaps.
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString(), duration = 1.2, delay = 0 }) {
  const reduce = useReducedMotion();
  const ref = useRef(null);
  const shown = useRef(0);
  // Text is driven imperatively by the tween; React only renders the first frame.
  const [initialText] = useState(() => format(reduce ? Number(value) || 0 : 0));

  useEffect(() => {
    const target = Number(value) || 0;
    if (reduce) {
      shown.current = target;
      if (ref.current) ref.current.textContent = format(target);
      return;
    }
    const controls = animate(shown.current, target, {
      duration, delay, ease: EASE_OUT,
      onUpdate: (v) => { shown.current = v; if (ref.current) ref.current.textContent = format(v); },
    });
    return () => controls.stop();
    // format is usually an inline lambda; re-running on it would restart the tween each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, reduce, duration, delay]);

  return <span ref={ref}>{initialText}</span>;
}

// ─── Staggered entrance ───────────────────────────────────────
// Parent orchestrates; each <Rise> child fades up out of a soft blur, one
// after another — the "panels appear one by one" beat from the reference.
const groupVariants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.07, delayChildren: 0.15 } },
};
const riseVariants = {
  hidden: { opacity: 0, y: 18, scale: 0.98, filter: 'blur(8px)' },
  show: {
    opacity: 1, y: 0, scale: 1, filter: 'blur(0px)',
    transition: { duration: 0.6, ease: EASE_OUT },
    // Drop filter/transform once settled so the card doesn't keep a
    // containing block that would trap position:fixed popovers.
    transitionEnd: { filter: 'none', transform: 'none' },
  },
};

export function Stagger({ children, className, style }) {
  const reduce = useReducedMotion();
  return (
    <motion.div className={className} style={style}
      variants={groupVariants} initial={reduce ? false : 'hidden'} animate="show">
      {children}
    </motion.div>
  );
}

export function Rise({ children, className, style, ...rest }) {
  return (
    <motion.div className={className} style={style} variants={riseVariants} {...rest}>
      {children}
    </motion.div>
  );
}

// ─── Circular reveal ──────────────────────────────────────────
// A circle grows from the top-left corner and uncovers the page. Runs once
// per app session (module flag — no browser storage, per project rules).
// clip-path is removed when done so dropdowns aren't clipped afterwards.
let revealedThisSession = false;

export function CircleReveal({ children }) {
  const reduce = useReducedMotion();
  // Decided once at mount; the element type never changes afterwards, so the
  // page underneath is never remounted (which would replay every entrance).
  const [skip] = useState(() => reduce || revealedThisSession);

  return (
    <motion.div
      className="dash-reveal"
      initial={skip ? false : { clipPath: 'circle(0% at 0% 0%)' }}
      animate={{ clipPath: 'circle(150% at 0% 0%)', transitionEnd: { clipPath: 'none' } }}
      transition={{ duration: skip ? 0 : 0.9, ease: EASE_IN_OUT }}
      onAnimationComplete={() => { revealedThisSession = true; }}
    >
      {children}
    </motion.div>
  );
}

// ─── Progress ring ────────────────────────────────────────────
export function Ring({ pct, size = 92, stroke = 7, delay = 0.4 }) {
  const reduce = useReducedMotion();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, pct || 0));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="dash-ring">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={stroke} />
      <motion.circle
        cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#fff" strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={c} transform={`rotate(-90 ${size / 2} ${size / 2})`}
        initial={{ strokeDashoffset: reduce ? c * (1 - clamped) : c }}
        animate={{ strokeDashoffset: c * (1 - clamped) }}
        transition={{ duration: reduce ? 0 : 1.3, delay, ease: EASE_OUT }}
      />
    </svg>
  );
}

// ─── Growing bar ──────────────────────────────────────────────
export function GrowBar({ pct, delay = 0.5, className = 'dash-bar-fill' }) {
  const reduce = useReducedMotion();
  const w = `${Math.max(0, Math.min(1, pct || 0)) * 100}%`;
  return (
    <motion.div className={className}
      initial={{ width: reduce ? w : '0%' }} animate={{ width: w }}
      transition={{ duration: reduce ? 0 : 1.2, delay, ease: EASE_OUT }} />
  );
}


// ─── Ambient background ───────────────────────────────────────
// Slow drifting blue light behind a .glass-v2 page.
export function Ambient() {
  return <div className="dash-ambient" aria-hidden="true"><span /><span /><span /></div>;
}

// ─── Hero card ────────────────────────────────────────────────
// The big gradient panel: a headline number counting up, supporting stats,
// an optional progress bar and an optional ring.
//   stats: [{ label, value, format }]
//   ring:  { pct, label, value?, format? }  (center shows pct% unless value given)
const intFmt = (n) => Math.round(n).toLocaleString();

export function GlassHero({ chip, label, value, format = intFmt, stats = [], bar, ring }) {
  return (
    <Rise className="dash-hero">
      <div className="dash-hero-main">
        {chip && <span className="dash-chip">{chip}</span>}
        <div className="dash-hero-label">{label}</div>
        <div className="dash-hero-value"><CountUp value={value} format={format} duration={1.6} delay={0.3} /></div>
        {stats.length > 0 && (
          <div className="dash-hero-stats">
            {stats.map((s, i) => (
              <div key={s.label} className="dash-hero-stat">
                <div className="v" style={s.color ? { color: s.color } : undefined}>
                  <CountUp value={s.value} format={s.format || intFmt} delay={0.4 + i * 0.1} />
                </div>
                <div className="l">{s.label}</div>
              </div>
            ))}
          </div>
        )}
        {bar != null && <div className="dash-bar"><GrowBar pct={bar} delay={0.6} /></div>}
      </div>
      {ring && (
        <div className="dash-hero-ring">
          <Ring pct={ring.pct} delay={0.5} />
          <div className="center">
            <div className="v">
              {ring.value != null
                ? <CountUp value={ring.value} format={ring.format || intFmt} delay={0.5} duration={1.3} />
                : <CountUp value={(ring.pct || 0) * 100} format={(n) => `${n.toFixed(0)}%`} delay={0.5} duration={1.3} />}
            </div>
            <div className="l">{ring.label}</div>
          </div>
        </div>
      )}
    </Rise>
  );
}
