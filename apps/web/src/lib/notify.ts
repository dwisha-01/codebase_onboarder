export type ToastTone = 'success' | 'info' | 'error';

export interface ToastDetail {
  message: string;
  tone: ToastTone;
}

export const TOAST_EVENT = 'onboarder:toast';

/**
 * Shows a short confirmation ("Copied", "Downloaded x.svg"). A window event rather than React
 * context, so plain helpers such as downloadBlob can report too; with no <ToastProvider> mounted
 * (component tests) nothing is shown.
 */
export function notify(message: string, tone: ToastTone = 'success'): void {
  if (toasters === 0) {
    // No <Toaster> listening yet (a page announcing something as it mounts): keep it for later.
    pending.push({ message, tone });
    if (pending.length > 3) pending.shift();
    return;
  }
  window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail: { message, tone } }));
}

let toasters = 0;
const pending: ToastDetail[] = [];

/** Called by <Toaster> when it starts listening; returns the messages sent before that. */
export function attachToaster(): { queued: ToastDetail[]; detach: () => void } {
  toasters++;
  return {
    queued: pending.splice(0),
    detach: () => {
      toasters--;
    },
  };
}

/** Copies text and confirms with a toast. Resolves false when the clipboard is unavailable. */
export async function copyText(text: string, what = 'Text'): Promise<boolean> {
  try {
    if (!navigator.clipboard) throw new Error('no clipboard');
    await navigator.clipboard.writeText(text);
    notify(`${what} copied`);
    return true;
  } catch {
    notify('Could not copy. Select the text and copy it manually.', 'error');
    return false;
  }
}
