import type { AskIntent } from '@onboarder/shared';

/**
 * Rules are checked in order; the first match wins. Order matters: "what breaks if I change the
 * router" is change impact even though it names a module, and "where is X defined" is a symbol
 * lookup even though it may mention a dependency.
 */
const RULES: [AskIntent, RegExp][] = [
  [
    'change_impact',
    /\b(impact|affect(s|ed)?|break(s)?|blast radius|ripple|if (i|we|you) (change|modify|edit|delete|remove|rename)|who (uses|imports|calls|depends on)|what (uses|imports|calls|depends on))\b/i,
  ],
  [
    'execution_flow',
    /\b(flow|entry ?points?|bootstrap(s|ped)?|start(s|ed|up)?|launch(es)?|main function|lifecycle|what happens when|call chain|execution|runs? first|how does (it|the app|the server|the program) (start|run|boot))\b/i,
  ],
  [
    'symbol_lookup',
    /\b(where (is|are|does)|defined|definition|declared|declaration|which file|locate|find the (function|class|method|type))\b/i,
  ],
  [
    'dependency',
    /\b(depend(s|ency|encies)?|packages?|librar(y|ies)|third[- ]party|npm|pip|maven|gradle|go\.mod|requirements|versions?|imports?)\b/i,
  ],
  [
    'architecture',
    /\b(architecture|structured?|structure of|organi[sz](ed|ation)|layers?|modules?|overview|high[- ]level|folders?|director(y|ies)|design|components?|big picture|tech(nology)? stack)\b/i,
  ],
];

export function classifyIntent(question: string): AskIntent {
  for (const [intent, pattern] of RULES) if (pattern.test(question)) return intent;
  return 'code_explanation';
}

export interface Mentions {
  /** Repository files named in the question (full path, or a unique file name). */
  paths: string[];
  /** Known symbol names named in the question (case-sensitive). */
  identifiers: string[];
}

/**
 * Finds files and symbols the question names, matched against what this analysis actually
 * contains (never guessed): "src/app.ts", "app.ts" (if only one file has that name), `createServer`.
 */
export function findMentions(
  question: string,
  knownPaths: readonly string[],
  knownSymbols: ReadonlySet<string>,
): Mentions {
  const paths = new Set<string>();
  const byBase = new Map<string, string[]>();
  for (const p of knownPaths) {
    const base = p.slice(p.lastIndexOf('/') + 1).toLowerCase();
    byBase.set(base, [...(byBase.get(base) ?? []), p]);
  }
  const known = new Set(knownPaths);
  for (const match of question.matchAll(/[\w@$.-]+(?:\/[\w@$.-]+)*\.?[\w-]*/g)) {
    const token = match[0].replace(/^[./]+|[.,;:!?)]+$/g, '');
    if (!token) continue;
    if (known.has(token)) {
      paths.add(token);
      continue;
    }
    if (token.includes('.')) {
      const candidates = byBase.get(token.slice(token.lastIndexOf('/') + 1).toLowerCase()) ?? [];
      const suffixed = candidates.filter((c) => c === token || c.endsWith(`/${token}`));
      if (suffixed.length === 1) paths.add(suffixed[0]!);
      else if (candidates.length === 1 && !token.includes('/')) paths.add(candidates[0]!);
    }
  }

  // Plain lowercase words ("app", "server") are only identifiers when written as code: in
  // backticks or followed by "(". camelCase, PascalCase-with-inner-capitals and snake_case always are.
  const codeSpans = new Set(
    [...question.matchAll(/`([^`]+)`/g)].flatMap((m) => m[1]!.match(/[A-Za-z_$][\w$]*/g) ?? []),
  );
  const identifiers = new Set<string>();
  for (const match of question.matchAll(/[A-Za-z_$][\w$]*/g)) {
    const word = match[0];
    if (word.length < 3 || !knownSymbols.has(word)) continue;
    const codeLike =
      /[a-z][A-Z]|[A-Z].*[A-Z]|_|\d/.test(word) ||
      codeSpans.has(word) ||
      question.slice((match.index ?? 0) + word.length).startsWith('(');
    if (codeLike) identifiers.add(word);
  }
  return { paths: [...paths], identifiers: [...identifiers] };
}
