import path from 'node:path';
import type { RunSignal } from '../analysis/run-signals.js';
import type { ParsedManifest } from '../ingestion/manifests.js';
import { dirOf } from './build.js';

const posix = path.posix;

export interface EntrySource {
  path: string;
  language: string | null;
  packageName: string | null;
  symbols: { name: string; kind: string; parent: string | null }[];
}

export interface EntryPointInput {
  filePaths: Set<string>;
  sources: EntrySource[];
  runSignals: RunSignal[];
  manifests: ParsedManifest[];
  /** Parsed package.json files: path -> JSON. */
  packageJsons: Map<string, Record<string, unknown>>;
}

const CODE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.go',
  '.rb',
  '.java',
];
const CONVENTIONAL =
  /^(index|main|server|app|cli)\.(ts|tsx|mts|js|jsx|mjs|cjs)$|^(main|app|cli|manage|wsgi|asgi|__main__)\.py$|^main\.go$/;
const FILE_TOKEN = /\.(?:[cm]?[jt]sx?|py|go|rb)$/;

const join = (...parts: string[]) => {
  const joined = posix.normalize(posix.join(...parts.filter(Boolean)));
  return joined === '.' ? '' : joined.replace(/^\.\//, '').replace(/\/$/, '');
};

/**
 * Detects entry points from evidence: package.json main/bin and scripts, Dockerfile/compose commands,
 * Python console scripts, `func main` in Go package main, Java `main` methods, and conventional file
 * names next to a manifest. Each entry point keeps every reason that pointed at it.
 */
export function detectEntryPoints(input: EntryPointInput): Map<string, string[]> {
  const entries = new Map<string, string[]>();
  const add = (file: string | null, reason: string) => {
    if (!file) return;
    const reasons = entries.get(file) ?? [];
    if (!reasons.includes(reason)) reasons.push(reason);
    entries.set(file, reasons);
  };

  /** Repository file for a path written relative to `base`: exact, extension guessing, index, dist -> src. */
  const resolveFile = (base: string, written: string): string | null => {
    const clean = written.replace(/^["']|["']$/g, '').replace(/^\.\//, '');
    if (!clean || clean.startsWith('-') || clean.includes('://')) return null;
    const target = join(base, clean);
    if (target.startsWith('..')) return null;
    const candidates = [
      target,
      target.replace(/(^|\/)(dist|build|lib|out)\//, '$1src/').replace(/\.(js|mjs|cjs)$/, ''),
    ];
    for (const candidate of candidates) {
      if (input.filePaths.has(candidate)) return candidate;
      const stem = candidate.replace(/\.(js|mjs|cjs|jsx)$/, '');
      for (const ext of CODE_EXTENSIONS) if (input.filePaths.has(stem + ext)) return stem + ext;
      for (const ext of CODE_EXTENSIONS)
        if (input.filePaths.has(join(candidate, `index${ext}`)))
          return join(candidate, `index${ext}`);
    }
    return null;
  };
  const resolvePythonModule = (base: string, module: string): string | null => {
    const rel = module.replace(/\./g, '/');
    for (const root of [base, join(base, 'src')]) {
      for (const candidate of [
        join(root, `${rel}.py`),
        join(root, rel, '__main__.py'),
        join(root, rel, '__init__.py'),
      ]) {
        if (input.filePaths.has(candidate)) return candidate;
      }
    }
    return null;
  };

  /** Files a shell command runs: `node server.js`, `python -m app.main`, `uvicorn app.main:app`, `go run ./cmd/api`. */
  const filesInCommand = (command: string, base: string): string[] => {
    const found: string[] = [];
    const tokens = command.split(/\s+|&&|\|\||;/).filter(Boolean);
    tokens.forEach((token, i) => {
      const previous = tokens[i - 1] ?? '';
      if (FILE_TOKEN.test(token.replace(/["']/g, ''))) {
        const file = resolveFile(base, token) ?? resolveFile('', token);
        if (file) found.push(file);
      } else if (previous === '-m' && /^[A-Za-z_][\w.]*$/.test(token)) {
        const file = resolvePythonModule(base, token);
        if (file) found.push(file);
      } else if (
        /^(uvicorn|gunicorn|hypercorn|daphne)$/.test(previous) ||
        (/^[A-Za-z_][\w.]*:[A-Za-z_]\w*$/.test(token) &&
          /uvicorn|gunicorn|hypercorn|daphne/.test(command))
      ) {
        const module = token.split(':')[0]!;
        if (/^[A-Za-z_][\w.]*$/.test(module)) {
          const file = resolvePythonModule(base, module);
          if (file) found.push(file);
        }
      } else if (previous === 'run' && tokens[i - 2] === 'go' && token.startsWith('.')) {
        const dir = join(base, token);
        const main = join(dir, 'main.go');
        if (input.filePaths.has(main)) found.push(main);
      }
    });
    return found;
  };

  // package.json: main / bin / module / exports "."
  for (const [file, json] of input.packageJsons) {
    const base = dirOf(file);
    for (const field of ['main', 'module']) {
      const value = json[field];
      if (typeof value === 'string')
        add(resolveFile(base, value), `package.json "${field}" (${file})`);
    }
    const bin = json.bin;
    if (typeof bin === 'string') add(resolveFile(base, bin), `package.json "bin" (${file})`);
    else if (bin && typeof bin === 'object') {
      for (const [name, value] of Object.entries(bin)) {
        if (typeof value === 'string')
          add(resolveFile(base, value), `package.json bin "${name}" (${file})`);
      }
    }
  }

  // Scripts and container commands.
  for (const signal of input.runSignals) {
    if (!signal.value) continue;
    const base = dirOf(signal.path);
    if (signal.kind === 'script') {
      for (const file of filesInCommand(signal.value, base))
        add(file, `npm script "${signal.name}": ${signal.value}`);
    } else if (signal.kind === 'docker_command' || signal.kind === 'compose_command') {
      for (const file of filesInCommand(
        signal.value.replace(/^(command|entrypoint):\s*/, ''),
        base,
      )) {
        add(
          file,
          `${signal.kind === 'docker_command' ? `Dockerfile ${signal.name}` : 'compose command'}: ${signal.value} (${signal.path})`,
        );
      }
    }
  }

  // Python console scripts: [project.scripts] name = "package.module:function"
  for (const manifest of input.manifests) {
    if (manifest.ecosystem !== 'pypi') continue;
    for (const script of manifest.scripts) {
      const module = script.command.split(':')[0]!;
      add(
        resolvePythonModule(dirOf(manifest.path), module),
        `console script "${script.name}" (${manifest.path})`,
      );
    }
  }

  // Language-level entry points.
  for (const source of input.sources) {
    if (
      source.language === 'Go' &&
      source.packageName === 'main' &&
      source.symbols.some((s) => s.name === 'main' && s.kind === 'function' && s.parent === null)
    ) {
      add(source.path, 'Go package main with func main()');
    }
    if (
      source.language === 'Java' &&
      source.symbols.some((s) => s.name === 'main' && s.kind === 'method')
    ) {
      add(source.path, 'Java class with a main method');
    }
  }

  // Conventional names in a project root (repository root or next to a manifest), or its src/ folder.
  const projectRoots = new Set<string>(['']);
  for (const manifest of input.manifests) projectRoots.add(dirOf(manifest.path));
  for (const file of input.filePaths) {
    const base = posix.basename(file);
    if (!CONVENTIONAL.test(base)) continue;
    const dir = dirOf(file);
    const parent = dirOf(dir);
    const inRoot =
      projectRoots.has(dir) || (posix.basename(dir) === 'src' && projectRoots.has(parent));
    const isGoCmd = base === 'main.go' && /(^|\/)cmd\/[^/]+$/.test(dir);
    if (base === '__main__.py' || inRoot || isGoCmd) add(file, 'conventional entry file name');
  }

  return entries;
}
