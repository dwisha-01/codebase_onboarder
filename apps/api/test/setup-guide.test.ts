import {
  GENERATED_SUGGESTION_LABEL,
  SETUP_GUIDE_NOTE,
  setupGuideMarkdown,
  type SetupGuideResponse,
  type SetupStep,
} from '@onboarder/shared';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { satisfies, versionFromImage } from '../src/setup/versions.js';
import { cleanupFixtures, createFixtureRepo } from './helpers/fixture-repo.js';
import { createTestContext } from './helpers/test-app.js';

const contexts: ReturnType<typeof createTestContext>[] = [];
afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close()));
  cleanupFixtures();
});

let last: { ctx: ReturnType<typeof createTestContext>; id: string } | null = null;

async function guideFor(files: Record<string, string>, name: string): Promise<SetupGuideResponse> {
  const repo = createFixtureRepo(files);
  const ctx = createTestContext({ cloneUrlFor: () => repo.url });
  contexts.push(ctx);
  const id = ctx.analyses.submit({ url: `https://github.com/acme/${name}` });
  await ctx.analyses.queue.onIdle();
  expect(ctx.analyses.status(id)?.stage).toBe('ready');
  const res = await request(ctx.app).get(`/api/repositories/${id}/setup`).expect(200);
  last = { ctx, id };
  return res.body as SetupGuideResponse;
}

const step = (g: SetupGuideResponse, idEnd: string) => g.steps.find((s) => s.id.endsWith(idEnd));
const cmd = (s: SetupStep | undefined, os: 'windows' | 'linux' = 'linux') =>
  s?.commands.filter((c) => c.os.includes(os)).map((c) => c.text);
const risk = (g: SetupGuideResponse, kind: string) =>
  g.likelyToBreak.filter((r) => r.kind === kind);

describe('setup guide: Node app', () => {
  let g: SetupGuideResponse;
  it('builds from the stored analysis', async () => {
    g = await guideFor(
      {
        'package.json': JSON.stringify(
          {
            name: 'shop-api',
            packageManager: 'pnpm@9.1.0',
            engines: { node: '>=20' },
            scripts: {
              dev: 'tsx watch src/server.ts',
              build: 'tsc -p .',
              start: 'node dist/server.js',
              test: 'vitest run',
              clean: 'rm -rf dist',
              seed: 'node scripts/seed.js',
            },
            dependencies: { express: '^5.0.0', pg: '^8.0.0', ioredis: '^5.0.0' },
          },
          null,
          2,
        ),
        '.nvmrc': '18\n',
        '.env.example': 'DATABASE_URL=\nPORT=3000\n',
        'src/server.ts': [
          "import express from 'express';",
          'const app = express();',
          'const db = process.env.DATABASE_URL;',
          'const secret = process.env.SECRET_KEY;',
          'const port = process.env.PORT || 3000;',
          'app.listen(port);',
          'export { db, secret };',
        ].join('\n'),
      },
      'shop-api',
    );
    expect(g.note).toBe(SETUP_GUIDE_NOTE);
  }, 60_000);

  it('detects pnpm from packageManager and takes commands from the scripts, with lines', () => {
    expect(g.stacks[0]).toMatchObject({ id: 'node', tool: 'pnpm', basis: 'evidence' });
    expect(g.runtimes).toContainEqual(
      expect.objectContaining({ runtime: 'Node.js', version: '>=20', basis: 'evidence' }),
    );
    expect(step(g, ':prerequisites:corepack')).toMatchObject({ basis: 'inferred' });
    expect(cmd(step(g, ':prerequisites:corepack'))).toEqual(['corepack enable']);
    expect(cmd(step(g, ':install:install'))).toEqual(['pnpm install']);
    const run = step(g, ':run:run')!;
    expect(cmd(run)).toEqual(['pnpm dev']);
    expect(run.basis).toBe('evidence');
    expect(run.evidence[0]).toMatchObject({ path: 'package.json', label: '"dev" script' });
    expect(run.evidence[0]!.line).toBeGreaterThan(1);
    expect(cmd(step(g, ':build:build'))).toEqual(['pnpm build']);
    expect(cmd(step(g, ':test:test'))).toEqual(['pnpm test']);
  });

  it('gives per-OS commands where they differ', () => {
    const env = step(g, ':configure:env')!;
    expect(cmd(env, 'linux')).toEqual(['cp .env.example .env']);
    expect(cmd(env, 'windows')).toEqual(['Copy-Item .env.example .env']);
  });

  it('finds env vars in code, knows which have defaults, and flags undocumented ones', () => {
    const byName = Object.fromEntries(g.envVars.map((v) => [v.name, v]));
    expect(byName.DATABASE_URL).toMatchObject({ documented: true });
    expect(byName.PORT).toMatchObject({ documented: true, hasDefaultInCode: true });
    expect(byName.SECRET_KEY).toMatchObject({ documented: false, hasDefaultInCode: false });
    expect(byName.SECRET_KEY!.usedIn[0]).toMatchObject({ path: 'src/server.ts', line: 4 });
    expect(risk(g, 'undocumented_env')[0]?.detail).toContain('SECRET_KEY');
  });

  it('lists what is likely to break', () => {
    expect(risk(g, 'missing_lockfile')).toHaveLength(1);
    expect(risk(g, 'version_mismatch')[0]?.detail).toMatch(
      /\.nvmrc \(18\).*engines\.node \(>=20\)/,
    );
    expect(risk(g, 'windows_incompatible').map((r) => r.title)).toEqual([
      '"clean" script may not work on Windows',
    ]);
    expect(risk(g, 'missing_file').map((r) => r.detail)).toEqual([
      'scripts/seed.js (scripts/seed.js) is not in the repository.',
    ]);
    // dist/server.js is a build output, not a missing file.
    expect(risk(g, 'missing_file').some((r) => r.detail.includes('dist/'))).toBe(false);
  });

  it('suggests PostgreSQL and Redis from dependencies, as inferred steps', () => {
    expect(g.services.map((s) => [s.name, s.source])).toEqual([
      ['PostgreSQL', 'dependency'],
      ['Redis', 'dependency'],
    ]);
    expect(step(g, ':services:service-postgres')).toMatchObject({ basis: 'inferred' });
    expect(risk(g, 'service_without_compose')).toHaveLength(2);
    expect(g.ports).toContainEqual(expect.objectContaining({ port: 3000 }));
  });

  it('generates a labeled Dockerfile and compose file because the repository has none', () => {
    expect(g.generated?.label).toBe(GENERATED_SUGGESTION_LABEL);
    const [dockerfile, compose] = g.generated!.files;
    expect(dockerfile!.filename).toBe('Dockerfile');
    expect(dockerfile!.content).toMatch(/^# Generated suggestion, not part of the repository/);
    expect(dockerfile!.content).toContain('RUN corepack enable');
    expect(dockerfile!.content).toContain('RUN pnpm install --frozen-lockfile');
    expect(dockerfile!.content).toContain('CMD ["pnpm", "start"]');
    expect(compose!.filename).toBe('compose.yaml');
    expect(compose!.content).toContain('image: postgres:16');
    expect(compose!.content).toContain('image: redis:7');
  });

  it('never calls anything verified, and renders as Markdown for one OS', () => {
    expect(JSON.stringify(g).toLowerCase()).not.toContain('verified');
    const md = setupGuideMarkdown(g, { os: 'windows' });
    expect(md).toContain('# Setup guide: acme/shop-api');
    expect(md).toContain('Copy-Item .env.example .env');
    expect(md).not.toContain('cp .env.example .env');
    expect(md).toContain('backed by evidence: package.json:');
    expect(md).toContain('_inferred: ');
    expect(md).toContain('## Likely to break');
    expect(md).toContain(GENERATED_SUGGESTION_LABEL);
    expect(md.toLowerCase()).not.toContain('verified');
  });
});

describe('setup guide: Python app', () => {
  let g: SetupGuideResponse;
  it('builds from the stored analysis', async () => {
    g = await guideFor(
      {
        'requirements.txt':
          'fastapi==0.115.0\nuvicorn==0.30.0\npsycopg2-binary==2.9.9\npytest==8.3.0\n',
        '.python-version': '3.11\n',
        'app/__init__.py': '',
        'app/main.py': [
          'import os',
          'from fastapi import FastAPI',
          '',
          'app = FastAPI()',
          'DATABASE_URL = os.environ["DATABASE_URL"]',
          'DEBUG = os.getenv("DEBUG_MODE", "0")',
        ].join('\n'),
        'tests/test_main.py': 'def test_ok():\n    assert True\n',
        Dockerfile: [
          'FROM python:3.9-slim',
          'WORKDIR /app',
          'COPY . .',
          'RUN pip install -r requirements.txt',
          'EXPOSE 8000',
          'CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0"]',
        ].join('\n'),
        'docker-compose.yml': [
          'services:',
          '  api:',
          '    build: .',
          '    ports:',
          '      - "8000:8000"',
          '  db:',
          '    image: postgres:16',
          '    ports:',
          '      - "5432:5432"',
        ].join('\n'),
      },
      'notes-py',
    );
  }, 60_000);

  it('uses pip with a virtual environment (inferred) and the requirements file (evidence)', () => {
    expect(g.stacks.map((s) => [s.id, s.tool])).toEqual([
      ['python', 'pip'],
      ['docker', 'docker compose'],
    ]);
    const venv = step(g, ':install:venv')!;
    expect(venv.basis).toBe('inferred');
    expect(cmd(venv, 'linux')).toEqual(['python3 -m venv .venv\nsource .venv/bin/activate']);
    expect(cmd(venv, 'windows')).toEqual(['py -m venv .venv\n.venv\\Scripts\\Activate.ps1']);
    expect(cmd(step(g, ':install:install'))).toEqual(['pip install -r requirements.txt']);
  });

  it('finds the FastAPI app and pytest', () => {
    const run = step(g, ':run:run')!;
    expect(cmd(run)).toEqual(['uvicorn app.main:app --reload']);
    expect(run.evidence[0]).toMatchObject({ path: 'app/main.py', line: 4, label: 'FastAPI app' });
    expect(cmd(step(g, ':test:test'))).toEqual(['pytest']);
  });

  it('starts PostgreSQL from the compose file and flags the missing .env.example', () => {
    expect(g.services).toEqual([
      expect.objectContaining({ name: 'PostgreSQL', source: 'compose', composeService: 'db' }),
    ]);
    expect(cmd(step(g, ':services:compose-services'))).toEqual(['docker compose up -d db']);
    expect(risk(g, 'missing_env_example')[0]?.suggestion).toContain('DATABASE_URL');
    expect(g.envVars.find((v) => v.name === 'DEBUG_MODE')?.hasDefaultInCode).toBe(true);
    expect(step(g, ':configure:env')).toMatchObject({ basis: 'inferred' });
  });

  it('flags the Python version mismatch and uses the repository Dockerfile instead of generating one', () => {
    const mismatch = risk(g, 'version_mismatch')[0]!.detail;
    expect(mismatch).toContain('.python-version');
    expect(mismatch).toContain('python:3.9-slim');
    expect(g.runtimes).toContainEqual(
      expect.objectContaining({ runtime: 'Python', version: '3.11' }),
    );
    expect(g.generated).toBeNull();
    expect(cmd(step(g, ':docker:dockerfile'))).toEqual([
      'docker build -t notes-py .\ndocker run --rm -p 8000:8000 notes-py',
    ]);
    expect(cmd(step(g, ':docker:compose'))).toEqual(['docker compose up --build']);
  });
});

describe('setup guide: Docker-based Go service', () => {
  let g: SetupGuideResponse;
  it('builds from the stored analysis', async () => {
    g = await guideFor(
      {
        'go.mod':
          'module example.com/svc\n\ngo 1.22\n\nrequire github.com/redis/go-redis/v9 v9.5.1\n',
        'cmd/server/main.go': [
          'package main',
          '',
          'import (',
          '\t"net/http"',
          '\t"os"',
          ')',
          '',
          'func main() {',
          '\t_ = os.Getenv("REDIS_ADDR")',
          '\thttp.ListenAndServe(":8080", nil)',
          '}',
        ].join('\n'),
        'internal/store/store_test.go': 'package store\n',
        '.env.example': 'REDIS_ADDR=localhost:6379\n',
        Dockerfile: [
          'FROM golang:1.21 AS build',
          'WORKDIR /src',
          'COPY . .',
          'RUN go build -o /app ./cmd/server',
          'FROM alpine:3.20',
          'COPY --from=build /app /app',
          'EXPOSE 8080',
          'CMD ["/app"]',
        ].join('\n'),
        'compose.yaml': [
          'services:',
          '  app:',
          '    build: .',
          '    ports:',
          '      - "8080:8080"',
          '  admin:',
          '    build: .',
          '    ports:',
          '      - "8080:9000"',
          '  cache:',
          '    image: redis:7',
        ].join('\n'),
      },
      'svc',
    );
  }, 60_000);

  it('runs the main package and lists Docker as an alternative', () => {
    expect(g.stacks.map((s) => s.id)).toEqual(['go', 'docker']);
    expect(cmd(step(g, ':run:run'))).toEqual(['go run ./cmd/server']);
    expect(cmd(step(g, ':test:test'))).toEqual(['go test ./...']);
    expect(cmd(step(g, ':services:compose-services'))).toEqual(['docker compose up -d cache']);
    expect(cmd(step(g, ':docker:compose'))).toEqual(['docker compose up --build']);
  });

  it('flags the published port collision, the Go version mismatch and the missing go.sum', () => {
    expect(risk(g, 'port_collision')[0]).toMatchObject({
      title: 'Port 8080 is published twice',
    });
    expect(risk(g, 'port_collision')[0]!.detail).toContain('"app" and "admin"');
    expect(risk(g, 'version_mismatch')[0]?.detail).toMatch(/golang:1\.21.*>=1\.22/);
    expect(risk(g, 'missing_lockfile')[0]?.title).toBe('No go.sum');
    expect(g.envVars.find((v) => v.name === 'REDIS_ADDR')).toMatchObject({ documented: true });
    expect(g.generated).toBeNull();
  });

  it('is included in the Markdown report', async () => {
    const report = await request(last!.ctx.app)
      .get(`/api/repositories/${last!.id}/report`)
      .expect(200);
    const md = report.body.markdown as string;
    expect(md).toContain('## Setup guide: acme/svc');
    expect(md).toContain('### Run');
    expect(md).toContain('go run ./cmd/server');
    expect(md).toContain('### Likely to break');
    expect(md.indexOf('## Setup guide')).toBeLessThan(md.indexOf('## Setup and run signals'));
  });
});

describe('versions', () => {
  it('reads runtime versions from base images', () => {
    expect(versionFromImage('node:20-alpine')).toEqual({ runtime: 'node', version: '20' });
    expect(versionFromImage('python:3.11-slim')).toEqual({ runtime: 'python', version: '3.11' });
    expect(versionFromImage('golang:1.22')).toEqual({ runtime: 'go', version: '1.22' });
    expect(versionFromImage('eclipse-temurin:17-jre')).toEqual({ runtime: 'java', version: '17' });
    expect(versionFromImage('maven:3.9-eclipse-temurin-21')).toEqual({
      runtime: 'java',
      version: '21',
    });
    expect(versionFromImage('node:lts')).toBeNull();
    expect(versionFromImage('alpine:3.20')).toBeNull();
  });

  it('checks versions against npm and Python ranges, and has no opinion on unknown syntax', () => {
    expect(satisfies('20', '>=18')).toBe(true);
    expect(satisfies('18', '>=20')).toBe(false);
    expect(satisfies('20.11.0', '^20.1')).toBe(true);
    expect(satisfies('21', '^20')).toBe(false);
    expect(satisfies('16', '14 || 16')).toBe(true);
    expect(satisfies('3.11', '>=3.9,<4')).toBe(true);
    expect(satisfies('3.9', '~=3.11')).toBe(false);
    expect(satisfies('3.11.4', '3.11')).toBe(true);
    expect(satisfies('3.12', '==3.11.*')).toBe(false);
    expect(satisfies('20', '20.x')).toBe(true);
    expect(satisfies('20', 'lts/*')).toBeNull();
  });
});
