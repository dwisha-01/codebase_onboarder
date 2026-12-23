import { HttpError } from '../http/errors.js';

export class GithubApiError extends HttpError {}

/**
 * GET from api.github.com (the only host it talks to), with the user's token when they connected
 * one. Unauthenticated requests are limited by GitHub to 60 an hour per server IP.
 */
export async function githubGet<T>(
  path: string,
  options: { token?: string | null; fetch?: typeof fetch; signal?: AbortSignal } = {},
): Promise<T> {
  if (!path.startsWith('/')) throw new Error('GitHub API path must start with /');
  const response = await (options.fetch ?? fetch)(`https://api.github.com${path}`, {
    headers: {
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'codebase-onboarder',
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    signal: options.signal ?? AbortSignal.timeout(15_000),
  }).catch((error: unknown) => {
    throw new GithubApiError(
      502,
      'github_unreachable',
      `Could not reach GitHub: ${error instanceof Error ? error.message : 'network error'}.`,
    );
  });
  if (response.ok) return (await response.json()) as T;
  if (
    (response.status === 403 || response.status === 429) &&
    response.headers.get('x-ratelimit-remaining') === '0'
  ) {
    const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
    const minutes = reset ? Math.max(1, Math.ceil((reset - Date.now()) / 60_000)) : null;
    throw new GithubApiError(
      429,
      'github_rate_limited',
      `GitHub's limit for requests without sign-in is used up${minutes ? `; try again in about ${minutes} minutes` : ''}. Connecting GitHub under Account settings raises the limit.`,
    );
  }
  if (response.status === 404 || response.status === 403 || response.status === 401)
    throw new GithubApiError(
      404,
      'github_not_found',
      'GitHub could not find it. Check the link; if the repository is private, connect GitHub under Account settings.',
    );
  throw new GithubApiError(502, 'github_error', `GitHub answered with status ${response.status}.`);
}

/** Whether the repository is private, as seen with this token; null when it can't be told. */
export async function isPrivateRepository(
  owner: string,
  name: string,
  token: string,
  fetchImpl?: typeof fetch,
): Promise<boolean | null> {
  try {
    const repo = await githubGet<{ private?: boolean }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`,
      { token, fetch: fetchImpl },
    );
    return repo.private === true;
  } catch {
    return null;
  }
}
