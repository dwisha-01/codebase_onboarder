import path from 'node:path';
import ts from 'typescript';
import type { ParsedManifest } from '../ingestion/manifests.js';
import type { ImportDecl, ParsedFile } from './types.js';
import {
  C_STDLIB_HEADERS,
  JAVA_STDLIB_PREFIXES,
  NODE_BUILTINS,
  normalizePythonDistribution,
  PYTHON_IMPORT_TO_DISTRIBUTION,
  PYTHON_STDLIB,
  RUST_STDLIB,
} from './stdlib.js';

const posix = path.posix;

export type ImportClassification = 'internal' | 'third_party' | 'standard_library' | 'unknown';

export interface ResolvedImport {
  classification: ImportClassification;
  /** Repository file (or directory, with a trailing "/") the import points to, for internal imports. */
  resolvedPath: string | null;
  /** Package name for third-party and standard-library imports. */
  packageName: string | null;
  /** Why an import is unknown, or how it was resolved when that is not obvious. */
  reason: string | null;
}

export interface RepoContext {
  /** Every file path in the repository (analyzed and omitted), forward slashes. */
  allPaths: Set<string>;
  /** Text of retained files (configs, package.json, sources). */
  textOf: (path: string) => string | null;
  manifests: ParsedManifest[];
  /** Parsed source files (used for Java package declarations). */
  parsed: Map<string, ParsedFile>;
}

interface AliasConfig {
  dir: string;
  baseUrl: string | null;
  paths: { pattern: string; targets: string[] }[];
}

interface WorkspacePackage {
  name: string;
  dir: string;
  entries: string[];
}

const JS_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.d.ts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
  '.json',
  '.vue',
  '.svelte',
];
const JS_TO_TS: Record<string, string[]> = {
  '.js': ['.ts', '.tsx'],
  '.jsx': ['.tsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
};

const dirOf = (p: string) => {
  const d = posix.dirname(p);
  return d === '.' ? '' : d;
};
const join = (...parts: string[]) => {
  const joined = posix.normalize(posix.join(...parts.filter((part) => part !== '')));
  return joined === '.' ? '' : joined.replace(/\/$/, '');
};
const escapes = (p: string) => p === '..' || p.startsWith('../') || posix.isAbsolute(p);

function npmPackageName(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!;
}

/**
 * Builds the indexes needed to resolve imports in one repository: directories, tsconfig/jsconfig
 * aliases, workspace packages, Go modules, Java packages, Python roots and declared dependencies.
 */
export class ImportResolver {
  private readonly directories = new Set<string>();
  private readonly aliasConfigs: AliasConfig[] = [];
  private readonly workspaces: WorkspacePackage[] = [];
  private readonly goModules: { module: string; dir: string }[] = [];
  private readonly javaClasses = new Map<string, string>();
  private readonly javaPackages = new Map<string, string>();
  private readonly pythonRoots: string[];
  private readonly declared: Record<string, Set<string>> = {};
  /** basename -> paths, so suffix lookups do not scan every file. */
  private readonly byBasename = new Map<string, string[]>();

  constructor(private readonly ctx: RepoContext) {
    for (const file of ctx.allPaths) {
      const base = posix.basename(file);
      const list = this.byBasename.get(base);
      if (list) list.push(file);
      else this.byBasename.set(base, [file]);
      let dir = dirOf(file);
      while (dir && !this.directories.has(dir)) {
        this.directories.add(dir);
        dir = dirOf(dir);
      }
    }
    this.loadAliasConfigs();
    for (const manifest of ctx.manifests) {
      const set = (this.declared[manifest.ecosystem] ??= new Set());
      for (const dep of manifest.dependencies)
        set.add(manifest.ecosystem === 'pypi' ? normalizePythonDistribution(dep.name) : dep.name);
      if (manifest.ecosystem === 'npm' && manifest.packageName)
        this.addWorkspace(manifest.packageName, dirOf(manifest.path));
      if (manifest.ecosystem === 'go' && manifest.packageName)
        this.goModules.push({ module: manifest.packageName, dir: dirOf(manifest.path) });
    }
    this.goModules.sort((a, b) => b.module.length - a.module.length);
    for (const [file, parsed] of ctx.parsed) {
      if (!file.endsWith('.java') || !parsed.packageName) continue;
      const className = posix.basename(file, '.java');
      this.javaClasses.set(`${parsed.packageName}.${className}`, file);
      if (!this.javaPackages.has(parsed.packageName))
        this.javaPackages.set(parsed.packageName, dirOf(file));
    }
    const pyRoots = new Set(['', 'src', 'lib', 'python']);
    for (const manifest of ctx.manifests) {
      if (manifest.ecosystem === 'pypi') {
        pyRoots.add(dirOf(manifest.path));
        pyRoots.add(join(dirOf(manifest.path), 'src'));
      }
    }
    this.pythonRoots = [...pyRoots].filter((root) => root === '' || this.directories.has(root));
  }

  // --- Index building -------------------------------------------------------

  private loadAliasConfigs(): void {
    for (const file of this.ctx.allPaths) {
      const base = posix.basename(file);
      if (base !== 'tsconfig.json' && base !== 'jsconfig.json') continue;
      const options = this.readCompilerOptions(file, 0);
      if (!options) continue;
      const dir = dirOf(file);
      const baseUrl =
        options.baseUrl !== undefined ? join(options.baseUrlFrom, options.baseUrl) : null;
      const pathsBase = baseUrl ?? options.pathsFrom ?? dir;
      const paths = Object.entries(options.paths ?? {}).map(([pattern, targets]) => ({
        pattern,
        targets: targets.map((target) => join(pathsBase, target)),
      }));
      this.aliasConfigs.push({ dir, baseUrl, paths });
    }
    // Deepest first, so the nearest config wins.
    this.aliasConfigs.sort((a, b) => b.dir.length - a.dir.length);
  }

  /** Reads compilerOptions, following relative `extends` (child settings win). */
  private readCompilerOptions(
    file: string,
    depth: number,
  ): {
    baseUrl?: string;
    baseUrlFrom: string;
    paths?: Record<string, string[]>;
    pathsFrom?: string;
  } | null {
    if (depth > 5) return null;
    const text = this.ctx.textOf(file);
    if (text === null) return null;
    const parsed = ts.parseConfigFileTextToJson(file, text);
    const config = parsed.config as
      | {
          extends?: string | string[];
          compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> };
        }
      | undefined;
    if (!config) return null;
    let inherited: ReturnType<ImportResolver['readCompilerOptions']> = null;
    const parents = typeof config.extends === 'string' ? [config.extends] : (config.extends ?? []);
    for (const parent of parents) {
      if (!parent.startsWith('.')) continue; // package configs (e.g. @tsconfig/node22) carry no repo paths
      let parentFile = join(dirOf(file), parent);
      if (!parentFile.endsWith('.json')) parentFile += '.json';
      inherited = this.readCompilerOptions(parentFile, depth + 1) ?? inherited;
    }
    const own = config.compilerOptions ?? {};
    return {
      baseUrl: own.baseUrl ?? inherited?.baseUrl,
      baseUrlFrom:
        own.baseUrl !== undefined ? dirOf(file) : (inherited?.baseUrlFrom ?? dirOf(file)),
      paths: own.paths ?? inherited?.paths,
      pathsFrom: own.paths !== undefined ? dirOf(file) : (inherited?.pathsFrom ?? undefined),
    };
  }

  private addWorkspace(name: string, dir: string): void {
    const entries: string[] = [];
    const text = this.ctx.textOf(join(dir, 'package.json'));
    if (text !== null) {
      try {
        const json = JSON.parse(text) as Record<string, unknown>;
        const pick = (value: unknown): void => {
          if (typeof value === 'string') entries.push(value);
          else if (value && typeof value === 'object') {
            const record = value as Record<string, unknown>;
            for (const key of ['source', 'import', 'module', 'default', 'types', 'require', 'node'])
              pick(record[key]);
            if ('.' in record) pick(record['.']);
          }
        };
        for (const key of ['source', 'exports', 'module', 'main', 'types', 'typings'])
          pick(json[key]);
      } catch {
        // A malformed package.json was already reported by the manifest parser.
      }
    }
    entries.push('src/index', 'index');
    this.workspaces.push({ name, dir, entries });
  }

  // --- Helpers --------------------------------------------------------------

  private exists(p: string): boolean {
    return this.ctx.allPaths.has(p);
  }

  /** TypeScript-style file resolution: exact, extension guessing, .js -> .ts, and index files. */
  private resolveJsFile(target: string): string | null {
    if (this.exists(target)) return target;
    const ext = posix.extname(target);
    for (const replacement of JS_TO_TS[ext] ?? []) {
      const candidate = target.slice(0, -ext.length) + replacement;
      if (this.exists(candidate)) return candidate;
    }
    for (const extension of JS_EXTENSIONS)
      if (this.exists(target + extension)) return target + extension;
    for (const extension of JS_EXTENSIONS) {
      const index = join(target, `index${extension}`);
      if (this.exists(index)) return index;
    }
    return null;
  }

  /** A file whose path equals `suffix` or ends with `/suffix`. */
  private findBySuffix(suffix: string): string | null {
    const candidates = this.byBasename.get(posix.basename(suffix)) ?? [];
    return candidates.find((file) => file === suffix || file.endsWith(`/${suffix}`)) ?? null;
  }

  private internal(resolvedPath: string, reason: string | null = null): ResolvedImport {
    return { classification: 'internal', resolvedPath, packageName: null, reason };
  }

  private unknown(reason: string, packageName: string | null = null): ResolvedImport {
    return { classification: 'unknown', resolvedPath: null, packageName, reason };
  }

  // --- Public API -------------------------------------------------------------

  resolve(fromPath: string, language: string | null, decl: ImportDecl): ResolvedImport {
    switch (language) {
      case 'TypeScript':
      case 'JavaScript':
      case 'Vue':
      case 'Svelte':
        return this.resolveJs(fromPath, decl.specifier);
      case 'Python':
        return this.resolvePython(fromPath, decl.specifier);
      case 'Go':
        return this.resolveGo(decl.specifier);
      case 'Java':
        return this.resolveJava(decl);
      case 'Rust':
        return this.resolveRust(fromPath, decl.specifier);
      case 'Ruby':
        return this.resolveRuby(fromPath, decl);
      case 'C':
      case 'C++':
        return this.resolveC(fromPath, decl.specifier);
      default:
        return this.resolveGeneric(fromPath, decl.specifier);
    }
  }

  private resolveJs(fromPath: string, specifier: string): ResolvedImport {
    const bare = specifier.replace(/^node:/, '');
    if (
      specifier.startsWith('node:') ||
      NODE_BUILTINS.has(bare) ||
      NODE_BUILTINS.has(bare.split('/')[0]!)
    ) {
      return {
        classification: 'standard_library',
        resolvedPath: null,
        packageName: specifier.startsWith('node:') ? specifier : bare.split('/')[0]!,
        reason: null,
      };
    }
    if (
      specifier === '.' ||
      specifier === '..' ||
      specifier.startsWith('./') ||
      specifier.startsWith('../')
    ) {
      const target = join(dirOf(fromPath), specifier);
      if (escapes(target)) return this.unknown('relative import points outside the repository');
      const resolved = this.resolveJsFile(target);
      return resolved
        ? this.internal(resolved)
        : this.unknown('relative import target not found in the repository');
    }
    if (specifier.startsWith('/')) return this.unknown('absolute path import');

    // tsconfig/jsconfig "paths" and "baseUrl" from the nearest config above the importing file.
    for (const config of this.aliasConfigs) {
      if (config.dir !== '' && fromPath !== config.dir && !fromPath.startsWith(`${config.dir}/`))
        continue;
      for (const { pattern, targets } of config.paths) {
        const star = pattern.indexOf('*');
        let captured: string | null = null;
        if (star === -1) captured = pattern === specifier ? '' : null;
        else {
          const prefix = pattern.slice(0, star);
          const suffix = pattern.slice(star + 1);
          if (
            specifier.startsWith(prefix) &&
            specifier.endsWith(suffix) &&
            specifier.length >= prefix.length + suffix.length
          ) {
            captured = specifier.slice(prefix.length, specifier.length - suffix.length);
          }
        }
        if (captured === null) continue;
        for (const target of targets) {
          const resolved = this.resolveJsFile(target.replace('*', captured));
          if (resolved) return this.internal(resolved, `alias "${pattern}"`);
        }
      }
      if (config.baseUrl !== null) {
        const resolved = this.resolveJsFile(join(config.baseUrl, specifier));
        if (resolved) return this.internal(resolved, 'baseUrl');
      }
      break; // only the nearest config applies
    }

    // Workspace packages (monorepo package.json "name" -> folder).
    const packageName = npmPackageName(specifier);
    const workspace = this.workspaces.find((w) => w.name === packageName);
    if (workspace) {
      const subpath = specifier.slice(packageName.length).replace(/^\//, '');
      const candidates = subpath
        ? [join(workspace.dir, subpath), join(workspace.dir, 'src', subpath)]
        : workspace.entries.flatMap((entry) => {
            const full = join(workspace.dir, entry);
            const fromDist = full
              .replace(/(^|\/)(dist|build|lib|out)\//, '$1src/')
              .replace(/\.(d\.ts|js|mjs|cjs)$/, '');
            return [full, fromDist];
          });
      for (const candidate of candidates) {
        const resolved = this.resolveJsFile(candidate);
        if (resolved) return this.internal(resolved, `workspace package ${packageName}`);
      }
      return {
        classification: 'internal',
        resolvedPath: join(workspace.dir, 'package.json'),
        packageName,
        reason: 'workspace package entry file not found',
      };
    }

    if (this.declared.npm?.has(packageName)) {
      return { classification: 'third_party', resolvedPath: null, packageName, reason: null };
    }
    return this.unknown('package not declared in any package.json', packageName);
  }

  private resolvePython(fromPath: string, specifier: string): ResolvedImport {
    const findModule = (base: string, modulePath: string): string | null => {
      const rel = modulePath.replace(/\./g, '/');
      const target = join(base, rel);
      if (this.exists(`${target}.py`)) return `${target}.py`;
      if (this.exists(join(target, '__init__.py'))) return join(target, '__init__.py');
      if (target && this.directories.has(target)) return `${target}/`; // namespace package
      return null;
    };

    if (specifier.startsWith('.')) {
      const dots = /^\.+/.exec(specifier)![0].length;
      let base = dirOf(fromPath);
      for (let i = 1; i < dots; i++) base = dirOf(base);
      const rest = specifier.slice(dots);
      if (!rest) {
        const init = join(base, '__init__.py');
        return this.internal(this.exists(init) ? init : `${base}/`);
      }
      const found = findModule(base, rest);
      return found
        ? this.internal(found)
        : this.unknown('relative module not found in the repository');
    }

    const top = specifier.split('.')[0]!;
    for (const root of this.pythonRoots) {
      const found = findModule(root, specifier);
      if (found) return this.internal(found);
    }
    if (PYTHON_STDLIB.has(top))
      return {
        classification: 'standard_library',
        resolvedPath: null,
        packageName: top,
        reason: null,
      };
    const distribution = normalizePythonDistribution(
      PYTHON_IMPORT_TO_DISTRIBUTION[top.toLowerCase()] ?? top,
    );
    const declared = this.declared.pypi;
    if (
      declared &&
      (declared.has(distribution) ||
        [...declared].some((d) => d === normalizePythonDistribution(top)))
    ) {
      return {
        classification: 'third_party',
        resolvedPath: null,
        packageName: distribution,
        reason: null,
      };
    }
    return this.unknown('module not found in the repository and not declared as a dependency', top);
  }

  private resolveGo(specifier: string): ResolvedImport {
    for (const { module, dir } of this.goModules) {
      if (specifier === module || specifier.startsWith(`${module}/`)) {
        const packageDir = join(dir, specifier.slice(module.length).replace(/^\//, ''));
        return packageDir === '' || this.directories.has(packageDir)
          ? this.internal(packageDir === '' ? '/' : `${packageDir}/`)
          : this.unknown(`package directory "${packageDir}" not found in module ${module}`);
      }
    }
    if (!specifier.split('/')[0]!.includes('.')) {
      return {
        classification: 'standard_library',
        resolvedPath: null,
        packageName: specifier,
        reason: null,
      };
    }
    const declared = [...(this.declared.go ?? [])].find(
      (dep) => specifier === dep || specifier.startsWith(`${dep}/`),
    );
    if (declared)
      return {
        classification: 'third_party',
        resolvedPath: null,
        packageName: declared,
        reason: null,
      };
    return this.unknown('module not required in go.mod', specifier);
  }

  private resolveJava(decl: ImportDecl): ResolvedImport {
    const specifier = decl.specifier;
    const isWildcard = decl.bindings.some((b) => b.local === '*');
    if (
      JAVA_STDLIB_PREFIXES.some(
        (prefix) => specifier === prefix.replace(/\.$/, '') || specifier.startsWith(prefix),
      )
    ) {
      return {
        classification: 'standard_library',
        resolvedPath: null,
        packageName: specifier.split('.').slice(0, 2).join('.'),
        reason: null,
      };
    }
    if (isWildcard) {
      const dir = this.javaPackages.get(specifier);
      if (dir !== undefined) return this.internal(`${dir}/`);
    }
    // Class (possibly nested: a.b.Outer.Inner): drop trailing segments until a file matches.
    const segments = specifier.split('.');
    while (segments.length > 1) {
      const fqn = segments.join('.');
      const byPackage = this.javaClasses.get(fqn);
      if (byPackage) return this.internal(byPackage);
      const bySuffix = this.findBySuffix(`${segments.join('/')}.java`);
      if (bySuffix) return this.internal(bySuffix);
      segments.pop();
    }
    const groups = [...(this.declared.maven ?? []), ...(this.declared.gradle ?? [])].map(
      (dep) => dep.split(':')[0]!,
    );
    const group = groups.find((g) => specifier === g || specifier.startsWith(`${g}.`));
    if (group)
      return {
        classification: 'third_party',
        resolvedPath: null,
        packageName: group,
        reason: null,
      };
    return this.unknown(
      'class not found in the repository and no declared dependency matches its package',
      specifier.split('.').slice(0, 2).join('.'),
    );
  }

  private resolveRust(fromPath: string, specifier: string): ResolvedImport {
    const [head, ...rest] = specifier.split('::');
    if (!specifier.includes('::')) {
      // `mod name;` -> sibling name.rs or name/mod.rs
      const dir = dirOf(fromPath);
      for (const candidate of [join(dir, `${specifier}.rs`), join(dir, specifier, 'mod.rs')]) {
        if (this.exists(candidate)) return this.internal(candidate);
      }
    }
    if (RUST_STDLIB.has(head!))
      return {
        classification: 'standard_library',
        resolvedPath: null,
        packageName: head!,
        reason: null,
      };
    if (head === 'crate' || head === 'self' || head === 'super') {
      const crateRoot = fromPath.includes('/src/')
        ? fromPath.slice(0, fromPath.indexOf('/src/') + 4)
        : 'src';
      for (let n = rest.length; n > 0; n--) {
        const modulePath = join(crateRoot, ...rest.slice(0, n));
        for (const candidate of [`${modulePath}.rs`, join(modulePath, 'mod.rs')])
          if (this.exists(candidate)) return this.internal(candidate);
      }
      return this.unknown('crate module file not found');
    }
    const crate = head!.replace(/-/g, '_');
    if ([...(this.declared.cargo ?? [])].some((dep) => dep.replace(/-/g, '_') === crate)) {
      return {
        classification: 'third_party',
        resolvedPath: null,
        packageName: head!,
        reason: null,
      };
    }
    return this.unknown('crate not declared in Cargo.toml', head!);
  }

  private resolveRuby(fromPath: string, decl: ImportDecl): ResolvedImport {
    const specifier = decl.specifier;
    const relative = specifier.startsWith('.'); // require_relative paths are prefixed with ./ by the parser
    const base = relative ? dirOf(fromPath) : '';
    for (const root of relative ? [base] : ['lib', 'app', '']) {
      const target = join(root, specifier);
      for (const candidate of [target, `${target}.rb`])
        if (this.exists(candidate)) return this.internal(candidate);
    }
    if ([...(this.declared.rubygems ?? [])].includes(specifier.split('/')[0]!)) {
      return {
        classification: 'third_party',
        resolvedPath: null,
        packageName: specifier.split('/')[0]!,
        reason: null,
      };
    }
    return this.unknown('not found in the repository or Gemfile', specifier.split('/')[0]!);
  }

  private resolveC(fromPath: string, specifier: string): ResolvedImport {
    const local = join(dirOf(fromPath), specifier);
    if (this.exists(local)) return this.internal(local);
    const bySuffix = this.findBySuffix(specifier);
    if (bySuffix) return this.internal(bySuffix);
    if (C_STDLIB_HEADERS.has(specifier))
      return {
        classification: 'standard_library',
        resolvedPath: null,
        packageName: specifier,
        reason: null,
      };
    return this.unknown('header not found in the repository', specifier);
  }

  /** Other languages: relative paths, or dotted/backslashed names matched against file paths. */
  private resolveGeneric(fromPath: string, specifier: string): ResolvedImport {
    if (specifier.startsWith('.')) {
      const target = join(dirOf(fromPath), specifier);
      if (!escapes(target) && this.exists(target)) return this.internal(target);
    }
    const asPath = specifier.replace(/[\\.]/g, '/').replace(/^\/+/, '');
    const last = asPath.split('/').pop() ?? '';
    for (const [base, files] of this.byBasename) {
      if (base.replace(/\.[^.]+$/, '') !== last) continue;
      for (const file of files) {
        const withoutExt = file.replace(/\.[^./]+$/, '');
        if (withoutExt === asPath || withoutExt.endsWith(`/${asPath}`)) return this.internal(file);
      }
    }
    return this.unknown('could not be matched to a repository file');
  }
}
