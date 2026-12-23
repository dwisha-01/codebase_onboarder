export interface PullRequestRef {
  owner: string;
  name: string;
  number: number;
}

/**
 * Parses https://github.com/<owner>/<repo>/pull/<n> (optionally followed by /files, /commits, a
 * query or a hash). Returns null for anything else, including other hosts.
 */
export function parsePullRequestUrl(input: string): PullRequestRef | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !['github.com', 'www.github.com'].includes(url.hostname))
    return null;
  if (url.username || url.password || url.port) return null;
  const match =
    /^\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})\/pull\/(\d{1,9})(?:\/(?:files|commits|checks))?\/?$/.exec(
      url.pathname,
    );
  if (!match) return null;
  const name = match[2]!.replace(/\.git$/, '');
  if (name === '.' || name === '..') return null;
  return { owner: match[1]!, name, number: Number(match[3]) };
}
