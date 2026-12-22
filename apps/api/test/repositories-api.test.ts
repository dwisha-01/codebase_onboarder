import { AnalysisStatusSchema, ErrorResponseSchema } from '@onboarder/shared';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanupFixtures, createFixtureRepo } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

const contexts: ReturnType<typeof createTestContext>[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((ctx) => ctx.close()));
  cleanupFixtures();
});

function setup(options: Parameters<typeof createTestContext>[0] = {}) {
  const repo = createFixtureRepo({ 'README.md': '# hello\n', 'src/main.py': 'print("hi")\n' });
  const ctx = createTestContext({ cloneUrlFor: () => repo.url, ...options });
  contexts.push(ctx);
  return ctx;
}

describe('POST /api/repositories/analyze', () => {
  it('returns 202 with an analysis id, and /status follows the job to ready', async () => {
    const { app, analyses } = setup();
    const res = await request(app)
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/acme/hello' })
      .expect(202);
    expect(res.body.analysisId).toMatch(/^[0-9a-f-]{36}$/);

    const first = AnalysisStatusSchema.parse(
      (await request(app).get(`/api/repositories/${res.body.analysisId}/status`).expect(200)).body,
    );
    expect(['queued', 'cloning', 'scanning', 'ready']).toContain(first.stage);

    await analyses.queue.onIdle();
    const done = await request(app)
      .get(`/api/repositories/${res.body.analysisId}/status`)
      .expect(200);
    expect(AnalysisStatusSchema.parse(done.body)).toMatchObject({
      stage: 'ready',
      progress: 1,
      error: null,
      canRetry: false,
    });
  });

  it.each([
    ['path traversal', { url: 'https://github.com/a/b/../../evil' }, 'url'],
    ['non-GitHub host', { url: 'https://example.com/a/b' }, 'url'],
    ['ref with spaces', { url: 'https://github.com/a/b', ref: 'my branch' }, 'ref'],
    ['option-like ref', { url: 'https://github.com/a/b', ref: '--upload-pack=x' }, 'ref'],
    ['missing url', {}, 'url'],
  ])('rejects %s with 400 validation_error', async (_label, body, field) => {
    const { app, store } = setup();
    const res = await request(app).post('/api/repositories/analyze').send(body).expect(400);
    const error = ErrorResponseSchema.parse(res.body).error;
    expect(error.code).toBe('validation_error');
    expect((error.details as { path: string[] }[]).some((issue) => issue.path[0] === field)).toBe(
      true,
    );
    expect(store.unfinished()).toEqual([]);
  });

  it('rejects malformed JSON and oversized bodies', async () => {
    const { app } = setup({ env: { BODY_LIMIT_BYTES: '200' } });
    await request(app)
      .post('/api/repositories/analyze')
      .set('content-type', 'application/json')
      .send('{"url":')
      .expect(400);
    const big = await request(app)
      .post('/api/repositories/analyze')
      .send({ url: `https://github.com/a/${'b'.repeat(500)}` })
      .expect(413);
    expect(big.body.error.code).toBe('payload_too_large');
  });

  it('returns 503 when git is unavailable (demo mode without git)', async () => {
    const { app } = setup({ git: { ok: false, version: null } });
    const res = await request(app)
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/a/b' })
      .expect(503);
    expect(res.body.error.code).toBe('git_unavailable');
  });
});

describe('GET /api/repositories/:id/status', () => {
  it('returns 404 for an unknown id and 400 for a malformed id', async () => {
    const { app } = setup();
    await request(app)
      .get('/api/repositories/3f2b6c1e-0000-4000-8000-000000000000/status')
      .expect(404);
    const bad = await request(app).get('/api/repositories/not-a-uuid/status').expect(400);
    expect(bad.body.error.code).toBe('validation_error');
  });
});

describe('POST /api/repositories/:id/retry', () => {
  it('retries a failed analysis (202) and refuses others (409)', async () => {
    const { app, analyses } = setup();
    const failed = await request(app)
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/acme/hello', ref: 'missing-branch' })
      .expect(202);
    await analyses.queue.onIdle();
    const status = await request(app).get(`/api/repositories/${failed.body.analysisId}/status`);
    expect(status.body).toMatchObject({
      stage: 'failed',
      canRetry: true,
      error: { code: 'ref_not_found' },
    });

    await request(app).post(`/api/repositories/${failed.body.analysisId}/retry`).expect(202);
    await analyses.queue.onIdle();
    const again = await request(app).get(`/api/repositories/${failed.body.analysisId}/status`);
    expect(again.body).toMatchObject({ stage: 'failed', attempts: 2 });

    const ok = await request(app)
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/acme/hello' });
    await analyses.queue.onIdle();
    const conflict = await request(app)
      .post(`/api/repositories/${ok.body.analysisId}/retry`)
      .expect(409);
    expect(conflict.body.error.code).toBe('not_retryable');
  });
});
