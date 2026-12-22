import type { Os } from '@onboarder/shared';

/** The visitor's operating system, for picking which commands to show first. */
export function detectOs(
  nav: Pick<Navigator, 'userAgent' | 'platform'> | undefined = globalThis.navigator,
): Os {
  const text = `${nav?.platform ?? ''} ${nav?.userAgent ?? ''}`.toLowerCase();
  if (text.includes('win')) return 'windows';
  if (text.includes('mac') || text.includes('iphone') || text.includes('ipad')) return 'macos';
  return 'linux';
}

export function parseOs(value: string | null): Os | null {
  return value === 'windows' || value === 'macos' || value === 'linux' ? value : null;
}
