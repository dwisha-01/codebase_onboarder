import {
  INTERVIEW_NOTE,
  interviewMarkdown,
  type InterviewPolishResponse,
  type InterviewResponse,
  type ModelStatus,
} from '@onboarder/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanPolished, polishQuestion, validatePolished } from '../src/interview/polish.js';
import {
  FakeGenerationProvider,
  GenerationBusyError,
  type GenerationProvider,
} from '../src/providers/generation.js';
import { cleanupFixtures, createFixtureRepo } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

const status = (present: boolean): ModelStatus => ({
  role: 'generation',
  provider: 'transformers',
  modelId: 'onnx-community/Qwen2.5-Coder-0.5B-Instruct',
  dtype: 'q4',
  present,
  missingFiles: present ? [] : ['onnx/model_q4.onnx'],
  fixCommand: present ? null : 'pnpm models:download generation',
});

/** A Node API with an import cycle, no tests, no README, auth code and a literal secret. */
const RISKY: Record<string, string> = {
  'package.json': JSON.stringify(
    {
      name: 'risky-api',
      description: 'A small user API with login and JWT sessions.',
      scripts: { start: 'node src/server.js' },
      dependencies: { express: '^5.0.0', jsonwebtoken: '^9.0.0' },
    },
    null,
    2,
  ),
  'src/server.ts': ["import { app } from './app';", 'app.listen(3000);'].join('\n'),
  'src/app.ts': [
    "import express from 'express';",
    "import { login } from './auth';",
    "import { a } from './a';",
    "import { fmt } from './util';",
    'export const app = express();',
    "app.get('/users', (_req, res) => res.json([a(), fmt(1)]));",
    "app.post('/login', login);",
  ].join('\n'),
  'src/a.ts': [
    "import { b } from './b';",
    "import { fmt } from './util';",
    'export function a(): string {',
    '  return fmt(b());',
    '}',
  ].join('\n'),
  'src/b.ts': [
    "import { a } from './a';",
    "import { fmt } from './util';",
    'export function b(): number {',
    '  return a.length + Number(fmt(2));',
    '}',
  ].join('\n'),
  'src/util.ts': 'export function fmt(n: number): string {\n  return String(n);\n}\n',
  'src/auth.ts': [
    "import jwt from 'jsonwebtoken';",
    'const API_SECRET = "s3cr3t-value-123";',
    'export function login(req: { body: { password: string } }, res: { json(x: unknown): void }) {',
    '  const token = jwt.sign({ password: req.body.password }, API_SECRET);',
    '  res.json({ token });',
    '}',
  ].join('\n'),
};

/** A tested service with a README that covers install only, layers and CI. */
const TESTED: Record<string, string> = {
  'package.json': JSON.stringify(
    {
      name: 'notes',
      scripts: { test: 'vitest run', start: 'node dist/server.js' },
      devDependencies: { vitest: '^3.0.0' },
    },
    null,
    2,
  ),
  'README.md': [
    '# Notes',
    '',
    '[![CI](https://example.com/badge.svg)](https://example.com)',
    '',
    'A small notes service that keeps notes in memory and serves them over HTTP.',
    '',
    '## Install',
    '',
    'npm install',
  ].join('\n'),
  'src/routes/notes.ts': [
    "import { NotesService } from '../services/notes-service';",
    'export function listNotes() {',
    '  return new NotesService().all();',
    '}',
  ].join('\n'),
  'src/services/notes-service.ts': [
    "import type { Note } from '../models/note';",
    'export class NotesService {',
    '  all(): Note[] {',
    '    return [];',
    '  }',
    '}',
  ].join('\n'),
  'src/models/note.ts': 'export interface Note {\n  id: string;\n}\n',
  'test/notes.test.ts': [
    "import { NotesService } from '../src/services/notes-service';",
    "test('empty', () => expect(new NotesService().all()).toEqual([]));",
  ].join('\n'),
  '.github/workflows/ci.yml': 'name: ci\non: push\njobs: {}\n',
};

async function analyze(
  files: Record<string, string>,
  name: string,
  options: { generation?: GenerationProvider; present?: boolean } = {},
) {
  const repo = createFixtureRepo(files);
  const ctx = createTestContext({
    cloneUrlFor: () => repo.url,
    generation: options.generation,
    generationStatus: () => status(options.present ?? true),
  });
  const id = ctx.analyses.submit({ url: `https://github.com/acme/${name}` });
  await ctx.analyses.queue.onIdle();
  expect(ctx.analyses.status(id)?.stage).toBe('ready');
  return { ctx, id };
}

const contexts: Awaited<ReturnType<typeof analyze>>['ctx'][] = [];
afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close()));
  cleanupFixtures();
});

describe('interview review: risky repository', () => {
  let review: InterviewResponse;
  let ctx: Awaited<ReturnType<typeof analyze>>['ctx'];
  let id: string;
  beforeAll(async () => {
    ({ ctx, id } = await analyze(RISKY, 'risky', { present: false }));
    contexts.push(ctx);
    review = (await request(ctx.app).get(`/api/repositories/${id}/interview`).expect(200)).body;
  }, 60_000);

  const byKind = (kind: string) => review.questions.filter((q) => q.kind === kind);

  it('labels the review as static evidence and gives every question evidence and an outline', () => {
    expect(review.note).toBe(INTERVIEW_NOTE);
    expect(review.questions.length).toBeGreaterThan(6);
    for (const q of review.questions) {
      expect(q.evidence.length, q.id).toBeGreaterThan(0);
      expect(q.outline.length, q.id).toBeGreaterThan(0);
      expect(q.why.length, q.id).toBeGreaterThan(10);
    }
    expect(new Set(review.questions.map((q) => q.group))).toEqual(
      new Set(['architecture', 'design', 'scaling', 'testing', 'security', 'explain']),
    );
  });

  it('asks about the import cycle, with the import lines as evidence', () => {
    const [cycle] = byKind('cycle');
    expect(cycle!.group).toBe('design');
    expect(cycle!.question).toBe(
      '`src/a.ts` and `src/b.ts` import each other. Why, and how would you break the cycle?',
    );
    expect(cycle!.evidence).toEqual([
      { path: 'src/a.ts', line: 1, label: 'imports b.ts' },
      { path: 'src/b.ts', line: 1, label: 'imports a.ts' },
    ]);
  });

  it('asks how to start testing when there are no tests', () => {
    const [noTests] = byKind('no_tests');
    expect(noTests!.group).toBe('testing');
    expect(noTests!.question).toBe(
      'There are no automated tests. How would you start testing `src/util.ts`?',
    );
    expect(noTests!.outline.join(' ')).toContain('`GET /users`');
  });

  it('asks about endpoints, the most-imported file, the entry point and the missing README', () => {
    expect(byKind('endpoint').map((q) => q.question)).toEqual([
      'Walk me through what happens when a client calls `GET /users`.',
      'Walk me through what happens when a client calls `POST /login`.',
    ]);
    expect(byKind('endpoint')[1]!.evidence[0]).toMatchObject({ path: 'src/app.ts', line: 7 });
    expect(byKind('fan_in')[0]!.question).toContain('Why do 3 files depend on `src/util.ts`');
    expect(byKind('entry')[0]!.question).toBe(
      'What happens when the app starts from `src/server.ts`?',
    );
    expect(byKind('readme_missing')).toHaveLength(1);
  });

  it('asks about security-sensitive code and the literal secret without repeating its value', () => {
    const auth = byKind('sensitive_code').find((q) => q.evidence[0]!.path === 'src/auth.ts')!;
    expect(auth.question).toMatch(/^How does `src\/auth\.ts` handle /);
    expect(auth.outline.join(' ')).toMatch(/hashed|tokens/);
    const [literal] = byKind('literal_secret');
    expect(literal!.question).toBe(
      'Line 2 of `src/auth.ts` assigns a literal value to `API_SECRET`. Is that a hard-coded secret, and how would you remove it?',
    );
    expect(JSON.stringify(review)).not.toContain('s3cr3t-value-123');
  });

  it('builds talking points with evidence: description, stack, strengths and weaknesses', () => {
    const tp = review.talkingPoints;
    expect(tp.whatItDoes).toMatchObject({
      text: 'A small user API with login and JWT sessions.',
      source: 'manifest',
    });
    expect(tp.whatItDoes.evidence[0]).toMatchObject({ path: 'package.json', line: 3 });
    expect(tp.stack.map((s) => s.name)).toContain('Express');
    expect(tp.weaknesses.map((w) => w.title)).toEqual([
      'No automated tests',
      'Import cycles',
      'Possible hard-coded secret',
    ]);
    for (const p of [...tp.strengths, ...tp.weaknesses])
      expect(p.evidence.length).toBeGreaterThan(0);
  });

  it('is complete without a model: polishing returns the template with the reason', async () => {
    for (const q of review.questions) {
      const res = await request(ctx.app)
        .post(`/api/repositories/${id}/interview/polish`)
        .send({ questionId: q.id })
        .expect(200);
      expect(res.body as InterviewPolishResponse).toEqual({
        questionId: q.id,
        text: q.question,
        polished: false,
        fallbackReason: 'model_unavailable',
        issues: [],
        model: null,
      });
    }
    await request(ctx.app)
      .post(`/api/repositories/${id}/interview/polish`)
      .send({ questionId: 'nope' })
      .expect(404);
  });

  it('renders Markdown with every question, falling back to templates', () => {
    const md = interviewMarkdown(review, { [review.questions[0]!.id]: 'Polished first question?' });
    expect(md).toContain('# Interview review: acme/risky');
    expect(md).toContain(INTERVIEW_NOTE);
    expect(md).toContain('Polished first question?');
    for (const q of review.questions.slice(1)) expect(md).toContain(q.question);
    expect(md).toContain('## Scaling and reliability');
    expect(md).toContain('_Evidence:_ src/a.ts:1 (imports b.ts)');
  });
});

describe('interview review: tested repository', () => {
  let review: InterviewResponse;
  beforeAll(async () => {
    const { ctx, id } = await analyze(TESTED, 'notes');
    contexts.push(ctx);
    review = (await request(ctx.app).get(`/api/repositories/${id}/interview`).expect(200)).body;
  }, 60_000);

  it('asks about the testing strategy instead of missing tests', () => {
    expect(review.questions.some((q) => q.kind === 'no_tests')).toBe(false);
    const strategy = review.questions.find((q) => q.kind === 'test_strategy')!;
    expect(strategy.question).toContain('There are 1 test files for 3 source files');
    expect(strategy.outline[0]).toBe('Command: `npm test`.');
  });

  it('asks about the layers and the README sections that are missing', () => {
    const layers = review.questions.find((q) => q.kind === 'layers')!;
    expect(layers.question).toMatch(/^How is the code organised into /);
    expect(layers.evidence.length).toBeGreaterThanOrEqual(2);
    const readme = review.questions.find((q) => q.kind === 'readme_sections')!;
    expect(readme.question).toBe(
      'The README has no usage, tests and configuration sections. What would you add for someone new to the project?',
    );
  });

  it('takes "what it does" from the README and finds strengths', () => {
    expect(review.talkingPoints.whatItDoes).toMatchObject({
      text: 'A small notes service that keeps notes in memory and serves them over HTTP.',
      source: 'readme',
    });
    expect(review.talkingPoints.whatItDoes.evidence[0]).toMatchObject({
      path: 'README.md',
      line: 5,
    });
    expect(review.talkingPoints.strengths.map((s) => s.title).slice(0, 2)).toEqual([
      'Has automated tests',
      'Continuous integration is set up',
    ]);
    expect(review.talkingPoints.weaknesses.some((w) => w.title === 'No automated tests')).toBe(
      false,
    );
  });
});

describe('interview polish with a model', () => {
  it('gives identical questions with or without a model, and polishes only valid wording', async () => {
    const generation = new FakeGenerationProvider((messages) => {
      const q = /^Question: (.+)$/m.exec(messages.at(-1)!.content)![1]!;
      if (q.includes('`src/a.ts` and `src/b.ts`'))
        return 'Could you explain why `src/a.ts` imports `src/evil.ts`?';
      return `Question: ${q.replace(/\?$|\.$/, '')}, in your own words?`;
    });
    const withModel = await analyze(RISKY, 'risky2', { generation, present: true });
    const without = await analyze(RISKY, 'risky2', { present: false });
    contexts.push(withModel.ctx, without.ctx);
    const a = (await request(withModel.ctx.app).get(`/api/repositories/${withModel.id}/interview`))
      .body;
    const b = (await request(without.ctx.app).get(`/api/repositories/${without.id}/interview`))
      .body;
    expect(a).toEqual(b);

    const polish = async (questionId: string) =>
      (
        await request(withModel.ctx.app)
          .post(`/api/repositories/${withModel.id}/interview/polish`)
          .send({ questionId })
          .expect(200)
      ).body as InterviewPolishResponse;
    const review = a as InterviewResponse;
    const entry = review.questions.find((q) => q.kind === 'entry')!;
    const good = await polish(entry.id);
    expect(good).toMatchObject({
      polished: true,
      fallbackReason: null,
      text: 'What happens when the app starts from `src/server.ts`, in your own words?',
    });

    const cycle = review.questions.find((q) => q.kind === 'cycle')!;
    const bad = await polish(cycle.id);
    expect(bad).toMatchObject({
      polished: false,
      fallbackReason: 'validation_failed',
      text: cycle.question,
    });
    expect(bad.issues.join(' ')).toContain('`src/evil.ts`');
  }, 60_000);

  it('validates polished wording against the template and its evidence', () => {
    const q = {
      id: 'x',
      group: 'design' as const,
      kind: 'large_file',
      question: '`src/big.ts` is the largest file (900 lines). Would you split it, and how?',
      why: 'w',
      outline: ['o'],
      evidence: [{ path: 'src/big.ts', line: 1, label: '900 lines' }],
    };
    expect(validatePolished('With 900 lines, would you split `src/big.ts`, and how?', q)).toEqual(
      [],
    );
    expect(validatePolished('Would you split `src/big.ts`?', q)).toEqual([]);
    expect(validatePolished('Would you split it (950 lines)?', q).join(' ')).toMatch(
      /dropped .*src\/big\.ts.*950/,
    );
    expect(validatePolished('Split `src/big.ts` into `src/other.ts`.', q).join(' ')).toMatch(
      /not a question.*added `src\/other\.ts`/,
    );
    expect(cleanPolished('Question: "Why so big?"\nextra')).toBe('Why so big?');
  });
});

describe('interview polish fallbacks', () => {
  const q = {
    id: 'q',
    group: 'explain' as const,
    kind: 'file',
    question: 'Explain what `src/a.ts` does and why it exists.',
    why: 'w',
    outline: ['o'],
    evidence: [{ path: 'src/a.ts', line: 1, label: 'file' }],
  };
  const run = (generation: GenerationProvider) =>
    polishQuestion(q, { generation, generationStatus: () => status(true), timeoutMs: 50 });

  it('falls back to the template on timeout, busy and errors', async () => {
    expect(await run(new FakeGenerationProvider(() => ({ hang: true })))).toMatchObject({
      text: q.question,
      polished: false,
      fallbackReason: 'timeout',
    });
    const busy: GenerationProvider = {
      id: 'busy',
      countTokens: async () => [],
      generate: async () => {
        throw new GenerationBusyError();
      },
    };
    expect(await run(busy)).toMatchObject({ text: q.question, fallbackReason: 'busy' });
    expect(await run(new FakeGenerationProvider(() => ({ fail: 'boom' })))).toMatchObject({
      text: q.question,
      fallbackReason: 'error',
      issues: ['boom'],
    });
  });
});
