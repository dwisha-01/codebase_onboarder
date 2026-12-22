import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, type RequestHandler, type Response } from 'express';
import { apiContract, DEMO_ANALYSIS_ID } from '@onboarder/shared';
import type { Config } from '../config.js';
import type { Logger } from '../logger.js';
import {
  clearCookie,
  OAUTH_STATE_COOKIE,
  readCookie,
  SESSION_COOKIE,
  setCookie,
} from '../auth/cookies.js';
import { dummyPasswordHash, hashPassword, verifyPassword } from '../auth/passwords.js';
import { publicUser, type AuthStore, type StoredUser } from '../auth/store.js';
import { HttpError } from './errors.js';
import { rateLimit } from './rate-limit.js';
import { registerRoute } from './route.js';

/** The signed-in user, set by `sessionUser()`; undefined when signed out or auth is off. */
export function currentUser(res: Response): StoredUser | undefined {
  return res.locals.user as StoredUser | undefined;
}

/** Reads the session cookie and puts the user (if any) on res.locals. */
export function sessionUser(store: AuthStore): RequestHandler {
  return (req, res, next) => {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) {
      const user = store.userForSession(token);
      if (user) res.locals.user = user;
    }
    next();
  };
}

/** With AUTH_REQUIRED, every /api route except /api/auth/* needs a signed-in user. */
export function requireLogin(config: Config): RequestHandler {
  return (req, res, next) => {
    if (!config.auth.required || !req.path.startsWith('/api/') || req.path.startsWith('/api/auth/'))
      return next();
    if (currentUser(res)) return next();
    next(new HttpError(401, 'login_required', 'Log in to continue.'));
  };
}

/**
 * An analysis is visible only to users linked to it (they submitted it, or got it from the cache of
 * the same commit). Others get 404, so ids of other people's analyses reveal nothing.
 */
export function analysisAccess(config: Config, store: AuthStore): RequestHandler {
  return (req, res, next) => {
    const id = req.params.id as string | undefined;
    const user = currentUser(res);
    if (!config.auth.required || !user || !id || id === 'analyze') return next();
    if (config.demoMode && id === DEMO_ANALYSIS_ID) return next();
    if (store.canAccess(user.id, id)) return next();
    next(new HttpError(404, 'analysis_not_found', 'No analysis with this id.'));
  };
}

/** Only same-site relative paths, so `next` can't send people to another site after login. */
function safeNext(value: unknown): string {
  return typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\')
    ? value
    : '/';
}

export interface AuthRouterDeps {
  config: Config;
  store: AuthStore;
  logger: Logger;
  /** Injected in tests; GitHub's OAuth endpoints are called with it. */
  fetch?: typeof fetch;
}

export function authRouter({
  config,
  store,
  logger,
  fetch: fetchImpl = fetch,
}: AuthRouterDeps): Router {
  const router = Router();
  // Password guessing is limited per client; the scrypt cost slows each attempt as well.
  const limiter = rateLimit({ limit: 20, windowMs: 15 * 60_000, name: 'login' });
  router.post(apiContract.login.path, limiter);
  router.post(apiContract.signup.path, limiter);

  const startSession = (req: Parameters<RequestHandler>[0], res: Response, user: StoredUser) => {
    const { token, maxAgeSeconds } = store.createSession(user.id, config.auth.sessionTtlDays);
    setCookie(req, res, SESSION_COOKIE, token, { maxAgeSeconds });
  };

  registerRoute(router, apiContract.me, ({ res }) => {
    const user = currentUser(res);
    return {
      authRequired: config.auth.required,
      user: user ? publicUser(user) : null,
      providers: { password: true, github: config.auth.github !== null },
    };
  });

  registerRoute(router, apiContract.signup, async ({ body, req, res }) => {
    const user = store.createPasswordUser(body.name, body.email, await hashPassword(body.password));
    if (!user)
      throw new HttpError(
        409,
        'email_taken',
        'An account with this email already exists. Log in instead.',
      );
    startSession(req, res, user);
    return { user: publicUser(user) };
  });

  registerRoute(router, apiContract.login, async ({ body, req, res }) => {
    const user = store.findByEmail(body.email);
    // Unknown email: still run a hash check so the response time doesn't reveal which emails exist.
    const ok = await verifyPassword(
      body.password,
      user?.passwordHash ?? (await dummyPasswordHash()),
    );
    if (!user || !user.passwordHash || !ok)
      throw new HttpError(
        401,
        'invalid_credentials',
        'That email and password don’t match an account.',
      );
    startSession(req, res, user);
    return { user: publicUser(user) };
  });

  registerRoute(router, apiContract.logout, ({ req, res }) => {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) store.deleteSession(token);
    clearCookie(req, res, SESSION_COOKIE);
    return { ok: true as const };
  });

  // --- Sign in with GitHub (OAuth web flow); full-page redirects, not JSON --------------------
  const callbackUrl = `${config.auth.publicWebUrl}/api/auth/github/callback`;
  const STATE_PATH = '/api/auth/github';

  router.get('/api/auth/github', (req, res) => {
    const github = config.auth.github;
    if (!github)
      throw new HttpError(
        404,
        'github_not_configured',
        'GitHub sign-in is not set up on this server.',
      );
    const state = randomBytes(24).toString('base64url');
    const next = safeNext(req.query.next);
    setCookie(req, res, OAUTH_STATE_COOKIE, `${state}|${next}`, {
      maxAgeSeconds: 600,
      path: STATE_PATH,
    });
    const url = new URL('https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', github.clientId);
    url.searchParams.set('redirect_uri', callbackUrl);
    url.searchParams.set('state', state);
    url.searchParams.set('scope', 'read:user');
    url.searchParams.set('allow_signup', 'true');
    res.redirect(302, url.toString());
  });

  router.get('/api/auth/github/callback', async (req, res) => {
    const github = config.auth.github;
    const fail = (reason: string) => {
      logger.warn({ reason }, 'GitHub sign-in failed');
      res.redirect(302, `${config.auth.publicWebUrl}/login?error=github`);
    };
    const saved = readCookie(req, OAUTH_STATE_COOKIE);
    clearCookie(req, res, OAUTH_STATE_COOKIE, STATE_PATH);
    if (!github) return fail('not configured');
    const [expected, next] = (saved ?? '').split('|');
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (
      !expected ||
      !code ||
      state.length !== expected.length ||
      !timingSafeEqual(Buffer.from(state), Buffer.from(expected))
    )
      return fail('state mismatch or missing code');

    try {
      const tokenResponse = await fetchImpl('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({
          client_id: github.clientId,
          client_secret: github.clientSecret,
          code,
          redirect_uri: callbackUrl,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const tokenBody = (await tokenResponse.json()) as { access_token?: string };
      if (!tokenResponse.ok || !tokenBody.access_token) return fail('token exchange refused');

      const userResponse = await fetchImpl('https://api.github.com/user', {
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${tokenBody.access_token}`,
          'user-agent': 'codebase-onboarder',
        },
        signal: AbortSignal.timeout(10_000),
      });
      const profile = (await userResponse.json()) as {
        id?: number;
        login?: string;
        name?: string | null;
      };
      if (!userResponse.ok || typeof profile.id !== 'number' || !profile.login)
        return fail('profile request refused');

      const user = store.upsertGithubUser(
        String(profile.id),
        profile.login,
        profile.name?.trim() || profile.login,
      );
      startSession(req, res, user);
      res.redirect(302, `${config.auth.publicWebUrl}${safeNext(next)}`);
    } catch (error) {
      fail(error instanceof Error ? error.message : 'request failed');
    }
  });

  return router;
}
