import { z } from 'zod';

/**
 * What a file is for, from its path and kind. Used for the "app only" view and search filters.
 * - app: source code that ships (not tests, examples or docs)
 * - test: tests, fixtures and test helpers
 * - example: examples, samples, demos, benchmarks
 * - docs: documentation
 * - config: configuration and manifests
 * - other: anything else
 */
export const FILE_ROLES = ['app', 'test', 'example', 'docs', 'config', 'other'] as const;
export const FileRoleSchema = z.enum(FILE_ROLES);
export type FileRole = z.infer<typeof FileRoleSchema>;

const TEST_DIRS = new Set([
  'test',
  'tests',
  '__tests__',
  'spec',
  'specs',
  'e2e',
  'testing',
  'fixtures',
  '__fixtures__',
  '__mocks__',
  'testdata',
]);
const EXAMPLE_DIRS = new Set([
  'example',
  'examples',
  'sample',
  'samples',
  'demo',
  'demos',
  'playground',
  'benchmark',
  'benchmarks',
  'bench',
]);
const DOC_DIRS = new Set(['docs', 'doc', 'documentation']);
const TEST_FILE =
  /\.(test|spec)\.[^./]+$|_test\.(go|py)$|^test_[^/]+\.py$|^conftest\.py$|Tests?\.(java|kt|cs)$/;

export function roleOf(path: string, kind: string): FileRole {
  const segments = path.split('/');
  const base = segments[segments.length - 1] ?? path;
  const dirs = segments.slice(0, -1).map((d) => d.toLowerCase());
  if (dirs.some((d) => TEST_DIRS.has(d)) || TEST_FILE.test(base)) return 'test';
  if (dirs.some((d) => EXAMPLE_DIRS.has(d))) return 'example';
  if (kind === 'documentation' || dirs.some((d) => DOC_DIRS.has(d))) return 'docs';
  if (kind === 'configuration' || kind === 'manifest') return 'config';
  if (kind === 'source') return 'app';
  return 'other';
}
