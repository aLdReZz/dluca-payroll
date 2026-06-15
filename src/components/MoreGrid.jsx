import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';

// Full-screen "More" page: an app-launcher grid of every page that isn't on a
// quick tab. Portaled to <body> so it escapes any transformed ancestors (which
// would otherwise trap position:fixed on iOS).
export default function MoreGrid({ open, onClose, items }) {
  const navigate = useNavigate();
  if (!open) return null;

  const go = (to) => { navigate(to); onClose(); };

  return createPortal(
    <div style={{
      position: 'fixed', inset: 0, zIndex: 95, background: 'var(--bg)',
      display: 'flex', flexDirection: 'column',
      paddingTop: 'calc(env(safe-area-inset-top, 0px) + 8px)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 16px 12px' }}>
        <span style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>More</span>
        <button onClick={onClose} aria-label="Close" style={{ background: 'var(--surface-2)', border: '1px solid var(--glass-border)', borderRadius: 8, width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-2)', cursor: 'pointer' }}>
          <X size={18} />
        </button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '8px 16px calc(100px + env(safe-area-inset-bottom, 0px))' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
          {items.map(it => (
            <button key={it.to} onClick={() => go(it.to)}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0', fontFamily: 'inherit' }}>
              <span style={{ width: 60, height: 60, borderRadius: 16, background: 'var(--surface-2)', border: '1px solid var(--glass-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent)' }}>
                <it.icon size={26} strokeWidth={1.8} />
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-2)', textAlign: 'center', lineHeight: 1.2 }}>{it.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
}
