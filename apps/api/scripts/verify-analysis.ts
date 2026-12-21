/**
 * Runs the real analysis pipeline on one public GitHub repository and prints what was stored.
 *
 *   pnpm verify:analysis https://github.com/pallets/flask
 *   pnpm verify:analysis https://github.com/expressjs/express --ref 5.x
 *
 * Uses the same DATA_DIR, database and limits as the server (from .env). Safe to run while the
 * server is up: it adds a new analysis and does not touch other jobs.
 */
import { AnalysisService } from '../src/analyses/service.js';
import { AnalysisStore } from '../src/analyses/store.js';
import { ConfigError, loadConfig, loadDotEnvFile } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { createLogger } from '../src/logger.js';
import { checkGit } from '../src/system/git.js';
import { collectVerificationSummary, formatVerificationSummary } from '../src/verify/summary.js';

function parseArgs(argv: string[]): { url: string; ref?: string } | null {
  const args = argv.filter((a) => a !== '--');
  const url = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--ref');
  const refIndex = args.indexOf('--ref');
  const ref = refIndex !== -1 ? args[refIndex + 1] : undefined;
  return url ? { url, ref } : null;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    console.error(
      'Usage: pnpm verify:analysis <https://github.com/owner/name> [--ref <branch-or-tag>]',
    );
    return 2;
  }

  loadDotEnvFile();
  // Keep the console readable: only warnings and errors from the pipeline's logger.
  const config = loadConfig({ LOG_LEVEL: 'warn', ...process.env, NODE_ENV: 'production' });
  const git = await checkGit(config.gitBinary);
  if (!git.ok) {
    console.error(git.error);
    return 1;
  }

  const db = openDatabase(config.paths.databaseFile);
  try {
    const service = new AnalysisService({
      config,
      logger: createLogger(config),
      store: new AnalysisStore(db),
      gitAvailable: true,
    });
    let id: string;
    try {
      id = service.submit({ url: args.url, ref: args.ref });
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      return 2;
    }
    console.log(`Analyzing ${args.url}${args.ref ? ` @ ${args.ref}` : ''}`);
    console.log(`  analysis id: ${id}`);
    console.log(`  data folder: ${config.paths.dataDir}`);

    const started = Date.now();
    let lastStage = '';
    const timer = setInterval(() => {
      const status = service.status(id);
      if (status && status.stage !== lastStage) {
        lastStage = status.stage;
        console.log(`  [${((Date.now() - started) / 1000).toFixed(1)}s] ${status.stage}`);
      }
    }, 200);
    await service.queue.onIdle();
    clearInterval(timer);

    const status = service.status(id)!;
    console.log(`  [${((Date.now() - started) / 1000).toFixed(1)}s] ${status.stage}`);
    if (status.stage !== 'ready') {
      console.error(`\nAnalysis failed: ${status.error?.code}: ${status.error?.message}`);
      return 1;
    }
    process.stdout.write(formatVerificationSummary(collectVerificationSummary(db, id)));
    return 0;
  } finally {
    db.close();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof ConfigError ? error.message : error);
    process.exit(1);
  },
);
