import { HealthResponseSchema, ErrorResponseSchema } from '@onboarder/shared';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { hasFts5, openDatabase, type Db } from '../src/db/database.js';
import { createLogger } from '../src/logger.js';

const dbs: Db[] = [];
afterEach(() => dbs.splice(0).forEach((db) => db.open && db.close()));

function setup(env: Record<string, string> = {}, overrides: { gitOk?: boolean } = {}) {
  const config = loadConfig(
    { NODE_ENV: 'test', EMBEDDING_PROVIDER: 'fake', GENERATION_PROVIDER: 'fake', ...env },
    { platform: 'posix', repoRoot: '/nonexistent/onboarder' },
  );
  const db = openDatabase(':memory:');
  dbs.push(db);
  const app = createApp({
    config,
    db,
    fts5: hasFts5(db),
    git: overrides.gitOk === false ? { ok: false, version: null } : { ok: true, version: '2.43.0' },
    logger: createLogger(config),
    version: '0.1.0',
    startedAt: 1_000,
    now: () => 6_000,
  });
  return { app, db };
}

describe('GET /healthz', () => {
  it('reports ok with fake providers and matches the shared schema', async () => {
    const { app } = setup();
    const res = await request(app).get('/healthz').expect(200);
    const body = HealthResponseSchema.parse(res.body);
    expect(body).toMatchObject({
      status: 'ok',
      version: '0.1.0',
      uptimeSeconds: 5,
      demoMode: false,
      storage: { ok: true, fts5: true, dataDir: '/nonexistent/onboarder/data' },
      git: { ok: true },
      models: { embedding: { present: true, provider: 'fake' }, generation: { present: true } },
    });
  });

  it('reports degraded with the fix command when model files are missing', async () => {
    const { app } = setup({
      EMBEDDING_PROVIDER: 'transformers',
      GENERATION_PROVIDER: 'transformers',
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
    const { app } = setup({}, { gitOk: false });
    const res = await request(app).get('/healthz').expect(200);
    expect(res.body.status).toBe('degraded');
  });

  it('does not report missing models as degraded in demo mode', async () => {
    const { app } = setup({ DEMO_MODE: 'true', EMBEDDING_PROVIDER: 'transformers' });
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
