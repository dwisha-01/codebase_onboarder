export type ServerUrlResult = { ok: true; url: string } | { ok: false; error: string };

/**
 * Cleans up what the user typed as the server address: adds http:// when no scheme is given
 * (LAN addresses usually have none), keeps an optional path prefix (a reverse proxy), and drops
 * trailing slashes, a query and a fragment. Only http and https are allowed.
 */
export function normalizeServerUrl(input: string): ServerUrlResult {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, error: 'Enter the server address.' };
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return { ok: false, error: 'That is not a valid address. Example: http://192.168.1.20:5173' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    return { ok: false, error: 'Use an http:// or https:// address.' };
  if (!url.hostname) return { ok: false, error: 'The address needs a host name or IP address.' };
  if (url.username || url.password)
    return { ok: false, error: 'Leave the user name and password out of the address.' };
  const path = url.pathname.replace(/\/+$/, '');
  return { ok: true, url: `${url.protocol}//${url.host}${path}` };
}
