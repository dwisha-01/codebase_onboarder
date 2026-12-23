import fs from 'node:fs';
import path from 'node:path';
import { AccountResponseSchema } from '@onboarder/shared';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decrypt, encrypt, loadSecretKey } from '../src/auth/secret-key.js';
import { buildCloneArgs, gitEnvironment } from '../src/ingestion/git-clone.js';
import type { cloneRepository } from '../src/ingestion/git-clone.js';
import type { MailMessage, Mailer } from '../src/mail/mailer.js';
import { cleanupFixtures } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

const contexts: ReturnType<typeof createTestContext>[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((ctx) => ctx.close()));
  cleanupFixtures();
});

function fakeMailer() {
  const sent: MailMessage[] = [];
  const mailer: Mailer = {
    kind: 'console',
    send: async (message) => {
      sent.push(message);
    },
  };
  return { mailer, sent };
}

const GITHUB_ENV = {
  GITHUB_CLIENT_ID: 'client-id',
  GITHUB_CLIENT_SECRET: 'client-secret',
  PUBLIC_WEB_URL: 'http://localhost:5173',
};

function setup(
  options: {
    env?: Record<string, string>;
    authFetch?: typeof fetch;
    clone?: typeof cloneRepository;
  } = {},
) {
  const { mailer, sent } = fakeMailer();
  const ctx = createTestContext({
    env: { AUTH_REQUIRED: 'true', ...options.env },
    mailer,
    authFetch: options.authFetch,
    clone: options.clone,
  });
  contexts.push(ctx);
  return { ...ctx, sent };
}

const ADA = { name: 'Ada', email: 'ada@example.com', password: 'correct horse battery' };

async function signUp(app: ReturnType<typeof setup>['app'], who = ADA) {
  const agent = request.agent(app);
  await agent.post('/api/auth/signup').send(who).expect(201);
  return agent;
}

const tokenFrom = (text: string) => /token=([\w%-]+)/.exec(text)![1]!;

describe('forgot and reset password', () => {
  it('emails a single-use link for a known email, and answers the same for an unknown one', async () => {
    const { app, sent } = setup();
    await signUp(app);
    const known = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'ADA@example.com' })
      .expect(200);
    const unknown = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'nobody@example.com' })
      .expect(200);
    expect(known.body).toEqual(unknown.body);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      to: 'ada@example.com',
      subject: 'Reset your Codebase Onboarder password',
    });
    expect(sent[0]!.text).toMatch(/^http:\/\/localhost:5173\/reset-password\?token=[\w%-]{40,}$/m);
    expect(sent[0]!.html).toContain('Choose a new password');
  });

  it('sets the new password, signs out every old session, and works only once', async () => {
    const { app, sent } = setup();
    const old = await signUp(app);
    await request(app).post('/api/auth/forgot-password').send({ email: ADA.email }).expect(200);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const token = decodeURIComponent(tokenFrom(sent[0]!.text));

    const fresh = request.agent(app);
    const reset = await fresh
      .post('/api/auth/reset-password')
      .send({ token, password: 'a brand new password' })
      .expect(200);
    expect(reset.body.user.email).toBe('ada@example.com');
    await fresh.get('/api/repositories').expect(200); // signed in by the reset
    await old.get('/api/repositories').expect(401); // the old session ended

    const again = await request(app)
      .post('/api/auth/reset-password')
      .send({ token, password: 'yet another password' })
      .expect(400);
    expect(again.body.error.code).toBe('invalid_reset_token');
    await request(app)
      .post('/api/auth/login')
      .send({ email: ADA.email, password: 'a brand new password' })
      .expect(200);
    await request(app).post('/api/auth/login').send(ADA).expect(401);
  });

  it('refuses an expired link and a weak new password', async () => {
    const { app, db, sent } = setup();
    await signUp(app);
    await request(app).post('/api/auth/forgot-password').send({ email: ADA.email }).expect(200);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const token = decodeURIComponent(tokenFrom(sent[0]!.text));
    await request(app)
      .post('/api/auth/reset-password')
      .send({ token, password: 'short' })
      .expect(400);
    db.prepare("UPDATE password_resets SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    const expired = await request(app)
      .post('/api/auth/reset-password')
      .send({ token, password: 'long enough password' })
      .expect(400);
    expect(expired.body.error.code).toBe('invalid_reset_token');
  });

  it('stores only a hash of the reset token, and limits reset emails', async () => {
    const { app, db, sent } = setup();
    await signUp(app);
    await request(app).post('/api/auth/forgot-password').send({ email: ADA.email }).expect(200);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const token = decodeURIComponent(tokenFrom(sent[0]!.text));
    const stored = db.prepare('SELECT token_hash FROM password_resets').all() as {
      token_hash: string;
    }[];
    expect(stored.map((r) => r.token_hash)).not.toContain(token);
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++)
      statuses.push(
        (await request(app).post('/api/auth/forgot-password').send({ email: ADA.email })).status,
      );
    expect(statuses.at(-1)).toBe(429);
  });
});

describe('account settings', () => {
  it('shows the account and renames it', async () => {
    const { app } = setup();
    const agent = await signUp(app);
    const account = AccountResponseSchema.parse((await agent.get('/api/account').expect(200)).body);
    expect(account).toMatchObject({
      user: { name: 'Ada', email: 'ada@example.com' },
      hasPassword: true,
      sessions: 1,
      github: { available: false, privateRepos: null },
    });
    const renamed = await agent.put('/api/account').send({ name: '  Ada L.  ' }).expect(200);
    expect(renamed.body.user.name).toBe('Ada L.');
    await agent.put('/api/account').send({ name: '' }).expect(400);
  });

  it('changes the password only with the current one, and signs out other devices', async () => {
    const { app } = setup();
    const here = await signUp(app);
    const elsewhere = request.agent(app);
    await elsewhere.post('/api/auth/login').send(ADA).expect(200);
    const wrong = await here
      .post('/api/account/password')
      .send({ currentPassword: 'nope', newPassword: 'a second password' })
      .expect(400);
    expect(wrong.body.error.code).toBe('wrong_password');
    await here
      .post('/api/account/password')
      .send({ currentPassword: ADA.password, newPassword: 'a second password' })
      .expect(200);
    await here.get('/api/account').expect(200);
    await elsewhere.get('/api/account').expect(401);
  });

  it('signs out every other device on request', async () => {
    const { app } = setup();
    const here = await signUp(app);
    const others = [request.agent(app), request.agent(app)];
    for (const other of others) await other.post('/api/auth/login').send(ADA).expect(200);
    expect((await here.get('/api/account')).body.sessions).toBe(3);
    const ended = await here.post('/api/account/sessions/end-others').expect(200);
    expect(ended.body).toEqual({ ended: 2 });
    for (const other of others) await other.get('/api/account').expect(401);
    await here.get('/api/account').expect(200);
  });

  it('deletes the account only with DELETE and the password, then signs out', async () => {
    const { app, db } = setup();
    const agent = await signUp(app);
    await agent.post('/api/account/delete').send({ password: ADA.password }).expect(400);
    await agent
      .post('/api/account/delete')
      .send({ password: 'wrong', confirmation: 'DELETE' })
      .expect(400);
    await agent
      .post('/api/account/delete')
      .send({ password: ADA.password, confirmation: 'DELETE' })
      .expect(200);
    await agent.get('/api/account').expect(401);
    expect((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n).toBe(0);
    await request(app).post('/api/auth/login').send(ADA).expect(401);
  });
});

describe('private repositories', () => {
  it('encrypts tokens with AES-GCM and rejects tampering or another key', () => {
    const ctx = setup();
    const key = loadSecretKey(ctx.config);
    expect(loadSecretKey(ctx.config).equals(key)).toBe(true); // stable across restarts
    const file = path.join(ctx.config.paths.dataDir, 'secret.key');
    expect(fs.existsSync(file)).toBe(true);
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o077).toBe(0);
    const sealed = encrypt(key, 'gho_secret');
    expect(sealed).not.toContain('gho_secret');
    expect(decrypt(key, sealed)).toBe('gho_secret');
    const [iv, tag, data] = sealed.split('.');
    expect(
      decrypt(key, [iv, tag, Buffer.from('x').toString('base64') + data].join('.')),
    ).toBeNull();
    expect(decrypt(Buffer.alloc(32, 7), sealed)).toBeNull();
  });

  it('passes the token to git as a github.com-only header, never as an argument', () => {
    const env = gitEnvironment({}, 'gho_secret');
    expect(env.GIT_CONFIG_KEY_0).toBe('http.https://github.com/.extraheader');
    expect(env.GIT_CONFIG_VALUE_0).toBe(
      `Authorization: Basic ${Buffer.from('x-access-token:gho_secret').toString('base64')}`,
    );
    expect(gitEnvironment({}).GIT_CONFIG_COUNT).toBeUndefined();
    expect(buildCloneArgs('https://github.com/a/b.git', null, '/tmp/x').join(' ')).not.toContain(
      'gho_',
    );
  });

  async function connected(clone?: typeof cloneRepository, isPrivate = true) {
    const github = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/login/oauth/access_token'))
        return Response.json({ access_token: 'gho_private', scope: 'read:user,repo' });
      if (url === 'https://api.github.com/user')
        return Response.json({ id: 7, login: 'ada-gh', name: 'Ada' });
      if (url.startsWith('https://api.github.com/repos/'))
        return Response.json({ private: isPrivate });
      if (url.includes('/grant')) return new Response(null, { status: 204 });
      return new Response('unexpected', { status: 500 });
    });
    const ctx = setup({ env: GITHUB_ENV, authFetch: github as unknown as typeof fetch, clone });
    const agent = await signUp(ctx.app);
    const start = await agent.get('/api/auth/github?intent=private').expect(302);
    const location = new URL(start.headers.location as string);
    expect(location.searchParams.get('scope')).toBe('read:user repo');
    const state = location.searchParams.get('state');
    const back = await agent.get(`/api/auth/github/callback?code=c&state=${state}`).expect(302);
    expect(back.headers.location).toBe('http://localhost:5173/settings?github=connected');
    return { ...ctx, agent, github };
  }

  it('connects GitHub for private repositories and keeps the token encrypted', async () => {
    const { agent, db } = await connected();
    const account = (await agent.get('/api/account').expect(200)).body;
    expect(account.github.privateRepos).toMatchObject({ login: 'ada-gh' });
    expect(account.user.githubLogin).toBe('ada-gh');
    expect(JSON.stringify(account)).not.toContain('gho_private');
    const row = db.prepare('SELECT ciphertext FROM github_tokens').get() as { ciphertext: string };
    expect(row.ciphertext).not.toContain('gho_private');
  });

  it('clones a private repository with the owner’s token and keeps its analysis private', async () => {
    const seen: (string | null | undefined)[] = [];
    const clone = vi.fn(async (options: Parameters<typeof cloneRepository>[0]) => {
      seen.push(options.token);
      throw new Error('stop after recording the token');
    }) as unknown as typeof cloneRepository;
    const { agent, analyses, db, app } = await connected(clone);
    const res = await agent
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/ada/secret' })
      .expect(202);
    await analyses.queue.onIdle();
    expect(seen).toEqual(['gho_private']);
    const row = db
      .prepare('SELECT is_private, owner_user_id FROM analyses WHERE id = ?')
      .get(res.body.analysisId) as {
      is_private: number;
      owner_user_id: string;
    };
    expect(row.is_private).toBe(1);
    // Another user cannot see it.
    const bob = await signUp(app, {
      name: 'Bob',
      email: 'bob@example.com',
      password: 'bob password long',
    });
    await bob.get(`/api/repositories/${res.body.analysisId}/status`).expect(404);
  });

  it('never uses the token for public repositories', async () => {
    const seen: (string | null | undefined)[] = [];
    const clone = vi.fn(async (options: Parameters<typeof cloneRepository>[0]) => {
      seen.push(options.token);
      throw new Error('stop');
    }) as unknown as typeof cloneRepository;
    const { agent, analyses } = await connected(clone, false);
    await agent
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/ada/open' })
      .expect(202);
    await analyses.queue.onIdle();
    expect(seen).toEqual([null]);
  });

  it('reuses a private analysis only for its owner, never for public requests', () => {
    const { store, db } = setup();
    db.prepare(
      "INSERT INTO users (id, name, created_at) VALUES ('u1','A','t'), ('u2','B','t')",
    ).run();
    const repo = { url: 'https://github.com/ada/secret', owner: 'ada', name: 'secret' };
    store.create('11111111-1111-4111-8111-111111111111', repo as never, null, 'u1');
    db.prepare("UPDATE analyses SET commit_sha = 'abc'").run();
    db.prepare("UPDATE jobs SET stage = 'ready'").run();
    expect(store.findReadyByCommit(repo.url, 'abc', 'u1')).toBe(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(store.findReadyByCommit(repo.url, 'abc', 'u2')).toBeNull();
    expect(store.findReadyByCommit(repo.url, 'abc')).toBeNull();
  });

  it('disconnects (revoking the grant at GitHub) and deletes private analyses with the account', async () => {
    const clone = vi.fn(async () => {
      throw new Error('stop');
    }) as unknown as typeof cloneRepository;
    const { agent, analyses, db, github } = await connected(clone);
    const res = await agent
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/ada/secret' })
      .expect(202);
    await analyses.queue.onIdle();

    const after = await agent.delete('/api/account/github').expect(200);
    expect(after.body.github.privateRepos).toBeNull();
    await vi.waitFor(() =>
      expect(
        github.mock.calls.some(([u]) => String(u).endsWith('/applications/client-id/grant')),
      ).toBe(true),
    );

    await agent
      .post('/api/account/delete')
      .send({ password: ADA.password, confirmation: 'DELETE' })
      .expect(200);
    expect(
      db.prepare('SELECT 1 FROM analyses WHERE id = ?').get(res.body.analysisId),
    ).toBeUndefined();
  });

  it('refuses a GitHub account that belongs to someone else, or a grant without repo access', async () => {
    const make = (scope: string) =>
      vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
        const url = String(input);
        if (url.includes('access_token')) return Response.json({ access_token: 'gho_x', scope });
        if (url === 'https://api.github.com/user')
          return Response.json({ id: 99, login: 'shared' });
        return new Response('unexpected', { status: 500 });
      });
    const noRepo = setup({
      env: GITHUB_ENV,
      authFetch: make('read:user') as unknown as typeof fetch,
    });
    const ada = await signUp(noRepo.app);
    let start = await ada.get('/api/auth/github?intent=private').expect(302);
    let state = new URL(start.headers.location as string).searchParams.get('state');
    let back = await ada.get(`/api/auth/github/callback?code=c&state=${state}`).expect(302);
    expect(back.headers.location).toBe('http://localhost:5173/settings?github=no-access');

    // GitHub user 99 signs in on its own first; then Bob tries to connect the same GitHub account.
    const signin = request.agent(noRepo.app);
    start = await signin.get('/api/auth/github').expect(302);
    state = new URL(start.headers.location as string).searchParams.get('state');
    await signin.get(`/api/auth/github/callback?code=c&state=${state}`).expect(302);
    const bob = await signUp(noRepo.app, {
      name: 'Bob',
      email: 'bob@example.com',
      password: 'bob password long',
    });
    start = await bob.get('/api/auth/github?intent=private').expect(302);
    state = new URL(start.headers.location as string).searchParams.get('state');
    back = await bob.get(`/api/auth/github/callback?code=c&state=${state}`).expect(302);
    expect(back.headers.location).toBe('http://localhost:5173/settings?github=taken');
  });
});
