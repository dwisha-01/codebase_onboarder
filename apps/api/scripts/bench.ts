/**
 * Times the real pipeline on public GitHub repositories and prints time and peak memory per stage.
 *
 *   pnpm bench https://github.com/expressjs/express
 *   pnpm bench <small-url> <medium-url> <large-url> --out docs/bench/before.md
 *
 * Each repository runs in its own child process (so peak memory is per repository) against a
 * fresh temporary DATA_DIR; your normal database is never touched. Models come from your .env
 * (EMBEDDING_PROVIDER / GENERATION_PROVIDER), so run it where the models are downloaded to get
 * real embedding and Ask numbers. Clone time depends on your network; the other stages do not.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AnalysisStage } from '@onboarder/shared';
import { AnalysisService } from '../src/analyses/service.js';
import { AnalysisReadService } from '../src/analyses/read-service.js';
import { AnalysisStore } from '../src/analyses/store.js';
import { AskService } from '../src/ask/ask-service.js';
import { loadConfig, loadDotEnvFile } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { createLogger } from '../src/logger.js';
import { createGenerationProvider, currentModelStatus } from '../src/providers/index.js';
import { checkGit } from '../src/system/git.js';

const STAGES = ['cloning', 'scanning', 'analyzing', 'graphing', 'chunking', 'embedding'] as const;
type TimedStage = (typeof STAGES)[number] | 'ask' | 'repeat';
const LABELS: Record<TimedStage, string> = {
  cloning: 'clone',
  scanning: 'scan',
  analyzing: 'analyze',
  graphing: 'graph',
  chunking: 'chunk',
  embedding: 'embed',
  ask: 'first Ask answer',
  repeat: 'analyze the same commit again',
};
const ASK_QUESTION = 'Where does the code start, and what does the main entry point do?';

interface StageResult {
  ms: number;
  peakRssMb: number;
}
export interface BenchResult {
  url: string;
  commit: string | null;
  files: number;
  chunks: number;
  embedded: number;
  embeddingProvider: string;
  generationProvider: string;
  stages: Partial<Record<TimedStage, StageResult>>;
  totalMs: number;
  peakRssMb: number;
  repeatReused?: boolean;
  error?: string;
}

const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

/** Runs one repository in this process and returns its timings. */
async function benchOne(url: string): Promise<BenchResult> {
  loadDotEnvFile();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onboarder-bench-'));
  const config = loadConfig({
    LOG_LEVEL: 'warn',
    ...process.env,
    NODE_ENV: 'production',
    DATA_DIR: dataDir,
    MODEL_CACHE_DIR: process.env.MODEL_CACHE_DIR ?? loadConfig(process.env).paths.modelCacheDir,
  });
  const logger = createLogger(config);
  const git = await checkGit(config.gitBinary);
  if (!git.ok) throw new Error(git.error ?? 'git is not available');
  const db = openDatabase(config.paths.databaseFile);
  const store = new AnalysisStore(db);

  // Peak RSS is sampled every 20 ms and attributed to the stage running at the time.
  let current: TimedStage | null = null;
  let overallPeak = process.memoryUsage().rss;
  const peaks = new Map<TimedStage, number>();
  const starts = new Map<TimedStage, number>();
  const ends = new Map<TimedStage, number>();
  const sample = () => {
    const rss = process.memoryUsage().rss;
    overallPeak = Math.max(overallPeak, rss);
    if (current) peaks.set(current, Math.max(peaks.get(current) ?? 0, rss));
  };
  const sampler = setInterval(sample, 20);
  const enter = (stage: TimedStage | null) => {
    sample();
    const now = performance.now();
    if (current) ends.set(current, now);
    current = stage;
    if (stage) starts.set(stage, now);
  };

  let done!: (value: 'ready' | 'failed') => void;
  const finished = new Promise<'ready' | 'failed'>((resolve) => (done = resolve));
  const setStage = store.setStage.bind(store);
  store.setStage = (id: string, stage: AnalysisStage, progress: number) => {
    if ((STAGES as readonly string[]).includes(stage)) enter(stage as TimedStage);
    return setStage(id, stage, progress);
  };
  const markReady = store.markReady.bind(store);
  store.markReady = (id: string) => {
    enter(null);
    markReady(id);
    done('ready');
  };
  const markFailed = store.markFailed.bind(store);
  store.markFailed = (...args: Parameters<AnalysisStore['markFailed']>) => {
    enter(null);
    markFailed(...args);
    done('failed');
  };

  const analyses = new AnalysisService({ config, logger, store, gitAvailable: true });
  const started = performance.now();
  const id = analyses.submit({ url });
  const outcome = await finished;
  const job = store.get(id);
  const result: BenchResult = {
    url,
    commit:
      (
        db.prepare('SELECT commit_sha AS sha FROM analyses WHERE id = ?').get(id) as
          { sha: string | null } | undefined
      )?.sha ?? null,
    files: 0,
    chunks: 0,
    embedded: 0,
    embeddingProvider: config.models.embedding.provider,
    generationProvider: config.models.generation.provider,
    stages: {},
    totalMs: 0,
    peakRssMb: 0,
  };

  if (outcome === 'failed') {
    result.error = `${job?.error?.code}: ${job?.error?.message}`;
    result.totalMs = performance.now() - started;
  } else {
    const generation = createGenerationProvider(config);
    const ask = new AskService({
      db,
      config,
      logger,
      analyses,
      read: new AnalysisReadService(db, config),
      generation,
      generationStatus: () => currentModelStatus(config, 'generation'),
    });
    enter('ask');
    await ask.ask(id, { question: ASK_QUESTION });
    result.totalMs = performance.now() - started;
    enter(null);
    await generation.dispose?.();
    // The same URL again: with the commit cache this returns the existing analysis.
    enter('repeat');
    const again = await analyses.submitOrReuse({ url });
    if (!again.reused) await new Promise<unknown>((resolve) => (done = resolve));
    enter(null);
    result.repeatReused = again.reused;
  }

  const count = (sql: string) => (db.prepare(sql).get(id) as { n: number }).n;
  result.files = count('SELECT COUNT(*) AS n FROM files WHERE analysis_id = ?');
  result.chunks = count('SELECT COUNT(*) AS n FROM chunks WHERE analysis_id = ?');
  result.embedded = count(
    'SELECT COALESCE(MAX(embedded), 0) AS n FROM ask_index WHERE analysis_id = ?',
  );
  for (const stage of [...STAGES, 'ask', 'repeat'] as TimedStage[]) {
    const start = starts.get(stage);
    const end = ends.get(stage);
    if (start === undefined || end === undefined) continue;
    result.stages[stage] = { ms: end - start, peakRssMb: mb(peaks.get(stage) ?? 0) };
  }
  clearInterval(sampler);
  result.peakRssMb = mb(overallPeak);

  await analyses.shutdown();
  db.close();
  // BENCH_KEEP_DATA=1 leaves the temporary DATA_DIR for inspection.
  if (process.env.BENCH_KEEP_DATA === '1') console.error(`Data kept in ${dataDir}`);
  else fs.rmSync(dataDir, { recursive: true, force: true });
  return result;
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;

export function formatMarkdown(results: BenchResult[], meta: string): string {
  const lines = [meta, ''];
  for (const r of results) {
    lines.push(`### ${r.url.replace('https://github.com/', '')}`);
    lines.push('');
    if (r.error) {
      lines.push(`Failed: ${r.error}`, '');
      continue;
    }
    lines.push(
      `Commit \`${(r.commit ?? '').slice(0, 7)}\`, ${r.files} files, ${r.chunks} chunks ` +
        `(${r.embedded} embedded). Providers: embedding ${r.embeddingProvider}, generation ${r.generationProvider}.`,
      '',
      '| Stage | Time | Peak RSS |',
      '| --- | ---: | ---: |',
    );
    for (const stage of [...STAGES, 'ask'] as TimedStage[]) {
      const s = r.stages[stage];
      if (s) lines.push(`| ${LABELS[stage]} | ${seconds(s.ms)} | ${s.peakRssMb} MB |`);
    }
    lines.push(`| **total** | **${seconds(r.totalMs)}** | **${r.peakRssMb} MB** |`);
    const repeat = r.stages.repeat;
    if (repeat)
      lines.push(
        `| ${LABELS.repeat} | ${seconds(repeat.ms)} | ${repeat.peakRssMb} MB |`,
        '',
        r.repeatReused
          ? 'The repeat returned the cached analysis.'
          : 'The repeat ran the full pipeline.',
      );
    lines.push('');
  }
  return lines.join('\n');
}

function machineLine(): string {
  let gitSha = 'unknown';
  try {
    gitSha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    // Not a git checkout; the line just says unknown.
  }
  const cpu = os.cpus()[0]?.model ?? 'unknown CPU';
  return (
    `Run ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC on ${os.platform()} ` +
    `${os.arch()}, ${os.cpus().length}× ${cpu.trim()}, ${Math.round(os.totalmem() / 2 ** 30)} GB RAM, ` +
    `Node ${process.version}, onboarder ${gitSha}.`
  );
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2).filter((a) => a !== '--');
  if (argv[0] === '--single') {
    const result = await benchOne(argv[1]!);
    process.stdout.write(`\nBENCH_RESULT ${JSON.stringify(result)}\n`);
    return 0;
  }
  const outIndex = argv.indexOf('--out');
  const out = outIndex === -1 ? null : argv[outIndex + 1];
  const urls = argv.filter(
    (a, i) => !a.startsWith('--') && (outIndex === -1 || i !== outIndex + 1),
  );
  if (urls.length === 0) {
    console.error(
      'Usage: pnpm bench <https://github.com/owner/name> [...more urls] [--out file.md]',
    );
    return 2;
  }

  const script = fileURLToPath(import.meta.url);
  const results: BenchResult[] = [];
  for (const url of urls) {
    console.error(`Benchmarking ${url} ...`);
    const child = spawnSync(process.execPath, ['--import', 'tsx', script, '--single', url], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      maxBuffer: 64 * 1024 * 1024,
    });
    const line = child.stdout.split('\n').find((l) => l.startsWith('BENCH_RESULT '));
    if (!line) {
      results.push({
        url,
        commit: null,
        files: 0,
        chunks: 0,
        embedded: 0,
        embeddingProvider: '?',
        generationProvider: '?',
        stages: {},
        totalMs: 0,
        peakRssMb: 0,
        error: `benchmark process exited with code ${child.status}`,
      });
      continue;
    }
    results.push(JSON.parse(line.slice('BENCH_RESULT '.length)) as BenchResult);
  }

  const markdown = formatMarkdown(results, machineLine());
  console.log(`\n${markdown}`);
  if (out) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, `${markdown}\n`);
    console.error(`Saved to ${out}`);
  }
  return results.some((r) => r.error) ? 1 : 0;
}

process.exitCode = await main();
