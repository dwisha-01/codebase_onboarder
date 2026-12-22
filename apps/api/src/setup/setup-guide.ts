import {
  ALL_OS,
  GENERATED_SUGGESTION_LABEL,
  roleOf,
  SETUP_GUIDE_NOTE,
  type BreakRisk,
  type EnvVar,
  type EvidenceRef,
  type Service,
  type SetupCommand,
  type SetupGuideResponse,
  type SetupSection,
  type SetupStep,
  type Stack,
} from '@onboarder/shared';
import type { ParsedManifest } from '../ingestion/manifests.js';
import type { RunSignal } from '../analysis/run-signals.js';
import { satisfies, versionFromImage, type RuntimeName } from './versions.js';

/**
 * Builds a "get it running" guide from the stored analysis only: manifests, run signals and the
 * retained text of files. Deterministic, no model, and nothing from the repository is executed.
 * Every step says whether its command comes from a file (with the line) or is inferred.
 */
export interface SetupInput {
  repository: { owner: string; name: string; url: string };
  files: { path: string; kind: string; language: string | null }[];
  /** Paths left out of the scan (lockfiles are recorded here as generated). */
  omittedPaths: string[];
  manifests: ParsedManifest[];
  signals: RunSignal[];
  /** Retained text of a file, or null when it was not retained. */
  readText: (path: string) => string | null;
  limits?: { scanFiles?: number; scanBytes?: number };
}

const SKIP_DIR =
  /(^|\/)(tests?|__tests__|spec|fixtures?|__fixtures__|examples?|samples?|docs?|testdata|vendor|third_party|e2e)\//i;
const BUILD_OUTPUT = /^(dist|build|out|\.next|\.nuxt|\.output|target|coverage|\.svelte-kit)\//;
const PLATFORM_ENV = new Set([
  'NODE_ENV',
  'PATH',
  'HOME',
  'USER',
  'USERNAME',
  'PWD',
  'SHELL',
  'TMPDIR',
  'TEMP',
  'TMP',
  'LANG',
  'TZ',
  'CI',
  'HOSTNAME',
  'PYTHONPATH',
  'JAVA_HOME',
  'GOPATH',
  'GOOS',
  'GOARCH',
  'APPDATA',
  'LOCALAPPDATA',
  'USERPROFILE',
  'TERM',
  'NO_COLOR',
  'FORCE_COLOR',
]);
const isPlatformEnv = (name: string) =>
  PLATFORM_ENV.has(name) || /^(npm_|GITHUB_|VERCEL_|RUNNER_|VITE_USER_NODE_ENV)/.test(name);

const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const joinPath = (dir: string, rel: string) => {
  const parts = (dir ? `${dir}/${rel}` : rel).split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return null; // points outside the repository
      out.pop();
    } else out.push(part);
  }
  return out.join('/');
};
const ev = (path: string, line: number | null, label: string): EvidenceRef => ({
  path,
  line,
  label,
});
const all = (text: string): SetupCommand => ({ text, os: [...ALL_OS] });
const unixOnly = (text: string): SetupCommand => ({ text, os: ['macos', 'linux'] });
const winOnly = (text: string): SetupCommand => ({ text, os: ['windows'] });

/** 1-based line of the first match, or null. */
function lineOf(text: string | null, needle: string | RegExp): number | null {
  if (text === null) return null;
  const index =
    typeof needle === 'string' ? text.indexOf(needle) : (needle.exec(text)?.index ?? -1);
  return index === -1 ? null : text.slice(0, index).split('\n').length;
}

interface NodeTool {
  tool: 'npm' | 'pnpm' | 'yarn' | 'bun';
  basis: 'evidence' | 'inferred';
  evidence: EvidenceRef[];
  lockfile: string | null;
}

const LOCKFILES: Record<string, NodeTool['tool']> = {
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'bun.lockb': 'bun',
  'bun.lock': 'bun',
  'package-lock.json': 'npm',
  'npm-shrinkwrap.json': 'npm',
};

const run = (tool: NodeTool['tool'], script: string) =>
  tool === 'npm'
    ? script === 'start' || script === 'test'
      ? `npm ${script}`
      : `npm run ${script}`
    : tool === 'bun'
      ? `bun run ${script}`
      : `${tool} ${script}`;

/** Known services: images in compose files and client libraries in manifests. */
const SERVICES: {
  id: string;
  name: string;
  port: number;
  image: RegExp;
  deps: (dep: string) => boolean;
  dockerRun: string;
}[] = [
  {
    id: 'postgres',
    name: 'PostgreSQL',
    port: 5432,
    image: /(^|\/)(postgres|postgis\/postgis|bitnami\/postgresql)(:|$)/,
    deps: (d) =>
      [
        'pg',
        'postgres',
        'pg-promise',
        'psycopg2',
        'psycopg2-binary',
        'psycopg',
        'asyncpg',
      ].includes(d) ||
      d === 'org.postgresql:postgresql' ||
      /github\.com\/(lib\/pq|jackc\/pgx)/.test(d),
    dockerRun:
      'docker run -d --name postgres -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16',
  },
  {
    id: 'mysql',
    name: 'MySQL',
    port: 3306,
    image: /(^|\/)(mysql|mariadb|bitnami\/mysql)(:|$)/,
    deps: (d) =>
      ['mysql', 'mysql2', 'pymysql', 'mysqlclient', 'mysql-connector-python'].includes(d) ||
      /^(mysql:mysql-connector-java|com\.mysql:mysql-connector-j|org\.mariadb\.jdbc:)/.test(d) ||
      d.includes('github.com/go-sql-driver/mysql'),
    dockerRun: 'docker run -d --name mysql -e MYSQL_ROOT_PASSWORD=mysql -p 3306:3306 mysql:8',
  },
  {
    id: 'mongodb',
    name: 'MongoDB',
    port: 27017,
    image: /(^|\/)(mongo|bitnami\/mongodb)(:|$)/,
    deps: (d) =>
      ['mongodb', 'mongoose', 'pymongo', 'motor'].includes(d) ||
      d.endsWith(':spring-boot-starter-data-mongodb') ||
      d.includes('go.mongodb.org/mongo-driver'),
    dockerRun: 'docker run -d --name mongo -p 27017:27017 mongo:7',
  },
  {
    id: 'redis',
    name: 'Redis',
    port: 6379,
    image: /(^|\/)(redis|valkey\/valkey|bitnami\/redis)(:|$)/,
    deps: (d) =>
      ['redis', 'ioredis', 'bullmq', 'bull'].includes(d) ||
      d.endsWith(':spring-boot-starter-data-redis') ||
      /github\.com\/(redis\/go-redis|go-redis\/redis)/.test(d),
    dockerRun: 'docker run -d --name redis -p 6379:6379 redis:7',
  },
  {
    id: 'rabbitmq',
    name: 'RabbitMQ',
    port: 5672,
    image: /(^|\/)rabbitmq(:|$)/,
    deps: (d) =>
      ['amqplib', 'pika', 'aio-pika'].includes(d) ||
      d.endsWith(':spring-boot-starter-amqp') ||
      d.includes('github.com/rabbitmq/amqp091-go'),
    dockerRun: 'docker run -d --name rabbitmq -p 5672:5672 -p 15672:15672 rabbitmq:3-management',
  },
  {
    id: 'kafka',
    name: 'Kafka',
    port: 9092,
    image: /(^|\/)(cp-kafka|kafka)(:|$)/,
    deps: (d) =>
      ['kafkajs', 'kafka-python', 'confluent-kafka'].includes(d) ||
      d === 'org.springframework.kafka:spring-kafka' ||
      d.includes('github.com/segmentio/kafka-go'),
    dockerRun: 'docker run -d --name kafka -p 9092:9092 apache/kafka:3.8.0',
  },
  {
    id: 'elasticsearch',
    name: 'Elasticsearch',
    port: 9200,
    image: /(^|\/)(elasticsearch|opensearch)(:|$)/,
    deps: (d) => ['@elastic/elasticsearch', 'elasticsearch'].includes(d),
    dockerRun:
      'docker run -d --name elasticsearch -e discovery.type=single-node -e xpack.security.enabled=false -p 9200:9200 elasticsearch:8.15.0',
  },
];

/** Windows `cmd.exe` (which npm uses for scripts on Windows) problems in a script command. */
const WINDOWS_PATTERNS: { re: RegExp; why: string; fix: string }[] = [
  { re: /(^|[;&|]\s*)rm\s+-/, why: '`rm` does not exist in cmd.exe', fix: 'rimraf' },
  { re: /(^|[;&|]\s*)(cp|mv)\s/, why: '`cp`/`mv` do not exist in cmd.exe', fix: 'shx cp / shx mv' },
  { re: /(^|[;&|]\s*)mkdir\s+-p\b/, why: 'cmd.exe `mkdir` has no `-p`', fix: 'shx mkdir -p' },
  {
    re: /(^|[;&|]\s*)export\s+[A-Za-z_]+=/,
    why: '`export VAR=` is shell syntax',
    fix: 'cross-env',
  },
  {
    re: /(^|[;&|]\s*)[A-Z][A-Z0-9_]*=\S+\s+\S/,
    why: '`VAR=value command` is shell syntax',
    fix: 'cross-env',
  },
  {
    re: /(^|[;&|]\s*)(sh|bash|zsh)\s|(^|\s)\.\/[\w./-]+\.sh\b/,
    why: 'runs a shell script (sh/bash)',
    fix: 'a Node script, or run it in WSL or Git Bash',
  },
  {
    re: /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/,
    why: '`$VAR` is not expanded by cmd.exe',
    fix: 'cross-env or a Node script',
  },
  {
    re: /(^|[;&|]\s*)(cat|grep|chmod|ln|which|touch|sleep|kill|sed|awk)\s/,
    why: 'uses a Unix-only command',
    fix: 'shx or a Node script',
  },
  {
    re: /\s'[^']*'/,
    why: 'single quotes are not quotes in cmd.exe',
    fix: 'double quotes (escaped as \\" in package.json)',
  },
];

/** Env usage in code: [pattern, has-default pattern for the same match]. */
const ENV_PATTERNS: { re: RegExp; defaultAfter?: RegExp; langs: RegExp }[] = [
  {
    re: /process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
    defaultAfter: /^\s*(\|\||\?\?)/,
    langs: /Script|JSX|TSX/,
  },
  {
    re: /process\.env\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]/g,
    defaultAfter: /^\s*(\|\||\?\?)/,
    langs: /Script|JSX|TSX/,
  },
  {
    re: /import\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
    defaultAfter: /^\s*(\|\||\?\?)/,
    langs: /Script|JSX|TSX/,
  },
  { re: /os\.environ\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]/g, langs: /Python/ },
  {
    re: /(?:os\.environ\.get|os\.getenv|environ\.get)\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*(,)?/g,
    langs: /Python/,
  },
  { re: /System\.getenv\(\s*"([A-Za-z_][A-Za-z0-9_]*)"\s*\)/g, langs: /Java|Kotlin/ },
  { re: /os\.(?:Getenv|LookupEnv)\(\s*"([A-Za-z_][A-Za-z0-9_]*)"\s*\)/g, langs: /^Go$/ },
  { re: /ENV(?:\.fetch\(|\[)\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g, langs: /Ruby/ },
];

export function buildSetupGuide(input: SetupInput): SetupGuideResponse {
  const allPaths = new Set([...input.files.map((f) => f.path), ...input.omittedPaths]);
  const steps: SetupStep[] = [];
  const risks: BreakRisk[] = [];
  const stacks: Stack[] = [];
  const runtimes: SetupGuideResponse['runtimes'] = [];
  const addStep = (step: Omit<SetupStep, 'id'> & { key: string }) => {
    const { key, ...rest } = step;
    const id = `${step.cwd || '.'}:${step.section}:${key}`;
    if (!steps.some((s) => s.id === id)) steps.push({ id, ...rest });
  };
  const addRisk = (risk: Omit<BreakRisk, 'id'> & { key: string }) => {
    const { key, ...rest } = risk;
    const id = `${risk.kind}:${key}`;
    if (!risks.some((r) => r.id === id)) risks.push({ id, ...rest });
  };
  const signalsAt = (kind: RunSignal['kind'], dir?: string) =>
    input.signals.filter(
      (s) =>
        s.kind === kind && !SKIP_DIR.test(s.path) && (dir === undefined || dirOf(s.path) === dir),
    );

  // ---- Project roots: the shallowest folders that hold a manifest (skipping tests, examples, docs).
  const manifestPaths = input.manifests.filter((m) => !SKIP_DIR.test(m.path) && !m.error);
  const extraPython = [...allPaths].filter(
    (p) => !SKIP_DIR.test(p) && ['Pipfile', 'setup.py', 'manage.py'].includes(baseOf(p)),
  );
  const candidateDirs = new Set([
    ...manifestPaths.map((m) => dirOf(m.path)),
    ...extraPython.map(dirOf),
  ]);
  const depth = (d: string) => (d === '' ? 0 : d.split('/').length);
  const minDepth = Math.min(...[...candidateDirs].map(depth));
  const roots = [...candidateDirs]
    .filter((d) => depth(d) === minDepth)
    .sort()
    .slice(0, 3);

  const dockerfiles = [...allPaths].filter(
    (p) =>
      !SKIP_DIR.test(p) && /^(dockerfile|containerfile)(\..+)?$|\.dockerfile$/i.test(baseOf(p)),
  );
  const composeFiles = [...allPaths]
    .filter((p) => !SKIP_DIR.test(p) && /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/i.test(baseOf(p)))
    .sort((a, b) => depth(dirOf(a)) - depth(dirOf(b)) || a.length - b.length);

  // ---- Runtime versions: declared constraints and pinned versions, with Docker images as pins.
  const versionSources = new Map<RuntimeName, { value: string; pin: boolean; ev: EvidenceRef }[]>();
  const addVersion = (runtime: RuntimeName, value: string, pin: boolean, e: EvidenceRef) => {
    const list = versionSources.get(runtime) ?? [];
    list.push({ value, pin, ev: e });
    versionSources.set(runtime, list);
  };
  for (const s of signalsAt('runtime_version')) {
    const b = baseOf(s.path).toLowerCase();
    if (!s.value) continue;
    if (s.name === 'node')
      addVersion(
        'node',
        s.value,
        b !== 'package.json',
        ev(s.path, s.line, b === 'package.json' ? 'engines.node' : b),
      );
    else if (s.name === 'python')
      addVersion(
        'python',
        s.value,
        b === '.python-version' || b === 'runtime.txt',
        ev(s.path, s.line, b === 'pyproject.toml' ? 'Python requirement' : b),
      );
    else if (s.name === 'java')
      addVersion('java', `>=${s.value}`, false, ev(s.path, s.line, 'Java version'));
    else if (s.name === 'go')
      addVersion('go', `>=${s.value}`, false, ev(s.path, s.line, 'go directive'));
  }
  for (const s of signalsAt('docker_base_image')) {
    const found = s.value ? versionFromImage(s.value) : null;
    if (found)
      addVersion(found.runtime, found.version, true, ev(s.path, s.line, `base image ${s.value}`));
  }
  const RUNTIME_LABEL: Record<RuntimeName, string> = {
    node: 'Node.js',
    python: 'Python',
    java: 'Java (JDK)',
    go: 'Go',
  };
  const runtimeFor = (runtime: RuntimeName) => {
    const sources = versionSources.get(runtime) ?? [];
    // Prefer what the project declares over what its Dockerfile happens to use: a pinned version
    // (.nvmrc, .python-version) when it satisfies the declared ranges, otherwise the range itself.
    const declared = sources.filter((s) => !s.ev.label.startsWith('base image'));
    const ranges = declared.filter((s) => !s.pin);
    const goodPin = declared.find(
      (s) => s.pin && ranges.every((r) => satisfies(s.value, r.value) !== false),
    );
    const pick = goodPin ?? ranges[0] ?? declared[0] ?? sources[0];
    if (!runtimes.some((r) => r.runtime === RUNTIME_LABEL[runtime]))
      runtimes.push(
        pick
          ? {
              runtime: RUNTIME_LABEL[runtime],
              version: pick.value,
              basis: 'evidence',
              evidence: [pick.ev],
            }
          : {
              runtime: RUNTIME_LABEL[runtime],
              version: 'a current LTS release (not stated)',
              basis: 'inferred',
              evidence: [],
            },
      );
    return pick;
  };
  for (const [runtime, sources] of versionSources) {
    const pins = sources.filter((s) => s.pin);
    const ranges = sources.filter((s) => !s.pin);
    for (const pin of pins) {
      for (const range of ranges) {
        if (satisfies(pin.value, range.value) === false)
          addRisk({
            key: `${runtime}:${pin.ev.path}:${range.ev.path}`,
            kind: 'version_mismatch',
            severity: 'warning',
            title: `${RUNTIME_LABEL[runtime]} version mismatch`,
            detail: `${pin.ev.label} (${pin.value}) does not satisfy ${range.ev.label} (${range.value}).`,
            suggestion: `Use one ${RUNTIME_LABEL[runtime]} version everywhere.`,
            evidence: [pin.ev, range.ev],
          });
      }
    }
    for (let i = 0; i < pins.length; i++)
      for (let j = i + 1; j < pins.length; j++) {
        const [a, b] = [pins[i]!, pins[j]!];
        if (satisfies(a.value, b.value) === false && satisfies(b.value, a.value) === false)
          addRisk({
            key: `${runtime}:${a.ev.path}:${b.ev.path}`,
            kind: 'version_mismatch',
            severity: 'warning',
            title: `${RUNTIME_LABEL[runtime]} version mismatch`,
            detail: `${a.ev.label} pins ${a.value} but ${b.ev.label} pins ${b.value}.`,
            suggestion: `Use one ${RUNTIME_LABEL[runtime]} version everywhere.`,
            evidence: [a.ev, b.ev],
          });
      }
  }

  // ---- Per-root stacks and steps.
  const manifestsIn = (dir: string) => manifestPaths.filter((m) => dirOf(m.path) === dir);
  const hasPath = (p: string) => allPaths.has(p);
  const scriptsAt = (path: string) =>
    input.signals.filter((s) => s.kind === 'script' && s.path === path);

  for (const root of roots) {
    const at = (name: string) => (root ? `${root}/${name}` : name);
    const ms = manifestsIn(root);
    const pkg = ms.find((m) => m.ecosystem === 'npm');
    if (pkg) nodeSteps(root, pkg);
    const py = ms.filter((m) => m.ecosystem === 'pypi');
    if (
      py.length > 0 ||
      hasPath(at('Pipfile')) ||
      hasPath(at('setup.py')) ||
      hasPath(at('manage.py'))
    )
      pythonSteps(root, py);
    const pom = ms.find((m) => m.ecosystem === 'maven');
    if (pom) javaSteps(root, pom, 'maven');
    const gradle = ms.find((m) => m.ecosystem === 'gradle');
    if (gradle && !pom) javaSteps(root, gradle, 'gradle');
    const gomod = ms.find((m) => m.ecosystem === 'go');
    if (gomod) goSteps(root, gomod);
  }

  function lockfileFor(root: string): { tool: NodeTool['tool']; path: string }[] {
    // Workspaces keep one lockfile at the top, so look upwards from the package folder.
    let dir: string | null = root;
    while (dir !== null) {
      const found = Object.entries(LOCKFILES)
        .map(([file, tool]) => ({ tool, path: dir ? `${dir}/${file}` : file }))
        .filter((l) => hasPath(l.path));
      if (found.length > 0) return found;
      dir = dir === '' ? null : dirOf(dir);
    }
    return [];
  }

  function nodeSteps(root: string, pkg: ParsedManifest) {
    const pkgText = input.readText(pkg.path);
    const pmSignal = input.signals.find(
      (s) => s.kind === 'runtime_version' && s.name === 'packageManager' && s.path === pkg.path,
    );
    const locks = lockfileFor(root);
    let tool: NodeTool;
    const pmName = pmSignal?.value ? /^(npm|pnpm|yarn|bun)@/.exec(pmSignal.value)?.[1] : undefined;
    if (pmName)
      tool = {
        tool: pmName as NodeTool['tool'],
        basis: 'evidence',
        evidence: [ev(pkg.path, pmSignal!.line, `packageManager "${pmSignal!.value}"`)],
        lockfile: locks.find((l) => l.tool === pmName)?.path ?? null,
      };
    else if (locks.length > 0)
      tool = {
        tool: locks[0]!.tool,
        basis: 'evidence',
        evidence: [ev(locks[0]!.path, null, 'lockfile')],
        lockfile: locks[0]!.path,
      };
    else tool = { tool: 'npm', basis: 'inferred', evidence: [], lockfile: null };

    if (locks.length > 1 || (pmName && locks.length > 0 && !locks.some((l) => l.tool === pmName)))
      addRisk({
        key: root,
        kind: 'multiple_lockfiles',
        severity: 'warning',
        title: 'More than one package manager',
        detail: `Found ${locks.map((l) => l.path).join(', ')}${pmName ? ` while packageManager says ${pmName}` : ''}. Installs with different tools resolve different versions.`,
        suggestion: `Keep only the ${tool.tool} lockfile.`,
        evidence: [
          ...locks.map((l) => ev(l.path, null, 'lockfile')),
          ...(pmName ? tool.evidence : []),
        ],
      });
    if (locks.length === 0 && pkg.dependencies.length > 0)
      addRisk({
        key: pkg.path,
        kind: 'missing_lockfile',
        severity: 'warning',
        title: 'No lockfile',
        detail: `${pkg.path} declares ${pkg.dependencies.length} dependencies but no lockfile is committed, so every install can resolve different versions.`,
        suggestion: `Commit the lockfile your package manager creates (${tool.tool === 'npm' ? 'package-lock.json' : `${tool.tool} lockfile`}).`,
        evidence: [ev(pkg.path, lineOf(pkgText, '"dependencies"'), 'dependencies')],
      });

    stacks.push({
      id: 'node',
      name: 'Node.js',
      tool: tool.tool,
      root,
      basis: tool.basis,
      evidence: tool.evidence.length ? tool.evidence : [ev(pkg.path, 1, 'package.json')],
    });
    const version = runtimeFor('node');
    const nvmrc = [`${root ? `${root}/` : ''}.nvmrc`].find(hasPath);
    addStep({
      key: 'node',
      section: 'prerequisites',
      title: `Install Node.js ${version ? version.value : '(current LTS)'}`,
      detail: nvmrc
        ? 'With nvm, the version in .nvmrc is picked up automatically.'
        : 'From nodejs.org or a version manager such as nvm.',
      cwd: root,
      commands: nvmrc
        ? [
            unixOnly('nvm use'),
            winOnly(
              `nvm use ${versionSources.get('node')?.find((v) => v.ev.path === nvmrc)?.value ?? ''}`.trim(),
            ),
          ]
        : [],
      basis: version ? 'evidence' : 'inferred',
      inferredReason: version
        ? null
        : 'No Node.js version is declared (engines, .nvmrc, .node-version or a Dockerfile).',
      evidence: version ? [version.ev] : [],
    });
    if (tool.tool === 'pnpm' || tool.tool === 'yarn')
      addStep({
        key: 'corepack',
        section: 'prerequisites',
        title: `Enable ${tool.tool} with Corepack`,
        detail: `Corepack ships with Node.js and provides the ${tool.tool} version the project pins.`,
        cwd: root,
        commands: [all('corepack enable')],
        basis: 'inferred',
        inferredReason: `The repository uses ${tool.tool}; Corepack is the usual way to install it.`,
        evidence: tool.evidence,
      });
    const install =
      tool.tool === 'npm'
        ? tool.lockfile
          ? 'npm ci'
          : 'npm install'
        : tool.tool === 'bun'
          ? 'bun install'
          : `${tool.tool} install`;
    addStep({
      key: 'install',
      section: 'install',
      title: 'Install dependencies',
      detail: tool.lockfile ? `Uses the committed lockfile (${baseOf(tool.lockfile)}).` : null,
      cwd: root,
      commands: [all(install)],
      basis: 'evidence',
      inferredReason: null,
      evidence: [
        ev(pkg.path, lineOf(pkgText, '"dependencies"') ?? 1, 'dependencies'),
        ...tool.evidence,
      ],
    });

    const scripts = scriptsAt(pkg.path);
    const script = (name: string) => scripts.find((s) => s.name === name);
    const runScript = ['dev', 'start', 'serve', 'develop'].map(script).find(Boolean);
    if (runScript)
      addStep({
        key: 'run',
        section: 'run',
        title: runScript.name === 'start' ? 'Start the app' : `Start the app (${runScript.name})`,
        detail: `Runs: ${runScript.value}`,
        cwd: root,
        commands: [all(run(tool.tool, runScript.name!))],
        basis: 'evidence',
        inferredReason: null,
        evidence: [ev(pkg.path, runScript.line, `"${runScript.name}" script`)],
      });
    const build = script('build');
    if (build)
      addStep({
        key: 'build',
        section: 'build',
        title: 'Build',
        detail: `Runs: ${build.value}`,
        cwd: root,
        commands: [all(run(tool.tool, 'build'))],
        basis: 'evidence',
        inferredReason: null,
        evidence: [ev(pkg.path, build.line, '"build" script')],
      });
    const test = script('test');
    if (test && /no test specified/.test(test.value ?? ''))
      addRisk({
        key: pkg.path,
        kind: 'placeholder_test',
        severity: 'info',
        title: 'The test script is the npm placeholder',
        detail: `"test" only prints "no test specified" and exits with an error.`,
        suggestion: 'Add a real test command or remove the script.',
        evidence: [ev(pkg.path, test.line, '"test" script')],
      });
    else if (test)
      addStep({
        key: 'test',
        section: 'test',
        title: 'Run the tests',
        detail: `Runs: ${test.value}`,
        cwd: root,
        commands: [all(run(tool.tool, 'test'))],
        basis: 'evidence',
        inferredReason: null,
        evidence: [ev(pkg.path, test.line, '"test" script')],
      });
  }

  function pythonSteps(root: string, manifests: ParsedManifest[]) {
    const at = (name: string) => (root ? `${root}/${name}` : name);
    const pyproject = manifests.find((m) => baseOf(m.path) === 'pyproject.toml');
    const pyprojectText = pyproject ? input.readText(pyproject.path) : null;
    const requirements = manifests
      .filter((m) => /^requirements/.test(baseOf(m.path)))
      .sort((a, b) => a.path.length - b.path.length);
    let tool: 'uv' | 'poetry' | 'pipenv' | 'pip';
    let toolEv: EvidenceRef[];
    if (hasPath(at('uv.lock'))) [tool, toolEv] = ['uv', [ev(at('uv.lock'), null, 'uv lockfile')]];
    else if (hasPath(at('poetry.lock')) || /^\[tool\.poetry\]/m.test(pyprojectText ?? ''))
      [tool, toolEv] = [
        'poetry',
        hasPath(at('poetry.lock'))
          ? [ev(at('poetry.lock'), null, 'Poetry lockfile')]
          : [ev(pyproject!.path, lineOf(pyprojectText, '[tool.poetry]'), '[tool.poetry]')],
      ];
    else if (hasPath(at('Pipfile')))
      [tool, toolEv] = ['pipenv', [ev(at('Pipfile'), null, 'Pipfile')]];
    else
      [tool, toolEv] = [
        'pip',
        requirements[0]
          ? [ev(requirements[0].path, null, 'requirements file')]
          : pyproject
            ? [ev(pyproject.path, lineOf(pyprojectText, '[project]'), '[project]')]
            : hasPath(at('setup.py'))
              ? [ev(at('setup.py'), null, 'setup.py')]
              : [],
      ];
    stacks.push({
      id: 'python',
      name: 'Python',
      tool,
      root,
      basis: toolEv.length ? 'evidence' : 'inferred',
      evidence: toolEv,
    });
    const version = runtimeFor('python');
    addStep({
      key: 'python',
      section: 'prerequisites',
      title: `Install Python ${version ? version.value : '3 (version not stated)'}`,
      detail: tool === 'pip' ? null : `Also install ${tool} (see its documentation).`,
      cwd: root,
      commands:
        tool === 'poetry'
          ? [all('pipx install poetry')]
          : tool === 'uv'
            ? [all('pipx install uv')]
            : tool === 'pipenv'
              ? [all('pipx install pipenv')]
              : [],
      basis: version ? 'evidence' : 'inferred',
      inferredReason: version
        ? null
        : 'No Python version is declared (.python-version, runtime.txt, requires-python or a Dockerfile).',
      evidence: version ? [version.ev] : [],
    });
    if (tool === 'poetry' && !hasPath(at('poetry.lock')))
      addRisk({
        key: root,
        kind: 'missing_lockfile',
        severity: 'warning',
        title: 'No poetry.lock',
        detail:
          'The project uses Poetry but no poetry.lock is committed, so installs can resolve different versions.',
        suggestion: 'Run `poetry lock` and commit poetry.lock.',
        evidence: toolEv,
      });
    if (tool === 'pipenv' && !hasPath(at('Pipfile.lock')))
      addRisk({
        key: root,
        kind: 'missing_lockfile',
        severity: 'warning',
        title: 'No Pipfile.lock',
        detail: 'The project uses Pipenv but no Pipfile.lock is committed.',
        suggestion: 'Run `pipenv lock` and commit Pipfile.lock.',
        evidence: toolEv,
      });

    const prefix = tool === 'pip' ? '' : `${tool} run `;
    if (tool === 'pip') {
      addStep({
        key: 'venv',
        section: 'install',
        title: 'Create and activate a virtual environment',
        detail: 'Keeps the project’s packages separate from other Python projects.',
        cwd: root,
        commands: [
          unixOnly('python3 -m venv .venv\nsource .venv/bin/activate'),
          winOnly('py -m venv .venv\n.venv\\Scripts\\Activate.ps1'),
        ],
        basis: 'inferred',
        inferredReason:
          'The repository does not say how to isolate dependencies; a virtual environment is the usual way.',
        evidence: [],
      });
      const main =
        requirements.find((r) => baseOf(r.path) === 'requirements.txt') ?? requirements[0];
      const devReq = requirements.find((r) => /dev|test/.test(baseOf(r.path)));
      const cmds = main
        ? [all(`pip install -r ${main.path.slice(root ? root.length + 1 : 0)}`)]
        : [all('pip install -e .')];
      if (devReq && devReq !== main)
        cmds.push(all(`pip install -r ${devReq.path.slice(root ? root.length + 1 : 0)}`));
      addStep({
        key: 'install',
        section: 'install',
        title: 'Install dependencies',
        detail: null,
        cwd: root,
        commands: cmds,
        basis: toolEv.length ? 'evidence' : 'inferred',
        inferredReason: toolEv.length ? null : 'No requirements file or pyproject.toml was found.',
        evidence: [
          ...(main ? [ev(main.path, null, 'requirements file')] : toolEv),
          ...(devReq && devReq !== main ? [ev(devReq.path, null, 'development requirements')] : []),
        ],
      });
    } else
      addStep({
        key: 'install',
        section: 'install',
        title: 'Install dependencies',
        detail: tool === 'poetry' ? 'Poetry creates the virtual environment for you.' : null,
        cwd: root,
        commands: [all(tool === 'uv' ? 'uv sync' : `${tool} install`)],
        basis: 'evidence',
        inferredReason: null,
        evidence: toolEv,
      });

    // How to run it: Procfile, Django, FastAPI, Flask, then a __main__ script.
    const pyFiles = input.files.filter(
      (f) =>
        f.language === 'Python' &&
        (root === '' || f.path.startsWith(`${root}/`)) &&
        !SKIP_DIR.test(f.path) &&
        roleOf(f.path, f.kind) !== 'test',
    );
    const moduleOf = (p: string) =>
      p
        .slice(root ? root.length + 1 : 0)
        .replace(/\.py$/, '')
        .replace(/\//g, '.');
    let runStep: Omit<SetupStep, 'id' | 'section' | 'cwd'> | null = null;
    const procfile = at('Procfile');
    const procText = hasPath(procfile) ? input.readText(procfile) : null;
    const web = procText ? /^web:\s*(.+)$/m.exec(procText) : null;
    if (web)
      runStep = {
        title: 'Start the app (Procfile web process)',
        detail: null,
        commands: [all(`${prefix}${web[1]!.trim()}`)],
        basis: 'evidence',
        inferredReason: null,
        evidence: [ev(procfile, lineOf(procText, web[0]), 'web process')],
      };
    else if (hasPath(at('manage.py'))) {
      addStep({
        key: 'migrate',
        section: 'run',
        title: 'Create the database tables',
        detail: 'Django projects usually need their migrations applied before the first run.',
        cwd: root,
        commands: [all(`${prefix}python manage.py migrate`)],
        basis: 'inferred',
        inferredReason:
          'manage.py marks a Django project; running migrations first is the usual setup.',
        evidence: [ev(at('manage.py'), null, 'manage.py')],
      });
      runStep = {
        title: 'Start the development server',
        detail: null,
        commands: [all(`${prefix}python manage.py runserver`)],
        basis: 'evidence',
        inferredReason: null,
        evidence: [ev(at('manage.py'), null, 'manage.py (Django)')],
      };
    } else {
      for (const [framework, re, command] of [
        [
          'FastAPI',
          /^(\w+)\s*=\s*FastAPI\(/m,
          (m: string, v: string) => `${prefix}uvicorn ${m}:${v} --reload`,
        ],
        [
          'Flask',
          /^(\w+)\s*=\s*Flask\(/m,
          (m: string, v: string) => `${prefix}flask --app ${m}:${v} run`,
        ],
      ] as const) {
        for (const f of pyFiles.slice(0, 2000)) {
          const text = input.readText(f.path);
          const match = text ? re.exec(text) : null;
          if (match) {
            runStep = {
              title: `Start the ${framework} app`,
              detail: null,
              commands: [all(command(moduleOf(f.path), match[1]!))],
              basis: 'evidence',
              inferredReason: null,
              evidence: [ev(f.path, lineOf(text, match[0]), `${framework} app`)],
            };
            break;
          }
        }
        if (runStep) break;
      }
      if (!runStep) {
        const mains = pyFiles
          .map((f) => ({ f, text: input.readText(f.path) }))
          .filter((x) => x.text && /^if\s+__name__\s*==\s*['"]__main__['"]\s*:/m.test(x.text))
          .sort(
            (a, b) =>
              a.f.path.split('/').length - b.f.path.split('/').length ||
              a.f.path.localeCompare(b.f.path),
          );
        const pick = mains[0];
        if (pick)
          runStep = {
            title: 'Run the main script',
            detail: null,
            commands: [all(`${prefix}python ${pick.f.path.slice(root ? root.length + 1 : 0)}`)],
            basis: 'evidence',
            inferredReason: null,
            evidence: [ev(pick.f.path, lineOf(pick.text, /^if\s+__name__/m), '__main__ block')],
          };
      }
    }
    if (runStep) addStep({ key: 'run', section: 'run', cwd: root, ...runStep });

    const deps = manifests.flatMap((m) => m.dependencies.map((d) => d.name.toLowerCase()));
    const pytestEv = deps.includes('pytest')
      ? [
          ev(
            (manifests.find((m) => m.dependencies.some((d) => d.name.toLowerCase() === 'pytest')) ??
              manifests[0])!.path,
            null,
            'pytest dependency',
          ),
        ]
      : ['pytest.ini', 'conftest.py', 'tox.ini']
          .map(at)
          .filter(hasPath)
          .map((p) => ev(p, null, baseOf(p)));
    if (/^\[tool\.pytest/m.test(pyprojectText ?? ''))
      pytestEv.push(ev(pyproject!.path, lineOf(pyprojectText, '[tool.pytest'), '[tool.pytest]'));
    if (pytestEv.length > 0)
      addStep({
        key: 'test',
        section: 'test',
        title: 'Run the tests',
        detail: null,
        cwd: root,
        commands: [all(`${prefix}pytest`)],
        basis: 'evidence',
        inferredReason: null,
        evidence: pytestEv,
      });
  }

  function javaSteps(root: string, manifest: ParsedManifest, build: 'maven' | 'gradle') {
    const at = (name: string) => (root ? `${root}/${name}` : name);
    const text = input.readText(manifest.path);
    const wrapper = build === 'maven' ? at('mvnw') : at('gradlew');
    const hasWrapper = hasPath(wrapper);
    const cmd = (task: string): SetupCommand[] =>
      hasWrapper
        ? build === 'maven'
          ? [unixOnly(`./mvnw ${task}`), winOnly(`.\\mvnw.cmd ${task}`)]
          : [unixOnly(`./gradlew ${task}`), winOnly(`.\\gradlew.bat ${task}`)]
        : [all(`${build === 'maven' ? 'mvn' : 'gradle'} ${task}`)];
    const toolEv = [
      ev(manifest.path, 1, build === 'maven' ? 'pom.xml' : baseOf(manifest.path)),
      ...(hasWrapper ? [ev(wrapper, null, 'wrapper script')] : []),
    ];
    stacks.push({
      id: build === 'maven' ? 'java-maven' : 'java-gradle',
      name: 'Java',
      tool: build === 'maven' ? 'Maven' : 'Gradle',
      root,
      basis: 'evidence',
      evidence: toolEv,
    });
    const version = runtimeFor('java');
    addStep({
      key: 'jdk',
      section: 'prerequisites',
      title: `Install a JDK ${version ? version.value.replace('>=', '') + ' or newer' : '(version not stated)'}`,
      detail: hasWrapper
        ? `The ${build === 'maven' ? 'Maven' : 'Gradle'} wrapper downloads the build tool itself.`
        : `Also install ${build === 'maven' ? 'Maven' : 'Gradle'}.`,
      cwd: root,
      commands: [],
      basis: version ? 'evidence' : 'inferred',
      inferredReason: version
        ? null
        : 'No Java version is declared in the build file or a Dockerfile.',
      evidence: version ? [version.ev] : [],
    });
    addStep({
      key: 'build',
      section: 'build',
      title: 'Build (downloads dependencies)',
      detail: null,
      cwd: root,
      commands: cmd(build === 'maven' ? 'package' : 'build'),
      basis: 'evidence',
      inferredReason: null,
      evidence: toolEv,
    });
    const spring = text && /spring-boot/.test(text);
    if (spring)
      addStep({
        key: 'run',
        section: 'run',
        title: 'Start the Spring Boot app',
        detail: null,
        cwd: root,
        commands: cmd(build === 'maven' ? 'spring-boot:run' : 'bootRun'),
        basis: 'evidence',
        inferredReason: null,
        evidence: [ev(manifest.path, lineOf(text, 'spring-boot'), 'Spring Boot')],
      });
    else if (build === 'gradle' && text && /\bapplication\b/.test(text))
      addStep({
        key: 'run',
        section: 'run',
        title: 'Run the application',
        detail: null,
        cwd: root,
        commands: cmd('run'),
        basis: 'evidence',
        inferredReason: null,
        evidence: [ev(manifest.path, lineOf(text, /\bapplication\b/), 'application plugin')],
      });
    addStep({
      key: 'test',
      section: 'test',
      title: 'Run the tests',
      detail: null,
      cwd: root,
      commands: cmd('test'),
      basis: 'inferred',
      inferredReason: `${build === 'maven' ? 'Maven' : 'Gradle'} projects run tests with this task by convention.`,
      evidence: toolEv,
    });
  }

  function goSteps(root: string, manifest: ParsedManifest) {
    const at = (name: string) => (root ? `${root}/${name}` : name);
    const toolEv = [ev(manifest.path, 1, 'go.mod')];
    stacks.push({ id: 'go', name: 'Go', tool: 'go', root, basis: 'evidence', evidence: toolEv });
    const version = runtimeFor('go');
    addStep({
      key: 'go',
      section: 'prerequisites',
      title: `Install Go ${version ? version.value.replace('>=', '') + ' or newer' : '(version not stated)'}`,
      detail: null,
      cwd: root,
      commands: [],
      basis: version ? 'evidence' : 'inferred',
      inferredReason: version ? null : 'go.mod has no go directive.',
      evidence: version ? [version.ev] : [],
    });
    if (manifest.dependencies.length > 0 && !hasPath(at('go.sum')))
      addRisk({
        key: root,
        kind: 'missing_lockfile',
        severity: 'warning',
        title: 'No go.sum',
        detail: 'go.mod has dependencies but go.sum is not committed.',
        suggestion: 'Run `go mod tidy` and commit go.sum.',
        evidence: toolEv,
      });
    addStep({
      key: 'install',
      section: 'install',
      title: 'Download modules',
      detail: null,
      cwd: root,
      commands: [all('go mod download')],
      basis: 'evidence',
      inferredReason: null,
      evidence: toolEv,
    });
    const goFiles = input.files.filter(
      (f) => f.language === 'Go' && (root === '' || f.path.startsWith(`${root}/`)),
    );
    const mains = goFiles
      .filter((f) => baseOf(f.path) === 'main.go')
      .map((f) => ({ f, text: input.readText(f.path) }))
      .filter((x) => x.text && /^package main\b/m.test(x.text) && /func main\(\)/.test(x.text))
      .sort((a, b) => a.f.path.split('/').length - b.f.path.split('/').length);
    const pick = mains[0];
    if (pick) {
      const rel = dirOf(pick.f.path).slice(root ? root.length + 1 : 0);
      addStep({
        key: 'run',
        section: 'run',
        title: 'Run',
        detail:
          mains.length > 1
            ? `Other main packages: ${mains
                .slice(1, 4)
                .map((m) => dirOf(m.f.path))
                .join(', ')}`
            : null,
        cwd: root,
        commands: [all(rel ? `go run ./${rel}` : 'go run .')],
        basis: 'evidence',
        inferredReason: null,
        evidence: [ev(pick.f.path, lineOf(pick.text, 'func main()'), 'func main')],
      });
    }
    addStep({
      key: 'build',
      section: 'build',
      title: 'Build',
      detail: null,
      cwd: root,
      commands: [all('go build ./...')],
      basis: 'evidence',
      inferredReason: null,
      evidence: toolEv,
    });
    const testFile = goFiles.find((f) => f.path.endsWith('_test.go'));
    if (testFile)
      addStep({
        key: 'test',
        section: 'test',
        title: 'Run the tests',
        detail: null,
        cwd: root,
        commands: [all('go test ./...')],
        basis: 'evidence',
        inferredReason: null,
        evidence: [ev(testFile.path, null, 'test file')],
      });
  }

  // ---- Environment variables: documented keys and uses in code.
  const envMap = new Map<
    string,
    { documentedIn: EvidenceRef[]; usedIn: EvidenceRef[]; appUse: boolean; defaults: boolean[] }
  >();
  const envEntry = (name: string) => {
    let e = envMap.get(name);
    if (!e) {
      e = { documentedIn: [], usedIn: [], appUse: false, defaults: [] };
      envMap.set(name, e);
    }
    return e;
  };
  const envExamples = signalsAt('env_key');
  for (const s of envExamples)
    if (s.name) envEntry(s.name).documentedIn.push(ev(s.path, s.line, baseOf(s.path)));
  const scanFiles = input.limits?.scanFiles ?? 4000;
  const scanBytes = input.limits?.scanBytes ?? 24 * 1024 * 1024;
  let scanned = 0;
  let bytes = 0;
  let envScanTruncated = false;
  for (const f of input.files) {
    const lang = f.language ?? '';
    const isConfig = /^application(-[\w-]+)?\.(properties|ya?ml)$/.test(baseOf(f.path));
    const patterns = ENV_PATTERNS.filter((p) => p.langs.test(lang));
    if (patterns.length === 0 && !isConfig) continue;
    if (scanned >= scanFiles || bytes >= scanBytes) {
      envScanTruncated = true;
      break;
    }
    const text = input.readText(f.path);
    if (!text) continue;
    scanned++;
    bytes += text.length;
    const isApp = roleOf(f.path, f.kind) !== 'test' && !SKIP_DIR.test(f.path);
    const record = (name: string, index: number, hasDefault: boolean) => {
      const e = envEntry(name);
      if (e.usedIn.length < 20)
        e.usedIn.push(ev(f.path, text.slice(0, index).split('\n').length, 'used in code'));
      if (isApp) {
        e.appUse = true;
        e.defaults.push(hasDefault);
      }
    };
    for (const p of patterns)
      for (const m of text.matchAll(p.re)) {
        const after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 6);
        record(
          m[1]!,
          m.index!,
          (p.defaultAfter ? p.defaultAfter.test(after) : false) || m[2] === ',',
        );
      }
    if (isConfig)
      for (const m of text.matchAll(/\$\{([A-Z][A-Z0-9_]*)(:[^}]*)?\}/g))
        record(m[1]!, m.index!, m[2] !== undefined);
  }
  const envVars: EnvVar[] = [...envMap.entries()]
    .map(([name, e]) => ({
      name,
      documented: e.documentedIn.length > 0,
      documentedIn: e.documentedIn,
      usedIn: e.usedIn,
      platform: isPlatformEnv(name),
      hasDefaultInCode: e.defaults.length > 0 && e.defaults.every(Boolean),
    }))
    .sort((a, b) => Number(a.documented) - Number(b.documented) || a.name.localeCompare(b.name));
  const needed = envVars.filter(
    (v) => !v.documented && !v.platform && !v.hasDefaultInCode && envMap.get(v.name)!.appUse,
  );
  const exampleFile = envExamples
    .map((s) => s.path)
    .sort((a, b) => depth(dirOf(a)) - depth(dirOf(b)))[0];
  if (!exampleFile && needed.length > 0)
    addRisk({
      key: 'repo',
      kind: 'missing_env_example',
      severity: 'warning',
      title: 'No .env.example',
      detail: `The code reads ${needed.length} environment variable${needed.length === 1 ? '' : 's'} without a default, but no example env file documents them.`,
      suggestion: `Add a .env.example listing ${needed
        .slice(0, 6)
        .map((v) => v.name)
        .join(', ')}${needed.length > 6 ? ', …' : ''}.`,
      evidence: needed.slice(0, 10).map((v) => ({ ...v.usedIn[0]!, label: v.name })),
    });
  else if (needed.length > 0)
    addRisk({
      key: 'repo',
      kind: 'undocumented_env',
      severity: 'warning',
      title: 'Environment variables used in code but not documented',
      detail: `${needed.map((v) => v.name).join(', ')} ${needed.length === 1 ? 'is' : 'are'} read without a default but missing from ${exampleFile}.`,
      suggestion: `Add ${needed.length === 1 ? 'it' : 'them'} to ${exampleFile}.`,
      evidence: needed.slice(0, 10).map((v) => ({ ...v.usedIn[0]!, label: v.name })),
    });
  if (exampleFile) {
    const dir = dirOf(exampleFile);
    const keys = envVars
      .filter((v) => v.documentedIn.some((d) => d.path === exampleFile))
      .map((v) => v.name);
    addStep({
      key: 'env',
      section: 'configure',
      title: 'Create your .env file',
      detail: `Then fill in: ${keys.join(', ') || '(no keys listed)'}${needed.length > 0 ? `. Also read by the code but not in the example: ${needed.map((v) => v.name).join(', ')}` : ''}.`,
      cwd: dir,
      commands: [
        unixOnly(`cp ${baseOf(exampleFile)} .env`),
        winOnly(`Copy-Item ${baseOf(exampleFile)} .env`),
      ],
      basis: 'evidence',
      inferredReason: null,
      evidence: [ev(exampleFile, null, 'example env file')],
    });
  } else if (needed.length > 0)
    addStep({
      key: 'env',
      section: 'configure',
      title: 'Set the environment variables the code reads',
      detail:
        'Replace each <value> with a real value. These names come from the code; the repository does not document them.',
      cwd: '',
      commands: [
        unixOnly(
          needed
            .slice(0, 12)
            .map((v) => `export ${v.name}=<value>`)
            .join('\n'),
        ),
        winOnly(
          needed
            .slice(0, 12)
            .map((v) => `$env:${v.name} = "<value>"`)
            .join('\n'),
        ),
      ],
      basis: 'inferred',
      inferredReason: 'No example env file exists; the variable names were found in the code.',
      evidence: needed.slice(0, 12).map((v) => ({ ...v.usedIn[0]!, label: v.name })),
    });

  // ---- Services: compose images and client libraries.
  const services: Service[] = [];
  const composeServiceImages: { file: string; service: string; image: string; line: number }[] = [];
  for (const file of composeFiles) {
    const text = input.readText(file);
    if (!text) continue;
    let inServices = false;
    let serviceIndent = -1;
    let current: string | null = null;
    text.split(/\r?\n/).forEach((raw, i) => {
      if (!raw.trim() || raw.trim().startsWith('#')) return;
      const indent = raw.length - raw.trimStart().length;
      if (indent === 0) {
        inServices = /^services:\s*$/.test(raw);
        serviceIndent = -1;
        current = null;
        return;
      }
      if (!inServices) return;
      const key = /^\s*([A-Za-z0-9_.-]+):\s*$/.exec(raw);
      if (key && (serviceIndent === -1 || indent === serviceIndent)) {
        serviceIndent = indent;
        current = key[1]!;
        return;
      }
      const image = /^\s*image:\s*["']?([^"'\s#]+)/.exec(raw);
      if (image && current)
        composeServiceImages.push({ file, service: current, image: image[1]!, line: i + 1 });
    });
  }
  for (const def of SERVICES) {
    const inCompose = composeServiceImages.filter((c) => def.image.test(c.image.toLowerCase()));
    const depEv: EvidenceRef[] = [];
    for (const m of input.manifests) {
      if (SKIP_DIR.test(m.path)) continue;
      for (const d of m.dependencies) {
        const name = m.ecosystem === 'pypi' ? d.name.toLowerCase().replace(/_/g, '-') : d.name;
        if (def.deps(name))
          depEv.push(ev(m.path, lineOf(input.readText(m.path), d.name), `${d.name} dependency`));
      }
    }
    if (inCompose.length === 0 && depEv.length === 0) continue;
    const first = inCompose[0];
    services.push({
      id: def.id,
      name: def.name,
      source: first ? 'compose' : 'dependency',
      composeService: first?.service ?? null,
      image: first?.image ?? null,
      defaultPort: def.port,
      evidence: [
        ...inCompose.map((c) => ev(c.file, c.line, `compose service "${c.service}" (${c.image})`)),
        ...depEv.slice(0, 3),
      ],
    });
  }
  const composeServices = services.filter((s) => s.composeService);
  if (composeServices.length > 0) {
    const file = composeServiceImages.find(
      (c) => c.service === composeServices[0]!.composeService,
    )!.file;
    const dir = dirOf(file);
    const fileArg = /^(docker-compose|compose)\.ya?ml$/.test(baseOf(file))
      ? ''
      : ` -f ${baseOf(file)}`;
    addStep({
      key: 'compose-services',
      section: 'services',
      title: `Start ${composeServices.map((s) => s.name).join(' and ')}`,
      detail: 'Starts only the supporting services from the compose file, in the background.',
      cwd: dir,
      commands: [
        all(
          `docker compose${fileArg} up -d ${composeServices.map((s) => s.composeService).join(' ')}`,
        ),
      ],
      basis: 'evidence',
      inferredReason: null,
      evidence: composeServices.flatMap((s) => s.evidence.filter((e) => e.path === file)),
    });
  }
  for (const s of services.filter((x) => !x.composeService)) {
    const def = SERVICES.find((d) => d.id === s.id)!;
    addStep({
      key: `service-${s.id}`,
      section: 'services',
      title: `Start ${s.name}`,
      detail: `A ${s.name} client library is a dependency, but no compose service starts ${s.name}. This command is one way to run it locally; check the connection settings the app expects.`,
      cwd: '',
      commands: [all(def.dockerRun)],
      basis: 'inferred',
      inferredReason: `Only the dependency shows that ${s.name} is needed; the command is a common default.`,
      evidence: s.evidence,
    });
    addRisk({
      key: s.id,
      kind: 'service_without_compose',
      severity: 'info',
      title: `${s.name} is needed but not provided`,
      detail: `A ${s.name} client is a dependency, but no compose file starts ${s.name}.`,
      suggestion: `Add a ${s.name} service to a compose file, or document how to get one.`,
      evidence: s.evidence,
    });
  }

  // ---- Ports, from run signals plus listen() calls in code.
  const portMap = new Map<string, { port: number; label: string; evidence: EvidenceRef[] }>();
  const addPort = (port: number, label: string, e: EvidenceRef) => {
    if (!(port > 0 && port < 65536)) return;
    const key = `${port}:${label}`;
    const entry = portMap.get(key) ?? { port, label, evidence: [] };
    if (!entry.evidence.some((x) => x.path === e.path && x.line === e.line)) entry.evidence.push(e);
    portMap.set(key, entry);
  };
  const composeHostPorts = new Map<string, { service: string; ev: EvidenceRef }[]>();
  for (const s of signalsAt('port')) {
    const port = Number(s.value);
    const b = baseOf(s.path).toLowerCase();
    let label: string;
    if (/compose/.test(b)) {
      label = `compose service "${s.name}"`;
      const key = `${s.path}:${port}`;
      const list = composeHostPorts.get(key) ?? [];
      if (s.name && !list.some((x) => x.service === s.name))
        list.push({ service: s.name, ev: ev(s.path, s.line, `service "${s.name}"`) });
      composeHostPorts.set(key, list);
    } else if (s.name === 'EXPOSE') label = 'Dockerfile EXPOSE';
    else if (s.name === 'server.port') label = 'Spring server.port';
    else if (s.name === 'dev server') label = 'dev server config';
    else label = `${s.name} in ${baseOf(s.path)}`;
    addPort(port, label, ev(s.path, s.line, label));
  }
  for (const f of input.files) {
    if (
      !/Script|TSX|JSX|Python|^Go$/.test(f.language ?? '') ||
      roleOf(f.path, f.kind) === 'test' ||
      SKIP_DIR.test(f.path)
    )
      continue;
    const text = input.readText(f.path);
    if (!text) continue;
    for (const m of text.matchAll(
      /\.listen\(\s*(\d{2,5})\b|\bPORT\b[^\n]{0,30}?(?:\|\||\?\?|,)\s*['"]?(\d{2,5})\b|ListenAndServe\(\s*"[^"]*:(\d{2,5})"/g,
    ))
      addPort(
        Number(m[1] ?? m[2] ?? m[3]),
        'port in code',
        ev(f.path, text.slice(0, m.index!).split('\n').length, 'port in code'),
      );
  }
  const ports = [...portMap.values()].sort(
    (a, b) => a.port - b.port || a.label.localeCompare(b.label),
  );
  for (const [key, list] of composeHostPorts) {
    if (list.length > 1)
      addRisk({
        key,
        kind: 'port_collision',
        severity: 'warning',
        title: `Port ${key.slice(key.lastIndexOf(':') + 1)} is published twice`,
        detail: `Compose services ${list.map((l) => `"${l.service}"`).join(' and ')} both publish this host port, so only one can start.`,
        suggestion: 'Give each service its own host port.',
        evidence: list.map((l) => l.ev),
      });
  }
  for (const s of services) {
    const clash = ports.filter(
      (p) => p.port === s.defaultPort && !p.label.startsWith('compose service'),
    );
    if (clash.length > 0)
      addRisk({
        key: `${s.id}:${s.defaultPort}`,
        kind: 'port_collision',
        severity: 'warning',
        title: `The app also uses ${s.name}'s port ${s.defaultPort}`,
        detail: `${clash.map((c) => c.label).join(', ')} uses port ${s.defaultPort}, which ${s.name} listens on by default.`,
        suggestion: 'Move the app to another port.',
        evidence: clash.flatMap((c) => c.evidence),
      });
  }

  // ---- Scripts: Windows compatibility and files they reference.
  for (const m of input.manifests) {
    if (m.ecosystem !== 'npm' || SKIP_DIR.test(m.path)) continue;
    for (const s of scriptsAt(m.path)) {
      const command = s.value ?? '';
      const problems = WINDOWS_PATTERNS.filter((p) => p.re.test(command));
      if (problems.length > 0)
        addRisk({
          key: `${m.path}:${s.name}`,
          kind: 'windows_incompatible',
          severity: 'warning',
          title: `"${s.name}" script may not work on Windows`,
          detail: `${problems.map((p) => p.why).join('; ')}. npm runs scripts with cmd.exe on Windows. Command: ${command}`,
          suggestion: `Use ${[...new Set(problems.map((p) => p.fix))].join(', ')}.`,
          evidence: [ev(m.path, s.line, `"${s.name}" script`)],
        });
      for (const raw of command.split(/\s+|&&|\|\||;|\|/)) {
        let token = raw.replace(/^['"]|['"]$/g, '');
        if (token.includes('=')) token = token.slice(token.indexOf('=') + 1);
        if (
          !/^(\.{0,2}\/)?[\w@./-]+\.(c?m?[jt]sx?|py|sh|json|ya?ml)$/.test(token) ||
          /[*${}]|:\/\//.test(token) ||
          token.startsWith('-')
        )
          continue;
        const resolved = joinPath(dirOf(m.path), token);
        if (
          !resolved ||
          BUILD_OUTPUT.test(resolved.slice(dirOf(m.path) ? dirOf(m.path).length + 1 : 0)) ||
          resolved.includes('node_modules/')
        )
          continue;
        if (!hasPath(resolved))
          addRisk({
            key: `${m.path}:${s.name}:${resolved}`,
            kind: 'missing_file',
            severity: 'warning',
            title: `"${s.name}" script refers to a missing file`,
            detail: `${token} (${resolved}) is not in the repository.`,
            suggestion: 'Fix the path, or commit the file.',
            evidence: [ev(m.path, s.line, `"${s.name}" script`)],
          });
      }
    }
  }

  // ---- Docker: the repository's own files, or a generated suggestion.
  const rootDockerfile = dockerfiles.sort((a, b) => depth(dirOf(a)) - depth(dirOf(b)))[0];
  const rootCompose = composeFiles[0];
  if (rootCompose) {
    const fileArg = /^(docker-compose|compose)\.ya?ml$/.test(baseOf(rootCompose))
      ? ''
      : ` -f ${baseOf(rootCompose)}`;
    addStep({
      key: 'compose',
      section: 'docker',
      title: 'Start everything with Docker Compose',
      detail: null,
      cwd: dirOf(rootCompose),
      commands: [all(`docker compose${fileArg} up --build`)],
      basis: 'evidence',
      inferredReason: null,
      evidence: [ev(rootCompose, null, 'compose file')],
    });
  }
  if (rootDockerfile) {
    const dir = dirOf(rootDockerfile);
    const exposed = signalsAt('port').filter(
      (s) => s.path === rootDockerfile && s.name === 'EXPOSE',
    );
    const name = input.repository.name.toLowerCase().replace(/[^a-z0-9_.-]+/g, '-');
    const fileArg = baseOf(rootDockerfile) === 'Dockerfile' ? '' : ` -f ${baseOf(rootDockerfile)}`;
    const portArgs = exposed.map((p) => ` -p ${p.value}:${p.value}`).join('');
    const envArg = exampleFile ? ' --env-file .env' : '';
    addStep({
      key: 'dockerfile',
      section: 'docker',
      title: 'Build and run the Docker image',
      detail: exposed.length
        ? null
        : 'The Dockerfile exposes no port; add -p host:container if the app serves one.',
      cwd: dir,
      commands: [
        all(`docker build${fileArg} -t ${name} .\ndocker run --rm${portArgs}${envArg} ${name}`),
      ],
      basis: 'evidence',
      inferredReason: null,
      evidence: [
        ev(rootDockerfile, null, 'Dockerfile'),
        ...exposed.map((p) => ev(p.path, p.line, 'EXPOSE')),
      ],
    });
    stacks.push({
      id: 'docker',
      name: 'Docker',
      tool: rootCompose ? 'docker compose' : 'docker',
      root: dir,
      basis: 'evidence',
      evidence: [ev(rootDockerfile, null, 'Dockerfile')],
    });
  } else if (rootCompose)
    stacks.push({
      id: 'docker',
      name: 'Docker',
      tool: 'docker compose',
      root: dirOf(rootCompose),
      basis: 'evidence',
      evidence: [ev(rootCompose, null, 'compose file')],
    });

  const generated = rootDockerfile
    ? null
    : generateDockerFiles(stacks, steps, ports, services, exampleFile, versionSources, input);

  // Steps keep their section order; within a section, the order they were found in.
  const order: SetupSection[] = [
    'prerequisites',
    'install',
    'configure',
    'services',
    'run',
    'build',
    'test',
    'docker',
  ];
  steps.sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section));
  risks.sort((a, b) => Number(a.severity === 'info') - Number(b.severity === 'info'));

  return {
    note: SETUP_GUIDE_NOTE,
    repository: input.repository,
    stacks,
    runtimes,
    steps,
    envVars,
    ports,
    services,
    likelyToBreak: risks,
    generated: generated ? { label: GENERATED_SUGGESTION_LABEL, files: generated } : null,
    envScanTruncated,
  };
}

const HEADER = '# Generated suggestion, not part of the repository. Review it before use.';

function generateDockerFiles(
  stacks: Stack[],
  steps: SetupStep[],
  ports: { port: number; label: string }[],
  services: Service[],
  envExample: string | undefined,
  versions: Map<RuntimeName, { value: string; ev: EvidenceRef }[]>,
  input: SetupInput,
): { filename: string; content: string }[] | null {
  const stack = stacks.find((s) => s.id !== 'docker');
  if (!stack) return null;
  const major = (runtime: RuntimeName, fallback: string) => {
    const v = versions.get(runtime)?.[0]?.value.match(/\d+(\.\d+)?/)?.[0];
    if (!v) return fallback;
    return runtime === 'python' || runtime === 'go' ? v : v.split('.')[0]!;
  };
  const appPort = ports.find((p) => !p.label.startsWith('compose'))?.port ?? null;
  const prefix = stack.root ? `${stack.root}/` : '';
  const runStep = steps.find(
    (s) => s.section === 'run' && s.cwd === stack.root && s.id.endsWith(':run'),
  );
  const runCmd = runStep?.commands.find((c) => c.os.includes('linux'))?.text ?? null;
  const toExec = (cmd: string) =>
    `CMD [${cmd
      .split(/\s+/)
      .map((p) => JSON.stringify(p))
      .join(', ')}]`;
  const lines: string[] = [HEADER];

  if (stack.id === 'node') {
    const tool = stack.tool;
    const lock = Object.keys(LOCKFILES).find(
      (f) =>
        input.files.some((x) => x.path === `${prefix}${f}`) ||
        input.omittedPaths.includes(`${prefix}${f}`),
    );
    const scripts = input.signals.filter(
      (s) => s.kind === 'script' && s.path === `${prefix}package.json`,
    );
    const has = (n: string) => scripts.some((s) => s.name === n);
    const install =
      tool === 'pnpm'
        ? 'pnpm install --frozen-lockfile'
        : tool === 'yarn'
          ? 'yarn install --frozen-lockfile'
          : tool === 'bun'
            ? 'bun install'
            : lock
              ? 'npm ci'
              : 'npm install';
    lines.push(
      `FROM node:${major('node', '22')}-slim`,
      'WORKDIR /app',
      ...(tool === 'pnpm' || tool === 'yarn' ? ['RUN corepack enable'] : []),
      `COPY package.json${lock ? ` ${lock}` : ''} ./`,
      `RUN ${install}`,
      'COPY . .',
      ...(has('build') ? [`RUN ${run(tool as NodeTool['tool'], 'build')}`] : []),
      'ENV NODE_ENV=production',
      ...(appPort ? [`EXPOSE ${appPort}`] : []),
      toExec(has('start') ? run(tool as NodeTool['tool'], 'start') : (runCmd ?? 'node index.js')),
    );
  } else if (stack.id === 'python') {
    const tool = stack.tool;
    const port = appPort ?? 8000;
    let cmd = (runCmd ?? 'python main.py').replace(/^(poetry|uv|pipenv) run /, '');
    if (/^uvicorn /.test(cmd))
      cmd = `${cmd.replace(' --reload', '')} --host 0.0.0.0 --port ${port}`;
    else if (/^flask /.test(cmd)) cmd = `${cmd} --host 0.0.0.0 --port ${port}`;
    else if (/manage\.py runserver/.test(cmd)) cmd = `${cmd} 0.0.0.0:${port}`;
    const req = input.files.find((f) => f.path === `${prefix}requirements.txt`);
    lines.push(
      `FROM python:${major('python', '3.12')}-slim`,
      'ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1',
      'WORKDIR /app',
    );
    if (tool === 'poetry')
      lines.push(
        'RUN pip install --no-cache-dir poetry && poetry config virtualenvs.create false',
        'COPY pyproject.toml poetry.lock* ./',
        'RUN poetry install --no-root --only main',
      );
    else if (tool === 'uv')
      lines.push(
        'RUN pip install --no-cache-dir uv',
        'COPY pyproject.toml uv.lock ./',
        'RUN uv pip install --system -r pyproject.toml',
      );
    else if (req)
      lines.push('COPY requirements.txt ./', 'RUN pip install --no-cache-dir -r requirements.txt');
    lines.push('COPY . .');
    if (tool === 'pip' && !req) lines.push('RUN pip install --no-cache-dir .');
    lines.push(`EXPOSE ${port}`, toExec(cmd));
  } else if (stack.id === 'java-maven' || stack.id === 'java-gradle') {
    const v = major('java', '21');
    const maven = stack.id === 'java-maven';
    lines.push(
      maven ? `FROM maven:3.9-eclipse-temurin-${v} AS build` : `FROM gradle:8-jdk${v} AS build`,
      'WORKDIR /app',
      'COPY . .',
      maven ? 'RUN mvn -B -DskipTests package' : 'RUN gradle build -x test --no-daemon',
      `FROM eclipse-temurin:${v}-jre`,
      'WORKDIR /app',
      maven
        ? 'COPY --from=build /app/target/*.jar app.jar'
        : 'COPY --from=build /app/build/libs/*.jar app.jar',
      `EXPOSE ${appPort ?? 8080}`,
      'CMD ["java", "-jar", "app.jar"]',
    );
  } else if (stack.id === 'go') {
    const pkg = runCmd?.replace(/^go run /, '') ?? '.';
    lines.push(
      `FROM golang:${major('go', '1.23')} AS build`,
      'WORKDIR /src',
      'COPY go.mod go.sum* ./',
      'RUN go mod download',
      'COPY . .',
      `RUN CGO_ENABLED=0 go build -o /out/app ${pkg}`,
      'FROM gcr.io/distroless/static-debian12',
      'COPY --from=build /out/app /app',
      ...(appPort ? [`EXPOSE ${appPort}`] : []),
      'ENTRYPOINT ["/app"]',
    );
  }

  const files = [{ filename: `${prefix}Dockerfile`, content: `${lines.join('\n')}\n` }];
  const hasCompose = input.files.some((f) =>
    /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/i.test(baseOf(f.path)),
  );
  if (!hasCompose) {
    const svcLines: string[] = [
      HEADER,
      'services:',
      '  app:',
      `    build: ${stack.root ? `./${stack.root}` : '.'}`,
    ];
    const port =
      stack.id === 'python'
        ? (appPort ?? 8000)
        : stack.id.startsWith('java')
          ? (appPort ?? 8080)
          : appPort;
    if (port) svcLines.push('    ports:', `      - "${port}:${port}"`);
    if (envExample)
      svcLines.push('    env_file:', `      - ${envExample.replace(/[^/]+$/, '.env')}`);
    const deps = services.filter((s) => SERVICE_IMAGES[s.id]);
    if (deps.length) svcLines.push('    depends_on:', ...deps.map((s) => `      - ${s.id}`));
    for (const s of deps) svcLines.push(...SERVICE_IMAGES[s.id]!);
    files.push({ filename: `${prefix}compose.yaml`, content: `${svcLines.join('\n')}\n` });
  }
  return files;
}

const SERVICE_IMAGES: Record<string, string[]> = {
  postgres: [
    '  postgres:',
    '    image: postgres:16',
    '    environment:',
    '      POSTGRES_PASSWORD: postgres',
    '    ports:',
    '      - "5432:5432"',
  ],
  mysql: [
    '  mysql:',
    '    image: mysql:8',
    '    environment:',
    '      MYSQL_ROOT_PASSWORD: mysql',
    '    ports:',
    '      - "3306:3306"',
  ],
  mongodb: ['  mongodb:', '    image: mongo:7', '    ports:', '      - "27017:27017"'],
  redis: ['  redis:', '    image: redis:7', '    ports:', '      - "6379:6379"'],
  rabbitmq: [
    '  rabbitmq:',
    '    image: rabbitmq:3-management',
    '    ports:',
    '      - "5672:5672"',
    '      - "15672:15672"',
  ],
  kafka: ['  kafka:', '    image: apache/kafka:3.8.0', '    ports:', '      - "9092:9092"'],
  elasticsearch: [
    '  elasticsearch:',
    '    image: elasticsearch:8.15.0',
    '    environment:',
    '      discovery.type: single-node',
    '      xpack.security.enabled: "false"',
    '    ports:',
    '      - "9200:9200"',
  ],
};
