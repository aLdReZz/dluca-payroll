import { useRef, useEffect, useState, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';

const CIRCLE_SIZE = 52;
const CUTOUT_R = CIRCLE_SIZE / 2 + 2;

export default function FloatingBottomNav({ items }) {
  const navRef = useRef(null);
  const [navWidth, setNavWidth] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    setNavWidth(el.offsetWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      setNavWidth(entries[0].contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cutoutX = useMemo(() => {
    if (navWidth <= 0) return null;
    const idx = items.findIndex(item => {
      const path = location.pathname;
      return path === item.to || (item.to !== '/' && path.startsWith(item.to));
    });
    if (idx < 0) return null;
    return (idx + 0.5) * (navWidth / items.length);
  }, [navWidth, location.pathname, items]);

  // Use pointerDown to trigger navigation on first contact — faster than click
  const go = (to) => (e) => {
    e.preventDefault();
    if (location.pathname !== to) navigate(to);
  };

  return (
    <nav
      className="floating-bottom-nav"
      ref={navRef}
      style={
        cutoutX != null
          ? {
              background: `radial-gradient(circle ${CUTOUT_R}px at ${cutoutX}px 0%, transparent ${CUTOUT_R}px, rgb(20,20,20) ${CUTOUT_R}px)`,
            }
          : undefined
      }
    >
      <div className="floating-nav-items">
        {items.map(item => {
          const active = location.pathname === item.to
            || (item.to !== '/' && location.pathname.startsWith(item.to));
          return (
            <button
              key={item.to}
              onPointerDown={go(item.to)}
              className={`floating-nav-item${active ? ' active' : ''}`}
            >
              <span className="floating-nav-icon">
                <item.icon size={22} strokeWidth={1.5} />
              </span>
              <span className="floating-nav-label">{item.label}</span>
            </button>
          );
        })}
      </div>

      {cutoutX != null && (
        <span
          className="floating-nav-circle"
          style={{ left: cutoutX - CIRCLE_SIZE / 2 }}
          aria-hidden
        />
      )}
    </nav>
  );
}
