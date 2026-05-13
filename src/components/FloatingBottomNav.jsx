import { useRef, useEffect, useState, useCallback } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

const CIRCLE_SIZE = 52;
const CUTOUT_R = CIRCLE_SIZE / 2 + 2;

export default function FloatingBottomNav({ items }) {
  const navRef = useRef(null);
  const [cutoutX, setCutoutX] = useState(null);
  const location = useLocation();

  const measure = useCallback(() => {
    const el = navRef.current?.querySelector('.floating-nav-item.active');
    if (el && navRef.current) {
      const navRect = navRef.current.getBoundingClientRect();
      const itemRect = el.getBoundingClientRect();
      setCutoutX(itemRect.left + itemRect.width / 2 - navRect.left);
    }
  }, []);

  useEffect(() => {
    // Measure after paint so layout is settled
    const raf = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(raf);
  }, [location.pathname, items, measure]);

  // Also measure on resize
  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  return (
    <nav
      className="floating-bottom-nav"
      ref={navRef}
      style={
        cutoutX != null
          ? {
              background: `radial-gradient(circle ${CUTOUT_R}px at ${cutoutX}px 0%, transparent ${CUTOUT_R}px, rgba(20,20,20,0.85) ${CUTOUT_R}px)`,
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

      {/* Elevated active circle — sits in the cutout and extends above */}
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
