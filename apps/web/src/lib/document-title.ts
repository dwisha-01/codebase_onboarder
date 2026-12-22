import { useEffect } from 'react';

export const APP_NAME = 'Codebase Onboarder';

/** Sets the browser tab title: "<part> · <part> · Codebase Onboarder". */
export function useDocumentTitle(...parts: (string | null | undefined)[]): void {
  const title = [...parts.filter(Boolean), APP_NAME].join(' · ');
  useEffect(() => {
    document.title = title;
  }, [title]);
}
