import {
  INTERVIEW_NOTE,
  roleOf,
  type ArchitectureResponse,
  type EvidenceRef,
  type InterviewGroup,
  type InterviewQuestion,
  type InterviewResponse,
  type OverviewResponse,
  type SetupGuideResponse,
  type TalkingPoint,
} from '@onboarder/shared';

/**
 * Interview questions and talking points built only from stored evidence: layers, endpoints,
 * technologies, entry points, the import graph, cycles, tests, the README and security-related
 * mentions in code. Deterministic and model-free; the wording can be polished separately.
 */
export interface InterviewInput {
  repository: { owner: string; name: string; url: string };
  overview: OverviewResponse;
  layers: ArchitectureResponse['layers'];
  endpoints: {
    path: string;
    line: number;
    method: string;
    route: string;
    framework: string;
    handler: string | null;
  }[];
  nodes: {
    path: string;
    fanIn: number;
    fanOut: number;
    isEntry: boolean;
    entryReasons: string[];
  }[];
  edges: { source: string; target: string; line: number; typeOnly: boolean }[];
  cycles: { id: number; files: string[] }[];
  files: { path: string; kind: string; language: string | null; lineCount: number | null }[];
  exportedSymbols: (path: string) => { name: string; kind: string; line: number }[];
  configs: { path: string; category: string; tool: string }[];
  parseFailures: { path: string; status: string }[];
  setup: SetupGuideResponse;
  readText: (path: string) => string | null;
}

const ALTERNATIVES: Record<string, string> = {
  Express: 'Fastify, Koa, NestJS or Hono',
  Fastify: 'Express, Koa or Hono',
  NestJS: 'Express or Fastify with your own structure',
  Koa: 'Express or Fastify',
  Hono: 'Express or Fastify',
  React: 'Vue, Svelte or Angular',
  Vue: 'React, Svelte or Angular',
  Angular: 'React or Vue',
  'Next.js': 'Remix, Nuxt or a plain React SPA',
  Nuxt: 'Next.js or a plain Vue SPA',
  Django: 'Flask or FastAPI',
  Flask: 'FastAPI or Django',
  FastAPI: 'Flask or Django REST framework',
  Prisma: 'Drizzle, TypeORM or plain SQL',
  TypeORM: 'Prisma, Drizzle or Sequelize',
  Sequelize: 'Prisma, Drizzle or TypeORM',
  Mongoose: 'the native MongoDB driver or a relational database',
  'Drizzle ORM': 'Prisma or plain SQL',
  'Spring Boot': 'Quarkus, Micronaut or plain Jakarta EE',
  GraphQL: 'REST or tRPC',
};

const SECURITY_TERMS =
  /\b(auth\w*|jwt|jsonwebtoken|token|password|passwd|secret|api[_-]?key|bcrypt|argon2|session|cookie|csrf|cors)\b/gi;
const LITERAL_SECRET =
  /\b([A-Za-z_]*(?:password|passwd|secret|token|api[_-]?key)[A-Za-z_]*)\s*[:=]\s*['"]([^'"\s]{8,})['"]/i;
const PLACEHOLDER =
  /^(changeme|change[-_]?me|example|your[-_]|xxx+|placeholder|test|dummy|<|\$\{)/i;

/** How a matched security term reads in a question. */
function termName(term: string): string {
  const t = term.toLowerCase().replace(/[-_]/g, '');
  if (t.startsWith('auth')) return 'authentication';
  return (
    {
      jwt: 'JWTs',
      jsonwebtoken: 'JWTs',
      token: 'tokens',
      password: 'passwords',
      passwd: 'passwords',
      secret: 'secrets',
      apikey: 'API keys',
      bcrypt: 'password hashing',
      argon2: 'password hashing',
      session: 'sessions',
      cookie: 'cookies',
      csrf: 'CSRF',
      cors: 'CORS',
    }[t] ?? t
  );
}

const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const ev = (path: string, line: number | null, label: string): EvidenceRef => ({
  path,
  line,
  label,
});
const code = (s: string) => `\`${s}\``;
const list = (items: string[], max = 5) =>
  items.length === 0
    ? 'none found'
    : `${items.slice(0, max).join(', ')}${items.length > max ? `, and ${items.length - max} more` : ''}`;
const andJoin = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
const slug = (s: string) => s.replace(/[^A-Za-z0-9._/-]+/g, '-');

export function buildInterview(input: InterviewInput): InterviewResponse {
  const questions: InterviewQuestion[] = [];
  const add = (
    group: InterviewGroup,
    kind: string,
    subject: string,
    question: string,
    why: string,
    outline: string[],
    evidence: EvidenceRef[],
  ) => {
    const id = `${group}:${kind}:${slug(subject)}`;
    if (evidence.length === 0 || questions.some((q) => q.id === id)) return;
    questions.push({ id, group, kind, question, why, outline, evidence });
  };

  const fileInfo = new Map(input.files.map((f) => [f.path, f]));
  const role = (p: string) => roleOf(p, fileInfo.get(p)?.kind ?? 'source');
  const isApp = (p: string) => role(p) === 'app';
  const importsOf = (p: string) => input.edges.filter((e) => e.source === p && !e.typeOnly);
  const importersOf = (p: string) => input.edges.filter((e) => e.target === p && !e.typeOnly);
  const hotspots = input.nodes
    .filter((n) => isApp(n.path) && n.fanIn >= 3)
    .sort((a, b) => b.fanIn - a.fanIn || a.path.localeCompare(b.path));
  const largest = input.files
    .filter((f) => isApp(f.path) && f.kind === 'source' && (f.lineCount ?? 0) > 0)
    .sort((a, b) => (b.lineCount ?? 0) - (a.lineCount ?? 0) || a.path.localeCompare(b.path));
  // Among detected entry points, the one no other file imports is where the program really starts.
  const entries = input.nodes
    .filter((n) => n.isEntry && isApp(n.path))
    .sort(
      (a, b) =>
        a.fanIn - b.fanIn ||
        a.path.split('/').length - b.path.split('/').length ||
        a.path.localeCompare(b.path),
    );
  const testFiles = input.files.filter((f) => role(f.path) === 'test' && f.kind === 'source');
  const endpoints = [...input.endpoints].sort(
    (a, b) =>
      Number(/health|ping|status/i.test(a.route)) - Number(/health|ping|status/i.test(b.route)) ||
      a.path.localeCompare(b.path) ||
      a.line - b.line,
  );
  const runStep = input.setup.steps.find((s) => s.section === 'run');
  const testStep = input.setup.steps.find((s) => s.section === 'test');
  const firstCommand = (s: typeof runStep) =>
    s?.commands.find((c) => c.os.includes('linux'))?.text ?? s?.commands[0]?.text;

  // ---------------- Architecture
  const layers = input.layers.filter((l) => l.files.length > 0).slice(0, 4);
  if (layers.length >= 2)
    add(
      'architecture',
      'layers',
      'layers',
      `How is the code organised into ${andJoin(layers.map((l) => code(l.layer)))} layers, and what is each one responsible for?`,
      'Interviewers check that you can describe the structure of your own project and why responsibilities are split this way.',
      [
        ...layers.map(
          (l) =>
            `${code(l.layer)}: ${l.fileCount} files, for example ${code(l.files[0]!)} (detected from ${l.evidence[0] ?? 'folder names'}).`,
        ),
        'How a request or data moves from one layer to the next.',
        'What you would change about the split if the project grew.',
      ],
      layers.map((l) => ev(l.files[0]!, null, `${l.layer} layer`)),
    );
  const entry = entries[0];
  if (entry) {
    const imports = importsOf(entry.path).map((e) => code(e.target));
    add(
      'architecture',
      'entry',
      entry.path,
      `What happens when the app starts from ${code(entry.path)}?`,
      'Explaining start-up shows you understand configuration, wiring and the order things happen in.',
      [
        `It is detected as an entry point because: ${entry.entryReasons.join('; ') || 'it starts the program'}.`,
        `It imports: ${list(imports)}.`,
        'What it sets up first (configuration, connections, routes) and what happens on failure.',
      ],
      [ev(entry.path, 1, 'entry point')],
    );
  }
  for (const e of endpoints.slice(0, 2)) {
    const imports = importsOf(e.path).map((x) => code(x.target));
    add(
      'architecture',
      'endpoint',
      `${e.method} ${e.route}`,
      `Walk me through what happens when a client calls ${code(`${e.method} ${e.route}`)}.`,
      'Following one request end to end is the quickest way to show you know how the parts fit together.',
      [
        `The route is registered in ${code(e.path)} at line ${e.line}${e.handler ? ` with handler ${code(e.handler)}` : ''} (${e.framework}).`,
        `That file imports: ${list(imports)}.`,
        'Input validation, error handling and the shape of the response.',
      ],
      [ev(e.path, e.line, `${e.framework} route`)],
    );
  }
  if (input.endpoints.length >= 5) {
    const files = [...new Set(input.endpoints.map((e) => e.path))];
    add(
      'architecture',
      'api_surface',
      'api',
      `The API has ${input.endpoints.length} endpoints across ${files.length} file${files.length === 1 ? '' : 's'}. How did you organise the routes?`,
      'Interviewers look for a consistent structure as an API grows.',
      [
        `Route files: ${list(files.map(code))}.`,
        'Naming and versioning conventions, shared middleware, and where validation lives.',
      ],
      files.slice(0, 3).map((f) => {
        const first = input.endpoints.find((e) => e.path === f)!;
        return ev(f, first.line, `${first.method} ${first.route}`);
      }),
    );
  }
  const hot = hotspots[0];
  if (hot) {
    const importers = importersOf(hot.path);
    add(
      'architecture',
      'fan_in',
      hot.path,
      `Why do ${hot.fanIn} files depend on ${code(hot.path)}, and what would break if you changed it?`,
      'The most-imported file is where a change has the widest effect; interviewers want to see you know that.',
      [
        `It is imported by: ${list(importers.map((i) => code(i.source)))}.`,
        `It exports: ${list(input.exportedSymbols(hot.path).map((s) => code(s.name)))}.`,
        'How you would change it safely: tests first, then the symbol impact of each export.',
      ],
      [
        ev(hot.path, 1, `imported by ${hot.fanIn} files`),
        ...importers.slice(0, 2).map((i) => ev(i.source, i.line, `imports ${base(hot.path)}`)),
      ],
    );
  }

  // ---------------- Design decisions
  const keyTech = input.overview.technologies
    .filter(
      (t) =>
        ['backend', 'framework', 'frontend', 'data', 'api'].includes(t.category) &&
        t.evidence.length > 0,
    )
    .slice(0, 3);
  for (const t of keyTech)
    add(
      'design',
      'technology',
      t.name,
      `Why did the project choose ${t.name}? What alternatives would you consider?`,
      'Interviewers want the reasoning and trade-offs behind major dependencies, not just their names.',
      [
        `Where it shows up: ${t.evidence
          .slice(0, 3)
          .map((e) => `${code(e.path)} (${e.reason})`)
          .join('; ')}.`,
        `Common alternatives: ${ALTERNATIVES[t.name] ?? 'compare it with one or two popular options in its category'}.`,
        'The trade-offs you accepted (learning curve, performance, ecosystem, team experience).',
      ],
      t.evidence.slice(0, 2).map((e) => ev(e.path, null, e.reason)),
    );
  for (const cycle of input.cycles.slice(0, 3)) {
    const files = cycle.files;
    const ring = [...files, files[0]!];
    const edgeEv: EvidenceRef[] = [];
    for (let i = 0; i < ring.length - 1; i++) {
      const edge = input.edges.find((e) => e.source === ring[i] && e.target === ring[i + 1]);
      if (edge) edgeEv.push(ev(edge.source, edge.line, `imports ${base(edge.target)}`));
    }
    add(
      'design',
      'cycle',
      `cycle-${cycle.id}`,
      files.length === 2
        ? `${code(files[0]!)} and ${code(files[1]!)} import each other. Why, and how would you break the cycle?`
        : `${code(files[0]!)}, ${code(files[1]!)} and ${files.length - 2} other file${files.length > 3 ? 's' : ''} form an import cycle. Why, and how would you break it?`,
      'Import cycles cause load-order bugs and make code hard to test or split; interviewers like to see you can spot and fix them.',
      [
        `The cycle: ${ring.map(code).join(' → ')}.`,
        'Usual fixes: move the shared code into its own module, depend on an interface, or invert one dependency.',
        'How you would check nothing else depends on the order the modules load in.',
      ],
      edgeEv.length > 0 ? edgeEv : files.slice(0, 2).map((f) => ev(f, null, 'in import cycle')),
    );
  }
  const big = largest[0];
  if (big && (big.lineCount ?? 0) >= 300) {
    const symbols = input.exportedSymbols(big.path);
    const fanIn = input.nodes.find((n) => n.path === big.path)?.fanIn ?? 0;
    add(
      'design',
      'large_file',
      big.path,
      `${code(big.path)} is the largest file (${big.lineCount} lines). Would you split it, and how?`,
      'Large files often mix responsibilities; interviewers check whether you notice and have a plan.',
      [
        `Its exported symbols: ${list(symbols.map((s) => code(s.name)))}.`,
        'Which parts change together, and which could live in their own module.',
        `How to split it without breaking the ${fanIn} file${fanIn === 1 ? '' : 's'} that import it.`,
      ],
      [ev(big.path, 1, `${big.lineCount} lines`)],
    );
  }
  const readme = input.files
    .filter((f) => /^readme(\.(md|markdown|rst|txt))?$/i.test(base(f.path)))
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0];
  const readmeText = readme ? input.readText(readme.path) : null;
  const anchorFile =
    input.setup.stacks[0]?.evidence[0]?.path ??
    entry?.path ??
    input.files.find((f) => isApp(f.path))?.path;
  let readmeGaps: string[] = [];
  if (!readme && anchorFile) {
    add(
      'design',
      'readme_missing',
      'readme',
      'There is no README. How would a new developer find out how to run this project?',
      'Documentation is part of engineering; interviewers ask how others are meant to use your work.',
      [
        `The steps they would need: ${firstCommand(runStep) ? `start with ${code(firstCommand(runStep)!)}` : 'how to install and start it'}.`,
        `Environment variables to set: ${list(input.setup.envVars.filter((v) => !v.platform).map((v) => code(v.name)))}.`,
        'What you would put in a first README: purpose, setup, configuration, tests.',
      ],
      [ev(anchorFile, null, 'no README in the repository')],
    );
  } else if (readme && readmeText !== null) {
    const headings = [...readmeText.matchAll(/^#{1,3}\s+(.+)$/gm)].map((m) => m[1]!.toLowerCase());
    const has = (re: RegExp) => headings.some((h) => re.test(h));
    readmeGaps = [
      ['setup', /install|setup|getting started|quick ?start|run|develop/],
      ['usage', /usage|example|api|endpoints|how to use/],
      ['tests', /test/],
      ['configuration', /config|environment|env\b|settings/],
    ]
      .filter(([, re]) => !has(re as RegExp))
      .map(([name]) => name as string);
    if (readmeGaps.length >= 2)
      add(
        'design',
        'readme_sections',
        readme.path,
        `The README has no ${andJoin(readmeGaps)} section${readmeGaps.length > 1 ? 's' : ''}. What would you add for someone new to the project?`,
        'Interviewers ask how easy it is for someone else to pick the project up.',
        [
          `Headings found: ${list(
            headings.map((h) => `“${h}”`),
            6,
          )}.`,
          ...(readmeGaps.includes('setup') && firstCommand(runStep)
            ? [`Setup: how to install and run it, e.g. ${code(firstCommand(runStep)!)}.`]
            : []),
          ...(readmeGaps.includes('tests') && firstCommand(testStep)
            ? [`Tests: ${code(firstCommand(testStep)!)}.`]
            : []),
          ...(readmeGaps.includes('configuration')
            ? [
                `Configuration: the environment variables the code reads (${input.setup.envVars.filter((v) => !v.platform).length}).`,
              ]
            : []),
        ],
        [ev(readme.path, 1, 'README headings')],
      );
  }
  const configVars = input.setup.envVars.filter((v) => !v.platform);
  if (configVars.length >= 3) {
    const undocumented = configVars.filter((v) => !v.documented && !v.hasDefaultInCode);
    add(
      'design',
      'configuration',
      'env',
      `How is configuration handled? The code reads ${configVars.length} environment variables such as ${andJoin(configVars.slice(0, 3).map((v) => code(v.name)))}.`,
      'Configuration and secrets handling show how production-ready a project is.',
      [
        `Documented in an example env file: ${configVars.filter((v) => v.documented).length} of ${configVars.length}.`,
        `Read without a default and not documented: ${list(undocumented.map((v) => code(v.name)))}.`,
        'How secrets are kept out of the repository and logs, and how config is validated at start-up.',
      ],
      configVars
        .slice(0, 3)
        .map((v) => v.documentedIn[0] ?? v.usedIn[0])
        .filter((e): e is EvidenceRef => !!e)
        .map((e) => ({ ...e })),
    );
  }

  // ---------------- Scaling and reliability
  for (const s of input.setup.services.slice(0, 2)) {
    const db = ['postgres', 'mysql', 'mongodb'].includes(s.id);
    const queue = ['rabbitmq', 'kafka'].includes(s.id);
    add(
      'scaling',
      'service',
      s.id,
      db
        ? `How would the ${s.name} usage hold up with ten times more traffic?`
        : queue
          ? `How do you handle retries and duplicate messages with ${s.name}?`
          : s.id === 'redis'
            ? 'What is stored in Redis, and what happens when Redis is unavailable?'
            : `How does the app depend on ${s.name}, and what happens when it is down?`,
      'Interviewers probe how the system behaves under load and when a dependency fails.',
      db
        ? [
            'Connection pooling and its limits.',
            'Indexes for the most frequent queries.',
            'How schema changes (migrations) are applied safely.',
          ]
        : queue
          ? [
              'Acknowledgements and retry policy.',
              'Making handlers idempotent.',
              'Dead-letter handling.',
            ]
          : [
              'What is cached and for how long (TTLs).',
              'How stale data is invalidated.',
              'Whether the app still works without it.',
            ],
      s.evidence.slice(0, 2),
    );
  }
  const loudest = endpoints[0];
  if (loudest && input.setup.services.length === 0) {
    const limiter = input.files.some((f) => /rate[-_]?limit/i.test(f.path));
    add(
      'scaling',
      'traffic',
      `${loudest.method} ${loudest.route}`,
      `What would you change if ${code(`${loudest.method} ${loudest.route}`)} got a hundred times more traffic?`,
      'A classic scaling question: it checks you think about state, caching and limits.',
      [
        'Whether the handler keeps state in memory (which breaks with several instances).',
        'Caching, pagination and rate limiting' +
          (limiter ? '' : ' (no rate-limiting code was found by file name)') +
          '.',
        'What you would measure first.',
      ],
      [ev(loudest.path, loudest.line, `${loudest.method} ${loudest.route}`)],
    );
  }
  for (const r of input.setup.likelyToBreak
    .filter((x) => ['version_mismatch', 'missing_lockfile', 'port_collision'].includes(x.kind))
    .slice(0, 2))
    add(
      'scaling',
      r.kind,
      r.id,
      r.kind === 'version_mismatch'
        ? `The project declares different runtime versions (${r.detail.replace(/\.$/, '')}). How do you keep environments consistent?`
        : r.kind === 'missing_lockfile'
          ? 'There is no lockfile. How do you make installs reproducible?'
          : `${r.title}. How would you fix the port setup?`,
      'Reliability starts with builds and environments that behave the same everywhere.',
      [
        r.detail,
        ...(r.suggestion ? [`A fix: ${r.suggestion}`] : []),
        'How CI would catch this in the future.',
      ],
      r.evidence.slice(0, 3),
    );
  const dockerfile = input.setup.stacks.find((s) => s.id === 'docker');
  if (dockerfile)
    add(
      'scaling',
      'deploy',
      'docker',
      'How would you deploy and run this in production?',
      'Interviewers want to hear how the code gets from a laptop to users.',
      [
        `The repository has container files: ${list(dockerfile.evidence.map((e) => code(e.path)))}.`,
        'Configuration and secrets per environment, health checks, and logs.',
        'How you would roll back a bad release.',
      ],
      dockerfile.evidence.slice(0, 2),
    );

  // ---------------- Testing
  const target = hot?.path ?? endpoints[0]?.path ?? entry?.path ?? largest[0]?.path;
  if (testFiles.length === 0 && target) {
    const testScript = input.setup.likelyToBreak.find((r) => r.kind === 'placeholder_test');
    add(
      'testing',
      'no_tests',
      'tests',
      `There are no automated tests. How would you start testing ${code(target)}?`,
      'Interviewers almost always ask about testing; having none is fine if you can explain a plan.',
      [
        `Unit tests for what it exports: ${list(input.exportedSymbols(target).map((s) => code(s.name)))}.`,
        endpoints[0]
          ? `An integration test that calls ${code(`${endpoints[0].method} ${endpoints[0].route}`)}.`
          : 'An end-to-end test of the main user flow.',
        'Running the tests in CI on every pull request.',
      ],
      [
        ev(target, 1, hot ? `imported by ${hot.fanIn} files` : 'main file'),
        ...(testScript ? testScript.evidence : []),
      ],
    );
  }
  if (testFiles.length > 0) {
    const testedTargets = new Set(
      input.edges.filter((e) => role(e.source) === 'test').map((e) => e.target),
    );
    // Only code with behaviour: a file that exports nothing but types has nothing to test.
    const hasBehaviour = (p: string) =>
      input.exportedSymbols(p).some((sym) => !['interface', 'type', 'enum'].includes(sym.kind));
    const untested = hotspots.find((h) => !testedTargets.has(h.path) && hasBehaviour(h.path));
    if (untested)
      add(
        'testing',
        'untested_hotspot',
        untested.path,
        `How is ${code(untested.path)} tested? ${untested.fanIn} files import it, but no test file does.`,
        'Interviewers check whether the most important code is covered.',
        [
          'Whether it is tested indirectly through other modules.',
          `Tests to add for its exports: ${list(input.exportedSymbols(untested.path).map((s) => code(s.name)))}.`,
          firstCommand(testStep)
            ? `Run them with ${code(firstCommand(testStep)!)}.`
            : 'How the tests would run in CI.',
        ],
        [ev(untested.path, 1, `imported by ${untested.fanIn} files, by no test`)],
      );
    const appSource = input.files.filter((f) => isApp(f.path) && f.kind === 'source').length;
    const testTech = input.overview.technologies
      .filter((t) => t.category === 'testing')
      .map((t) => t.name);
    add(
      'testing',
      'test_strategy',
      'strategy',
      `How do you run the tests, and what do they cover? There ${testFiles.length === 1 ? 'is 1 test file' : `are ${testFiles.length} test files`} for ${appSource} source file${appSource === 1 ? '' : 's'}.`,
      'Interviewers want to know the testing approach, not just that tests exist.',
      [
        firstCommand(testStep)
          ? `Command: ${code(firstCommand(testStep)!)}.`
          : 'The command to run them.',
        `Frameworks: ${list(testTech)}.`,
        'What is unit-tested, what is integration-tested, and what is not covered yet.',
      ],
      [
        ...(testStep ? testStep.evidence.slice(0, 1) : []),
        ...testFiles.slice(0, 2).map((f) => ev(f.path, null, 'test file')),
      ],
    );
  }

  // ---------------- Security
  const mentions: { path: string; count: number; terms: Set<string>; lines: number[] }[] = [];
  const literals: { path: string; line: number; name: string }[] = [];
  for (const f of input.files) {
    if (!isApp(f.path) || f.kind !== 'source') continue;
    const text = input.readText(f.path);
    if (!text) continue;
    const entryM = { path: f.path, count: 0, terms: new Set<string>(), lines: [] as number[] };
    text.split('\n').forEach((line, i) => {
      const found = [...line.matchAll(SECURITY_TERMS)].map((m) => m[1]!.toLowerCase());
      if (found.length > 0) {
        entryM.count += found.length;
        found.forEach((t) => entryM.terms.add(termName(t)));
        if (entryM.lines.length < 3) entryM.lines.push(i + 1);
      }
      const literal = LITERAL_SECRET.exec(line);
      if (
        literal &&
        !PLACEHOLDER.test(literal[2]!) &&
        !/process\.env|os\.environ|getenv/i.test(line)
      )
        literals.push({ path: f.path, line: i + 1, name: literal[1]! });
    });
    if (entryM.count >= 2) mentions.push(entryM);
  }
  mentions.sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));
  for (const m of mentions.slice(0, 3)) {
    const terms = [...m.terms].slice(0, 4);
    const outline: string[] = [];
    if (terms.some((t) => /password/.test(t)))
      outline.push('How passwords are hashed and compared (never stored or logged in plain text).');
    if (terms.some((t) => /token|JWT/.test(t)))
      outline.push(
        'Where tokens are created and verified, how they expire, and how they are revoked.',
      );
    if (terms.some((t) => /secret|API key/.test(t)))
      outline.push(
        `Where secrets come from (environment variables such as ${list(
          input.setup.envVars
            .filter((v) => /secret|key|token|password/i.test(v.name))
            .map((v) => code(v.name)),
          3,
        )}) and that they are never logged.`,
      );
    if (terms.some((t) => /session|cookie|CSRF/.test(t)))
      outline.push('Cookie and session settings: HttpOnly, Secure, SameSite, and CSRF protection.');
    if (terms.some((t) => /authentication|CORS/.test(t)))
      outline.push(
        'Which routes require authentication, and how unauthenticated requests are rejected.',
      );
    if (outline.length === 0) outline.push('What could go wrong here and how it is prevented.');
    add(
      'security',
      'sensitive_code',
      m.path,
      `How does ${code(m.path)} handle ${andJoin(terms)}?`,
      'Security questions check that you know where sensitive data flows and how it is protected.',
      outline,
      m.lines.map((l) => ev(m.path, l, 'security-related code')),
    );
  }
  for (const l of literals.slice(0, 2))
    add(
      'security',
      'literal_secret',
      `${l.path}:${l.line}`,
      `Line ${l.line} of ${code(l.path)} assigns a literal value to ${code(l.name)}. Is that a hard-coded secret, and how would you remove it?`,
      'Hard-coded credentials are a common finding in reviews; interviewers check you would catch them.',
      [
        'Whether the value is a real credential or a harmless default.',
        'Moving it to an environment variable or a secret manager, and rotating it if it was real.',
        'Adding a secret scanner to CI so it does not happen again.',
      ],
      [ev(l.path, l.line, 'literal assigned to a secret-like name')],
    );
  const envFile = input.files.find((f) => base(f.path) === '.env');
  if (envFile)
    add(
      'security',
      'committed_env',
      envFile.path,
      `A ${code('.env')} file is committed (${code(envFile.path)}). What is in it, and should it be in the repository?`,
      'Committed env files often leak secrets.',
      [
        'Whether it holds real credentials.',
        'Using a committed example file instead and ignoring the real one.',
        'Rotating anything that leaked.',
      ],
      [ev(envFile.path, null, 'committed .env file')],
    );
  if (mentions.length === 0 && endpoints[0])
    add(
      'security',
      'no_auth',
      'endpoints',
      `How are the ${input.endpoints.length} endpoints protected? No authentication-related code was found.`,
      'Interviewers check that you have thought about who may call your API.',
      [
        'Whether the API is meant to be public.',
        'How you would add authentication and authorization.',
        'Input validation and rate limiting.',
      ],
      [ev(endpoints[0].path, endpoints[0].line, `${endpoints[0].method} ${endpoints[0].route}`)],
    );

  // ---------------- Explain this file
  const explain = [entry?.path, hotspots[0]?.path, hotspots[1]?.path, largest[0]?.path].filter(
    (p, i, all): p is string => !!p && all.indexOf(p) === i,
  );
  for (const path of explain.slice(0, 4)) {
    const node = input.nodes.find((n) => n.path === path);
    const symbols = input.exportedSymbols(path);
    const info = fileInfo.get(path);
    const notes: string[] = [];
    if (node?.isEntry)
      notes.push(`It is an entry point (${node.entryReasons.join('; ') || 'starts the program'}).`);
    if (info?.lineCount && path === largest[0]?.path)
      notes.push(`It is the largest file (${info.lineCount} lines).`);
    add(
      'explain',
      'file',
      path,
      `Explain what ${code(path)} does and why it exists.`,
      'Interviewers often open a file and ask you to talk through it.',
      [
        `Exports: ${list(symbols.map((s) => `${code(s.name)} (${s.kind})`))}.`,
        `Imported by ${node?.fanIn ?? 0} file${node?.fanIn === 1 ? '' : 's'}: ${list(
          importersOf(path).map((e) => code(e.source)),
          4,
        )}.`,
        `Imports: ${list(
          importsOf(path).map((e) => code(e.target)),
          4,
        )}.`,
        ...notes,
      ],
      [ev(path, symbols[0]?.line ?? 1, symbols[0] ? `declares ${symbols[0].name}` : 'file')],
    );
  }

  return {
    note: INTERVIEW_NOTE,
    repository: input.repository,
    talkingPoints: talkingPoints(input, {
      testFiles,
      hotspots,
      largest,
      readme: readme?.path ?? null,
      readmeText,
      readmeGaps,
      literals,
      layers,
      anchorFile,
    }),
    questions,
  };
}

function talkingPoints(
  input: InterviewInput,
  ctx: {
    testFiles: InterviewInput['files'];
    hotspots: InterviewInput['nodes'];
    largest: InterviewInput['files'];
    readme: string | null;
    readmeText: string | null;
    readmeGaps: string[];
    literals: { path: string; line: number; name: string }[];
    layers: ArchitectureResponse['layers'];
    anchorFile: string | undefined;
  },
): InterviewResponse['talkingPoints'] {
  // What it does: the README's first paragraph, else the manifest description, else the analysis summary.
  let whatItDoes: InterviewResponse['talkingPoints']['whatItDoes'] | null = null;
  if (ctx.readme && ctx.readmeText) {
    const lines = ctx.readmeText.split(/\r?\n/);
    let start = -1;
    const paragraph: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!.trim();
      const skip = !line || /^(#|!\[|\[!\[|<|---|===|```|\||>)/.test(line);
      if (start === -1 && skip) continue;
      if (start !== -1 && (skip || (/^[-*] /.test(line) && paragraph.length > 0))) break;
      if (start === -1) start = i;
      paragraph.push(line);
    }
    const text = paragraph.join(' ').replace(/\s+/g, ' ').trim();
    if (text.length >= 20) {
      const cut = text.length > 300 ? `${text.slice(0, 300).replace(/\s+\S*$/, '')}…` : text;
      whatItDoes = {
        text: cut,
        source: 'readme',
        evidence: [ev(ctx.readme, start + 1, 'README introduction')],
      };
    }
  }
  if (!whatItDoes) {
    for (const f of input.files
      .filter((x) => ['package.json', 'pyproject.toml'].includes(base(x.path)))
      .sort((a, b) => a.path.length - b.path.length)) {
      const text = input.readText(f.path);
      const match = text ? /^\s*"?description"?\s*[:=]\s*"([^"]{10,})"/m.exec(text) : null;
      if (match) {
        whatItDoes = {
          text: match[1]!,
          source: 'manifest',
          evidence: [
            ev(
              f.path,
              text!.slice(0, match.index + match[0].indexOf('description')).split('\n').length,
              'description',
            ),
          ],
        };
        break;
      }
    }
  }
  if (!whatItDoes) {
    const anchor =
      input.overview.technologies[0]?.evidence[0]?.path ??
      ctx.anchorFile ??
      input.files[0]?.path ??
      'README.md';
    whatItDoes = {
      text: input.overview.summary,
      source: 'derived',
      evidence: [ev(anchor, null, 'analysis summary')],
    };
  }

  const stack = input.overview.technologies
    .filter((t) => t.evidence.length > 0)
    .slice(0, 8)
    .map((t) => ({
      name: t.name,
      category: t.category,
      evidence: t.evidence.slice(0, 2).map((e) => ev(e.path, null, e.reason)),
    }));

  const strengths: TalkingPoint[] = [];
  const weaknesses: TalkingPoint[] = [];
  const push = (into: TalkingPoint[], point: TalkingPoint | null) => {
    if (point && point.evidence.length > 0 && into.length < 3) into.push(point);
  };
  const config = (category: string) => input.configs.filter((c) => c.category === category);
  const setupRisk = (kind: string) => input.setup.likelyToBreak.filter((r) => r.kind === kind);

  push(
    strengths,
    ctx.testFiles.length > 0
      ? {
          title: 'Has automated tests',
          detail: `${ctx.testFiles.length} test file${ctx.testFiles.length === 1 ? '' : 's'}.`,
          evidence: ctx.testFiles.slice(0, 2).map((f) => ev(f.path, null, 'test file')),
        }
      : null,
  );
  push(
    strengths,
    config('ci').length > 0
      ? {
          title: 'Continuous integration is set up',
          detail: `${config('ci')
            .map((c) => c.tool)
            .filter((t, i, a) => a.indexOf(t) === i)
            .join(', ')} configuration.`,
          evidence: config('ci')
            .slice(0, 2)
            .map((c) => ev(c.path, null, `${c.tool} config`)),
        }
      : null,
  );
  push(
    strengths,
    ctx.layers.length >= 3
      ? {
          title: 'Clear layering',
          detail: `Code is split into ${andJoin(ctx.layers.map((l) => l.layer))}.`,
          evidence: ctx.layers.slice(0, 3).map((l) => ev(l.files[0]!, null, `${l.layer} layer`)),
        }
      : null,
  );
  const docker = input.setup.stacks.find((s) => s.id === 'docker');
  push(
    strengths,
    docker
      ? {
          title: 'Containerised',
          detail: 'Ships Docker files, so it runs the same way on any machine.',
          evidence: docker.evidence.slice(0, 2),
        }
      : null,
  );
  push(
    strengths,
    config('typescript').length > 0
      ? {
          title: 'Static typing',
          detail: 'TypeScript is configured, which catches many errors before runtime.',
          evidence: config('typescript')
            .slice(0, 1)
            .map((c) => ev(c.path, null, 'TypeScript config')),
        }
      : null,
  );
  const example = input.setup.steps.find(
    (s) => s.section === 'configure' && s.basis === 'evidence',
  );
  push(
    strengths,
    example && setupRisk('undocumented_env').length === 0
      ? {
          title: 'Configuration is documented',
          detail: 'An example env file lists the settings the code reads.',
          evidence: example.evidence.slice(0, 1),
        }
      : null,
  );
  push(
    strengths,
    config('lint').length > 0
      ? {
          title: 'Linting is configured',
          detail: `${config('lint')[0]!.tool} keeps the style consistent.`,
          evidence: config('lint')
            .slice(0, 1)
            .map((c) => ev(c.path, null, `${c.tool} config`)),
        }
      : null,
  );

  const target = ctx.hotspots[0]?.path ?? ctx.largest[0]?.path ?? ctx.anchorFile;
  push(
    weaknesses,
    ctx.testFiles.length === 0 && target
      ? {
          title: 'No automated tests',
          detail: 'No test files were found, so changes are not checked automatically.',
          evidence: [ev(target, 1, 'untested code (most depended-on file)')],
        }
      : null,
  );
  const firstCycle = input.cycles[0];
  if (firstCycle) {
    const [a, b] = firstCycle.files;
    const edge = input.edges.find((e) => e.source === a && e.target === (b ?? a));
    push(weaknesses, {
      title: 'Import cycles',
      detail: `${input.cycles.length} cycle${input.cycles.length === 1 ? '' : 's'}, for example ${a} ↔ ${b}.`,
      evidence: [
        edge
          ? ev(edge.source, edge.line, `imports ${base(edge.target)}`)
          : ev(a!, null, 'in import cycle'),
      ],
    });
  }
  push(
    weaknesses,
    ctx.literals[0]
      ? {
          title: 'Possible hard-coded secret',
          detail: `A literal value is assigned to ${ctx.literals[0].name}.`,
          evidence: ctx.literals
            .slice(0, 2)
            .map((l) => ev(l.path, l.line, 'literal assigned to a secret-like name')),
        }
      : null,
  );
  const envRisk = [...setupRisk('missing_env_example'), ...setupRisk('undocumented_env')][0];
  push(
    weaknesses,
    envRisk
      ? { title: envRisk.title, detail: envRisk.detail, evidence: envRisk.evidence.slice(0, 3) }
      : null,
  );
  const big = ctx.largest[0];
  push(
    weaknesses,
    big && (big.lineCount ?? 0) >= 500
      ? {
          title: 'A very large file',
          detail: `${big.path} has ${big.lineCount} lines.`,
          evidence: [ev(big.path, 1, `${big.lineCount} lines`)],
        }
      : null,
  );
  const hot = ctx.hotspots[0];
  push(
    weaknesses,
    hot && hot.fanIn >= 15
      ? {
          title: 'A change hotspot',
          detail: `${hot.path} is imported by ${hot.fanIn} files, so changes there ripple widely.`,
          evidence: [ev(hot.path, 1, `imported by ${hot.fanIn} files`)],
        }
      : null,
  );
  push(
    weaknesses,
    !ctx.readme && ctx.anchorFile
      ? {
          title: 'No README',
          detail: 'Nothing explains how to install or use the project.',
          evidence: [ev(ctx.anchorFile, null, 'no README in the repository')],
        }
      : ctx.readme && ctx.readmeGaps.length >= 2
        ? {
            title: 'README is missing sections',
            detail: `No ${andJoin(ctx.readmeGaps)} section${ctx.readmeGaps.length > 1 ? 's' : ''}.`,
            evidence: [ev(ctx.readme, 1, 'README headings')],
          }
        : null,
  );
  for (const r of input.setup.likelyToBreak.filter((x) =>
    ['version_mismatch', 'missing_lockfile', 'windows_incompatible'].includes(x.kind),
  ))
    push(weaknesses, { title: r.title, detail: r.detail, evidence: r.evidence.slice(0, 2) });
  push(
    weaknesses,
    input.parseFailures[0]
      ? {
          title: 'Files that do not parse',
          detail: `${input.parseFailures.length} file${input.parseFailures.length === 1 ? '' : 's'} had syntax errors or failed to parse.`,
          evidence: input.parseFailures.slice(0, 2).map((p) => ev(p.path, null, p.status)),
        }
      : null,
  );

  return { whatItDoes, stack, strengths, weaknesses };
}
