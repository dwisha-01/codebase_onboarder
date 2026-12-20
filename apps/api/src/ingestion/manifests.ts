import { parse as parseToml } from 'smol-toml';

export type Ecosystem =
  'npm' | 'pypi' | 'maven' | 'gradle' | 'go' | 'cargo' | 'composer' | 'rubygems';
export type DependencyScope = 'runtime' | 'dev' | 'peer' | 'optional' | 'build' | 'test';

export interface DeclaredDependency {
  name: string;
  /** Version or constraint as written; null when none was given. */
  version: string | null;
  scope: DependencyScope;
}

export interface ManifestScript {
  name: string;
  command: string;
}

export interface ParsedManifest {
  path: string;
  ecosystem: Ecosystem;
  /** Package/module name the manifest declares, if any. */
  packageName: string | null;
  dependencies: DeclaredDependency[];
  scripts: ManifestScript[];
  /** npm/pnpm/yarn workspace globs, when declared. */
  workspaces: string[];
  /** Set when the file could not be parsed; the other fields are then empty. */
  error: string | null;
}

type Parser = (text: string) => Omit<ParsedManifest, 'path' | 'ecosystem' | 'error'>;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const asString = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function fromRecord(record: unknown, scope: DependencyScope): DeclaredDependency[] {
  if (!isObject(record)) return [];
  return Object.entries(record).map(([name, spec]) => ({
    name,
    version:
      typeof spec === 'string' ? spec : isObject(spec) ? (asString(spec.version) ?? null) : null,
    scope,
  }));
}

function scriptsFrom(record: unknown): ManifestScript[] {
  if (!isObject(record)) return [];
  return Object.entries(record)
    .map(([name, command]) => ({
      name,
      command:
        typeof command === 'string'
          ? command
          : isObject(command)
            ? JSON.stringify(command)
            : String(command),
    }))
    .filter((script) => script.command !== '');
}

const empty = () => ({ packageName: null, dependencies: [], scripts: [], workspaces: [] });

// --- npm --------------------------------------------------------------------
const parsePackageJson: Parser = (text) => {
  const json: unknown = JSON.parse(text);
  if (!isObject(json)) throw new Error('package.json is not a JSON object');
  const workspaces = Array.isArray(json.workspaces)
    ? json.workspaces
    : isObject(json.workspaces) && Array.isArray(json.workspaces.packages)
      ? json.workspaces.packages
      : [];
  return {
    packageName: asString(json.name),
    dependencies: [
      ...fromRecord(json.dependencies, 'runtime'),
      ...fromRecord(json.devDependencies, 'dev'),
      ...fromRecord(json.peerDependencies, 'peer'),
      ...fromRecord(json.optionalDependencies, 'optional'),
    ],
    scripts: scriptsFrom(json.scripts),
    workspaces: workspaces.filter((w): w is string => typeof w === 'string'),
  };
};

// --- Composer ---------------------------------------------------------------
const parseComposerJson: Parser = (text) => {
  const json: unknown = JSON.parse(text);
  if (!isObject(json)) throw new Error('composer.json is not a JSON object');
  const scripts = isObject(json.scripts)
    ? Object.entries(json.scripts).map(([name, value]) => ({
        name,
        command: Array.isArray(value) ? value.join(' && ') : String(value),
      }))
    : [];
  return {
    packageName: asString(json.name),
    dependencies: [
      ...fromRecord(json.require, 'runtime'),
      ...fromRecord(json['require-dev'], 'dev'),
    ],
    scripts,
    workspaces: [],
  };
};

// --- Python -----------------------------------------------------------------
/** "requests[socks]>=2.0 ; python_version<'3.8'" -> { name: "requests", version: ">=2.0" } */
export function parsePep508(spec: string): { name: string; version: string | null } | null {
  const withoutMarker = spec.split(';')[0]!.trim();
  const match =
    /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*(\(?\s*([<>=!~^].*?)\s*\)?)?\s*$/.exec(
      withoutMarker,
    );
  if (!match) return null;
  return { name: match[1]!, version: match[4]?.trim() || null };
}

const parseRequirementsTxt: Parser = (text) => {
  const dependencies: DeclaredDependency[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+#.*$/, '').trim();
    if (!line || line.startsWith('#') || line.startsWith('-')) continue; // comments, -r/-e/--index-url
    if (/^(git\+|https?:|file:)/.test(line)) continue; // direct URLs have no package name to resolve
    const parsed = parsePep508(line);
    if (parsed) dependencies.push({ ...parsed, scope: 'runtime' });
  }
  return { ...empty(), dependencies };
};

const parsePyprojectToml: Parser = (text) => {
  const toml = parseToml(text) as Json;
  const project = isObject(toml.project) ? toml.project : {};
  const tool = isObject(toml.tool) ? toml.tool : {};
  const poetry = isObject(tool.poetry) ? tool.poetry : {};
  const dependencies: DeclaredDependency[] = [];

  const pep508List = (list: unknown, scope: DependencyScope) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      const parsed = typeof item === 'string' ? parsePep508(item) : null;
      if (parsed) dependencies.push({ ...parsed, scope });
    }
  };
  pep508List(project.dependencies, 'runtime');
  if (isObject(project['optional-dependencies'])) {
    for (const list of Object.values(project['optional-dependencies']))
      pep508List(list, 'optional');
  }
  if (isObject(toml['dependency-groups'])) {
    for (const [group, list] of Object.entries(toml['dependency-groups']))
      pep508List(list, group === 'test' ? 'test' : 'dev');
  }

  // Poetry: [tool.poetry.dependencies], [tool.poetry.dev-dependencies], [tool.poetry.group.<g>.dependencies]
  const poetryDeps = (record: unknown, scope: DependencyScope) =>
    fromRecord(record, scope).filter((dep) => dep.name.toLowerCase() !== 'python');
  dependencies.push(
    ...poetryDeps(poetry.dependencies, 'runtime'),
    ...poetryDeps(poetry['dev-dependencies'], 'dev'),
  );
  if (isObject(poetry.group)) {
    for (const [group, value] of Object.entries(poetry.group)) {
      if (isObject(value))
        dependencies.push(...poetryDeps(value.dependencies, group === 'test' ? 'test' : 'dev'));
    }
  }
  if (isObject(toml['build-system'])) pep508List(toml['build-system'].requires, 'build');

  return {
    packageName: asString(project.name) ?? asString(poetry.name),
    dependencies,
    scripts: [...scriptsFrom(project.scripts), ...scriptsFrom(poetry.scripts)],
    workspaces: [],
  };
};

// --- Rust -------------------------------------------------------------------
const parseCargoToml: Parser = (text) => {
  const toml = parseToml(text) as Json;
  const pkg = isObject(toml.package) ? toml.package : {};
  const workspace = isObject(toml.workspace) ? toml.workspace : {};
  return {
    packageName: asString(pkg.name),
    dependencies: [
      ...fromRecord(toml.dependencies, 'runtime'),
      ...fromRecord(toml['dev-dependencies'], 'dev'),
      ...fromRecord(toml['build-dependencies'], 'build'),
      ...fromRecord(workspace.dependencies, 'runtime'),
    ],
    scripts: [],
    workspaces: Array.isArray(workspace.members)
      ? workspace.members.filter((m): m is string => typeof m === 'string')
      : [],
  };
};

// --- Go ---------------------------------------------------------------------
const parseGoMod: Parser = (text) => {
  const withoutComments = (line: string) => line.replace(/\/\/.*$/, '').trim();
  const dependencies: DeclaredDependency[] = [];
  let moduleName: string | null = null;
  let inRequire = false;
  for (const raw of text.split(/\r?\n/)) {
    const indirect = /\/\/\s*indirect/.test(raw);
    const line = withoutComments(raw);
    if (!line) continue;
    const moduleMatch = /^module\s+(\S+)/.exec(line);
    if (moduleMatch) {
      moduleName = moduleMatch[1]!.replace(/^"|"$/g, '');
      continue;
    }
    if (/^require\s*\($/.test(line)) {
      inRequire = true;
      continue;
    }
    if (inRequire && line === ')') {
      inRequire = false;
      continue;
    }
    const spec = inRequire ? line : /^require\s+(.+)$/.exec(line)?.[1];
    if (!spec) continue;
    const [name, version] = spec.split(/\s+/);
    if (name)
      dependencies.push({
        name,
        version: version ?? null,
        scope: indirect ? 'optional' : 'runtime',
      });
  }
  return { ...empty(), packageName: moduleName, dependencies };
};

// --- Maven ------------------------------------------------------------------
function xmlText(block: string, tag: string): string | null {
  const match = new RegExp(`<${tag}>\\s*([^<]*?)\\s*</${tag}>`).exec(block);
  return match ? match[1]! : null;
}

const parsePomXml: Parser = (text) => {
  // Drop comments and sections whose <dependency> entries are not direct project dependencies.
  let xml = text.replace(/<!--[\s\S]*?-->/g, '');
  for (const section of [
    'dependencyManagement',
    'build',
    'profiles',
    'reporting',
    'pluginRepositories',
  ]) {
    xml = xml.replace(new RegExp(`<${section}>[\\s\\S]*?</${section}>`, 'g'), '');
  }
  const withoutParent = xml.replace(/<parent>[\s\S]*?<\/parent>/, '');
  const dependencies: DeclaredDependency[] = [];
  for (const [, block] of xml.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
    const groupId = xmlText(block!, 'groupId');
    const artifactId = xmlText(block!, 'artifactId');
    if (!artifactId) continue;
    const scope = xmlText(block!, 'scope');
    const optional = xmlText(block!, 'optional') === 'true';
    dependencies.push({
      name: groupId ? `${groupId}:${artifactId}` : artifactId,
      version: xmlText(block!, 'version'),
      scope: optional
        ? 'optional'
        : scope === 'test'
          ? 'test'
          : scope === 'provided' || scope === 'system'
            ? 'build'
            : 'runtime',
    });
  }
  const projectGroup = xmlText(
    withoutParent.replace(/<dependencies>[\s\S]*?<\/dependencies>/g, ''),
    'groupId',
  );
  const projectArtifact = xmlText(
    withoutParent.replace(/<dependencies>[\s\S]*?<\/dependencies>/g, ''),
    'artifactId',
  );
  const modules = [...xml.matchAll(/<module>\s*([^<]+?)\s*<\/module>/g)].map((m) => m[1]!);
  return {
    packageName: projectArtifact
      ? projectGroup
        ? `${projectGroup}:${projectArtifact}`
        : projectArtifact
      : null,
    dependencies,
    scripts: [],
    workspaces: modules,
  };
};

// --- Gradle -----------------------------------------------------------------
const GRADLE_SCOPES: Record<string, DependencyScope> = {
  implementation: 'runtime',
  api: 'runtime',
  compile: 'runtime',
  runtimeOnly: 'runtime',
  runtime: 'runtime',
  compileOnly: 'build',
  annotationProcessor: 'build',
  kapt: 'build',
  ksp: 'build',
  classpath: 'build',
  testImplementation: 'test',
  testCompileOnly: 'test',
  testRuntimeOnly: 'test',
  androidTestImplementation: 'test',
  debugImplementation: 'dev',
};

const parseBuildGradle: Parser = (text) => {
  const source = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const dependencies: DeclaredDependency[] = [];
  const configurations = Object.keys(GRADLE_SCOPES).join('|');
  // implementation 'g:a:v'  |  implementation("g:a:v")  |  testImplementation(group: "g", name: "a", version: "v")
  const coordinate = new RegExp(
    `\\b(${configurations})\\s*\\(?\\s*(?:platform\\()?["']([^"':\\s]+):([^"':\\s]+)(?::([^"'\\s]+))?["']`,
    'g',
  );
  for (const match of source.matchAll(coordinate)) {
    dependencies.push({
      name: `${match[2]}:${match[3]}`,
      version: match[4] ?? null,
      scope: GRADLE_SCOPES[match[1]!]!,
    });
  }
  const mapStyle = new RegExp(
    `\\b(${configurations})\\s*\\(?\\s*group\\s*[:=]\\s*["']([^"']+)["']\\s*,\\s*name\\s*[:=]\\s*["']([^"']+)["'](?:\\s*,\\s*version\\s*[:=]\\s*["']([^"']+)["'])?`,
    'g',
  );
  for (const match of source.matchAll(mapStyle)) {
    dependencies.push({
      name: `${match[2]}:${match[3]}`,
      version: match[4] ?? null,
      scope: GRADLE_SCOPES[match[1]!]!,
    });
  }
  return { ...empty(), dependencies };
};

// --- Ruby -------------------------------------------------------------------
const parseGemfile: Parser = (text) => {
  const dependencies: DeclaredDependency[] = [];
  const groupStack: DependencyScope[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const group = /^group\s+(.+?)\s+do\b/.exec(line);
    if (group) {
      const names = group[1]!;
      groupStack.push(
        /:test\b/.test(names) && !/:development\b/.test(names)
          ? 'test'
          : /:development\b|:test\b/.test(names)
            ? 'dev'
            : 'runtime',
      );
      continue;
    }
    if (/^end\b/.test(line)) {
      groupStack.pop();
      continue;
    }
    const gem = /^gem\s+["']([^"']+)["'](?:\s*,\s*["']([^"']+)["'])?/.exec(line);
    if (gem) {
      const inlineGroup = /group:\s*(?:\[)?\s*:(development|test)/.exec(line)?.[1];
      const scope: DependencyScope =
        inlineGroup === 'test'
          ? 'test'
          : inlineGroup === 'development'
            ? 'dev'
            : (groupStack.at(-1) ?? 'runtime');
      dependencies.push({ name: gem[1]!, version: gem[2] ?? null, scope });
    }
  }
  return { ...empty(), dependencies };
};

// --- Dispatch ---------------------------------------------------------------
const PARSERS: { test: (lowerBase: string) => boolean; ecosystem: Ecosystem; parse: Parser }[] = [
  { test: (b) => b === 'package.json', ecosystem: 'npm', parse: parsePackageJson },
  { test: (b) => b === 'composer.json', ecosystem: 'composer', parse: parseComposerJson },
  {
    test: (b) => b === 'requirements.txt' || /^requirements[-_.].*\.txt$/.test(b),
    ecosystem: 'pypi',
    parse: parseRequirementsTxt,
  },
  { test: (b) => b === 'pyproject.toml', ecosystem: 'pypi', parse: parsePyprojectToml },
  { test: (b) => b === 'cargo.toml', ecosystem: 'cargo', parse: parseCargoToml },
  { test: (b) => b === 'go.mod', ecosystem: 'go', parse: parseGoMod },
  { test: (b) => b === 'pom.xml', ecosystem: 'maven', parse: parsePomXml },
  {
    test: (b) => b === 'build.gradle' || b === 'build.gradle.kts',
    ecosystem: 'gradle',
    parse: parseBuildGradle,
  },
  { test: (b) => b === 'gemfile', ecosystem: 'rubygems', parse: parseGemfile },
];

export function isManifestPath(posixPath: string): boolean {
  const base = posixPath.slice(posixPath.lastIndexOf('/') + 1).toLowerCase();
  return PARSERS.some((parser) => parser.test(base));
}

/** Parses one manifest. Never throws: a malformed file is returned with `error` set. */
export function parseManifest(posixPath: string, text: string): ParsedManifest | null {
  const base = posixPath.slice(posixPath.lastIndexOf('/') + 1).toLowerCase();
  const parser = PARSERS.find((candidate) => candidate.test(base));
  if (!parser) return null;
  try {
    const parsed = parser.parse(text.replace(/^\uFEFF/, ''));
    return { path: posixPath, ecosystem: parser.ecosystem, ...parsed, error: null };
  } catch (error) {
    return {
      path: posixPath,
      ecosystem: parser.ecosystem,
      ...empty(),
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
