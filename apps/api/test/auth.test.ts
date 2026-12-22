import path from 'node:path';
import { DEMO_ANALYSIS_ID, MeResponseSchema } from '@onboarder/shared';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPassword, verifyPassword } from '../src/auth/passwords.js';
import { ConversationStore } from '../src/ask/conversations.js';
import { cleanupFixtures, createFixtureRepo } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

const contexts: ReturnType<typeof createTestContext>[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((ctx) => ctx.close()));
  cleanupFixtures();
});

function setup(env: Record<string, string> = {}, authFetch?: typeof fetch) {
  const repo = createFixtureRepo({ 'README.md': '# hello\n', 'src/main.py': 'print("hi")\n' });
  const ctx = createTestContext({
    cloneUrlFor: () => repo.url,
    env: { AUTH_REQUIRED: 'true', ...env },
    authFetch,
  });
  contexts.push(ctx);
  return ctx;
}

const ADA = { name: 'Ada', email: 'Ada@Example.com', password: 'correct horse battery' };
const BOB = { name: 'Bob', email: 'bob@example.com', password: 'another long password' };

async function signedIn(app: ReturnType<typeof setup>['app'], who = ADA) {
  const agent = request.agent(app);
  await agent.post('/api/auth/signup').send(who).expect(201);
  return agent;
}

describe('passwords', () => {
  it('hashes with a random salt and verifies only the right password', async () => {
    const a = await hashPassword('s3cret-password');
    const b = await hashPassword('s3cret-password');
    expect(a).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain('s3cret');
    expect(await verifyPassword('s3cret-password', a)).toBe(true);
    expect(await verifyPassword('wrong-password', a)).toBe(false);
    expect(await verifyPassword('anything', 'not-a-hash')).toBe(false);
  });
});

describe('sign up, log in, log out', () => {
  it('signs up with a session cookie that is HttpOnly and SameSite=Lax', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/auth/signup').send(ADA).expect(201);
    expect(res.body.user).toMatchObject({
      name: 'Ada',
      email: 'ada@example.com',
      githubLogin: null,
    });
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/^onboarder_session=[\w-]{40,};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(JSON.stringify(res.body)).not.toContain(ADA.password);
  });

  it('refuses a second account with the same email (any letter case), and weak input', async () => {
    const { app } = setup();
    await request(app).post('/api/auth/signup').send(ADA).expect(201);
    const again = await request(app)
      .post('/api/auth/signup')
      .send({ ...ADA, email: 'ADA@example.com' })
      .expect(409);
    expect(again.body.error.code).toBe('email_taken');
    await request(app)
      .post('/api/auth/signup')
      .send({ ...BOB, password: 'short' })
      .expect(400);
    await request(app)
      .post('/api/auth/signup')
      .send({ ...BOB, email: 'not-an-email' })
      .expect(400);
  });

  it('logs in with the right password only, with one message for any failure', async () => {
    const { app } = setup();
    await request(app).post('/api/auth/signup').send(ADA).expect(201);
    const wrong = await request(app)
      .post('/api/auth/login')
      .send({ email: ADA.email, password: 'nope nope nope' })
      .expect(401);
    const unknown = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'nope nope nope' })
      .expect(401);
    expect(wrong.body.error).toEqual(unknown.body.error);
    expect(wrong.headers['set-cookie']).toBeUndefined();

    const agent = request.agent(app);
    await agent
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: ADA.password })
      .expect(200);
    const me = MeResponseSchema.parse((await agent.get('/api/auth/me').expect(200)).body);
    expect(me).toMatchObject({ authRequired: true, user: { name: 'Ada' } });
  });

  it('logs out: the cookie is cleared and the old session no longer works', async () => {
    const { app } = setup();
    const signup = await request(app).post('/api/auth/signup').send(ADA).expect(201);
    const cookie = String(signup.headers['set-cookie']).split(';')[0]!;
    await request(app).get('/api/repositories').set('Cookie', cookie).expect(200);
    const out = await request(app).post('/api/auth/logout').set('Cookie', cookie).expect(200);
    expect(String(out.headers['set-cookie'])).toContain('Max-Age=0');
    await request(app).get('/api/repositories').set('Cookie', cookie).expect(401);
    const me = await request(app).get('/api/auth/me').set('Cookie', cookie).expect(200);
    expect(me.body.user).toBeNull();
  });

  it('limits login attempts per client', async () => {
    const { app } = setup();
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      statuses.push(
        (
          await request(app)
            .post('/api/auth/login')
            .send({ email: 'x@example.com', password: 'guess' })
        ).status,
      );
    }
    expect(statuses.slice(0, 20).every((s) => s === 401)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});

describe('login required and private analyses', () => {
  it('needs a login for /api except auth routes; health stays open', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/repositories').expect(401);
    expect(res.body.error.code).toBe('login_required');
    await request(app)
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/a/b' })
      .expect(401);
    await request(app).get('/healthz').expect(200);
    const me = MeResponseSchema.parse((await request(app).get('/api/auth/me').expect(200)).body);
    expect(me).toEqual({
      authRequired: true,
      user: null,
      providers: { password: true, github: false },
    });
  });

  it('shows each user only their own analyses; others get 404 for the id', async () => {
    const { app, analyses } = setup();
    const ada = await signedIn(app, ADA);
    const bob = await signedIn(app, BOB);
    const res = await ada
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/acme/hello' })
      .expect(202);
    const id = res.body.analysisId as string;
    await analyses.queue.onIdle();

    expect(
      (await ada.get('/api/repositories').expect(200)).body.analyses.map(
        (a: { analysisId: string }) => a.analysisId,
      ),
    ).toEqual([id]);
    expect((await bob.get('/api/repositories').expect(200)).body.analyses).toEqual([]);
    await ada.get(`/api/repositories/${id}/overview`).expect(200);
    for (const path of ['status', 'overview', 'files', 'graph', 'interview']) {
      const denied = await bob.get(`/api/repositories/${id}/${path}`).expect(404);
      expect(denied.body.error.code).toBe('analysis_not_found');
    }
    await bob.post(`/api/repositories/${id}/retry`).expect(404);
  });

  it('gives the second user the cached analysis of the same commit, in their own list', async () => {
    const { app, analyses } = setup();
    const ada = await signedIn(app, ADA);
    const bob = await signedIn(app, BOB);
    const first = await ada
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/acme/hello' })
      .expect(202);
    await analyses.queue.onIdle();
    const second = await bob
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/acme/hello' })
      .expect(202);
    expect(second.body).toMatchObject({ analysisId: first.body.analysisId, reused: true });
    await bob.get(`/api/repositories/${first.body.analysisId}/overview`).expect(200);
  });

  it('lets every signed-in user open the bundled demo in demo mode', async () => {
    const demoDir = path.resolve(import.meta.dirname, '../../../demo/sample-repo');
    const { app, analyses } = setup({ DEMO_MODE: 'true', DEMO_REPO_DIR: demoDir });
    await analyses.seedDemo();
    await analyses.queue.onIdle();
    const ada = await signedIn(app);
    await ada.get(`/api/repositories/${DEMO_ANALYSIS_ID}/overview`).expect(200);
    await request(app).get(`/api/repositories/${DEMO_ANALYSIS_ID}/overview`).expect(401);
  });

  it('keeps Ask conversations private to their user', async () => {
    const { db, analyses } = setup();
    const id = analyses.submit({ url: 'https://github.com/acme/x' });
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1','A','t'), ('u2','B','t')",
    ).run();
    const conversations = new ConversationStore(db, 72);
    const cid = conversations.create(id, 'u1');
    expect(conversations.get(id, cid, 'u1')).not.toBeNull();
    expect(conversations.get(id, cid, 'u2')).toBeNull();
    expect(conversations.get(id, cid)).not.toBeNull(); // auth off: no owner check
  });

  it('works without accounts when AUTH_REQUIRED=false', async () => {
    const { app } = setup({ AUTH_REQUIRED: 'false' });
    await request(app).get('/api/repositories').expect(200);
    const me = await request(app).get('/api/auth/me').expect(200);
    expect(me.body).toMatchObject({ authRequired: false, user: null });
  });
});

describe('Sign in with GitHub', () => {
  const env = {
    GITHUB_CLIENT_ID: 'client-id',
    GITHUB_CLIENT_SECRET: 'client-secret',
    PUBLIC_WEB_URL: 'http://localhost:5173',
  };
  const fakeGitHub = () =>
    vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://github.com/login/oauth/access_token'))
        return Response.json({ access_token: 'gho_test' });
      if (url === 'https://api.github.com/user')
        return Response.json({ id: 42, login: 'octocat', name: 'The Octocat' });
      return new Response('unexpected', { status: 500 });
    });

  it('is offered only when configured', async () => {
    const off = setup();
    await request(off.app).get('/api/auth/github').expect(404);
    const on = setup(env);
    const me = await request(on.app).get('/api/auth/me').expect(200);
    expect(me.body.providers.github).toBe(true);
  });

  it('redirects to GitHub with a state, then signs in on the callback and returns to next', async () => {
    const github = fakeGitHub();
    const { app } = setup(env, github as unknown as typeof fetch);
    const agent = request.agent(app);
    const start = await agent.get('/api/auth/github?next=/analysis/abc/overview').expect(302);
    const location = new URL(start.headers.location as string);
    expect(location.origin + location.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(location.searchParams.get('client_id')).toBe('client-id');
    expect(location.searchParams.get('redirect_uri')).toBe(
      'http://localhost:5173/api/auth/github/callback',
    );
    const state = location.searchParams.get('state')!;
    expect(state.length).toBeGreaterThan(20);

    const back = await agent.get(`/api/auth/github/callback?code=abc&state=${state}`).expect(302);
    expect(back.headers.location).toBe('http://localhost:5173/analysis/abc/overview');
    const me = await agent.get('/api/auth/me').expect(200);
    expect(me.body.user).toMatchObject({
      name: 'The Octocat',
      githubLogin: 'octocat',
      email: null,
    });
    // The client secret goes only to GitHub's token endpoint.
    const tokenCall = github.mock.calls.find(([u]) => String(u).includes('access_token'))!;
    expect(String((tokenCall[1] as RequestInit).body)).toContain('client-secret');
  });

  it('rejects a callback whose state does not match, and never redirects off-site', async () => {
    const github = fakeGitHub();
    const { app } = setup(env, github as unknown as typeof fetch);
    const agent = request.agent(app);
    await agent.get('/api/auth/github?next=//evil.example').expect(302);
    const bad = await agent.get('/api/auth/github/callback?code=abc&state=forged').expect(302);
    expect(bad.headers.location).toBe('http://localhost:5173/login?error=github');
    expect(github).not.toHaveBeenCalled();

    const start = await agent.get('/api/auth/github?next=//evil.example').expect(302);
    const state = new URL(start.headers.location as string).searchParams.get('state');
    const ok = await agent.get(`/api/auth/github/callback?code=abc&state=${state}`).expect(302);
    expect(ok.headers.location).toBe('http://localhost:5173/');
  });

  it('reuses the same account on the next GitHub sign-in', async () => {
    const { app, db } = setup(env, fakeGitHub() as unknown as typeof fetch);
    for (let i = 0; i < 2; i++) {
      const agent = request.agent(app);
      const start = await agent.get('/api/auth/github').expect(302);
      const state = new URL(start.headers.location as string).searchParams.get('state');
      await agent.get(`/api/auth/github/callback?code=c${i}&state=${state}`).expect(302);
    }
    expect((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n).toBe(1);
  });
});
