import type { AnswerValidation, ValidationIssue } from '@onboarder/shared';

export interface ValidationSource {
  n: number;
  path: string | null;
  symbol: string | null;
  /** Everything the model was shown for this source (header + text). */
  text: string;
  relatedPaths: string[];
}

const CITATION = /\[\s*SOURCE\s+(\d+)\s*\]/gi;
const FILE_EXTENSIONS =
  'ts|tsx|js|jsx|mjs|cjs|vue|svelte|py|pyi|java|kt|go|rb|rs|php|cs|c|cc|cpp|h|hpp|swift|scala|json|ya?ml|toml|md|mdx|sql|sh|ps1|gradle|xml|ini|cfg|env|lock|html|css|scss';
const PATH_LIKE = new RegExp(
  String.raw`(?<![\w/.-])(?:[\w@.-]+/)+[\w@.-]+|(?<![\w/.-])[\w-]+(?:\.[\w-]+)*\.(?:${FILE_EXTENSIONS})(?![\w.])`,
  'g',
);

/** Words that look like code but are ordinary in English answers about code. */
const COMMON = new Set([
  'e.g',
  'i.e',
  'etc',
  'TypeScript',
  'JavaScript',
  'GitHub',
  'README',
  'npm',
  'pnpm',
]);

export function citedNumbers(answer: string): number[] {
  return [...new Set([...answer.matchAll(CITATION)].map((m) => Number(m[1])))];
}

/** File paths the answer names: anything with a slash, or a name with a known file extension. */
export function namedPaths(answer: string): string[] {
  const withoutCitations = answer.replace(CITATION, ' ');
  return [
    ...new Set(
      [...withoutCitations.matchAll(PATH_LIKE)]
        .map((m) => m[0].replace(/[.,;:]+$/, ''))
        .filter((p) => !/^https?:/.test(p) && !COMMON.has(p) && !/^\d+(\.\d+)*$/.test(p)),
    ),
  ];
}

/**
 * Code identifiers the answer names: everything in `backticks` (first identifier of the span), plus
 * bare words that can only be code: calls `foo()`, camelCase, snake_case, PascalCase with inner capitals.
 */
export function namedIdentifiers(answer: string): string[] {
  const found = new Set<string>();
  const text = answer.replace(CITATION, ' ');
  for (const span of text.matchAll(/`([^`\n]+)`/g)) {
    const inner = span[1]!.trim();
    if (new RegExp(PATH_LIKE.source).test(inner)) continue;
    const first = /[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/.exec(inner)?.[0];
    if (first) found.add(first);
  }
  const prose = text.replace(/`[^`\n]+`/g, ' ').replace(PATH_LIKE, ' ');
  for (const match of prose.matchAll(
    /(?<![\w$.])[A-Za-z_$][\w$]*(?=\s*\()|(?<![\w$./])[A-Za-z_$][\w$]*/g,
  )) {
    const word = match[0];
    const isCall = prose
      .slice((match.index ?? 0) + word.length)
      .trimStart()
      .startsWith('(');
    const codeShape =
      /^[a-z]+[A-Z]/.test(word) || // camelCase
      /^[A-Za-z]+_[\w]+$/.test(word) || // snake_case
      /^[A-Z][a-z0-9]+[A-Z]/.test(word); // PascalCase with inner capital
    if ((isCall && word.length > 1) || codeShape) found.add(word);
  }
  return [...found].filter((id) => !COMMON.has(id));
}

function containsWord(haystack: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\w$])${escaped}($|[^\\w$])`).test(haystack);
}

/**
 * Checks a generated answer against the evidence it cites. Not verbatim matching: the wording is
 * free, but every [SOURCE n] must exist, and every file path and identifier the answer names must
 * appear in the sources it cites.
 */
export function validateAnswer(answer: string, sources: ValidationSource[]): AnswerValidation {
  const issues: ValidationIssue[] = [];
  const byNumber = new Map(sources.map((s) => [s.n, s]));
  const cited = citedNumbers(answer);
  const unknown = cited.filter((n) => !byNumber.has(n));
  for (const n of unknown)
    issues.push({ kind: 'unknown_source', detail: `[SOURCE ${n}] does not exist.` });
  if (cited.length === 0)
    issues.push({ kind: 'no_citations', detail: 'The answer cites no sources.' });

  const citedSources = cited.flatMap((n) => byNumber.get(n) ?? []);
  const citedText = citedSources.map((s) => s.text).join('\n');
  const citedPaths = citedSources.flatMap((s) => [...(s.path ? [s.path] : []), ...s.relatedPaths]);

  const paths = namedPaths(answer);
  let unsupported = 0;
  for (const p of paths) {
    const supported =
      citedPaths.some((c) => c === p || c.endsWith(`/${p}`)) || citedText.includes(p);
    if (!supported) {
      unsupported++;
      issues.push({ kind: 'unsupported_path', detail: `${p} is not in the cited sources.` });
    }
  }
  const identifiers = namedIdentifiers(answer);
  for (const id of identifiers) {
    const parts = id.split('.');
    const supported = parts.every(
      (part) =>
        containsWord(citedText, part) ||
        citedSources.some((s) => s.symbol?.split('.').includes(part)),
    );
    if (!supported) {
      unsupported++;
      issues.push({
        kind: 'unsupported_identifier',
        detail: `\`${id}\` is not in the cited sources.`,
      });
    }
  }

  const named = paths.length + identifiers.length;
  let status: AnswerValidation['status'];
  if (cited.length === 0 || unknown.length > 0) status = 'rejected';
  else if (unsupported === 0) status = 'validated';
  else if (unsupported * 2 <= named) status = 'partial';
  else status = 'rejected';

  return {
    status,
    issues,
    citedSources: cited.filter((n) => byNumber.has(n)).sort((a, b) => a - b),
    checkedPaths: paths.length,
    checkedIdentifiers: identifiers.length,
  };
}
