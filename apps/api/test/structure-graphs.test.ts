import { ArchitectureResponseSchema, DependenciesResponseSchema } from '@onboarder/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixtures, createFixtureRepo } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

/** A small layered app (routes -> services -> models) plus a separate web folder. */
const FILES: Record<string, string> = {
  'package.json': JSON.stringify({
    name: 'layers',
    dependencies: { express: '^4.0.0', lodash: '^4.0.0', react: '^18.0.0' },
  }),
  'src/routes/notes.ts':
    "import express from 'express';\nimport { listNotes } from '../services/notes';\nexport const router = express.Router();\nrouter.get('/notes', (req, res) => res.json(listNotes()));\n",
  'src/routes/health.ts':
    "import express from 'express';\nexport const health = express.Router();\nhealth.get('/health', (req, res) => res.send('ok'));\n",
  'src/services/notes.ts':
    "import { sortBy } from 'lodash';\nimport { Note } from '../models/note';\nexport const listNotes = () => sortBy([new Note('a')], 'text');\n",
  'src/models/note.ts': 'export class Note {\n  constructor(public text: string) {}\n}\n',
  'web/app.ts':
    "import { createElement } from 'react';\nimport { readFileSync } from 'node:fs';\nexport const app = () => createElement('div', null, readFileSync('x', 'utf8'));\n",
};

let ctx: ReturnType<typeof createTestContext>;
let id: string;

beforeAll(async () => {
  const repo = createFixtureRepo(FILES);
  ctx = createTestContext({ cloneUrlFor: () => repo.url });
  id = ctx.analyses.submit({ url: 'https://github.com/acme/layers' });
  await ctx.analyses.queue.onIdle();
});
afterAll(async () => {
  await ctx.close();
  cleanupFixtures();
});

const get = (path: string) => request(ctx.app).get(`/api/repositories/${id}${path}`).expect(200);

describe('architecture layer graph', () => {
  it('counts imports between files of different layers', async () => {
    const body = ArchitectureResponseSchema.parse((await get('/architecture')).body);
    expect(body.layers.map((l) => l.layer).sort()).toEqual(['models', 'routes', 'services']);
    expect(body.layerEdges).toEqual([
      { source: 'routes', target: 'services', count: 1 },
      { source: 'services', target: 'models', count: 1 },
    ]);
  });
});

describe('dependency usage graph', () => {
  it('lists which code group imports which package', async () => {
    const body = DependenciesResponseSchema.parse((await get('/dependencies')).body);
    const rows = body.usage.map((u) => [u.group, u.packageName, u.classification, u.imports]);
    expect(rows).toEqual(
      expect.arrayContaining([
        ['src/routes', 'express', 'third_party', 2],
        ['src/services', 'lodash', 'third_party', 1],
        ['web', 'react', 'third_party', 1],
      ]),
    );
    expect(body.usage.find((u) => u.packageName === 'express')).toMatchObject({ files: 2 });
    expect(
      body.usage.some((u) => u.group === 'web' && u.classification === 'standard_library'),
    ).toBe(true);
    // Internal imports are file-to-file links (the Graph tab), not package usage.
    expect(body.usage.some((u) => u.classification === 'internal')).toBe(false);
  });
});
