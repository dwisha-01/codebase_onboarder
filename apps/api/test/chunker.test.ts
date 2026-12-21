import { describe, expect, it } from 'vitest';
import { chunkFile, isChunkable, type ChunkInput } from '../src/indexing/chunker.js';

const input = (over: Partial<ChunkInput>): ChunkInput => ({
  path: 'src/a.ts',
  language: 'TypeScript',
  kind: 'source',
  text: '',
  symbols: [],
  ...over,
});

const lines = (n: number, make = (i: number) => `line ${i}`) =>
  Array.from({ length: n }, (_, i) => make(i + 1)).join('\n');

/** Every chunk's content must be exactly its line range of the file. */
function expectFaithful(text: string, chunks: ReturnType<typeof chunkFile>) {
  const all = text.replace(/\r\n?/g, '\n').split('\n');
  for (const chunk of chunks) {
    expect(chunk.startLine).toBeGreaterThanOrEqual(1);
    expect(chunk.endLine).toBeGreaterThanOrEqual(chunk.startLine);
    expect(chunk.content).toBe(all.slice(chunk.startLine - 1, chunk.endLine).join('\n'));
  }
}

describe('chunkFile: source code', () => {
  const text = [
    "import { db } from './db';", // 1
    "import type { User } from './types';", // 2
    '', // 3
    'export function getUser(id: string): User {', // 4
    '  return db.find(id);', // 5
    '}', // 6
    '', // 7
    'export async function saveUser(user: User) {', // 8
    '  await db.save(user);', // 9
    '}', // 10
    '', // 11
    'export default getUser;', // 12
  ].join('\n');
  const symbols = [
    { name: 'getUser', kind: 'function', startLine: 4, endLine: 6, parent: null },
    { name: 'saveUser', kind: 'function', startLine: 8, endLine: 10, parent: null },
  ];

  it('splits at symbol boundaries and keeps module code as its own chunk', () => {
    const chunks = chunkFile(input({ text, symbols }));
    // Two import lines are too small to stand alone, so they open the first symbol's chunk.
    expect(chunks.map((c) => [c.chunkType, c.symbol, c.startLine, c.endLine])).toEqual([
      ['symbol', 'getUser', 1, 6],
      ['symbol', 'saveUser', 8, 10],
      ['module', null, 11, 12],
    ]);
    expectFaithful(text, chunks);
    expect(chunks.every((c) => c.path === 'src/a.ts' && c.language === 'TypeScript')).toBe(true);
  });

  it('splits a class longer than the limit at its methods', () => {
    const body = [
      'class Service {', // 1
      '  private cache = new Map();', // 2
      ...Array.from({ length: 3 }, (_, m) => [
        `  method${m}() {`,
        ...Array.from({ length: 48 }, (_, i) => `    step(${m}, ${i});`),
        '  }',
      ]).flat(), // 3..152
      '}', // 153
    ];
    const text = body.join('\n');
    const symbols = [
      { name: 'Service', kind: 'class', startLine: 1, endLine: 153, parent: null },
      ...[0, 1, 2].map((m) => ({
        name: `method${m}`,
        kind: 'method',
        startLine: 3 + m * 50,
        endLine: 52 + m * 50,
        parent: 'Service',
      })),
    ];
    const chunks = chunkFile(input({ text, symbols }));
    expect(chunks.map((c) => [c.symbol, c.startLine, c.endLine])).toEqual([
      ['Service', 1, 2],
      ['Service.method0', 3, 52],
      ['Service.method1', 53, 102],
      ['Service.method2', 103, 152],
      ['Service', 153, 153],
    ]);
    expectFaithful(text, chunks);
  });

  it('windows a single huge function with no inner symbols, keeping its name', () => {
    const text = lines(300);
    const chunks = chunkFile(
      input({
        text,
        symbols: [{ name: 'huge', kind: 'function', startLine: 1, endLine: 300, parent: null }],
      }),
    );
    expect(chunks.every((c) => c.chunkType === 'symbol' && c.symbol === 'huge')).toBe(true);
    expect(chunks[0]).toMatchObject({ startLine: 1, endLine: 60 });
    expect(chunks[1]).toMatchObject({ startLine: 51, endLine: 110 });
    expect(chunks.at(-1)!.endLine).toBe(300);
    expectFaithful(text, chunks);
  });

  it('ignores symbol ranges outside the file and tolerates CRLF', () => {
    const text = 'def a():\r\n    return 1\r\n\r\ndef b():\r\n    return 2\r\n';
    const chunks = chunkFile(
      input({
        path: 'app/x.py',
        language: 'Python',
        text,
        symbols: [
          { name: 'a', kind: 'function', startLine: 1, endLine: 2, parent: null },
          { name: 'b', kind: 'function', startLine: 4, endLine: 5, parent: null },
          { name: 'ghost', kind: 'function', startLine: 40, endLine: 50, parent: null },
        ],
      }),
    );
    expect(chunks.map((c) => c.symbol)).toEqual(['a', 'b']);
    expect(chunks[0]!.content).toBe('def a():\n    return 1');
  });
});

describe('chunkFile: documentation and config', () => {
  it('splits markdown at headings, ignoring # inside code fences', () => {
    const text = [
      '# Title', // 1
      'Intro text that is long enough.', // 2
      ...Array.from({ length: 8 }, (_, i) => `More intro ${i}`), // 3..10
      '## Install', // 11
      '```sh', // 12
      '# not a heading', // 13
      'pnpm install', // 14
      '```', // 15
      ...Array.from({ length: 6 }, (_, i) => `Install note ${i}`), // 16..21
      '## Usage', // 22
      ...Array.from({ length: 9 }, (_, i) => `Usage ${i}`), // 23..31
    ].join('\n');
    const chunks = chunkFile(
      input({ path: 'README.md', kind: 'documentation', language: 'Markdown', text }),
    );
    expect(chunks.map((c) => [c.chunkType, c.symbol, c.startLine, c.endLine])).toEqual([
      ['doc_section', 'Title', 1, 10],
      ['doc_section', 'Install', 11, 21],
      ['doc_section', 'Usage', 22, 31],
    ]);
    expectFaithful(text, chunks);
  });

  it('splits YAML at top-level keys and merges tiny neighbours', () => {
    const text = [
      'name: CI', // 1
      'on: [push]', // 2
      'jobs:', // 3
      ...Array.from({ length: 12 }, (_, i) => `  step${i}: run ${i}`), // 4..15
    ].join('\n');
    const chunks = chunkFile(
      input({ path: '.github/workflows/ci.yml', kind: 'configuration', language: 'YAML', text }),
    );
    expect(chunks.map((c) => [c.chunkType, c.symbol, c.startLine, c.endLine])).toEqual([
      ['config_section', 'name, on, jobs', 1, 15],
    ]);
  });

  it('splits TOML and JSON at top-level sections', () => {
    const toml = [
      '[project]',
      ...lines(9).split('\n'),
      '[tool.ruff]',
      ...lines(9).split('\n'),
    ].join('\n');
    expect(
      chunkFile(
        input({ path: 'pyproject.toml', kind: 'manifest', language: 'TOML', text: toml }),
      ).map((c) => [c.symbol, c.startLine, c.endLine]),
    ).toEqual([
      ['project', 1, 10],
      ['tool.ruff', 11, 20],
    ]);
    const json = JSON.stringify(
      {
        name: 'x',
        scripts: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`s${i}`, `run ${i}`])),
        dependencies: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`d${i}`, '1.0.0'])),
      },
      null,
      2,
    );
    const jsonChunks = chunkFile(
      input({ path: 'package.json', kind: 'manifest', language: 'JSON', text: json }),
    );
    expect(jsonChunks.map((c) => c.symbol)).toEqual(['name, scripts', 'dependencies']);
    expectFaithful(json, jsonChunks);
  });

  it('falls back to overlapping line windows', () => {
    const text = lines(130);
    const chunks = chunkFile(input({ path: 'src/legacy.pl', language: 'Perl', text }));
    expect(chunks.map((c) => [c.chunkType, c.startLine, c.endLine])).toEqual([
      ['window', 1, 60],
      ['window', 51, 110],
      ['window', 101, 130],
    ]);
  });

  it('caps windows by characters for very long lines', () => {
    const text = lines(40, () => 'x'.repeat(1000));
    const chunks = chunkFile(input({ path: 'src/wide.c', language: 'C', text }));
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.content.length <= 6000 + 10)).toBe(true);
  });
});

describe('what is chunked', () => {
  it('skips lock files, other files and blank files', () => {
    expect(isChunkable('package-lock.json', 'manifest')).toBe(false);
    expect(isChunkable('web/pnpm-lock.yaml', 'configuration')).toBe(false);
    expect(isChunkable('go.sum', 'manifest')).toBe(false);
    expect(isChunkable('assets/data.bin', 'other')).toBe(false);
    expect(isChunkable('go.mod', 'manifest')).toBe(true);
    expect(chunkFile(input({ text: '\n  \n\n' }))).toEqual([]);
  });
});
