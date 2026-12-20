import { ErrorResponseSchema, HealthResponseSchema } from '@onboarder/shared';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanupFixtures } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

const contexts: ReturnType<typeof createTestContext>[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((ctx) => ctx.close()));
  cleanupFixtures();
});

function setup(...args: Parameters<typeof createTestContext>) {
  const ctx = createTestContext(...args);
  contexts.push(ctx);
  return ctx;
}

describe('GET /healthz', () => {
  it('reports ok with fake providers and matches the shared schema', async () => {
    const { app, config } = setup();
    const res = await request(app).get('/healthz').expect(200);
    const body = HealthResponseSchema.parse(res.body);
    expect(body).toMatchObject({
      status: 'ok',
      version: '0.1.0',
      uptimeSeconds: 5,
      demoMode: false,
      storage: { ok: true, fts5: true, dataDir: config.paths.dataDir },
      git: { ok: true },
      models: { embedding: { present: true, provider: 'fake' }, generation: { present: true } },
    });
  });

  it('reports degraded with the fix command when model files are missing', async () => {
    const { app } = setup({
      env: { EMBEDDING_PROVIDER: 'transformers', GENERATION_PROVIDER: 'transformers' },
    });
    const res = await request(app).get('/healthz').expect(200);
    expect(res.body.status).toBe('degraded');
    expect(res.body.models.embedding).toMatchObject({
      present: false,
      modelId: 'jinaai/jina-embeddings-v2-base-code',
      fixCommand: 'pnpm models:download',
    });
    expect(res.body.models.embedding.missingFiles).toContain('onnx/model_quantized.onnx');
  });

  it('reports degraded when git is missing', async () => {
    const { app } = setup({ git: { ok: false, version: null } });
    const res = await request(app).get('/healthz').expect(200);
    expect(res.body.status).toBe('degraded');
  });

  it('does not report missing models as degraded in demo mode', async () => {
    const { app } = setup({ env: { DEMO_MODE: 'true', EMBEDDING_PROVIDER: 'transformers' } });
    const res = await request(app).get('/healthz').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', demoMode: true });
  });

  it('returns 503 when storage is unusable', async () => {
    const { app, db } = setup();
    db.close();
    const res = await request(app).get('/healthz').expect(503);
    expect(HealthResponseSchema.parse(res.body)).toMatchObject({
      status: 'error',
      storage: { ok: false, sqliteVersion: null },
    });
  });
});

describe('unknown routes', () => {
  it('return a JSON 404 in the shared error shape', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/nope').expect(404);
    expect(ErrorResponseSchema.parse(res.body).error.code).toBe('not_found');
  });
});
