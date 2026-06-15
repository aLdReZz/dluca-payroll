import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';

// Compact "More" sheet: a rounded panel that slides up just above the bottom
// nav, sized to its content (not a full screen). Portaled to <body> so it
// escapes any transformed ancestors (which would trap position:fixed on iOS).
export default function MoreGrid({ open, onClose, items }) {
  const navigate = useNavigate();
  if (!open) return null;

  const go = (to) => { navigate(to); onClose(); };

  return createPortal(
    <>
      <div onClick={onClose} aria-hidden style={{
        position: 'fixed', inset: 0, zIndex: 94,
        background: 'rgba(0,0,0,0.5)', animation: 'fadeIn 0.2s ease',
      }} />
      <div role="menu" style={{
        position: 'fixed', left: 16, right: 16,
        bottom: 'calc(84px + env(safe-area-inset-bottom, 0px))',
        zIndex: 96, background: 'var(--bg-2)', border: '1px solid var(--glass-border)',
        borderRadius: 18, padding: '16px 14px 8px',
        boxShadow: '0 12px 40px rgba(0,0,0,0.5)',
        animation: 'more-sheet-up 0.26s cubic-bezier(0.22, 1, 0.36, 1)',
      }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', rowGap: 14, columnGap: 6 }}>
          {items.map(it => (
            <button key={it.to} onClick={() => go(it.to)}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 7, background: 'none', border: 'none', cursor: 'pointer', padding: '2px 0', fontFamily: 'inherit' }}>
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
