import { Keyboard } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { Button } from '@/components/ui/button';
import { analysisIdFromPath, GO_TO_TAB, isTypingTarget } from '@/lib/shortcuts';

const GENERAL = [
  { keys: ['/'], label: 'Focus the search or filter box on this page' },
  { keys: ['?'], label: 'Show this list' },
  { keys: ['Esc'], label: 'Close dialogs and menus' },
];

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="bg-muted text-foreground inline-flex min-w-6 items-center justify-center rounded border border-border px-1.5 font-mono text-xs">
      {children}
    </kbd>
  );
}

/** Help dialog plus the global key handler. Mount once inside the router. */
export function KeyboardShortcuts() {
  const [location, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const pendingG = useRef<number | null>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      if (typeof el.showModal === 'function') el.showModal();
      else el.setAttribute('open', '');
    } else if (!open && el.open) {
      if (typeof el.close === 'function') el.close();
      else el.removeAttribute('open');
    }
  }, [open]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      const id = analysisIdFromPath(location);
      if (event.key === '?') {
        event.preventDefault();
        setOpen(true);
        return;
      }
      if (event.key === '/') {
        const field =
          [...document.querySelectorAll<HTMLElement>('[data-shortcut="search"]')].find(
            (el) => el.offsetParent !== null || el.getClientRects().length > 0,
          ) ?? document.querySelector<HTMLElement>('[data-shortcut="search"]');
        if (field) {
          event.preventDefault();
          field.focus();
        } else if (id) {
          event.preventDefault();
          navigate(`/analysis/${id}/search`);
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

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts (?)"
        onClick={() => setOpen(true)}
      >
        <Keyboard aria-hidden="true" />
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby="shortcuts-title"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setOpen(false); // click on the backdrop
        }}
        className="bg-popover text-popover-foreground m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-border p-0 shadow-lg backdrop:bg-black/50"
      >
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 id="shortcuts-title" className="text-lg font-semibold">
              Keyboard shortcuts
            </h2>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
          <section className="flex flex-col gap-2">
            <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
              General
            </h3>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
              {GENERAL.map((s) => (
                <div key={s.label} className="contents">
                  <dt className="flex gap-1">
                    {s.keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </dt>
                  <dd>{s.label}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
              Go to a tab (in an analysis)
            </h3>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
              {GO_TO_TAB.map((s) => (
                <div key={s.key} className="contents">
                  <dt className="flex items-center gap-1">
                    <Kbd>g</Kbd>
                    <span className="text-muted-foreground text-xs">then</span>
                    <Kbd>{s.key}</Kbd>
                  </dt>
                  <dd>{s.label}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </dialog>
    </>
  );
}
