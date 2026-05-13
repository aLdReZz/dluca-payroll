import { useRef, useState, useEffect, useCallback } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

const CIRCLE_SIZE = 52;
const CUTOUT_R = CIRCLE_SIZE / 2 + 2;

export default function FloatingBottomNav({ items }) {
  const navRef = useRef(null);
  const [navWidth, setNavWidth] = useState(0);
  const location = useLocation();

  // Keep track of navbar pixel width via ResizeObserver
  const refCallback = useCallback(node => {
    if (node) {
      navRef.current = node;
      setNavWidth(node.offsetWidth);
    }
  }, []);

  useEffect(() => {
    const el = navRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      setNavWidth(entries[0].contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute cutout position from active index — no DOM measurement needed
  const activeIndex = items.findIndex(item => {
    const path = location.pathname;
    return path === item.to || (item.to !== '/' && path.startsWith(item.to));
  });

  const cutoutX = navWidth > 0 && activeIndex >= 0
    ? (activeIndex + 0.5) * (navWidth / items.length)
    : null;

  return (
    <nav
      className="floating-bottom-nav"
      ref={refCallback}
      style={
        cutoutX != null
          ? {
              background: `radial-gradient(circle ${CUTOUT_R}px at ${cutoutX}px 0%, transparent ${CUTOUT_R}px, rgb(20,20,20) ${CUTOUT_R}px)`,
            }
          : undefined
      }
    >
      <div className="floating-nav-items">
        {items.map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `floating-nav-item${isActive ? ' active' : ''}`
            }
          >
            <span className="floating-nav-icon">
              <item.icon size={22} strokeWidth={1.5} />
            </span>
            <span className="floating-nav-label">{item.label}</span>
          </NavLink>
        ))}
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
