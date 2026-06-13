import { useNavigate, useLocation } from 'react-router-dom';
import { flushSync } from 'react-dom';

/**
 * Returns an onClick handler for nav links that wraps the route change in the
 * browser's View Transitions API, giving a liquid blur-morph between pages.
 *
 * React Router's built-in `viewTransition` prop only works with the data-router
 * APIs, not the <BrowserRouter> + <Routes> setup this app uses — so we trigger
 * document.startViewTransition() ourselves. flushSync makes the navigation's
 * React re-render happen synchronously inside the transition callback, so the
 * API captures the *new* page (and the moved nav pill) for the morph.
 *
 * Falls back to normal client navigation when the API is unavailable, and
 * no-ops for same-page clicks. Pass the handler to a Link/NavLink onClick and
 * it calls e.preventDefault() only when it takes over the navigation.
 */
export function useViewTransitionNav() {
  const navigate = useNavigate();
  const location = useLocation();

  return (e, to) => {
    if (to === location.pathname) return;                       // already here
    if (typeof document.startViewTransition !== 'function') return; // let the link navigate normally
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return; // open-in-new-tab etc.
    e.preventDefault();
    document.startViewTransition(() => flushSync(() => navigate(to)));
  };
}
