/**
 * Downloads the configured embedding and generation models into MODEL_CACHE_DIR, with progress.
 * The API itself never downloads at runtime; this is the only place remote model access is allowed.
 *
 * Usage (from the repo root):  pnpm models:download            # both models
 *                              pnpm models:download embedding  # one role
 */
import { ConfigError, loadConfig, loadDotEnvFile, type ModelConfig } from '../src/config.js';
import { describeErrorChain, networkHint } from '../src/lib/error-chain.js';
import { modelStatus } from '../src/models/model-files.js';

type Role = 'embedding' | 'generation';
const TASK: Record<Role, 'feature-extraction' | 'text-generation'> = {
  embedding: 'feature-extraction',
  generation: 'text-generation',
};

async function download(role: Role, model: ModelConfig, cacheDir: string): Promise<void> {
  const { env, pipeline } = await import('@huggingface/transformers');
  env.cacheDir = cacheDir;
  env.localModelPath = cacheDir;
  env.allowLocalModels = true;
  env.allowRemoteModels = true;

  const lastPercent = new Map<string, number>();
  const loaded = await pipeline(TASK[role], model.modelId, {
    dtype: model.dtype as 'q8',
    device: 'cpu',
    progress_callback: ((event: { status: string; file?: string; progress?: number }) => {
      if (!event.file) return;
      if (event.status === 'progress' && typeof event.progress === 'number') {
        const step = Math.floor(event.progress / 10) * 10;
        if (step > (lastPercent.get(event.file) ?? -1)) {
          lastPercent.set(event.file, step);
          console.log(`  ${event.file}: ${step}%`);
        }
      } else if (event.status === 'done' && !lastPercent.has(`done:${event.file}`)) {
        lastPercent.set(`done:${event.file}`, 100);
        console.log(`  ${event.file}: done`);
      }
    }) as never,
  });
  await (loaded as unknown as { dispose?: () => Promise<void> }).dispose?.();
}

async function main(): Promise<number> {
  loadDotEnvFile();
  const config = loadConfig(process.env);
  const wanted = (process.argv[2] ?? 'all') as Role | 'all';
  if (!['all', 'embedding', 'generation'].includes(wanted)) {
    console.error('Usage: pnpm models:download [embedding|generation]');
    return 2;
  }
  const roles: Role[] = wanted === 'all' ? ['embedding', 'generation'] : [wanted];
  console.log(`Model cache: ${config.paths.modelCacheDir}`);

  let failed = false;
  for (const role of roles) {
    const model = config.models[role];
    if (model.provider !== 'transformers') {
      console.log(`\n${role}: provider "${model.provider}" needs no download.`);
      continue;
    }
    const before = modelStatus(role, model, config.paths.modelCacheDir, config.platform);
    console.log(
      `\n${role}: ${model.modelId} (${model.dtype})${before.present ? ' - already present, verifying' : ''}`,
    );
    try {
      await download(role, model, config.paths.modelCacheDir);
    } catch (error) {
      failed = true;
      const chain = describeErrorChain(error);
      console.error(`  FAILED to download the ${role} model:`);
      chain.forEach((line, i) => console.error(`    ${i ? 'caused by ' : ''}${line}`));
      const hint = networkHint(chain);
      console.error(
        hint
          ? `  ${hint}`
          : '  If you are offline, connect and rerun. Files already downloaded are kept.',
      );
      continue;
    }
    const after = modelStatus(role, model, config.paths.modelCacheDir, config.platform);
    if (after.present) console.log(`  OK: all required files are in the cache.`);
    else {
      failed = true;
      console.error(`  Still missing after download: ${after.missingFiles.join(', ')}`);
    }
  }
  console.log(
    failed ? '\nRESULT: FAIL' : '\nRESULT: PASS (restart the API so it picks the models up)',
  );
  return failed ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof ConfigError ? error.message : error);
    process.exit(1);
  },
);
