/**
 * Node's fetch reports every network problem as "TypeError: fetch failed" and hides the real reason
 * (DNS failure, reset connection, TLS problem) in `error.cause`. This walks the cause chain so logs
 * and CLI output show what actually went wrong.
 */
export function describeErrorChain(error: unknown, maxDepth = 5): string[] {
  const lines: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current !== undefined && current !== null && depth < maxDepth; depth++) {
    if (current instanceof Error) {
      const code = (current as NodeJS.ErrnoException).code;
      lines.push(`${current.name}: ${current.message}${code ? ` [${code}]` : ''}`);
      current = current.cause;
    } else {
      lines.push(String(current));
      break;
    }
  }
  return lines;
}

/** Plain-language hint for common network error codes seen while downloading models. */
export function networkHint(lines: string[]): string | null {
  const text = lines.join('\n');
  if (/ENOTFOUND|EAI_AGAIN/.test(text)) {
    return 'DNS could not resolve the host. Check your connection, or try a different DNS server (e.g. 1.1.1.1 or 8.8.8.8).';
  }
  if (/ECONNRESET|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|ECONNREFUSED/.test(text)) {
    return 'The connection was reset or timed out. Your network, ISP or firewall may be blocking the host; try another network (e.g. a mobile hotspot) or a VPN.';
  }
  if (/CERT|certificate|SELF_SIGNED|UNABLE_TO_(GET|VERIFY)/i.test(text)) {
    return 'TLS certificate check failed, usually because antivirus or a corporate proxy inspects HTTPS. Retry with NODE_OPTIONS=--use-system-ca so Node trusts the Windows certificate store.';
  }
  return null;
}
