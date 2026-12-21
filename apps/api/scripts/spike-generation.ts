/**
 * Phase 8 spike: does the configured generation model load from the local cache in the worker
 * thread, count tokens, and answer a small evidence-bound question in time, with citations?
 *
 * Usage (from the repo root, after `pnpm models:download`):  pnpm spike:generation
 */
import os from 'node:os';
import { buildMessages, packEvidence, type EvidenceItem } from '../src/ask/prompt.js';
import { validateAnswer } from '../src/ask/validate.js';
import { ConfigError, loadConfig, loadDotEnvFile } from '../src/config.js';
import { describeErrorChain } from '../src/lib/error-chain.js';
import { createGenerationProvider, currentModelStatus } from '../src/providers/index.js';

const evidence: EvidenceItem[] = [
  {
    kind: 'code',
    label: 'src/users.ts:7-12',
    path: 'src/users.ts',
    startLine: 7,
    endLine: 12,
    symbol: 'saveUser',
    chunkType: 'symbol',
    language: 'TypeScript',
    score: null,
    relatedPaths: [],
    text: [
      'export async function saveUser(user: User): Promise<void> {',
      '  if (!user.email.includes("@")) throw new ValidationError("invalid email");',
      '  await db.insert("users", user);',
      '  await audit.log("user_saved", user.id);',
      '}',
      '',
    ].join('\n'),
  },
  {
    kind: 'code',
    label: 'src/db.ts:1-5',
    path: 'src/db.ts',
    startLine: 1,
    endLine: 5,
    symbol: 'insert',
    chunkType: 'symbol',
    language: 'TypeScript',
    score: null,
    relatedPaths: [],
    text: 'export async function insert(table: string, row: object) {\n  return pool.query(`INSERT INTO ${table} ...`, row);\n}',
  },
];

async function main(): Promise<number> {
  loadDotEnvFile();
  const config = loadConfig(process.env);
  const model = config.models.generation;
  console.log('Generation spike');
  console.log(`  model:     ${model.modelId} (${model.dtype}), provider ${model.provider}`);
  console.log(`  cache dir: ${config.paths.modelCacheDir}`);
  console.log(
    `  platform:  ${process.platform} ${process.arch}, Node ${process.version}, ${os.cpus().length} CPUs`,
  );
  const status = currentModelStatus(config, 'generation');
  if (!status.present) {
    console.log(`\n  Missing files: ${status.missingFiles.join(', ')}`);
    console.log(`  Fix: ${status.fixCommand}`);
    console.log('RESULT: FAIL (model not downloaded)');
    return 1;
  }

  const provider = createGenerationProvider(config);
  try {
    const loadStart = performance.now();
    const packed = await packEvidence(
      evidence,
      (t) => provider.countTokens(t),
      config.limits.askContextTokens,
    );
    console.log(
      `\n  load + tokenize:  ${((performance.now() - loadStart) / 1000).toFixed(1)} s (${packed.tokens} evidence tokens)`,
    );

    const question = 'What does saveUser do before inserting the user?';
    let firstToken = 0;
    let tokens = 0;
    const genStart = performance.now();
    process.stdout.write('\n  answer: ');
    const result = await provider.generate(buildMessages(question, packed.selected, []), {
      maxNewTokens: config.limits.askMaxNewTokens,
      timeoutMs: config.limits.generationTimeoutMs,
      onToken: (text) => {
        if (tokens++ === 0) firstToken = performance.now() - genStart;
        process.stdout.write(text);
      },
    });
    const genMs = performance.now() - genStart;
    const validation = validateAnswer(
      result.text,
      packed.selected.map((s) => ({
        n: s.n,
        path: s.path,
        symbol: s.symbol,
        text: s.block,
        relatedPaths: [],
      })),
    );
    console.log('\n');
    console.log(`  first token:      ${(firstToken / 1000).toFixed(1)} s`);
    console.log(
      `  generation:       ${(genMs / 1000).toFixed(1)} s, ${tokens} chunks, finish: ${result.finishReason}`,
    );
    console.log(
      `  validation:       ${validation.status}${validation.issues.length ? ` (${validation.issues.map((i) => i.detail).join(' ')})` : ''}`,
    );
    console.log(
      `  time limit:       ${(config.limits.generationTimeoutMs / 1000).toFixed(0)} s (GENERATION_TIMEOUT_MS)`,
    );
    console.log('');
    if (result.text.trim() === '') {
      console.log('RESULT: FAIL (empty answer)');
      return 1;
    }
    console.log(
      validation.status === 'rejected'
        ? 'RESULT: PASS (model runs; this answer would be replaced by excerpts, which the 0.5B model sometimes needs)'
        : 'RESULT: PASS',
    );
    return 0;
  } finally {
    await provider.dispose?.();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    if (error instanceof ConfigError) console.error(error.message);
    else {
      console.error('\nRESULT: FAIL');
      describeErrorChain(error).forEach((line, i) =>
        console.error(`  ${i ? 'caused by ' : ''}${line}`),
      );
    }
    process.exit(1);
  },
);
