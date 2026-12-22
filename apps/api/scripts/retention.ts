/**
 * Deletes finished analyses older than RETENTION_DAYS (or --days N), with their chunks,
 * vectors, conversations and retained files. The API also runs this automatically once a day.
 *
 * Usage (from the repo root):  pnpm retention             # use RETENTION_DAYS
 *                              pnpm retention --days 3    # override
 *                              pnpm retention --dry-run   # list what would be deleted
 */
import fs from 'node:fs';
import { ConfigError, loadConfig, loadDotEnvFile } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { DEMO_ANALYSIS_ID } from '@onboarder/shared';
import { runRetention } from '../src/maintenance/retention.js';

function parseArgs(argv: string[]): { days: number | null; dryRun: boolean } {
  let days: number | null = null;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--days') {
      const value = Number(argv[++i]);
      if (!Number.isInteger(value) || value < 0)
        throw new Error('--days needs a whole number of days (0 or more).');
      days = value;
    } else throw new Error(`Unknown argument "${arg}". Use --days N and/or --dry-run.`);
  }
  return { days, dryRun };
}

async function main(): Promise<number> {
  loadDotEnvFile();
  const config = loadConfig(process.env);
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(config.paths.databaseFile)) {
    console.log(`No database at ${config.paths.databaseFile}; nothing to clean.`);
    return 0;
  }
  const db = openDatabase(config.paths.databaseFile);
  const days = args.days ?? config.limits.retentionDays;
  const result = await runRetention({
    db,
    config,
    days,
    dryRun: args.dryRun,
    keep: [DEMO_ANALYSIS_ID],
  });
  db.close();
  console.log(
    `${args.dryRun ? 'Would delete' : 'Deleted'} ${result.deleted.length} analyses created before ${result.cutoff} (${days} days):`,
  );
  for (const a of result.deleted) console.log(`  ${a.createdAt}  ${a.repo}  ${a.id}`);
  if (!args.dryRun)
    console.log(
      `Pruned ${result.vectorsPruned} unused vectors and ${result.conversationsPurged} expired conversations.`,
    );
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof ConfigError || error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
