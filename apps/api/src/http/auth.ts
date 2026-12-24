import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, type RequestHandler, type Response } from 'express';
import {
  apiContract,
  DEMO_ANALYSIS_ID,
  type LoginRequest,
  type SignupRequest,
} from '@onboarder/shared';
import type { Config } from '../config.js';
import type { Logger } from '../logger.js';
import {
  clearCookie,
  OAUTH_STATE_COOKIE,
  readCookie,
  readSessionToken,
  SESSION_COOKIE,
  setCookie,
} from '../auth/cookies.js';
import { dummyPasswordHash, hashPassword, verifyPassword } from '../auth/passwords.js';
import type { GithubTokenStore } from '../auth/github-tokens.js';
import { publicUser, type AuthStore, type StoredUser } from '../auth/store.js';
import {
  appUrl,
  isAppReturnUrl,
  isChallenge,
  MobileAuthFlows,
  type MobileFlow,
} from '../auth/mobile-flows.js';
import { passwordResetEmail, type Mailer } from '../mail/mailer.js';
import { HttpError } from './errors.js';
import { rateLimit } from './rate-limit.js';
import { registerRoute } from './route.js';

/** The signed-in user, set by `sessionUser()`; undefined when signed out or auth is off. */
export function currentUser(res: Response): StoredUser | undefined {
  return res.locals.user as StoredUser | undefined;
}

/** Reads the session (cookie or bearer token) and puts the user (if any) on res.locals. */
export function sessionUser(store: AuthStore): RequestHandler {
  return (req, res, next) => {
    const token = readSessionToken(req);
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
  mailer: Mailer;
  githubTokens: GithubTokenStore;
  /** Injected in tests; GitHub's OAuth endpoints are called with it. */
  fetch?: typeof fetch;
  /** Pending mobile GitHub sign-ins (injected in tests to control the clock). */
  mobileFlows?: MobileAuthFlows;
}

/** Reset links work for this long, once. */
export const RESET_TTL_MINUTES = 60;

export function authRouter({
  config,
  store,
  logger,
  mailer,
  githubTokens,
  fetch: fetchImpl = fetch,
  mobileFlows = new MobileAuthFlows(),
}: AuthRouterDeps): Router {
  const router = Router();
  // Password guessing is limited per client; the scrypt cost slows each attempt as well.
  const limiter = rateLimit({ limit: 20, windowMs: 15 * 60_000, name: 'login' });
  router.post(apiContract.login.path, limiter);
  router.post(apiContract.signup.path, limiter);
  router.post(apiContract.tokenLogin.path, limiter);
  router.post(apiContract.tokenSignup.path, limiter);
  router.post(apiContract.tokenGithub.path, limiter);
  router.post(apiContract.resetPassword.path, limiter);
  // Reset emails are limited harder: each one can land in someone's inbox.
  router.post(
    apiContract.forgotPassword.path,
    rateLimit({ limit: 5, windowMs: 15 * 60_000, name: 'forgot-password' }),
  );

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

  const signUp = async (body: SignupRequest): Promise<StoredUser> => {
    const user = store.createPasswordUser(body.name, body.email, await hashPassword(body.password));
    if (!user)
      throw new HttpError(
        409,
        'email_taken',
        'An account with this email already exists. Log in instead.',
      );
    return user;
  };

  const logIn = async (body: LoginRequest): Promise<StoredUser> => {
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
    return user;
  };

  /** For the mobile app: the session token in the body, no cookie. */
  const tokenSession = (user: StoredUser) => {
    const { token, maxAgeSeconds } = store.createSession(user.id, config.auth.sessionTtlDays);
    const expiresAt = new Date(Date.now() + maxAgeSeconds * 1000).toISOString();
    return { user: publicUser(user), token, expiresAt };
  };

  registerRoute(router, apiContract.signup, async ({ body, req, res }) => {
    const user = await signUp(body);
    startSession(req, res, user);
    return { user: publicUser(user) };
  });

  registerRoute(router, apiContract.login, async ({ body, req, res }) => {
    const user = await logIn(body);
    startSession(req, res, user);
    return { user: publicUser(user) };
  });

  registerRoute(router, apiContract.tokenSignup, async ({ body }) =>
    tokenSession(await signUp(body)),
  );
  registerRoute(router, apiContract.tokenLogin, async ({ body }) =>
    tokenSession(await logIn(body)),
  );

  // Mobile GitHub sign-in, step 3: trade the one-time code (+ PKCE verifier) for a session.
  registerRoute(router, apiContract.tokenGithub, ({ body }) => {
    const userId = mobileFlows.redeemCode(body.code, body.verifier);
    const user = userId ? store.findById(userId) : null;
    if (!user)
      throw new HttpError(
        400,
        'invalid_github_code',
        'This GitHub sign-in expired or was already used. Try again.',
      );
    return tokenSession(user);
  });

  // Mobile "connect GitHub for private repositories": a one-time code for the in-app browser.
  registerRoute(router, apiContract.githubMobileLink, ({ res }) => {
    const user = currentUser(res);
    if (!user) throw new HttpError(401, 'login_required', 'Log in to continue.');
    return { link: mobileFlows.issueLink(user.id) };
  });

  // Always the same answer, whether or not the email has an account, so it reveals nothing.
  registerRoute(router, apiContract.forgotPassword, ({ body }) => {
    const user = store.findByEmail(body.email);
    if (user?.email && user.passwordHash) {
      const token = store.createPasswordReset(user.id, RESET_TTL_MINUTES);
      const link = `${config.auth.publicWebUrl}/reset-password?token=${encodeURIComponent(token)}`;
      const message = passwordResetEmail(user.name, link, RESET_TTL_MINUTES);
      // Not awaited: a slow mail server must not make known emails answer slower than unknown ones.
      mailer
        .send({ ...message, to: user.email })
        .catch((error: unknown) =>
          logger.error({ err: error, to: user.email }, 'could not send the password reset email'),
        );
    }
    return { ok: true as const };
  });

  registerRoute(router, apiContract.resetPassword, async ({ body, req, res }) => {
    const user = store.consumePasswordReset(body.token, await hashPassword(body.password));
    if (!user)
      throw new HttpError(
        400,
        'invalid_reset_token',
        'This reset link is invalid, already used or expired. Ask for a new one.',
      );
    startSession(req, res, user);
    return { user: publicUser(user) };
  });

  registerRoute(router, apiContract.logout, ({ req, res }) => {
    const token = readSessionToken(req);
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
    // "private": a signed-in user grants access to their private repositories (repo scope).
    const intent = req.query.intent === 'private' ? 'private' : 'signin';
    let mobile: MobileFlow | null = null;
    if (req.query.client === 'mobile') {
      const returnUrl = req.query.return;
      if (!isAppReturnUrl(returnUrl))
        throw new HttpError(
          400,
          'invalid_return_url',
          'The app address to come back to is not valid.',
        );
      if (intent === 'signin') {
        if (!isChallenge(req.query.challenge))
          return res.redirect(302, appUrl(returnUrl, { error: 'github' }));
        mobile = { returnUrl, intent, challenge: req.query.challenge };
      } else {
        const userId = mobileFlows.redeemLink(req.query.link);
        if (!userId) return res.redirect(302, appUrl(returnUrl, { github: 'expired' }));
        mobile = { returnUrl, intent, userId };
      }
    } else if (intent === 'private' && !currentUser(res)) {
      res.redirect(302, `${config.auth.publicWebUrl}/login?next=%2Fsettings`);
      return;
    }
    const state = randomBytes(24).toString('base64url');
    if (mobile) mobileFlows.start(state, mobile);
    const next = safeNext(req.query.next);
    setCookie(req, res, OAUTH_STATE_COOKIE, `${state}|${next}|${intent}`, {
      maxAgeSeconds: 600,
      path: STATE_PATH,
    });
    const url = new URL('https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', github.clientId);
    url.searchParams.set('redirect_uri', callbackUrl);
    url.searchParams.set('state', state);
    // GitHub has no read-only scope for private repositories; the app only ever reads with it.
    url.searchParams.set('scope', intent === 'private' ? 'read:user repo' : 'read:user');
    url.searchParams.set('allow_signup', 'true');
    res.redirect(302, url.toString());
  });

  router.get('/api/auth/github/callback', async (req, res) => {
    const github = config.auth.github;
    const saved = readCookie(req, OAUTH_STATE_COOKIE);
    clearCookie(req, res, OAUTH_STATE_COOKIE, STATE_PATH);
    const [expected, next, intent] = (saved ?? '').split('|');
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    // A sign-in started by the mobile app goes back to the app, never to a web page.
    const mobile = state ? mobileFlows.finish(state) : null;
    const fail = (reason: string) => {
      logger.warn({ reason, mobile: !!mobile }, 'GitHub sign-in failed');
      res.redirect(
        302,
        mobile
          ? appUrl(
              mobile.returnUrl,
              mobile.intent === 'private' ? { github: 'failed' } : { error: 'github' },
            )
          : `${config.auth.publicWebUrl}/login?error=github`,
      );
    };
    if (!github) return fail('not configured');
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
      const tokenBody = (await tokenResponse.json()) as { access_token?: string; scope?: string };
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

      if (intent === 'private') {
        const signedIn = mobile?.userId ? store.findById(mobile.userId) : currentUser(res);
        if (!signedIn) return fail('connect without a session');
        const back = (result: string) =>
          res.redirect(
            302,
            mobile
              ? appUrl(mobile.returnUrl, { github: result })
              : `${config.auth.publicWebUrl}/settings?github=${result}`,
          );
        if (!store.linkGithub(signedIn.id, String(profile.id), profile.login)) return back('taken');
        const scopes = (tokenBody.scope ?? '').split(/[,\s]+/).filter(Boolean);
        if (!scopes.includes('repo')) return back('no-access');
        githubTokens.save(signedIn.id, tokenBody.access_token, scopes, profile.login);
        return back('connected');
      }

      const user = store.upsertGithubUser(
        String(profile.id),
        profile.login,
        profile.name?.trim() || profile.login,
      );
      if (mobile?.challenge) {
        // No cookie for the app: a one-time code it trades (with its verifier) for a session.
        return res.redirect(
          302,
          appUrl(mobile.returnUrl, { code: mobileFlows.issueCode(user.id, mobile.challenge) }),
        );
      }
      startSession(req, res, user);
      res.redirect(302, `${config.auth.publicWebUrl}${safeNext(next)}`);
    } catch (error) {
      fail(error instanceof Error ? error.message : 'request failed');
    }
  });

  return router;
}
