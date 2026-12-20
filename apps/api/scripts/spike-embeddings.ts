/**
 * Phase 1 spike: can @huggingface/transformers load the configured embedding model on CPU,
 * and does it produce vectors of the configured size that rank related code higher?
 *
 * Usage (from the repo root):  pnpm spike:embeddings
 * Downloads the model into MODEL_CACHE_DIR on first run.
 */
import os from 'node:os';
import { ConfigError, loadConfig, loadDotEnvFile } from '../src/config.js';
import { describeErrorChain, networkHint } from '../src/lib/error-chain.js';
import { cosineSimilarity } from '../src/providers/embedding.js';
import { TransformersEmbeddingProvider } from '../src/providers/transformers-embedding.js';

const samples = {
  queryFetch: 'function that downloads JSON from a URL with fetch and returns the parsed body',
  codeFetch: `export async function getJson(url: string) {\n  const response = await fetch(url);\n  if (!response.ok) throw new Error(\`HTTP \${response.status}\`);\n  return response.json();\n}`,
  codeUnrelated: `def area_of_circle(radius):\n    import math\n    return math.pi * radius ** 2`,
};

async function main(): Promise<number> {
  loadDotEnvFile();
  const config = loadConfig(process.env);
  const { modelId, dtype, dimensions } = config.models.embedding;

  console.log(`Embedding spike`);
  console.log(`  model:      ${modelId} (${dtype})`);
  console.log(`  dimensions: ${dimensions} (expected)`);
  console.log(`  cache dir:  ${config.paths.modelCacheDir}`);
  console.log(
    `  platform:   ${process.platform} ${process.arch}, Node ${process.version}, ${os.cpus().length} CPUs`,
  );

  const seen = new Set<string>();
  const provider = new TransformersEmbeddingProvider({
    modelId,
    dtype,
    dimensions,
    cacheDir: config.paths.modelCacheDir,
    allowRemote: true,
    onProgress: (event) => {
      if (event.status === 'done' && event.file && !seen.has(event.file)) {
        seen.add(event.file);
        console.log(`  downloaded/loaded ${event.file}`);
      }
    },
  });

  const loadStart = performance.now();
  await provider.load();
  const loadMs = performance.now() - loadStart;

  const embedStart = performance.now();
  const [query, related, unrelated] = await provider.embed([
    samples.queryFetch,
    samples.codeFetch,
    samples.codeUnrelated,
  ]);
  const embedMs = performance.now() - embedStart;

  const simRelated = cosineSimilarity(query!, related!);
  const simUnrelated = cosineSimilarity(query!, unrelated!);
  const norm = Math.sqrt(query!.reduce((sum, v) => sum + v * v, 0));
  const ranksCorrectly = simRelated > simUnrelated;

  console.log('');
  console.log(`  load time:            ${(loadMs / 1000).toFixed(1)} s`);
  console.log(`  embed 3 texts:        ${embedMs.toFixed(0)} ms`);
  console.log(`  vector length:        ${query!.length}`);
  console.log(`  L2 norm:              ${norm.toFixed(4)}`);
  console.log(`  sim(query, related):  ${simRelated.toFixed(4)}`);
  console.log(`  sim(query, unrelated):${simUnrelated.toFixed(4)}`);
  console.log(`  related ranks higher: ${ranksCorrectly ? 'yes' : 'NO'}`);
  console.log('');

  if (query!.length !== dimensions || !ranksCorrectly) {
    console.log('RESULT: FAIL');
    return 1;
  }
  console.log('RESULT: PASS');
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    if (error instanceof ConfigError) {
      console.error(error.message);
    } else {
      const chain = describeErrorChain(error);
      console.error('RESULT: FAIL');
      console.error('Error (with causes):');
      chain.forEach((line, i) =>
        console.error(`  ${'  '.repeat(i)}${i ? 'caused by ' : ''}${line}`),
      );
      const hint = networkHint(chain);
      if (hint) console.error(`\nNetwork problem while downloading from huggingface.co: ${hint}`);
      if (process.env.DEBUG_SPIKE) console.error(error instanceof Error ? error.stack : error);
    }
    process.exit(1);
  },
);
