import { z } from 'zod';

/** Shown with every setup guide: nothing in it was run, and inferred steps are guesses. */
export const SETUP_GUIDE_NOTE =
  'Generated from static analysis of the repository files. No command was run. Steps marked "inferred" are guesses; steps "backed by evidence" point to the file and line they come from.' as const;

/** Label on generated Dockerfile/compose suggestions. */
export const GENERATED_SUGGESTION_LABEL =
  'Generated suggestion, not part of the repository. Review it before use.' as const;

export const OsSchema = z.enum(['windows', 'macos', 'linux']);
export type Os = z.infer<typeof OsSchema>;
export const ALL_OS: readonly Os[] = ['windows', 'macos', 'linux'];

/** Where a fact comes from: a file (and line when known). */
export const EvidenceRefSchema = z.object({
  path: z.string(),
  line: z.number().int().nullable(),
  /** What in that file supports it, e.g. `"dev" script` or `engines.node`. */
  label: z.string(),
});
export type EvidenceRef = z.infer<typeof EvidenceRefSchema>;

/**
 * `evidence`: the step's command or value comes from the files listed.
 * `inferred`: a guess (common practice for this stack); `reason` says why it was guessed. An
 * inferred step may still list files that show it is needed (e.g. a database driver dependency).
 */
export const BasisSchema = z.enum(['evidence', 'inferred']);
export type Basis = z.infer<typeof BasisSchema>;

export const SetupCommandSchema = z.object({
  text: z.string(),
  /** Operating systems this command is for; all three when it is the same everywhere. */
  os: z.array(OsSchema).min(1),
});
export type SetupCommand = z.infer<typeof SetupCommandSchema>;

export const SetupSectionSchema = z.enum([
  'prerequisites',
  'install',
  'configure',
  'services',
  'run',
  'build',
  'test',
  'docker',
]);
export type SetupSection = z.infer<typeof SetupSectionSchema>;

export const SetupStepSchema = z.object({
  id: z.string(),
  section: SetupSectionSchema,
  title: z.string(),
  detail: z.string().nullable(),
  /** Folder to run the commands in, relative to the repository root ("" = root). */
  cwd: z.string(),
  commands: z.array(SetupCommandSchema),
  basis: BasisSchema,
  /** Set for inferred steps: why this was guessed. */
  inferredReason: z.string().nullable(),
  evidence: z.array(EvidenceRefSchema),
});
export type SetupStep = z.infer<typeof SetupStepSchema>;

export const StackSchema = z.object({
  id: z.enum(['node', 'python', 'java-maven', 'java-gradle', 'go', 'docker']),
  name: z.string(),
  /** npm, pnpm, yarn, bun, pip, poetry, pipenv, uv, maven, gradle, go, docker. */
  tool: z.string(),
  root: z.string(),
  basis: BasisSchema,
  evidence: z.array(EvidenceRefSchema),
});
export type Stack = z.infer<typeof StackSchema>;

export const RuntimeRequirementSchema = z.object({
  runtime: z.string(),
  /** As written in the source, e.g. ">=20", "3.11", "17". */
  version: z.string(),
  basis: BasisSchema,
  evidence: z.array(EvidenceRefSchema),
});

export const EnvVarSchema = z.object({
  name: z.string(),
  /** Listed in a committed .env example file. */
  documented: z.boolean(),
  documentedIn: z.array(EvidenceRefSchema),
  usedIn: z.array(EvidenceRefSchema),
  /** Usually provided by the platform or tooling (NODE_ENV, PATH, CI...). */
  platform: z.boolean(),
  /** Every use in code supplies a fallback (e.g. `process.env.PORT || 3000`). */
  hasDefaultInCode: z.boolean(),
});
export type EnvVar = z.infer<typeof EnvVarSchema>;

export const PortSchema = z.object({
  port: z.number().int(),
  /** What uses it: a compose service, EXPOSE, PORT in .env.example, a dev server... */
  label: z.string(),
  evidence: z.array(EvidenceRefSchema),
});

export const ServiceSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** `compose`: a service in a compose file. `dependency`: only a client library suggests it. */
  source: z.enum(['compose', 'dependency']),
  composeService: z.string().nullable(),
  image: z.string().nullable(),
  defaultPort: z.number().int().nullable(),
  evidence: z.array(EvidenceRefSchema),
});
export type Service = z.infer<typeof ServiceSchema>;

export const BreakRiskSchema = z.object({
  id: z.string(),
  kind: z.enum([
    'missing_env_example',
    'undocumented_env',
    'version_mismatch',
    'missing_lockfile',
    'multiple_lockfiles',
    'missing_file',
    'port_collision',
    'windows_incompatible',
    'placeholder_test',
    'service_without_compose',
  ]),
  severity: z.enum(['warning', 'info']),
  title: z.string(),
  detail: z.string(),
  /** Concrete change that usually fixes it. */
  suggestion: z.string().nullable(),
  evidence: z.array(EvidenceRefSchema),
});
export type BreakRisk = z.infer<typeof BreakRiskSchema>;

export const GeneratedFileSchema = z.object({
  filename: z.string(),
  content: z.string(),
});

export const SetupGuideResponseSchema = z.object({
  note: z.literal(SETUP_GUIDE_NOTE),
  repository: z.object({ owner: z.string(), name: z.string(), url: z.string() }),
  stacks: z.array(StackSchema),
  runtimes: z.array(RuntimeRequirementSchema),
  steps: z.array(SetupStepSchema),
  envVars: z.array(EnvVarSchema),
  ports: z.array(PortSchema),
  services: z.array(ServiceSchema),
  likelyToBreak: z.array(BreakRiskSchema),
  /** Only when the repository has no Dockerfile and a stack was detected. */
  generated: z
    .object({
      label: z.literal(GENERATED_SUGGESTION_LABEL),
      files: z.array(GeneratedFileSchema),
    })
    .nullable(),
  /** True when the env-variable scan stopped at its file or size cap. */
  envScanTruncated: z.boolean(),
});
export type SetupGuideResponse = z.infer<typeof SetupGuideResponseSchema>;
