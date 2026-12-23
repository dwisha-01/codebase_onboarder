import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { attachToaster, TOAST_EVENT, type ToastDetail, type ToastTone } from '@/lib/notify';
import { cn } from '@/lib/utils';

interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}

const ICON = { success: CheckCircle2, info: Info, error: AlertTriangle } as const;
const ICON_CLASS = { success: 'text-success', info: 'text-info', error: 'text-danger' } as const;

/** Renders toasts sent with notify(). Mount once. */
export function Toaster({ duration = 2500 }: { duration?: number }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  }, []);

  const show = useCallback(
    (message: string, tone: ToastTone = 'success') => {
      const id = next.current++;
      setToasts((list) => [...list.slice(-2), { id, message, tone }]);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), duration),
      );
    },
    [dismiss, duration],
  );

  useEffect(() => {
    const onToast = (event: Event) => {
      const { message, tone } = (event as CustomEvent<ToastDetail>).detail;
      show(message, tone);
    };
    window.addEventListener(TOAST_EVENT, onToast);
    const { queued, detach } = attachToaster();
    for (const toast of queued) show(toast.message, toast.tone);
    const all = timers.current;
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast);
      detach();
      all.forEach(clearTimeout);
    };
  }, [show]);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Notifications"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4 sm:items-end"
    >
      {toasts.map((t) => {
        const Icon = ICON[t.tone];
        return (
          <div
            key={t.id}
            className={cn(
              'bg-popover text-popover-foreground pointer-events-auto flex max-w-sm items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm shadow-lg',
              'animate-[toast-in_var(--duration-base)_var(--ease-standard)]',
            )}
          >
            <Icon className={cn('size-4 shrink-0', ICON_CLASS[t.tone])} aria-hidden="true" />
            <span>{t.message}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="text-muted-foreground hover:text-foreground -mr-1 rounded p-0.5"
              aria-label="Dismiss notification"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
