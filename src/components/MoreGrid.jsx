import { createPortal } from 'react-dom';
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

const CLOSE_MS = 300;

// Compact "More" sheet: a frosted-glass panel that pops up from the More button
// with a liquid (elastic) animation and collapses back into it on close.
// Portaled to <body> so it escapes any transformed ancestors (which would trap
// position:fixed on iOS).
export default function MoreGrid({ open, onClose, items }) {
  const navigate = useNavigate();
  const [render, setRender] = useState(open);   // keep mounted through the exit anim
  const [closing, setClosing] = useState(false);
  const timer = useRef(null);

  useEffect(() => {
    clearTimeout(timer.current);
    if (open) {
      setRender(true);
      setClosing(false);
    } else if (render) {
      setClosing(true);
      timer.current = setTimeout(() => { setRender(false); setClosing(false); }, CLOSE_MS);
    }
    return () => clearTimeout(timer.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!render) return null;

  const go = (to) => { navigate(to); onClose(); };

  const backdropAnim = closing ? 'more-fade-out 0.22s ease forwards' : 'fadeIn 0.2s ease';
  const sheetAnim = closing
    ? 'more-liquid-out 0.3s cubic-bezier(0.5, 0, 0.75, 0) forwards'
    : 'more-liquid-in 0.5s cubic-bezier(0.22, 1, 0.36, 1)';

  return createPortal(
    <>
      <div onClick={onClose} aria-hidden style={{
        position: 'fixed', inset: 0, zIndex: 94,
        background: 'rgba(0,0,0,0.35)',
        backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)',
        animation: backdropAnim,
      }} />
      <div role="menu" style={{
        position: 'fixed', left: 16, right: 16,
        bottom: 'calc(84px + env(safe-area-inset-bottom, 0px))',
        zIndex: 96,
        background: 'rgba(22, 22, 26, 0.62)',
        backdropFilter: 'blur(28px) saturate(180%)', WebkitBackdropFilter: 'blur(28px) saturate(180%)',
        border: '1px solid rgba(255,255,255,0.14)',
        borderRadius: 18, padding: '16px 14px 8px',
        boxShadow: '0 12px 40px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.06)',
        transformOrigin: 'bottom right',
        animation: sheetAnim,
      }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', rowGap: 14, columnGap: 6 }}>
          {items.map((it, i) => (
            <button key={it.to} onClick={() => go(it.to)}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 7, background: 'none', border: 'none', cursor: 'pointer', padding: '2px 0', fontFamily: 'inherit', animation: closing ? 'none' : 'more-tile-in 0.34s ease backwards', animationDelay: closing ? undefined : `${0.06 + i * 0.03}s` }}>
              <span style={{ width: 52, height: 52, borderRadius: 14, background: 'var(--surface-2)', border: '1px solid var(--glass-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent)' }}>
                <it.icon size={23} strokeWidth={1.8} />
              </span>
              <span style={{ fontSize: 11, color: 'var(--text-2)', textAlign: 'center', lineHeight: 1.2 }}>{it.label}</span>
            </button>
          ))}
        </div>
      </div>
    </>,
    document.body
  );
}
