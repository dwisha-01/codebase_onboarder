import { TokenAuthResponseSchema } from '@onboarder/shared';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appUrl,
  challengeFor,
  isAppReturnUrl,
  MOBILE_CODE_TTL_MS,
  MobileAuthFlows,
} from '../src/auth/mobile-flows.js';
import { createTestContext } from './helpers/test-app.js';

const contexts: ReturnType<typeof createTestContext>[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((ctx) => ctx.close()));
});

const env = {
  AUTH_REQUIRED: 'true',
  GITHUB_CLIENT_ID: 'client-id',
  GITHUB_CLIENT_SECRET: 'client-secret',
  PUBLIC_WEB_URL: 'http://192.168.1.20:5173',
};

function fakeGitHub(scope = 'read:user') {
  return vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.startsWith('https://github.com/login/oauth/access_token'))
      return Response.json({ access_token: 'gho_test', scope });
    if (url === 'https://api.github.com/user')
      return Response.json({ id: 42, login: 'octocat', name: 'The Octocat' });
    return new Response('unexpected', { status: 500 });
  });
}

function setup(github = fakeGitHub()) {
  const ctx = createTestContext({ env, authFetch: github as unknown as typeof fetch });
  contexts.push(ctx);
  return ctx;
}

const VERIFIER = 'v'.repeat(30) + 'erifier-with._~chars-ok';
const RETURN = 'exp://192.168.1.20:8081/--/auth';

/** Runs the browser part: start, GitHub (faked), callback. Returns where the app is sent. */
async function browserFlow(app: Parameters<typeof request.agent>[0], query: string) {
  const browser = request.agent(app);
  const start = await browser.get(`/api/auth/github?client=mobile&${query}`).expect(302);
  const github = new URL(start.headers.location as string);
  if (github.hostname !== 'github.com') return new URL(start.headers.location as string);
  expect(github.searchParams.get('redirect_uri')).toBe(
    'http://192.168.1.20:5173/api/auth/github/callback',
  );
  const state = github.searchParams.get('state')!;
  const back = await browser.get(`/api/auth/github/callback?code=gh&state=${state}`).expect(302);
  return new URL(back.headers.location as string);
}

describe('mobile GitHub sign-in (one-time code + PKCE)', () => {
  it('sends the app a one-time code, never a session, and trades it for a token once', async () => {
    const { app } = setup();
    const q = new URLSearchParams({ return: RETURN, challenge: challengeFor(VERIFIER) });
    const back = await browserFlow(app, q.toString());
    expect(back.href.split('?')[0]).toBe('exp://192.168.1.20:8081/--/auth');
    const code = back.searchParams.get('code')!;
    expect(code).toMatch(/^[A-Za-z0-9_-]{40,}$/);

    const session = await request(app)
      .post('/api/auth/token/github')
      .send({ code, verifier: VERIFIER })
      .expect(200);
    expect(session.headers['set-cookie']).toBeUndefined();
    const { token, user } = TokenAuthResponseSchema.parse(session.body);
    expect(user.githubLogin).toBe('octocat');
    await request(app).get('/api/repositories').set('authorization', `Bearer ${token}`).expect(200);

    const again = await request(app)
      .post('/api/auth/token/github')
      .send({ code, verifier: VERIFIER })
      .expect(400);
    expect(again.body.error.code).toBe('invalid_github_code');
  });

  it('refuses the code without the right verifier (a stolen link is useless)', async () => {
    const { app } = setup();
    const q = new URLSearchParams({ return: RETURN, challenge: challengeFor(VERIFIER) });
    const code = (await browserFlow(app, q.toString())).searchParams.get('code')!;
    await request(app)
      .post('/api/auth/token/github')
      .send({ code, verifier: 'x'.repeat(43) })
      .expect(400);
    // Used up by the failed attempt, so guessing the verifier doesn't work either.
    await request(app)
      .post('/api/auth/token/github')
      .send({ code, verifier: VERIFIER })
      .expect(400);
  });

  it('only goes back to the app (onboarder:// or Expo Go), never to a web page', async () => {
    const { app } = setup();
    const challenge = challengeFor(VERIFIER);
    for (const bad of ['https://evil.example/auth', 'javascript:alert(1)', '//evil.example', ''])
      await request(app)
        .get(`/api/auth/github?client=mobile&${new URLSearchParams({ return: bad, challenge })}`)
        .expect(400);
    const missing = await browserFlow(app, new URLSearchParams({ return: RETURN }).toString());
    expect(missing.searchParams.get('error')).toBe('github');
  });

  it('connects GitHub for private repositories with a one-time link code', async () => {
    const { app, githubTokens } = setup(fakeGitHub('read:user,repo'));
    const { token, user } = TokenAuthResponseSchema.parse(
      (
        await request(app)
          .post('/api/auth/token/signup')
          .send({ name: 'Ada', email: 'ada@example.com', password: 'correct horse battery' })
      ).body,
    );
    await request(app).post('/api/auth/github/mobile-link').expect(401);
    const { link } = (
      await request(app)
        .post('/api/auth/github/mobile-link')
        .set('authorization', `Bearer ${token}`)
        .expect(200)
    ).body as { link: string };

    const back = await browserFlow(
      app,
      new URLSearchParams({ intent: 'private', link, return: RETURN }).toString(),
    );
    expect(back.searchParams.get('github')).toBe('connected');
    expect(githubTokens.connection(user.id)?.login).toBe('octocat');

    // The link code works once.
    const reused = await browserFlow(
      app,
      new URLSearchParams({ intent: 'private', link, return: RETURN }).toString(),
    );
    expect(reused.searchParams.get('github')).toBe('expired');
  });
});

describe('MobileAuthFlows', () => {
  it('expires codes', () => {
    let now = 1_000;
    const flows = new MobileAuthFlows(() => now);
    const code = flows.issueCode('u1', challengeFor(VERIFIER));
    now += MOBILE_CODE_TTL_MS + 1;
    expect(flows.redeemCode(code, VERIFIER)).toBeNull();
    const fresh = flows.issueCode('u1', challengeFor(VERIFIER));
    expect(flows.redeemCode(fresh, VERIFIER)).toBe('u1');
  });

  it('accepts only app return URLs and keeps their own query', () => {
    expect(isAppReturnUrl('onboarder://auth')).toBe(true);
    expect(isAppReturnUrl('exps://u.expo.dev/--/auth')).toBe(true);
    expect(isAppReturnUrl('http://localhost/auth')).toBe(false);
    expect(isAppReturnUrl('onboarder://user:pw@auth')).toBe(false);
    expect(appUrl('onboarder://auth?x=1', { code: 'c' })).toBe('onboarder://auth?x=1&code=c');
  });
});
