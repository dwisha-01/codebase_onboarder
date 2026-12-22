import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import express from 'express';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import {
  API_KEY_HEADER,
  cors,
  keysMatch,
  REDACTED_PATHS,
  requireApiKey,
} from '../src/http/security.js';
import { createLogger } from '../src/logger.js';
import { runRetention } from '../src/maintenance/retention.js';
import { analysisDataDir } from '../src/analyses/pipeline.js';
import { cleanupFixtures, createFixtureRepo, git } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

const SRC_DIR = path.resolve(import.meta.dirname, '../src');
const contexts: ReturnType<typeof createTestContext>[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
});
afterAll(() => cleanupFixtures());

function context(
  env: Record<string, string> = {},
  files: Record<string, string> = { 'src/a.ts': 'export const a = 1;\n' },
) {
  const repo = createFixtureRepo(files);
  const ctx = createTestContext({ cloneUrlFor: () => repo.url, env });
  contexts.push(ctx);
  return ctx;
}

const analyze = (app: express.Express, name = 'repo') =>
  request(app)
    .post('/api/repositories/analyze')
    .send({ url: `https://github.com/acme/${name}` });

describe('request limits', () => {
  it('rate limits /analyze per client with Retry-After', async () => {
    const ctx = context({ RATE_LIMIT_ANALYZE_PER_HOUR: '2' });
    await analyze(ctx.app, 'one').expect(202);
    await analyze(ctx.app, 'two').expect(202);
    const limited = await analyze(ctx.app, 'three').expect(429);
    expect(limited.body.error.code).toBe('rate_limited');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    await ctx.analyses.queue.onIdle();
  });

  it('rejects bodies over BODY_LIMIT_BYTES with 413', async () => {
    const ctx = context({ BODY_LIMIT_BYTES: '1024' });
    const res = await request(ctx.app)
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/acme/repo', padding: 'x'.repeat(5000) })
      .expect(413);
    expect(res.body.error.code).toBe('payload_too_large');
  });

  it('wires the clone size limit and the concurrent job limit from config', async () => {
    const ctx = context({ MAX_CLONE_BYTES: '1', MAX_CONCURRENT_JOBS: '1' });
    expect(ctx.analyses.queue.concurrency).toBe(1);
    const id = ctx.analyses.submit({ url: 'https://github.com/acme/big' });
    await ctx.analyses.queue.onIdle();
    expect(ctx.analyses.status(id)).toMatchObject({
      stage: 'failed',
      error: { code: 'repository_too_large' },
    });
  });
});

describe('CORS from configuration', () => {
  const app = (origins: string[]) => {
    const a = express();
    a.use(cors(origins));
    a.get('/api/x', (_req, res) => {
      res.json({ ok: true });
    });
    return a;
  };

  it('allows listed origins only, and answers preflight requests', async () => {
    const a = app(['http://localhost:5173', 'https://onboarder.example.com']);
    const allowed = await request(a)
      .get('/api/x')
      .set('Origin', 'https://onboarder.example.com')
      .expect(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('https://onboarder.example.com');
    expect(allowed.headers.vary).toBe('Origin');
    const other = await request(a).get('/api/x').set('Origin', 'https://evil.example').expect(200);
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
    const preflight = await request(a)
      .options('/api/x')
      .set('Origin', 'http://localhost:5173')
      .expect(204);
    expect(preflight.headers['access-control-allow-headers']).toContain(API_KEY_HEADER);
    await request(a).options('/api/x').set('Origin', 'https://evil.example').expect(403);
  });

  it('supports "*" for any origin', async () => {
    const res = await request(app(['*']))
      .get('/api/x')
      .set('Origin', 'https://any.example')
      .expect(200);
    expect(res.headers['access-control-allow-origin']).toBe('*');
  });
});

describe('optional API key', () => {
  const KEY = 'k'.repeat(24);

  it('requires the key on /api when configured, keeps /healthz open', async () => {
    const ctx = context({ API_KEY: KEY });
    const missing = await request(ctx.app).get('/api/repositories').expect(401);
    expect(missing.body.error.code).toBe('api_key_required');
    await request(ctx.app).get('/api/repositories').set(API_KEY_HEADER, 'wrong-key').expect(401);
    await request(ctx.app).get('/api/repositories').set(API_KEY_HEADER, KEY).expect(200);
    await request(ctx.app).get('/healthz').expect(200);
  });

  it('is off by default and rejects short keys in config', async () => {
    const ctx = context();
    await request(ctx.app).get('/api/repositories').expect(200);
    expect(() => loadConfig({ NODE_ENV: 'test', DATA_DIR: os.tmpdir(), API_KEY: 'short' })).toThrow(
      /at least 16/,
    );
    expect(keysMatch(KEY, KEY)).toBe(true);
    expect(keysMatch(`${KEY}x`, KEY)).toBe(false);
    void requireApiKey;
  });
});

describe('no secrets in logs', () => {
  it('redacts API keys, cookies and authorization headers', async () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _enc, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const logger = createLogger({ env: 'production', logLevel: 'info' }, sink);
    const app = express();
    app.use(pinoHttp({ logger, redact: { paths: REDACTED_PATHS, censor: '[Redacted]' } }));
    app.get('/api/x', (_req, res) => {
      res.json({ ok: true });
    });
    await request(app)
      .get('/api/x')
      .set(API_KEY_HEADER, 'super-secret-api-key-123')
      .set('Authorization', 'Bearer secret-token')
      .set('Cookie', 'session=secret-cookie')
      .expect(200);
    const log = lines.join('');
    expect(log).toContain('[Redacted]');
    expect(log).not.toMatch(/super-secret-api-key-123|secret-token|secret-cookie/);
  });
});

describe('path traversal on every endpoint that takes a path', () => {
  let ctx: ReturnType<typeof createTestContext>;
  let id: string;
  beforeAll(async () => {
    const repo = createFixtureRepo({
      'src/a.ts': "import { b } from './b';\nexport const a = b;\n",
      'src/b.ts': 'export const b = 1;\n',
    });
    ctx = createTestContext({ cloneUrlFor: () => repo.url });
    id = ctx.analyses.submit({ url: 'https://github.com/acme/paths' });
    await ctx.analyses.queue.onIdle();
  });
  afterAll(() => ctx.close());

  const attacks = [
    '../../../etc/passwd',
    '/etc/passwd',
    'src/../../../../etc/passwd',
    'C:\\Windows\\win.ini',
    'src\\..\\..\\secret',
    '..',
    'src/./a.ts',
    'src//a.ts',
    'a\u0000.ts',
    '%2e%2e/%2e%2e/etc/passwd',
  ];
  const endpoints: [string, string][] = [
    ['/files/content', 'path'],
    ['/symbols', 'path'],
    ['/impact', 'path'],
    ['/flow', 'entry'],
    ['/graph', 'focus'],
  ];

  it.each(endpoints)('%s?%s= never escapes the analysis', async (endpoint, param) => {
    for (const attack of attacks) {
      const res = await request(ctx.app)
        .get(`/api/repositories/${id}${endpoint}`)
        .query({ [param]: attack });
      expect([400, 404], `${endpoint} ${JSON.stringify(attack)} -> ${res.status}`).toContain(
        res.status,
      );
      expect(JSON.stringify(res.body)).not.toMatch(/root:|\[fonts\]/);
    }
    // Raw (already percent-encoded) dot segments in the query string are rejected too.
    const raw = await request(ctx.app).get(
      `/api/repositories/${id}${endpoint}?${param}=%2e%2e%2fsecret`,
    );
    expect([400, 404]).toContain(raw.status);
  });
});

describe('no shell execution anywhere in the API', () => {
  const sources = (dir: string): string[] =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((e) =>
        e.isDirectory()
          ? sources(path.join(dir, e.name))
          : e.name.endsWith('.ts')
            ? [path.join(dir, e.name)]
            : [],
      );

  it('uses execFile/spawn without a shell, never exec or shell: true', () => {
    for (const file of sources(SRC_DIR)) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/\bshell\s*:\s*true/);
      expect(text, file).not.toMatch(/(?<![.\w])(exec|execSync|spawnSync)\s*\(/);
      expect(text, file).not.toMatch(/from 'node:child_process'.*\b(exec|execSync)\b/);
    }
  });
});

describe('malicious repository content', () => {
  const posix = process.platform !== 'win32';

  it('handles deep trees, odd file names, binaries disguised as code and symlinks safely', async () => {
    // Windows: 30 levels (the temp folder already uses part of the path budget) and no characters
    // Windows forbids in file names (" ? * < > | :). POSIX gets the full set.
    const deep = Array.from({ length: posix ? 60 : 30 }, (_, i) => `d${i}`).join('/');
    const quoted = posix ? 'src/quote\'s "name".ts' : "src/quote's name.ts";
    const files: Record<string, string> = {
      [`${deep}/leaf.ts`]: 'export const leaf = 1;\n',
      'src/-rf.ts': 'export const dash = 1;\n',
      'src/$(touch pwned).ts': 'export const sub = 1;\n',
      'src/`id`.ts': 'export const tick = 1;\n',
      [quoted]: 'export const q = 1;\n',
      'src/ünïcødé 名前.ts': 'export const u = 1;\n',
      'src/one-line.ts': `export const big = "${'x'.repeat(300_000)}";\n`,
      'src/a.ts': "import { dash } from './-rf';\nexport const a = dash;\n",
    };
    const repo = createFixtureRepo(files);
    fs.writeFileSync(
      path.join(repo.dir, 'src/fake-binary.ts'),
      Buffer.from([0x00, 0xff, 0x00, 0x13, 0x37, 0x00]),
    );
    if (posix) {
      fs.symlinkSync('/etc/passwd', path.join(repo.dir, 'src/passwd.ts'));
      fs.writeFileSync(path.join(repo.dir, 'src/new\nline.ts'), 'export const n = 1;\n');
    }
    git(repo.dir, ['add', '-A']);
    git(repo.dir, ['commit', '-qm', 'odd content']);

    const cwd = process.cwd();
    const ctx = createTestContext({ cloneUrlFor: () => repo.url });
    contexts.push(ctx);
    const id = ctx.analyses.submit({ url: 'https://github.com/acme/odd' });
    await ctx.analyses.queue.onIdle();
    expect(ctx.analyses.status(id)?.stage).toBe('ready');
    expect(fs.existsSync(path.join(cwd, 'pwned'))).toBe(false);
    expect(fs.existsSync(path.join(repo.dir, 'pwned'))).toBe(false);

    const list = (await request(ctx.app).get(`/api/repositories/${id}/files`).expect(200)).body;
    const paths = list.files.map((f: { path: string }) => f.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        `${deep}/leaf.ts`,
        'src/-rf.ts',
        'src/$(touch pwned).ts',
        'src/ünïcødé 名前.ts',
      ]),
    );
    const binary = [...list.files, ...list.omitted].find(
      (f: { path: string }) => f.path === 'src/fake-binary.ts',
    );
    expect(binary.textOmittedReason ?? binary.reason).toBe('binary');
    // A 300 KB single-line file is treated as minified: listed, but its text is not parsed.
    expect(list.omitted).toContainEqual(
      expect.objectContaining({ path: 'src/one-line.ts', reason: 'minified' }),
    );
    if (posix) {
      // core.symlinks=false: the symlink arrives as a small text file holding its target, never /etc/passwd.
      const content = await request(ctx.app)
        .get(`/api/repositories/${id}/files/content`)
        .query({ path: 'src/passwd.ts' });
      expect(JSON.stringify(content.body)).not.toContain('root:');
    }
    const weird = await request(ctx.app)
      .get(`/api/repositories/${id}/files/content`)
      .query({ path: 'src/$(touch pwned).ts' })
      .expect(200);
    expect(weird.body.text).toContain('export const sub');
    const graph = (await request(ctx.app).get(`/api/repositories/${id}/graph`).expect(200)).body;
    expect(graph.edges).toContainEqual(
      expect.objectContaining({ source: 'src/a.ts', target: 'src/-rf.ts' }),
    );
  });
});

describe('retention cleanup', () => {
  it('deletes finished analyses older than the limit with their rows, indexes, files and vectors', async () => {
    const ctx = context();
    const oldId = ctx.analyses.submit({ url: 'https://github.com/acme/old' });
    await ctx.analyses.queue.onIdle();
    const keepId = ctx.analyses.submit({ url: 'https://github.com/acme/kept' });
    await ctx.analyses.queue.onIdle();
    ctx.db
      .prepare("UPDATE analyses SET created_at = '2020-01-01T00:00:00.000Z' WHERE id IN (?, ?)")
      .run(oldId, keepId);
    const queued = '22222222-2222-4222-8222-222222222222';
    ctx.db
      .prepare(
        "INSERT INTO analyses (id, repo_url, owner, name, requested_ref, created_at) VALUES (?, 'https://github.com/acme/q', 'acme', 'q', NULL, '2020-01-01T00:00:00.000Z')",
      )
      .run(queued);
    ctx.db
      .prepare(
        "INSERT INTO jobs (analysis_id, stage, progress, attempts, updated_at) VALUES (?, 'cloning', 0.1, 1, '2020-01-01')",
      )
      .run(queued);
    expect(fs.existsSync(analysisDataDir(ctx.config, oldId))).toBe(true);

    const dry = await runRetention({
      db: ctx.db,
      config: ctx.config,
      days: 14,
      dryRun: true,
      keep: [keepId],
    });
    expect(dry.deleted.map((d) => d.id)).toEqual([oldId]);
    expect(ctx.analyses.status(oldId)).not.toBeNull();

    const result = await runRetention({ db: ctx.db, config: ctx.config, days: 14, keep: [keepId] });
    expect(result.deleted.map((d) => d.id)).toEqual([oldId]);
    expect(ctx.analyses.status(oldId)).toBeNull();
    const count = (sql: string) => (ctx.db.prepare(sql).get(oldId) as { n: number }).n;
    expect(count('SELECT COUNT(*) AS n FROM chunks WHERE analysis_id = ?')).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM chunk_search WHERE analysis_id = ?')).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM file_search WHERE analysis_id = ?')).toBe(0);
    expect(count('SELECT COUNT(*) AS n FROM files WHERE analysis_id = ?')).toBe(0);
    expect(fs.existsSync(analysisDataDir(ctx.config, oldId))).toBe(false);
    // The kept analysis shares identical chunks, so their vectors stay; the running job is untouched.
    expect(ctx.analyses.indexes.status(keepId).state).toBe('ready');
    expect(ctx.analyses.status(queued)?.stage).toBe('cloning');

    const recent = await runRetention({ db: ctx.db, config: ctx.config, days: 100_000 });
    expect(recent.deleted).toEqual([]);
  });
});

describe('compression and streaming through proxies', () => {
  it('gzips JSON responses but never the Server-Sent Events stream', async () => {
    const ctx = context(
      {},
      {
        'README.md': '# Demo\n\nA small app.\n',
        'src/a.ts': "import { b } from './b';\nexport function a() {\n  return b();\n}\n",
        'src/b.ts': 'export function b() {\n  return 1;\n}\n',
      },
    );
    const id = ctx.analyses.submit({ url: 'https://github.com/acme/gzip' });
    await ctx.analyses.queue.onIdle();

    const report = await request(ctx.app)
      .get(`/api/repositories/${id}/report`)
      .set('Accept-Encoding', 'gzip')
      .expect(200);
    expect(report.headers['content-encoding']).toBe('gzip');
    expect(report.body.markdown).toContain('# acme/gzip');

    const stream = await request(ctx.app)
      .post(`/api/repositories/${id}/ask/stream`)
      .set('Accept-Encoding', 'gzip')
      .send({ question: 'What does function a do?' })
      .buffer(true)
      .parse((res, done) => {
        let text = '';
        res.on('data', (c: Buffer) => (text += c.toString('utf8')));
        res.on('end', () => done(null, text));
      })
      .expect(200);
    expect(stream.headers['content-encoding']).toBeUndefined();
    expect(stream.headers['content-type']).toMatch(/^text\/event-stream/);
    expect(stream.headers['cache-control']).toContain('no-transform');
    expect(stream.headers['x-accel-buffering']).toBe('no');
    expect(String(stream.body).startsWith(': stream open\n\n')).toBe(true);
    expect(String(stream.body)).toContain('event: final');
  });
});
