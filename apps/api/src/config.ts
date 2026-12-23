import { z } from 'zod';
import {
  isFullyQualified,
  pathFor,
  platformOf,
  repoRootFromModule,
  type PathPlatform,
} from './lib/paths.js';

const MB = 1024 * 1024;

const booleanString = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((value) => value === 'true' || value === '1' || value === 'yes');

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);

/** Answer models behind ASK_MODEL (both q4 ONNX, single file: about 0.5 GB and 1.9 GB). */
export const ASK_MODELS = {
  small: 'onnx-community/Qwen2.5-Coder-0.5B-Instruct',
  large: 'onnx-community/Qwen2.5-Coder-1.5B-Instruct',
} as const;

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DATA_DIR: z.string().optional(),
  MODEL_CACHE_DIR: z.string().optional(),

  DEMO_MODE: booleanString.default(false),
  DEMO_REPO_DIR: z.string().optional(),
  GIT_BINARY: z.string().min(1).default('git'),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  API_KEY: z
    .string()
    .min(16, 'API_KEY must be at least 16 characters (use a long random value).')
    .optional(),

  /** Accounts and login. Set to false for a personal, single-user setup without login. */
  AUTH_REQUIRED: booleanString.default(true),
  SESSION_TTL_DAYS: positiveInt(30),
  /** "Sign in with GitHub" is offered only when both are set (a GitHub OAuth app). */
  GITHUB_CLIENT_ID: z.string().min(1).optional(),
  GITHUB_CLIENT_SECRET: z.string().min(1).optional(),
  /** Where the web app is opened; GitHub sends people back to <this>/api/auth/github/callback. */
  PUBLIC_WEB_URL: z.url().default('http://localhost:5173'),
  /** 32 random bytes, base64. Without it a key is generated once into DATA_DIR/secret.key. */
  TOKEN_ENCRYPTION_KEY: z.string().min(1).optional(),

  /** Email for password reset links. Without SMTP_HOST the links are printed in the server log. */
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: positiveInt(587),
  /** true for port 465 (TLS from the start); 587 upgrades with STARTTLS. */
  SMTP_SECURE: booleanString.optional(),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASS: z.string().min(1).optional(),
  MAIL_FROM: z.string().min(3).default('Codebase Onboarder <no-reply@localhost>'),

  /** Ask's answer model: small (0.5B, fast) or large (1.5B, better, slower). */
  ASK_MODEL: z.enum(['small', 'large']).default('small'),

  EMBEDDING_PROVIDER: z.enum(['transformers', 'fake']).default('transformers'),
  EMBEDDING_MODEL_ID: z.string().min(1).default('jinaai/jina-embeddings-v2-base-code'),
  EMBEDDING_DTYPE: z.string().min(1).default('q8'),
  EMBEDDING_DIMENSIONS: positiveInt(768),

  GENERATION_PROVIDER: z.enum(['transformers', 'fake']).default('transformers'),
  /** Overrides ASK_MODEL with any ONNX text-generation model id. */
  GENERATION_MODEL_ID: z.string().min(1).optional(),
  GENERATION_DTYPE: z.string().min(1).default('q4'),

  MAX_CONCURRENT_JOBS: positiveInt(2),
  /**
   * Worker threads per analysis for TS/JS parsing. Default 1 (inline): on a 2-core machine workers
   * measured slower (docs/performance.md). Try 4 on a machine with more cores and run pnpm bench.
   */
  ANALYZE_WORKERS: z.coerce.number().int().min(1).max(16).default(1),
  CLONE_TIMEOUT_MS: positiveInt(180_000),
  MAX_CLONE_BYTES: positiveInt(500 * MB),
  MAX_FILES: positiveInt(20_000),
  MAX_FILE_BYTES: positiveInt(2 * MB),
  MAX_TOTAL_SCAN_BYTES: positiveInt(300 * MB),
  MAX_RETAINED_TEXT_BYTES: positiveInt(100 * MB),
  PREVIEW_BYTES: positiveInt(16 * 1024),
  RETENTION_DAYS: positiveInt(14),
  CONVERSATION_TTL_HOURS: positiveInt(72),
  /** Default 60 s for the small model, 150 s for the large one. */
  GENERATION_TIMEOUT_MS: z.coerce.number().int().positive().optional(),
  BODY_LIMIT_BYTES: positiveInt(64 * 1024),
  /** Which proxies to trust for client IPs (Express "trust proxy"): loopback, uniquelocal, a number of hops... */
  TRUST_PROXY: z.string().min(1).default('loopback'),
  RATE_LIMIT_ANALYZE_PER_HOUR: positiveInt(20),
  RATE_LIMIT_ASK_PER_MINUTE: positiveInt(20),
  FILE_VIEW_MAX_BYTES: positiveInt(1 * MB),
  GRAPH_MAX_NODES: positiveInt(1500),
  GRAPH_MAX_EDGES: positiveInt(5000),
  MAX_CHUNKS: positiveInt(20_000),
  EMBEDDING_BATCH_SIZE: positiveInt(16),
  ASK_TOP_K: positiveInt(8),
  ASK_CONTEXT_TOKENS: positiveInt(2400),
  ASK_MAX_NEW_TOKENS: positiveInt(384),
  ASK_MIN_SIMILARITY: z.coerce.number().min(-1).max(1).default(0.3),
});

export type ModelProviderName = 'transformers' | 'fake';

export interface ModelConfig {
  provider: ModelProviderName;
  modelId: string;
  dtype: string;
}

export interface Config {
  env: 'development' | 'test' | 'production';
  platform: PathPlatform;
  server: {
    host: string;
    port: number;
    corsOrigins: string[];
    bodyLimitBytes: number;
    /** When set, /api requests must send it in the x-api-key header. */
    apiKey: string | null;
    /** Express "trust proxy" setting, so rate limits see real client IPs behind a proxy. */
    trustProxy: string | number | boolean;
  };
  auth: {
    required: boolean;
    sessionTtlDays: number;
    /** Null when GitHub sign-in is not configured. */
    github: { clientId: string; clientSecret: string } | null;
    publicWebUrl: string;
    tokenEncryptionKey: string | null;
  };
  mail: {
    smtp: { host: string; port: number; secure: boolean; user?: string; pass?: string } | null;
    from: string;
  };
  askModel: 'small' | 'large';
  logLevel: z.infer<typeof EnvSchema>['LOG_LEVEL'];
  demoMode: boolean;
  gitBinary: string;
  paths: {
    dataDir: string;
    databaseFile: string;
    reposDir: string;
    /** Short-lived clones; swept on startup. */
    tempDir: string;
    modelCacheDir: string;
    /** Bundled sample repository analyzed in DEMO_MODE (no network or git needed). */
    demoRepoDir: string;
  };
  models: {
    embedding: ModelConfig & { dimensions: number };
    generation: ModelConfig;
  };
  limits: {
    maxConcurrentJobs: number;
    cloneTimeoutMs: number;
    maxCloneBytes: number;
    maxFiles: number;
    maxFileBytes: number;
    maxTotalScanBytes: number;
    maxRetainedTextBytes: number;
    previewBytes: number;
    retentionDays: number;
    conversationTtlHours: number;
    generationTimeoutMs: number;
    rateLimitAnalyzePerHour: number;
    rateLimitAskPerMinute: number;
    fileViewMaxBytes: number;
    graphMaxNodes: number;
    graphMaxEdges: number;
    /** Chunks kept per analysis for Ask (application code first). */
    maxChunks: number;
    embeddingBatchSize: number;
    /** Worker threads per analysis for TypeScript/JavaScript parsing (1 = parse inline). */
    analyzeWorkers: number;
    /** Chunks retrieved per question. */
    askTopK: number;
    /** Evidence budget in generation-model tokens. */
    askContextTokens: number;
    askMaxNewTokens: number;
    /** Cosine similarity below which a chunk without keyword matches counts as unrelated. */
    askMinSimilarity: number;
  };
}

export class ConfigError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

export interface LoadConfigOptions {
  platform?: PathPlatform;
  /** Absolute repository root used for the default DATA_DIR. */
  repoRoot?: string;
}

/**
 * Parses and validates the environment. Pure: takes the env object explicitly so it can be tested.
 * Empty strings are treated as "not set" so `.env` files can leave values blank.
 */
export function loadConfig(
  rawEnv: Record<string, string | undefined>,
  options: LoadConfigOptions = {},
): Config {
  const platform = options.platform ?? platformOf();
  const p = pathFor(platform);
  const env = Object.fromEntries(
    Object.entries(rawEnv).filter(([, value]) => value !== undefined && value.trim() !== ''),
  );

  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
    );
  }
  const e = parsed.data;
  const issues: string[] = [];

  const absolute = (name: string, value: string): string => {
    if (!isFullyQualified(value, platform)) {
      issues.push(
        `${name}: must be an absolute path (got "${value}"). Relative paths are rejected so data never depends on the current folder.`,
      );
      return value;
    }
    return p.normalize(value);
  };

  const repoRoot = options.repoRoot ?? repoRootFromModule();
  const dataDir = absolute('DATA_DIR', e.DATA_DIR ?? p.join(repoRoot, 'data'));
  // A default derived from an invalid DATA_DIR would only repeat the DATA_DIR error.
  const modelCacheDir =
    e.MODEL_CACHE_DIR !== undefined
      ? absolute('MODEL_CACHE_DIR', e.MODEL_CACHE_DIR)
      : p.join(dataDir, 'models');

  const demoRepoDir =
    e.DEMO_REPO_DIR !== undefined
      ? absolute('DEMO_REPO_DIR', e.DEMO_REPO_DIR)
      : p.join(repoRoot, 'demo', 'sample-repo');

  if (!!e.GITHUB_CLIENT_ID !== !!e.GITHUB_CLIENT_SECRET)
    issues.push(
      'Set both GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET for GitHub sign-in, or neither.',
    );

  if (issues.length > 0) throw new ConfigError(issues);

  return {
    env: e.NODE_ENV,
    platform,
    server: {
      host: e.HOST,
      port: e.PORT,
      corsOrigins: e.CORS_ORIGINS.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
      bodyLimitBytes: e.BODY_LIMIT_BYTES,
      apiKey: e.API_KEY ?? null,
      trustProxy:
        e.TRUST_PROXY === 'false'
          ? false
          : e.TRUST_PROXY === 'true'
            ? true
            : /^\d+$/.test(e.TRUST_PROXY)
              ? Number(e.TRUST_PROXY)
              : e.TRUST_PROXY,
    },
    auth: {
      required: e.AUTH_REQUIRED,
      sessionTtlDays: e.SESSION_TTL_DAYS,
      github:
        e.GITHUB_CLIENT_ID && e.GITHUB_CLIENT_SECRET
          ? { clientId: e.GITHUB_CLIENT_ID, clientSecret: e.GITHUB_CLIENT_SECRET }
          : null,
      publicWebUrl: e.PUBLIC_WEB_URL.replace(/\/+$/, ''),
      tokenEncryptionKey: e.TOKEN_ENCRYPTION_KEY ?? null,
    },
    mail: {
      smtp: e.SMTP_HOST
        ? {
            host: e.SMTP_HOST,
            port: e.SMTP_PORT,
            secure: e.SMTP_SECURE ?? e.SMTP_PORT === 465,
            user: e.SMTP_USER,
            pass: e.SMTP_PASS,
          }
        : null,
      from: e.MAIL_FROM,
    },
    askModel: e.ASK_MODEL,
    logLevel: e.LOG_LEVEL,
    demoMode: e.DEMO_MODE,
    gitBinary: e.GIT_BINARY,
    paths: {
      dataDir,
      databaseFile: p.join(dataDir, 'onboarder.sqlite'),
      reposDir: p.join(dataDir, 'repos'),
      tempDir: p.join(dataDir, 'tmp'),
      modelCacheDir,
      demoRepoDir,
    },
    models: {
      embedding: {
        provider: e.EMBEDDING_PROVIDER,
        modelId: e.EMBEDDING_MODEL_ID,
        dtype: e.EMBEDDING_DTYPE,
        dimensions: e.EMBEDDING_DIMENSIONS,
      },
      generation: {
        provider: e.GENERATION_PROVIDER,
        modelId: e.GENERATION_MODEL_ID ?? ASK_MODELS[e.ASK_MODEL],
        dtype: e.GENERATION_DTYPE,
      },
    },
    limits: {
      maxConcurrentJobs: e.MAX_CONCURRENT_JOBS,
      cloneTimeoutMs: e.CLONE_TIMEOUT_MS,
      maxCloneBytes: e.MAX_CLONE_BYTES,
      maxFiles: e.MAX_FILES,
      maxFileBytes: e.MAX_FILE_BYTES,
      maxTotalScanBytes: e.MAX_TOTAL_SCAN_BYTES,
      maxRetainedTextBytes: e.MAX_RETAINED_TEXT_BYTES,
      previewBytes: e.PREVIEW_BYTES,
      retentionDays: e.RETENTION_DAYS,
      conversationTtlHours: e.CONVERSATION_TTL_HOURS,
      generationTimeoutMs: e.GENERATION_TIMEOUT_MS ?? (e.ASK_MODEL === 'large' ? 150_000 : 60_000),
      rateLimitAnalyzePerHour: e.RATE_LIMIT_ANALYZE_PER_HOUR,
      rateLimitAskPerMinute: e.RATE_LIMIT_ASK_PER_MINUTE,
      fileViewMaxBytes: e.FILE_VIEW_MAX_BYTES,
      graphMaxNodes: e.GRAPH_MAX_NODES,
      graphMaxEdges: e.GRAPH_MAX_EDGES,
      maxChunks: e.MAX_CHUNKS,
      embeddingBatchSize: e.EMBEDDING_BATCH_SIZE,
      analyzeWorkers: e.ANALYZE_WORKERS,
      askTopK: e.ASK_TOP_K,
      askContextTokens: e.ASK_CONTEXT_TOKENS,
      askMaxNewTokens: e.ASK_MAX_NEW_TOKENS,
      askMinSimilarity: e.ASK_MIN_SIMILARITY,
    },
  };
}

/** Loads `<repoRoot>/.env` if present (Node's built-in loader; no dotenv dependency). */
export function loadDotEnvFile(repoRoot: string = repoRootFromModule()): void {
  const file = pathFor(platformOf()).join(repoRoot, '.env');
  try {
    process.loadEnvFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
