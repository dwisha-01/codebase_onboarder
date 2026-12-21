import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analysisDataDir } from '../src/analyses/pipeline.js';
import { scanRepository, type ScanOptions } from '../src/ingestion/scanner.js';
import { cleanupFixtures, createFixtureRepo, PNG_BYTES } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

const contexts: ReturnType<typeof createTestContext>[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((ctx) => ctx.close()));
  cleanupFixtures();
});

function sampleRepo() {
  return createFixtureRepo({
    'README.md': '# Sample\n',
    'src/index.ts': "import express from 'express';\nexport const app = express();\n",
    'package.json': JSON.stringify({
      name: 'sample',
      dependencies: { express: '^5.0.0' },
      scripts: { start: 'node src/index.js' },
    }),
    'requirements.txt': 'flask==3.0.0\n',
    Dockerfile: 'FROM node:22\n',
    '.github/workflows/ci.yml': 'name: CI\n',
    'node_modules/left-pad/index.js': 'module.exports = () => {};\n',
    'assets/logo.png': PNG_BYTES,
    'data/huge.json': `[${'"0123456789",'.repeat(260_000)}"end"]`, // ~3.4 MB, above the 2 MB per-file limit
  });
}

function setup(options: Parameters<typeof createTestContext>[0] = {}) {
  const repo = sampleRepo();
  const ctx = createTestContext({ cloneUrlFor: () => repo.url, ...options });
  contexts.push(ctx);
  const submit = (ref?: string) =>
    ctx.analyses.submit({ url: 'https://github.com/acme/sample', ref });
  const rows = <T>(sql: string, id: string) => ctx.db.prepare(sql).all(id) as T[];
  return { ...ctx, repo, submit, rows };
}

describe('analysis pipeline', () => {
  it('clones, scans and stores a fixture repository, then deletes the clone', async () => {
    const ctx = setup();
    const id = ctx.submit();
    await ctx.analyses.queue.onIdle();

    expect(ctx.analyses.status(id)).toMatchObject({
      stage: 'ready',
      progress: 1,
      error: null,
      attempts: 1,
      canRetry: false,
    });
    const analysis = ctx.db
      .prepare('SELECT resolved_ref, commit_sha FROM analyses WHERE id = ?')
      .get(id) as Record<string, string>;
    expect(analysis.resolved_ref).toBe('main');
    expect(analysis.commit_sha).toMatch(/^[0-9a-f]{40}$/);

    const files = ctx.rows<{ path: string; kind: string }>(
      'SELECT path, kind FROM files WHERE analysis_id = ? ORDER BY path',
      id,
    );
    expect(files.map((f) => f.path)).toEqual([
      '.github/workflows/ci.yml',
      'Dockerfile',
      'README.md',
      'package.json',
      'requirements.txt',
      'src/index.ts',
    ]);

    const omitted = ctx.rows<{ path: string; reason: string }>(
      'SELECT path, reason FROM omitted_files WHERE analysis_id = ? ORDER BY path',
      id,
    );
    expect(omitted).toEqual([
      { path: 'assets/logo.png', reason: 'binary' },
      { path: 'data/huge.json', reason: 'too_large' },
      { path: 'node_modules/', reason: 'ignored_directory' },
    ]);

    const manifests = ctx.rows<{ path: string; ecosystem: string; data_json: string }>(
      'SELECT path, ecosystem, data_json FROM manifests WHERE analysis_id = ? ORDER BY path',
      id,
    );
    expect(manifests.map((m) => [m.path, m.ecosystem])).toEqual([
      ['package.json', 'npm'],
      ['requirements.txt', 'pypi'],
    ]);
    expect(JSON.parse(manifests[0]!.data_json).dependencies).toEqual([
      { name: 'express', version: '^5.0.0', scope: 'runtime' },
    ]);

    const configs = ctx.rows<{ path: string; tool: string }>(
      'SELECT path, tool FROM config_files WHERE analysis_id = ? ORDER BY path',
      id,
    );
    expect(configs).toEqual([
      { path: '.github/workflows/ci.yml', tool: 'GitHub Actions' },
      { path: 'Dockerfile', tool: 'Docker' },
    ]);

    const retained = path.join(analysisDataDir(ctx.config, id), 'files', 'src', 'index.ts');
    expect(fs.readFileSync(retained, 'utf8')).toContain('express()');
    expect(ctx.tempEntries()).toEqual([]);
  });

  it('runs static code analysis and stores symbols, imports, references, endpoints and run signals', async () => {
    const repo = createFixtureRepo({
      'package.json': JSON.stringify(
        {
          name: 'svc',
          scripts: { start: 'node src/server.js' },
          dependencies: { express: '^5.0.0' },
        },
        null,
        2,
      ),
      'src/b.ts': 'export function foo() {\n  return 1;\n}\n',
      'src/a.ts': 'import { foo } from "./b";\n\nfoo();\n',
      'src/c.ts': 'import { foo } from "./b";\n\nexport const unused = true;\n',
      'src/server.ts':
        "import express from 'express';\nconst app = express();\napp.get('/health', (req, res) => res.send(req.headers['content-type']));\napp.listen(3000);\n",
      Dockerfile: 'FROM node:22\nEXPOSE 3000\nCMD ["node", "src/server.js"]\n',
    });
    const ctx = createTestContext({ cloneUrlFor: () => repo.url });
    contexts.push(ctx);
    const id = ctx.analyses.submit({ url: 'https://github.com/acme/svc' });
    await ctx.analyses.queue.onIdle();
    expect(ctx.analyses.status(id)).toMatchObject({ stage: 'ready', progress: 1 });

    const q = <T>(sql: string) => ctx.db.prepare(sql).all(id) as T[];
    expect(
      q(
        'SELECT source_file, source_line, target_file, target_symbol FROM symbol_references WHERE analysis_id = ?',
      ),
    ).toEqual([
      { source_file: 'src/a.ts', source_line: 3, target_file: 'src/b.ts', target_symbol: 'foo' },
    ]);
    expect(
      q(
        "SELECT path, name, kind, start_line, end_line, exported FROM symbols WHERE analysis_id = ? AND path = 'src/b.ts'",
      ),
    ).toEqual([
      { path: 'src/b.ts', name: 'foo', kind: 'function', start_line: 1, end_line: 3, exported: 1 },
    ]);
    expect(
      q(
        'SELECT i.path, i.specifier, i.classification, i.resolved_path, b.local_name, b.imported_name, b.binding_kind FROM imports i JOIN import_bindings b ON b.import_id = i.id WHERE i.analysis_id = ? ORDER BY i.path',
      ),
    ).toEqual([
      {
        path: 'src/a.ts',
        specifier: './b',
        classification: 'internal',
        resolved_path: 'src/b.ts',
        local_name: 'foo',
        imported_name: 'foo',
        binding_kind: 'named',
      },
      {
        path: 'src/c.ts',
        specifier: './b',
        classification: 'internal',
        resolved_path: 'src/b.ts',
        local_name: 'foo',
        imported_name: 'foo',
        binding_kind: 'named',
      },
      {
        path: 'src/server.ts',
        specifier: 'express',
        classification: 'third_party',
        resolved_path: null,
        local_name: 'express',
        imported_name: 'default',
        binding_kind: 'default',
      },
    ]);
    expect(
      q(
        "SELECT path, name, line, binding FROM identifier_references WHERE analysis_id = ? AND name = 'foo' ORDER BY path, line",
      ),
    ).toEqual([{ path: 'src/a.ts', name: 'foo', line: 3, binding: 'import' }]);
    expect(q('SELECT path, line, method, route FROM endpoints WHERE analysis_id = ?')).toEqual([
      { path: 'src/server.ts', line: 3, method: 'GET', route: '/health' },
    ]);
    expect(
      q('SELECT kind, name, value FROM run_signals WHERE analysis_id = ? ORDER BY kind, value'),
    ).toEqual([
      { kind: 'docker_base_image', name: null, value: 'node:22' },
      { kind: 'docker_command', name: 'CMD', value: 'node src/server.js' },
      { kind: 'port', name: 'EXPOSE', value: '3000' },
      { kind: 'script', name: 'start', value: 'node src/server.js' },
    ]);
    expect(
      q('SELECT path, parser, status FROM file_analyses WHERE analysis_id = ? ORDER BY path'),
    ).toEqual([
      { path: 'src/a.ts', parser: 'typescript', status: 'parsed' },
      { path: 'src/b.ts', parser: 'typescript', status: 'parsed' },
      { path: 'src/c.ts', parser: 'typescript', status: 'parsed' },
      { path: 'src/server.ts', parser: 'typescript', status: 'parsed' },
    ]);
    expect(ctx.tempEntries()).toEqual([]);
  });

  it('deletes the temporary clone even when the scan fails', async () => {
    let scannedRoot: string | null = null;
    const ctx = setup({
      scan: async (options: ScanOptions) => {
        scannedRoot = options.root;
        // The clone really exists while scanning...
        expect(fs.existsSync(path.join(options.root, 'README.md'))).toBe(true);
        throw new Error('disk exploded');
      },
    });
    const id = ctx.submit();
    await ctx.analyses.queue.onIdle();

    // ...and is gone afterwards.
    expect(scannedRoot).not.toBeNull();
    expect(fs.existsSync(scannedRoot!)).toBe(false);
    expect(ctx.tempEntries()).toEqual([]);
    expect(ctx.analyses.status(id)).toMatchObject({
      stage: 'failed',
      canRetry: true,
      error: { code: 'scanning_failed', message: expect.stringContaining('disk exploded') },
    });
    expect(fs.existsSync(analysisDataDir(ctx.config, id))).toBe(false);
    expect(ctx.rows('SELECT path FROM files WHERE analysis_id = ?', id)).toEqual([]);
  });

  it('deletes the temporary clone when the clone itself fails', async () => {
    const ctx = setup();
    const id = ctx.submit('no-such-branch');
    await ctx.analyses.queue.onIdle();
    expect(ctx.analyses.status(id)).toMatchObject({
      stage: 'failed',
      error: { code: 'ref_not_found' },
    });
    expect(ctx.tempEntries()).toEqual([]);
  });

  it('can retry a failed analysis and succeed', async () => {
    let failNext = true;
    const ctx = setup({
      scan: (options) => {
        if (failNext) {
          failNext = false;
          return Promise.reject(new Error('transient'));
        }
        return scanRepository(options);
      },
    });
    const id = ctx.submit();
    await ctx.analyses.queue.onIdle();
    expect(ctx.analyses.status(id)?.stage).toBe('failed');

    ctx.analyses.retry(id);
    expect(ctx.analyses.status(id)).toMatchObject({ stage: 'queued', error: null });
    await ctx.analyses.queue.onIdle();
    expect(ctx.analyses.status(id)).toMatchObject({ stage: 'ready', attempts: 2 });
    expect(ctx.tempEntries()).toEqual([]);
  });

  it('refuses to retry an analysis that has not failed', async () => {
    const ctx = setup();
    const id = ctx.submit();
    await ctx.analyses.queue.onIdle();
    expect(() => ctx.analyses.retry(id)).toThrow(/Only failed analyses/);
  });

  it('respects MAX_CONCURRENT_JOBS', async () => {
    let active = 0;
    let peak = 0;
    const ctx = setup({
      env: { MAX_CONCURRENT_JOBS: '2' },
      scan: async (options) => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 50));
        active--;
        return scanRepository(options);
      },
    });
    const ids = [ctx.submit(), ctx.submit(), ctx.submit(), ctx.submit()];
    await ctx.analyses.queue.onIdle();
    expect(peak).toBeLessThanOrEqual(2);
    expect(new Set(ids).size).toBe(4);
    expect(ids.map((id) => ctx.analyses.status(id)?.stage)).toEqual([
      'ready',
      'ready',
      'ready',
      'ready',
    ]);
  });

  it('recovers after a restart: sweeps old clones, re-queues waiting jobs, fails interrupted ones', async () => {
    const ctx = setup();
    const repo = { owner: 'acme', name: 'sample', url: 'https://github.com/acme/sample' };
    ctx.store.create('11111111-1111-4111-8111-111111111111', repo, null); // queued, never started
    ctx.store.create('22222222-2222-4222-8222-222222222222', repo, null);
    ctx.store.markStarted('22222222-2222-4222-8222-222222222222');
    ctx.store.setStage('22222222-2222-4222-8222-222222222222', 'scanning', 0.2); // was mid-run
    const leftover = path.join(ctx.config.paths.tempDir, 'clone-old');
    fs.mkdirSync(leftover, { recursive: true });
    fs.writeFileSync(path.join(leftover, 'x.txt'), 'stale');

    expect(await ctx.analyses.recover()).toEqual({ requeued: 1, interrupted: 1, reindexing: 0 });
    expect(fs.existsSync(leftover)).toBe(false);
    expect(ctx.analyses.status('22222222-2222-4222-8222-222222222222')).toMatchObject({
      stage: 'failed',
      error: { code: 'interrupted' },
      canRetry: true,
    });

    await ctx.analyses.queue.onIdle();
    expect(ctx.analyses.status('11111111-1111-4111-8111-111111111111')?.stage).toBe('ready');
  });
});
