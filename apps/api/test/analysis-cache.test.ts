import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { buildLsRemoteArgs, pickRemoteCommit } from '../src/ingestion/git-clone.js';
import { cleanupFixtures, createFixtureRepo, git, writeFiles } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

const contexts: ReturnType<typeof createTestContext>[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((ctx) => ctx.close()));
  cleanupFixtures();
});

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const SHA_C = 'c'.repeat(40);

describe('git ls-remote helpers', () => {
  it('keeps the URL after -- and restricts protocols and credentials', () => {
    const args = buildLsRemoteArgs('--upload-pack=touch /tmp/pwned', 'main');
    expect(args.slice(-4)).toEqual(['ls-remote', '--', '--upload-pack=touch /tmp/pwned', 'main']);
    expect(args).toContain('protocol.allow=never');
    expect(args).toContain('protocol.https.allow=always');
    expect(args).toContain('credential.helper=');
    expect(buildLsRemoteArgs('https://github.com/a/b.git', null).at(-1)).toBe('HEAD');
  });

  it('picks the commit the clone would check out', () => {
    const output = [
      `${SHA_A}\tHEAD`,
      `${SHA_A}\trefs/heads/main`,
      `${SHA_B}\trefs/tags/v1`,
      `${SHA_C}\trefs/tags/v1^{}`,
      `${SHA_B}\trefs/heads/dev`,
    ].join('\r\n');
    expect(pickRemoteCommit(output, null)).toBe(SHA_A);
    expect(pickRemoteCommit(output, 'main')).toBe(SHA_A);
    expect(pickRemoteCommit(output, 'v1')).toBe(SHA_C); // annotated tag: peeled commit
    expect(pickRemoteCommit(output, 'missing')).toBeNull();
    expect(pickRemoteCommit('garbage output', null)).toBeNull();
  });
});

describe('analysis cache by repository and commit', () => {
  it('returns the ready analysis of the same commit, and analyzes again after a new commit', async () => {
    const repo = createFixtureRepo({ 'src/index.ts': 'export const answer = 42;\n' });
    const ctx = createTestContext({ cloneUrlFor: () => repo.url });
    contexts.push(ctx);
    const analyze = () =>
      request(ctx.app)
        .post('/api/repositories/analyze')
        .send({ url: 'https://github.com/acme/cache' })
        .expect(202);

    const first = await analyze();
    expect(first.body.reused).toBe(false);
    await ctx.analyses.queue.onIdle();
    expect(ctx.analyses.status(first.body.analysisId)?.stage).toBe('ready');

    const again = await analyze();
    expect(again.body).toEqual({ analysisId: first.body.analysisId, reused: true });

    writeFiles(repo.dir, { 'src/extra.ts': 'export const more = 1;\n' });
    git(repo.dir, ['add', '-A']);
    git(repo.dir, ['commit', '-q', '-m', 'second']);
    const changed = await analyze();
    expect(changed.body.reused).toBe(false);
    expect(changed.body.analysisId).not.toBe(first.body.analysisId);
    await ctx.analyses.queue.onIdle();
  });

  it('does not reuse an analysis that is still running or failed', async () => {
    const repo = createFixtureRepo({ 'src/index.ts': 'export const answer = 42;\n' });
    const ctx = createTestContext({ cloneUrlFor: () => repo.url });
    contexts.push(ctx);
    const send = () =>
      request(ctx.app)
        .post('/api/repositories/analyze')
        .send({ url: 'https://github.com/acme/cache' })
        .expect(202);
    const first = await send();
    const second = await send(); // first has no commit recorded until its clone finishes
    expect(second.body.analysisId).not.toBe(first.body.analysisId);
    await ctx.analyses.queue.onIdle();
  });

  it('falls back to a normal analysis when the commit cannot be resolved', async () => {
    const ctx = createTestContext({ cloneUrlFor: () => 'file:///definitely/not/a/repo' });
    contexts.push(ctx);
    const res = await request(ctx.app)
      .post('/api/repositories/analyze')
      .send({ url: 'https://github.com/acme/missing' })
      .expect(202);
    expect(res.body.reused).toBe(false);
    await ctx.analyses.queue.onIdle();
    expect(ctx.analyses.status(res.body.analysisId)?.stage).toBe('failed');
  });
});
