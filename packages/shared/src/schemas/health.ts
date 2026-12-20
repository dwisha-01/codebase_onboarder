import { z } from 'zod';

export const ModelRoleSchema = z.enum(['embedding', 'generation']);
export type ModelRole = z.infer<typeof ModelRoleSchema>;

export const ModelStatusSchema = z.object({
  role: ModelRoleSchema,
  provider: z.string(),
  modelId: z.string(),
  dtype: z.string(),
  /** True when every file the provider needs is in the local model cache (or the provider needs none). */
  present: z.boolean(),
  missingFiles: z.array(z.string()),
  /** Exact command that fixes a missing model, or null when nothing needs fixing. */
  fixCommand: z.string().nullable(),
});
export type ModelStatus = z.infer<typeof ModelStatusSchema>;

export const StorageStatusSchema = z.object({
  ok: z.boolean(),
  dataDir: z.string(),
  sqliteVersion: z.string().nullable(),
  fts5: z.boolean(),
  error: z.string().nullable(),
});
export type StorageStatus = z.infer<typeof StorageStatusSchema>;

export const GitStatusSchema = z.object({
  ok: z.boolean(),
  version: z.string().nullable(),
});
export type GitStatus = z.infer<typeof GitStatusSchema>;

export const HealthResponseSchema = z.object({
  /** ok: everything usable. degraded: analysis works but a model is missing. error: storage unusable. */
  status: z.enum(['ok', 'degraded', 'error']),
  version: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  demoMode: z.boolean(),
  storage: StorageStatusSchema,
  git: GitStatusSchema,
  models: z.object({
    embedding: ModelStatusSchema,
    generation: ModelStatusSchema,
  }),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
