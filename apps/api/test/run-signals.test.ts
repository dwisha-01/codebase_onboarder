import { describe, expect, it } from 'vitest';
import { analyzeFixture } from './helpers/analyze-fixture.js';

const rows = (
  signals: {
    kind: string;
    name: string | null;
    value: string | null;
    path: string;
    line: number | null;
  }[],
  kind: string,
) => signals.filter((s) => s.kind === kind).map((s) => [s.name, s.value, s.path, s.line]);

describe('run signals', () => {
  it('collects scripts, runtime versions, Docker/compose commands, env keys, README commands and ports', async () => {
    const { runSignals } = await analyzeFixture({
      'package.json':
        '{\n  "name": "shop",\n  "engines": { "node": ">=22" },\n  "scripts": {\n    "dev": "vite",\n    "start": "node server.js"\n  }\n}\n',
      '.nvmrc': 'v22.12.0\n',
      Dockerfile: [
        'FROM node:22-alpine AS build',
        'WORKDIR /app',
        'EXPOSE 3000 9229/tcp',
        'CMD ["node", \\',
        '     "server.js"]',
      ].join('\n'),
      'docker-compose.yml': [
        'services:',
        '  web:',
        '    build: .',
        '    command: npm run start',
        '    ports:',
        '      - "8080:3000"',
        '  db:',
        '    image: postgres:16',
        '    ports: ["127.0.0.1:5433:5432"]',
        'volumes:',
        '  data:',
      ].join('\n'),
      '.env.example':
        '# config\nDATABASE_URL=postgres://user:secret@localhost/db\nPORT=3000\nexport API_KEY=\n',
      'README.md': [
        '# Shop',
        '```bash',
        '# install',
        'pnpm install',
        'pnpm dev',
        '```',
        '```',
        '$ docker compose up',
        'not a command',
        '```',
        '```js',
        "console.log('not shell');",
        '```',
      ].join('\n'),
      'pyproject.toml': '[project]\nname = "x"\nrequires-python = ">=3.11"\n',
      'pom.xml':
        '<project>\n  <properties>\n    <java.version>21</java.version>\n  </properties>\n</project>\n',
      'go.mod': 'module example.com/x\n\ngo 1.22.1\n',
      'src/main/resources/application.properties': 'spring.app.name=x\nserver.port=8081\n',
      'vite.config.ts': 'export default { server: { port: 5173 } };\n',
    });

    expect(rows(runSignals, 'script')).toEqual([
      ['dev', 'vite', 'package.json', 5],
      ['start', 'node server.js', 'package.json', 6],
    ]);
    expect(rows(runSignals, 'runtime_version')).toEqual(
      expect.arrayContaining([
        ['node', '>=22', 'package.json', 3],
        ['node', 'v22.12.0', '.nvmrc', 1],
        ['python', '>=3.11', 'pyproject.toml', 3],
        ['java', '21', 'pom.xml', 3],
        ['go', '1.22.1', 'go.mod', 3],
      ]),
    );
    expect(rows(runSignals, 'docker_command')).toEqual([
      ['CMD', 'node server.js', 'Dockerfile', 4],
    ]);
    expect(rows(runSignals, 'docker_base_image')).toEqual([
      [null, 'node:22-alpine', 'Dockerfile', 1],
    ]);
    expect(rows(runSignals, 'compose_command')).toEqual([
      ['web', 'command: npm run start', 'docker-compose.yml', 4],
    ]);
    expect(rows(runSignals, 'env_key')).toEqual([
      ['DATABASE_URL', null, '.env.example', 2],
      ['PORT', null, '.env.example', 3],
      ['API_KEY', null, '.env.example', 4],
    ]);
    expect(rows(runSignals, 'readme_command')).toEqual([
      [null, 'pnpm install', 'README.md', 4],
      [null, 'pnpm dev', 'README.md', 5],
      [null, 'docker compose up', 'README.md', 8],
    ]);
    expect(rows(runSignals, 'port')).toEqual(
      expect.arrayContaining([
        ['EXPOSE', '3000', 'Dockerfile', 3],
        ['EXPOSE', '9229', 'Dockerfile', 3],
        ['web', '8080', 'docker-compose.yml', 6],
        ['db', '5433', 'docker-compose.yml', 9],
        ['PORT', '3000', '.env.example', 3],
        ['server.port', '8081', 'src/main/resources/application.properties', 2],
        ['dev server', '5173', 'vite.config.ts', 1],
      ]),
    );
  });

  it('reads compose long-syntax ports (published host port)', async () => {
    const { runSignals } = await analyzeFixture({
      'compose.yaml': [
        'services:',
        '  api:',
        '    ports:',
        '      - target: 3000',
        '        published: "8080"',
        '        protocol: tcp',
        '      - "9229"',
      ].join('\n'),
    });
    expect(rows(runSignals, 'port')).toEqual([
      ['api', '8080', 'compose.yaml', 5],
      ['api', '9229', 'compose.yaml', 7],
    ]);
  });

  it('never stores values from env example files (they may hold real secrets)', async () => {
    const { runSignals } = await analyzeFixture({ '.env.sample': 'SECRET_TOKEN=abc123\n' });
    expect(runSignals).toEqual([
      { kind: 'env_key', name: 'SECRET_TOKEN', value: null, path: '.env.sample', line: 1 },
    ]);
    expect(JSON.stringify(runSignals)).not.toContain('abc123');
  });

  it('reads Gradle toolchains and Python version files', async () => {
    const { runSignals } = await analyzeFixture({
      'build.gradle.kts':
        'java {\n  toolchain {\n    languageVersion.set(JavaLanguageVersion.of(17))\n  }\n}\n',
      '.python-version': '3.12.4\n',
    });
    expect(rows(runSignals, 'runtime_version')).toEqual([
      ['java', '17', 'build.gradle.kts', 3],
      ['python', '3.12.4', '.python-version', 1],
    ]);
  });
});
