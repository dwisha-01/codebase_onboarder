import { Activity, LogOut, Settings } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useLogout, useMe } from '@/lib/auth';
import { cn } from '@/lib/utils';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')).toUpperCase() ||
    '?'
  );
}

/** Signed-in user's menu: who you are, the status page, and sign out. */
export function AccountMenu() {
  const me = useMe();
  const logout = useLogout();
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const user = me.data?.user;
  if (!user) return null;
  const item =
    'hover:bg-muted flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm';

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        className={cn(
          'bg-accent text-accent-foreground grid size-9 place-items-center rounded-full text-sm font-semibold',
          open && 'ring-ring ring-2',
        )}
      >
        <span aria-hidden="true">{initials(user.name)}</span>
        <span className="sr-only">Account: {user.name}</span>
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Account"
          className="bg-popover text-popover-foreground absolute right-0 z-50 mt-2 w-64 rounded-xl border border-border p-1.5 shadow-lg"
        >
          <div className="border-b border-border px-2.5 pt-1.5 pb-2.5">
            <p className="font-medium">{user.name}</p>
            <p className="text-muted-foreground truncate text-sm">
              {user.email ?? (user.githubLogin ? `@${user.githubLogin} on GitHub` : '')}
            </p>
          </div>
          <div className="flex flex-col pt-1.5">
            <Link href="/settings" role="menuitem" className={item} onClick={() => setOpen(false)}>
              <Settings className="size-4" aria-hidden="true" /> Account settings
            </Link>
            <Link href="/system" role="menuitem" className={item} onClick={() => setOpen(false)}>
              <Activity className="size-4" aria-hidden="true" /> Status
            </Link>
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() =>
                logout.mutate(undefined, {
                  onSettled: () => {
                    setOpen(false);
                    navigate('/login', { replace: true });
                  },
                })
              }
            >
              <LogOut className="size-4" aria-hidden="true" /> Log out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
