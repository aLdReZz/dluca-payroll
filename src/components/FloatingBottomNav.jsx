import { useRef, useEffect, useLayoutEffect, useState, useCallback } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

const PILL_INSET = 1; // horizontal gap between the sliding pill and the tab edges (only one pill shows at a time, so it can run nearly tab-width for label breathing room)

export default function FloatingBottomNav({ items, onMore, moreActive, onTabClick }) {
  const navRef = useRef(null);
  const [pill, setPill] = useState(null); // { left, width } of the active tab, measured
  const location = useLocation();

  // Measure the active tab so the highlight pill can slide to it. Measured
  // positions (not index math) keep this correct across breakpoints/safe-area.
  const measure = useCallback(() => {
    const el = navRef.current?.querySelector('.floating-nav-item.active');
    if (el && navRef.current) {
      const navRect = navRef.current.getBoundingClientRect();
      const itemRect = el.getBoundingClientRect();
      setPill({
        left: itemRect.left - navRect.left + PILL_INSET,
        width: itemRect.width - PILL_INSET * 2,
      });
    } else {
      setPill(null);
    }
  }, []);

  useLayoutEffect(() => {
    measure();
  }, [location.pathname, items, moreActive, measure]);

  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  return (
    <nav className="floating-bottom-nav" ref={navRef}>
      {pill != null && (
        <span
          className="floating-nav-pill"
          style={{ left: pill.left, width: pill.width }}
          aria-hidden
        />
      )}

      <div className="floating-nav-items">
        {items.map(item => item.action === 'more' ? (
          <button
            key="more"
            type="button"
            onClick={onMore}
            className={`floating-nav-item${moreActive ? ' active' : ''}`}
          >
            <span className="floating-nav-icon">
              <item.icon size={22} strokeWidth={1.8} />
            </span>
            <span className="floating-nav-label">{item.label}</span>
          </button>
        ) : (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={onTabClick}
            className={({ isActive }) =>
              `floating-nav-item${isActive && !moreActive ? ' active' : ''}`
            }
          >
            <span className="floating-nav-icon">
              <item.icon size={22} strokeWidth={1.8} />
            </span>
            <span className="floating-nav-label">{item.label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
