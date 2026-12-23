import { useEffect, useRef } from 'react';
import { useLocation } from 'wouter';
import { analysisIdFromPath, GO_TO_TAB, isTypingTarget } from '@/lib/shortcuts';

/**
 * Global keys: `/` focuses the page's search or filter box, `g` then a letter opens a tab.
 * Renders nothing. Mount once inside the router.
 */
export function KeyboardShortcuts() {
  const [location, navigate] = useLocation();
  const pendingG = useRef<number | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      const id = analysisIdFromPath(location);
      if (event.key === '/') {
        const field =
          [...document.querySelectorAll<HTMLElement>('[data-shortcut="search"]')].find(
            (el) => el.offsetParent !== null || el.getClientRects().length > 0,
          ) ?? document.querySelector<HTMLElement>('[data-shortcut="search"]');
        if (field) {
          event.preventDefault();
          field.focus();
        }
        return;
      }
      if (event.key === 'g') {
        pendingG.current = window.setTimeout(() => (pendingG.current = null), 1200);
        return;
      }
      if (pendingG.current !== null) {
        window.clearTimeout(pendingG.current);
        pendingG.current = null;
        const target = GO_TO_TAB.find((t) => t.key === event.key.toLowerCase());
        if (target && id) {
          event.preventDefault();
          navigate(`/analysis/${id}/${target.tab}`);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [location, navigate]);

  return null;
}
