import { PullRequestResponseSchema, type PullRequestResponse } from '@onboarder/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanupFixtures, createFixtureRepo } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

const FILES: Record<string, string> = {
  'package.json': JSON.stringify({
    name: 'notes',
    main: 'src/main.ts',
    dependencies: { express: '^4.0.0' },
  }),
  'src/db.ts':
    'export const rows: string[] = [];\nexport function save(row: string) {\n  rows.push(row);\n}\n',
  'src/service.ts':
    "import { save, rows } from './db';\nexport function addNote(text: string) {\n  save(text);\n  return rows.length;\n}\n",
  'src/routes.ts':
    "import express from 'express';\nimport { addNote } from './service';\nexport const router = express.Router();\nrouter.post('/notes', (req, res) => {\n  res.json({ count: addNote(String(req.body)) });\n});\n",
  'src/main.ts':
    "import express from 'express';\nimport { router } from './routes';\nconst app = express();\napp.use(router);\napp.listen(3000);\n",
  'src/legacy.ts': "import { rows } from './db';\nexport const count = () => rows.length;\n",
  'src/report.ts':
    "import { count } from './legacy';\nexport const report = () => `notes: ${count()}`;\n",
  'test/service.test.ts':
    "import { addNote } from '../src/service';\ntest('adds', () => {\n  expect(addNote('a')).toBe(1);\n});\n",
};

let ctx: ReturnType<typeof createTestContext>;
let id: string;
let commit: string;

function github(pull: Record<string, unknown>, files: Record<string, unknown>[]) {
  return vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const url = String(input);
    if (/\/pulls\/\d+$/.test(url)) return Response.json(pull);
    if (url.includes('/files?')) {
      const page = Number(new URL(url).searchParams.get('page'));
      return Response.json(page === 1 ? files : []);
    }
    return new Response('unexpected', { status: 500 });
  });
}

function pull(overrides: Record<string, unknown> = {}) {
  return {
    number: 12,
    title: 'Store notes in a database',
    state: 'open',
    merged_at: null,
    draft: false,
    html_url: 'https://github.com/acme/notes/pull/12',
    user: { login: 'octocat' },
    base: { ref: 'main', sha: commit },
    head: { ref: 'feature/db' },
    additions: 40,
    deletions: 12,
    changed_files: 3,
    ...overrides,
  };
}

beforeAll(async () => {
  const repo = createFixtureRepo(FILES);
  ctx = createTestContext({
    cloneUrlFor: () => repo.url,
    authFetch: ((input: string | URL | Request, init?: RequestInit) =>
      githubFake(input, init)) as typeof fetch,
  });
  id = ctx.analyses.submit({ url: 'https://github.com/acme/notes' });
  await ctx.analyses.queue.onIdle();
  commit = (
    ctx.db.prepare('SELECT commit_sha FROM analyses WHERE id = ?').get(id) as { commit_sha: string }
  ).commit_sha;
});
afterAll(async () => {
  await ctx.close();
  cleanupFixtures();
});

/** The app's GitHub fetch forwards to the fake the current test installs. */
let githubFake: (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response> = async () => new Response('no fake installed', { status: 500 });
function createAppSharingDb(fetchMock: typeof githubFake) {
  githubFake = fetchMock;
  return ctx.app;
}

describe('what does this pull request touch', () => {
  it('maps changed files to their reach, endpoints, entry points and tests', async () => {
    const fetchMock = github(pull(), [
      { filename: 'src/db.ts', status: 'modified', additions: 30, deletions: 10 },
      { filename: 'src/routes.ts', status: 'modified', additions: 5, deletions: 2 },
      { filename: 'src/cache.ts', status: 'added', additions: 5, deletions: 0 },
    ]);
    const res = await request(createAppSharingDb(fetchMock))
      .post(`/api/repositories/${id}/pull-request`)
      .send({ url: 'https://github.com/ACME/notes/pull/12/files' })
      .expect(200);
    const body = PullRequestResponseSchema.parse(res.body);
    expect(body.pr).toMatchObject({
      number: 12,
      title: 'Store notes in a database',
      author: 'octocat',
      state: 'open',
    });
    expect(body.baseMatches).toBe(true);

    const db = body.files.find((f) => f.path === 'src/db.ts')!;
    expect(db).toMatchObject({ status: 'modified', inAnalysis: true, usedBy: 2, role: 'app' });
    expect(db.affected).toBeGreaterThanOrEqual(4); // service, legacy, routes, report, main...
    expect(db.tests).toEqual(['test/service.test.ts']);

    const routes = body.files.find((f) => f.path === 'src/routes.ts')!;
    expect(routes.endpoints).toEqual([
      { method: 'POST', route: '/notes', path: 'src/routes.ts', line: 4 },
    ]);
    expect(body.files.find((f) => f.path === 'src/cache.ts')).toMatchObject({
      inAnalysis: false,
      affected: 0,
    });

    expect(body.summary.entryPointsTouched).toContain('src/main.ts');
    expect(body.summary.tests).toEqual(['test/service.test.ts']);
    expect(body.summary.untested).toEqual(
      expect.arrayContaining(['src/routes.ts', 'src/cache.ts']),
    );
    expect(body.summary.affectedFiles).toEqual(
      expect.arrayContaining(['src/service.ts', 'src/report.ts']),
    );
    expect(body.summary.affectedFiles).not.toContain('src/db.ts');
    expect(body.summary.endpoints[0]).toMatchObject({ route: '/notes', changedDirectly: true });
    expect(body.summary.reviewFirst[0]).toBe('src/db.ts');
    expect(body.truncated).toBe(false);

    // Only api.github.com is called, for this repository's pull request.
    for (const [url] of fetchMock.mock.calls)
      expect(String(url)).toMatch(/^https:\/\/api\.github\.com\/repos\/acme\/notes\/pulls\/12/);
  });

  it('warns about files that still import a file the PR deletes or renames away', async () => {
    const fetchMock = github(pull({ base: { ref: 'main', sha: 'other-commit' } }), [
      { filename: 'src/legacy.ts', status: 'removed', additions: 0, deletions: 2 },
      {
        filename: 'src/storage.ts',
        previous_filename: 'src/db.ts',
        status: 'renamed',
        additions: 1,
        deletions: 1,
      },
      { filename: 'src/service.ts', status: 'modified', additions: 1, deletions: 1 },
    ]);
    const body = (
      await request(createAppSharingDb(fetchMock))
        .post(`/api/repositories/${id}/pull-request`)
        .send({ url: 'https://github.com/acme/notes/pull/12' })
        .expect(200)
    ).body as PullRequestResponse;
    expect(body.baseMatches).toBe(false);
    expect(body.summary.brokenImports).toEqual([
      { path: 'src/report.ts', imports: 'src/legacy.ts' },
    ]);
    const renamed = body.files.find((f) => f.path === 'src/storage.ts')!;
    expect(renamed).toMatchObject({ previousPath: 'src/db.ts', inAnalysis: true, usedBy: 2 });
  });

  it('refuses pull requests of another repository and links that are not pull requests', async () => {
    const fetchMock = github(pull(), []);
    const app = createAppSharingDb(fetchMock);
    const other = await request(app)
      .post(`/api/repositories/${id}/pull-request`)
      .send({ url: 'https://github.com/someone/else/pull/1' })
      .expect(400);
    expect(other.body.error.code).toBe('pull_request_other_repository');
    await request(app)
      .post(`/api/repositories/${id}/pull-request`)
      .send({ url: 'https://github.com/acme/notes/issues/1' })
      .expect(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('explains GitHub’s rate limit and a missing pull request', async () => {
    const limited = vi.fn(
      async () =>
        new Response('{}', {
          status: 403,
          headers: {
            'x-ratelimit-remaining': '0',
            'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600),
          },
        }),
    );
    const res = await request(createAppSharingDb(limited))
      .post(`/api/repositories/${id}/pull-request`)
      .send({ url: 'https://github.com/acme/notes/pull/12' })
      .expect(429);
    expect(res.body.error).toMatchObject({ code: 'github_rate_limited' });
    expect(res.body.error.message).toMatch(/about 10 minutes/);

    const missing = vi.fn(async () => new Response('{}', { status: 404 }));
    const gone = await request(createAppSharingDb(missing))
      .post(`/api/repositories/${id}/pull-request`)
      .send({ url: 'https://github.com/acme/notes/pull/999' })
      .expect(404);
    expect(gone.body.error.code).toBe('github_not_found');
  });
});

describe('githubGet', () => {
  it('sends the token only when there is one, and only to api.github.com', async () => {
    const { githubGet } = await import('../src/github/api.js');
    const seen: { url: string; auth: string | null }[] = [];
    const fake = (async (input: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(input), auth: new Headers(init?.headers).get('authorization') });
      return Response.json({ ok: true });
    }) as typeof fetch;
    await githubGet('/repos/a/b', { token: 'gho_x', fetch: fake });
    await githubGet('/repos/a/b', { token: null, fetch: fake });
    expect(seen).toEqual([
      { url: 'https://api.github.com/repos/a/b', auth: 'Bearer gho_x' },
      { url: 'https://api.github.com/repos/a/b', auth: null },
    ]);
    await expect(githubGet('https://evil.example/x', { fetch: fake })).rejects.toThrow();
  });
});
