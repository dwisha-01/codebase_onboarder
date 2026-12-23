import { Router } from 'express';
import { apiContract } from '@onboarder/shared';
import type { Config } from '../config.js';
import type { Db } from '../db/database.js';
import type { Logger } from '../logger.js';
import { clearCookie, readCookie, SESSION_COOKIE } from '../auth/cookies.js';
import type { GithubTokenStore } from '../auth/github-tokens.js';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import { publicUser, type AuthStore, type StoredUser } from '../auth/store.js';
import { deleteAnalysis } from '../maintenance/retention.js';
import { currentUser } from './auth.js';
import { HttpError } from './errors.js';
import { rateLimit } from './rate-limit.js';
import { registerRoute } from './route.js';

export interface AccountRouterDeps {
  config: Config;
  db: Db;
  store: AuthStore;
  githubTokens: GithubTokenStore;
  logger: Logger;
  fetch?: typeof fetch;
}

/** Account settings for the signed-in user (requireLogin runs before these routes). */
export function accountRouter({
  config,
  db,
  store,
  githubTokens,
  logger,
  fetch: fetchImpl = fetch,
}: AccountRouterDeps): Router {
  const router = Router();
  // Password checks here can be guessed at too.
  const limiter = rateLimit({ limit: 20, windowMs: 15 * 60_000, name: 'account' });
  router.post(apiContract.changePassword.path, limiter);
  router.post(apiContract.deleteAccount.path, limiter);

  const signedIn = (res: Parameters<typeof currentUser>[0]): StoredUser => {
    const user = currentUser(res);
    if (!user) throw new HttpError(401, 'login_required', 'Log in to continue.');
    return user;
  };

  const describe = (user: StoredUser) => {
    const connection = githubTokens.connection(user.id);
    return {
      user: publicUser(user),
      hasPassword: !!user.passwordHash,
      sessions: store.sessionCount(user.id),
      github: {
        available: config.auth.github !== null,
        privateRepos: connection
          ? { login: connection.login, connectedAt: connection.connectedAt }
          : null,
      },
    };
  };

  registerRoute(router, apiContract.account, ({ res }) => describe(signedIn(res)));

  registerRoute(router, apiContract.updateAccount, ({ body, res }) => {
    const user = store.rename(signedIn(res).id, body.name)!;
    return describe(user);
  });

  registerRoute(router, apiContract.changePassword, async ({ body, req, res }) => {
    const user = signedIn(res);
    if (!user.passwordHash)
      throw new HttpError(
        400,
        'no_password',
        'This account signs in with GitHub and has no password.',
      );
    if (!(await verifyPassword(body.currentPassword, user.passwordHash)))
      throw new HttpError(400, 'wrong_password', 'Your current password is not right.');
    store.setPassword(user.id, await hashPassword(body.newPassword));
    // Anyone who knew the old password is signed out everywhere else.
    store.endOtherSessions(user.id, readCookie(req, SESSION_COOKIE));
    return { ok: true as const };
  });

  registerRoute(router, apiContract.endOtherSessions, ({ req, res }) => ({
    ended: store.endOtherSessions(signedIn(res).id, readCookie(req, SESSION_COOKIE)),
  }));

  registerRoute(router, apiContract.disconnectGithub, ({ res }) => {
    const user = signedIn(res);
    const token = githubTokens.token(user.id);
    githubTokens.remove(user.id);
    // Best effort: also revoke the grant at GitHub so the token stops working there too.
    const github = config.auth.github;
    if (token && github) {
      fetchImpl(`https://api.github.com/applications/${github.clientId}/grant`, {
        method: 'DELETE',
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Basic ${Buffer.from(`${github.clientId}:${github.clientSecret}`).toString('base64')}`,
          'content-type': 'application/json',
          'user-agent': 'codebase-onboarder',
        },
        body: JSON.stringify({ access_token: token }),
        signal: AbortSignal.timeout(10_000),
      }).catch((error: unknown) =>
        logger.warn({ err: error }, 'could not revoke the GitHub grant'),
      );
    }
    return describe(user);
  });

  registerRoute(router, apiContract.deleteAccount, async ({ body, req, res }) => {
    const user = signedIn(res);
    if (user.passwordHash && !(await verifyPassword(body.password ?? '', user.passwordHash)))
      throw new HttpError(400, 'wrong_password', 'Your password is not right.');
    // Private repositories' analyses hold private code: delete them, not just the link.
    const privateAnalyses = db
      .prepare('SELECT id FROM analyses WHERE owner_user_id = ? AND is_private = 1')
      .all(user.id) as { id: string }[];
    for (const { id } of privateAnalyses) await deleteAnalysis(db, config, id);
    githubTokens.remove(user.id);
    store.deleteUser(user.id);
    clearCookie(req, res, SESSION_COOKIE);
    logger.info({ userId: user.id, privateAnalyses: privateAnalyses.length }, 'account deleted');
    return { ok: true as const };
  });

  return router;
}
