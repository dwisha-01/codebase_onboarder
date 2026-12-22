import { describe, expect, it } from 'vitest';
import { analyzeRepository, type AnalyzerFile } from '../src/analysis/analyzer.js';
import {
  ParserWorkerError,
  withInlineFallback,
  workerScriptParser,
  type ScriptParser,
} from '../src/analysis/parsers/script-pool.js';
import { tsxImportArgv } from '../src/lib/tsx-loader.js';

/** 450 files = 3 parser batches, with imports, exports, classes, routes and a syntax error. */
function syntheticRepo(): { files: AnalyzerFile[]; texts: Map<string, string> } {
  const texts = new Map<string, string>();
  for (let i = 0; i < 450; i++) {
    const prev = i === 0 ? null : `./mod${i - 1}`;
    texts.set(
      `src/mod${i}.ts`,
      [
        prev ? `import { fn${i - 1} } from '${prev}';` : `import express from 'express';`,
        `export class Service${i} { run() { return ${prev ? `fn${i - 1}()` : '0'} + ${i}; } }`,
        `export function fn${i}() { return new Service${i}().run(); }`,
        i === 0 ? `const app = express(); app.get('/health', () => {});` : '',
        i === 300 ? 'export const broken = (;' : '',
      ].join('\n'),
    );
  }
  const files = [...texts.keys()].map((path) => ({
    path,
    language: 'TypeScript',
    kind: 'source' as const,
    textRetained: true,
  }));
  return { files, texts };
}

describe('parallel TypeScript parsing', () => {
  it('gives exactly the same analysis as parsing inline', async () => {
    const { files, texts } = syntheticRepo();
    const fallbacks: string[] = [];
    const run = (parseWorkers: number) =>
      analyzeRepository({
        files,
        omittedPaths: [],
        readText: async (path) => texts.get(path)!,
        manifests: [],
        parseWorkers,
        onWorkerFallback: (error) => fallbacks.push(error.message),
      });
    const inline = await run(1);
    const pooled = await run(3);
    // The workers must really run (a fallback would hide a broken worker on this platform).
    expect(fallbacks, `worker errors: ${fallbacks.join(' | ')}`).toEqual([]);
    expect(pooled).toEqual(inline);
    expect(inline.fileStatus.filter((f) => f.status === 'partial').map((f) => f.path)).toEqual([
      'src/mod300.ts',
    ]);
    expect(inline.symbolReferences.length).toBeGreaterThan(400);
  }, 60_000);

  it('still fails the analysis when a file cannot be read', async () => {
    const { files, texts } = syntheticRepo();
    await expect(
      analyzeRepository({
        files,
        omittedPaths: [],
        readText: async (path) => {
          if (path === 'src/mod250.ts') throw new Error('disk error');
          return texts.get(path)!;
        },
        manifests: [],
        parseWorkers: 2,
      }),
    ).rejects.toThrow('disk error');
  }, 60_000);

  it('rejects work after the pool is closed', async () => {
    const pool = workerScriptParser(2);
    await pool.close();
    await expect(pool.parse([{ path: 'a.ts', text: 'export const a = 1;' }])).rejects.toThrow(
      'closed',
    );
  });
});

describe('worker loader and fallback', () => {
  it('always passes tsx to --import as a file URL (Windows paths would read as a URL scheme)', () => {
    expect(tsxImportArgv('C:\\Users\\DWISHA GADA\\x\\tsx\\dist\\loader.mjs')).toEqual([
      '--import',
      'file:///C:/Users/DWISHA%20GADA/x/tsx/dist/loader.mjs',
    ]);
    expect(tsxImportArgv('file:///C:/a/loader.mjs')).toEqual([
      '--import',
      'file:///C:/a/loader.mjs',
    ]);
    expect(tsxImportArgv()[1]).toMatch(/^file:\/\//);
  });

  it('parses inline when a worker fails, but passes real parse errors on', async () => {
    const crashed: ScriptParser = {
      parse: async () => {
        throw new ParserWorkerError('Parser worker failed: exited with code 1');
      },
      close: async () => {},
    };
    const fallbacks: string[] = [];
    const parser = withInlineFallback(crashed, (e) => fallbacks.push(e.message));
    const result = await parser.parse([{ path: 'a.ts', text: 'export function a() {}' }]);
    expect(result.get('a.ts')?.symbols.map((s) => s.name)).toEqual(['a']);
    expect(fallbacks).toEqual(['Parser worker failed: exited with code 1']);

    const broken = withInlineFallback({
      parse: async () => {
        throw new Error('bad input');
      },
      close: async () => {},
    });
    await expect(broken.parse([])).rejects.toThrow('bad input');
  });
});
