import fs from 'node:fs';
import path from 'node:path';
import { DEMO_ANALYSIS_ID } from '@onboarder/shared';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestContext } from './helpers/test-app.js';

const DEMO_DIR = path.resolve(import.meta.dirname, '../../../demo/sample-repo');
const contexts: ReturnType<typeof createTestContext>[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
});

describe('demo mode', () => {
  it('analyzes the bundled sample repository without git or network, under a fixed id', async () => {
    expect(fs.existsSync(path.join(DEMO_DIR, 'package.json'))).toBe(true);
    const ctx = createTestContext({
      env: { DEMO_MODE: 'true', DEMO_REPO_DIR: DEMO_DIR },
      git: { ok: false, version: null },
    });
    contexts.push(ctx);
    expect(await ctx.analyses.seedDemo()).toBe('queued');
    await ctx.analyses.queue.onIdle();
    expect(ctx.analyses.status(DEMO_ANALYSIS_ID)?.stage).toBe('ready');

    const overview = (
      await request(ctx.app).get(`/api/repositories/${DEMO_ANALYSIS_ID}/overview`).expect(200)
    ).body;
    expect(overview.analysis).toMatchObject({
      owner: 'codebase-onboarder',
      name: 'demo-notes-api',
      commitSha: 'bundled-demo',
    });
    expect(overview.technologies.map((t: { name: string }) => t.name)).toContain('Express');
    const endpoints = (
      await request(ctx.app).get(`/api/repositories/${DEMO_ANALYSIS_ID}/endpoints`).expect(200)
    ).body;
    expect(endpoints.endpoints.map((e: { route: string }) => e.route)).toEqual(
      expect.arrayContaining(['/health', '/notes', '/notes/:id']),
    );
    // Second start: nothing to redo.
    expect(await ctx.analyses.seedDemo()).toBe('present');
    // Submitting new repositories still needs git.
    await request(ctx.app)
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/acme/x' })
      .expect(503);
  });

  it('reports a missing demo folder instead of failing', async () => {
    const ctx = createTestContext({
      env: { DEMO_MODE: 'true', DEMO_REPO_DIR: path.join(DEMO_DIR, 'nope') },
    });
    contexts.push(ctx);
    expect(await ctx.analyses.seedDemo()).toBe('missing_source');
  });
});
