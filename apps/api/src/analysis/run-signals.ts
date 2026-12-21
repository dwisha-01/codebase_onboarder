import { parse as parseToml } from 'smol-toml';
import type { ParsedManifest } from '../ingestion/manifests.js';

export type RunSignalKind =
  | 'script'
  | 'docker_command'
  | 'docker_base_image'
  | 'compose_command'
  | 'env_key'
  | 'readme_command'
  | 'runtime_version'
  | 'port';

/** A hint about how the project is run, with the file and line it came from. */
export interface RunSignal {
  kind: RunSignalKind;
  /** Script name, runtime ("node", "python", "java", "go"), env key, service name... */
  name: string | null;
  value: string | null;
  path: string;
  line: number | null;
}

const base = (p: string) => p.slice(p.lastIndexOf('/') + 1).toLowerCase();

/** Files whose text run-signal extraction needs. */
export function isRunSignalSource(path: string): boolean {
  const b = base(path);
  return (
    b === 'package.json' ||
    /^(dockerfile|containerfile)(\..+)?$/.test(b) ||
    b.endsWith('.dockerfile') ||
    /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/.test(b) ||
    /^\.env\.(example|sample|template|dist|defaults)$|^env\.example$/.test(b) ||
    /^readme(\.(md|markdown|rst|txt))?$/.test(b) ||
    [
      '.nvmrc',
      '.node-version',
      '.python-version',
      'runtime.txt',
      'pyproject.toml',
      'pom.xml',
      'build.gradle',
      'build.gradle.kts',
      'go.mod',
    ].includes(b) ||
    /^application(-[\w-]+)?\.(properties|ya?ml)$/.test(b) ||
    /^(vite|webpack|next|nuxt|astro)\.config\.(js|cjs|mjs|ts|mts|cts)$/.test(b)
  );
}

function lineOfMatch(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

function lineOf(text: string, needle: string | RegExp, from = 0): number | null {
  if (typeof needle === 'string') {
    const index = text.indexOf(needle, from);
    return index === -1 ? null : lineOfMatch(text, index);
  }
  const re = new RegExp(
    needle.source,
    needle.flags.includes('g') ? needle.flags : `${needle.flags}g`,
  );
  re.lastIndex = from;
  const match = re.exec(text);
  return match ? lineOfMatch(text, match.index) : null;
}

/** Joins Dockerfile continuation lines ("\" at end of line), keeping the first line number. */
function dockerInstructions(text: string): { line: number; instruction: string; args: string }[] {
  const out: { line: number; instruction: string; args: string }[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let current = lines[i]!;
    const start = i + 1;
    if (/^\s*#/.test(current) || !current.trim()) continue;
    while (current.trimEnd().endsWith('\\') && i + 1 < lines.length) {
      current = `${current.trimEnd().slice(0, -1)} ${lines[++i]!.trim()}`;
    }
    const match = /^\s*([A-Za-z]+)\s+(.*)$/.exec(current);
    if (match)
      out.push({ line: start, instruction: match[1]!.toUpperCase(), args: match[2]!.trim() });
  }
  return out;
}

/** `["node", "server.js"]` -> `node server.js`; shell form is returned as written. */
function dockerCommand(args: string): string {
  if (args.startsWith('[')) {
    try {
      const parts = JSON.parse(args) as unknown;
      if (Array.isArray(parts)) return parts.map(String).join(' ');
    } catch {
      // Not valid JSON: keep the raw form.
    }
  }
  return args;
}

const README_SHELL_LANGS = new Set([
  'sh',
  'bash',
  'shell',
  'console',
  'zsh',
  'powershell',
  'ps1',
  'pwsh',
  'cmd',
  'bat',
  'shell-session',
  'terminal',
]);
const MAX_README_COMMANDS = 50;

export function extractRunSignals(
  files: { path: string; text: string }[],
  manifests: ParsedManifest[],
): RunSignal[] {
  const signals: RunSignal[] = [];
  const add = (signal: RunSignal) => signals.push(signal);
  const textByPath = new Map(files.map((f) => [f.path, f.text]));

  // package.json scripts (already parsed in Phase 2) with their line numbers.
  for (const manifest of manifests) {
    if (manifest.ecosystem !== 'npm') continue;
    const text = textByPath.get(manifest.path) ?? '';
    const scriptsAt = text.indexOf('"scripts"');
    for (const script of manifest.scripts) {
      add({
        kind: 'script',
        name: script.name,
        value: script.command,
        path: manifest.path,
        line: scriptsAt === -1 ? null : lineOf(text, `"${script.name}"`, scriptsAt),
      });
    }
  }

  for (const { path, text } of files) {
    const b = base(path);

    if (b === 'package.json') {
      try {
        const json = JSON.parse(text.replace(/^\uFEFF/, '')) as {
          engines?: Record<string, unknown>;
          packageManager?: unknown;
        };
        for (const [runtime, value] of Object.entries(json.engines ?? {})) {
          if (typeof value === 'string')
            add({
              kind: 'runtime_version',
              name: runtime,
              value,
              path,
              line: lineOf(text, /"engines"/),
            });
        }
        if (typeof json.packageManager === 'string')
          add({
            kind: 'runtime_version',
            name: 'packageManager',
            value: json.packageManager,
            path,
            line: lineOf(text, '"packageManager"'),
          });
      } catch {
        // Malformed package.json is reported by the manifest parser.
      }
    } else if (b === '.nvmrc' || b === '.node-version') {
      const value = text
        .split(/\r?\n/)
        .find((l) => l.trim() && !l.trim().startsWith('#'))
        ?.trim();
      if (value) add({ kind: 'runtime_version', name: 'node', value, path, line: 1 });
    } else if (b === '.python-version') {
      const value = text
        .split(/\r?\n/)
        .find((l) => l.trim())
        ?.trim();
      if (value) add({ kind: 'runtime_version', name: 'python', value, path, line: 1 });
    } else if (b === 'runtime.txt') {
      const match = /python-([\d.]+)/.exec(text);
      if (match)
        add({
          kind: 'runtime_version',
          name: 'python',
          value: match[1]!,
          path,
          line: lineOf(text, match[0]),
        });
    } else if (b === 'pyproject.toml') {
      try {
        const toml = parseToml(text) as {
          project?: { 'requires-python'?: string };
          tool?: { poetry?: { dependencies?: { python?: unknown } } };
        };
        const requires = toml.project?.['requires-python'];
        if (typeof requires === 'string')
          add({
            kind: 'runtime_version',
            name: 'python',
            value: requires,
            path,
            line: lineOf(text, 'requires-python'),
          });
        const poetryPython = toml.tool?.poetry?.dependencies?.python;
        if (typeof poetryPython === 'string')
          add({
            kind: 'runtime_version',
            name: 'python',
            value: poetryPython,
            path,
            line: lineOf(text, /^\s*python\s*=/m),
          });
      } catch {
        // Invalid TOML is reported by the manifest parser.
      }
    } else if (b === 'go.mod') {
      const match = /^go\s+(\d+(?:\.\d+)*)/m.exec(text);
      if (match)
        add({
          kind: 'runtime_version',
          name: 'go',
          value: match[1]!,
          path,
          line: lineOfMatch(text, match.index),
        });
    } else if (b === 'pom.xml') {
      const xml = text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
      for (const tag of [
        'java.version',
        'maven.compiler.release',
        'maven.compiler.source',
        'maven.compiler.target',
        'release',
      ]) {
        const match = new RegExp(
          `<${tag.replace(/\./g, '\\.')}>\\s*([^<\\s]+)\\s*</${tag.replace(/\./g, '\\.')}>`,
        ).exec(xml);
        if (match) {
          add({
            kind: 'runtime_version',
            name: 'java',
            value: match[1]!,
            path,
            line: lineOfMatch(xml, match.index),
          });
          break;
        }
      }
    } else if (b === 'build.gradle' || b === 'build.gradle.kts') {
      const patterns = [
        /JavaLanguageVersion\.of\(\s*(\d+)\s*\)/,
        /jvmToolchain\(\s*(\d+)\s*\)/,
        /sourceCompatibility\s*=\s*(?:JavaVersion\.VERSION_)?['"]?([\d_.]+)['"]?/,
      ];
      for (const pattern of patterns) {
        const match = pattern.exec(text);
        if (match) {
          add({
            kind: 'runtime_version',
            name: 'java',
            value: match[1]!.replace(/_/g, '.'),
            path,
            line: lineOfMatch(text, match.index),
          });
          break;
        }
      }
    } else if (/^(dockerfile|containerfile)(\..+)?$/.test(b) || b.endsWith('.dockerfile')) {
      for (const { line, instruction, args } of dockerInstructions(text)) {
        if (instruction === 'CMD' || instruction === 'ENTRYPOINT')
          add({
            kind: 'docker_command',
            name: instruction,
            value: dockerCommand(args),
            path,
            line,
          });
        else if (instruction === 'FROM')
          add({
            kind: 'docker_base_image',
            name: null,
            value: args.replace(/\s+AS\s+\S+$/i, ''),
            path,
            line,
          });
        else if (instruction === 'EXPOSE') {
          for (const port of args.split(/\s+/)) {
            const number = /^(\d+)/.exec(port)?.[1];
            if (number) add({ kind: 'port', name: 'EXPOSE', value: number, path, line });
          }
        }
      }
    } else if (/^(docker-)?compose(\.[\w-]+)?\.ya?ml$/.test(b)) {
      extractComposeSignals(path, text, add);
    } else if (/^\.env\.(example|sample|template|dist|defaults)$|^env\.example$/.test(b)) {
      text.split(/\r?\n/).forEach((raw, index) => {
        const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(raw);
        if (!match) return;
        // Keys only: values in committed env files may be real secrets.
        add({ kind: 'env_key', name: match[1]!, value: null, path, line: index + 1 });
        const value = match[2]!.replace(/^["']|["']$/g, '').trim();
        if (/PORT$/i.test(match[1]!) && /^\d{2,5}$/.test(value))
          add({ kind: 'port', name: match[1]!, value, path, line: index + 1 });
      });
    } else if (/^readme(\.(md|markdown))?$/.test(b)) {
      extractReadmeCommands(path, text, add);
    } else if (/^application(-[\w-]+)?\.properties$/.test(b)) {
      const match = /^\s*server\.port\s*[=:]\s*(\d+)/m.exec(text);
      if (match)
        add({
          kind: 'port',
          name: 'server.port',
          value: match[1]!,
          path,
          line: lineOfMatch(text, match.index),
        });
    } else if (/^application(-[\w-]+)?\.ya?ml$/.test(b)) {
      const match = /^server:\s*\n(?:[ \t]+.*\n)*?[ \t]+port:\s*(\d+)/m.exec(text);
      if (match)
        add({
          kind: 'port',
          name: 'server.port',
          value: match[1]!,
          path,
          line: lineOfMatch(text, match.index + match[0].lastIndexOf('port')),
        });
    } else if (/\.config\.(js|cjs|mjs|ts|mts|cts)$/.test(b)) {
      for (const match of text.matchAll(/\bport\s*:\s*(\d{2,5})\b/g)) {
        add({
          kind: 'port',
          name: 'dev server',
          value: match[1]!,
          path,
          line: lineOfMatch(text, match.index),
        });
      }
    }
  }
  return signals;
}

/** Compose port entry ("3000", "8080:3000", "127.0.0.1:8080:3000/tcp") -> published host port and mapping. */
function composePort(entry: string): { host: string; mapping: string } | null {
  const clean = entry
    .replace(/["']/g, '')
    .replace(/\/(tcp|udp)$/, '')
    .trim();
  if (!/^[\d.:-]+$/.test(clean)) return null;
  const parts = clean.split(':');
  const host = parts.length >= 2 ? parts[parts.length - 2]! : parts[0]!;
  const port = /^(\d+)/.exec(host)?.[1];
  return port ? { host: port, mapping: clean } : null;
}

/** Minimal YAML reading for compose files: service names, command/entrypoint, and published ports. */
function extractComposeSignals(path: string, text: string, add: (signal: RunSignal) => void): void {
  const lines = text.split(/\r?\n/);
  let inServices = false;
  let serviceIndent = -1;
  let service: string | null = null;
  let portsIndent = -1;
  lines.forEach((raw, index) => {
    if (!raw.trim() || raw.trim().startsWith('#')) return;
    const indent = raw.length - raw.trimStart().length;
    const lineNo = index + 1;
    if (indent === 0) {
      inServices = /^services:\s*$/.test(raw);
      service = null;
      serviceIndent = -1;
      portsIndent = -1;
      return;
    }
    if (!inServices) return;
    if (serviceIndent === -1 || indent === serviceIndent) {
      const match = /^\s*([A-Za-z0-9_.-]+):\s*$/.exec(raw);
      if (match) {
        serviceIndent = indent;
        service = match[1]!;
        portsIndent = -1;
        return;
      }
    }
    if (portsIndent !== -1 && indent <= portsIndent) portsIndent = -1;
    const keyMatch = /^\s*(command|entrypoint|ports):\s*(.*)$/.exec(raw);
    if (keyMatch) {
      const [, key, rest] = keyMatch;
      if (key === 'ports') {
        portsIndent = indent;
        // Inline list: ports: ["8080:3000", "9229"]
        for (const item of (rest ?? '').replace(/^\[|\]$/g, '').split(',')) {
          const port = composePort(item);
          if (port) add({ kind: 'port', name: service, value: port.host, path, line: lineNo });
        }
      } else if (rest && rest.trim()) {
        add({
          kind: 'compose_command',
          name: service,
          value: `${key}: ${dockerCommand(rest.trim().replace(/^["']|["']$/g, ''))}`,
          path,
          line: lineNo,
        });
      }
      return;
    }
    if (portsIndent !== -1) {
      // Long syntax: "- target: 3000" followed by "published: 8080".
      const published = /^\s*(?:-\s*)?published:\s*["']?(\d+)/.exec(raw);
      if (published) {
        add({ kind: 'port', name: service, value: published[1]!, path, line: lineNo });
        return;
      }
      if (/^\s*(?:-\s*)?(target|protocol|mode|host_ip|name|app_protocol):/.test(raw)) return;
      const item = /^\s*-\s*(.+)$/.exec(raw)?.[1];
      const port = item ? composePort(item) : null;
      if (port) add({ kind: 'port', name: service, value: port.host, path, line: lineNo });
    }
  });
}

function extractReadmeCommands(path: string, text: string, add: (signal: RunSignal) => void): void {
  const lines = text.split(/\r?\n/);
  let fence: { marker: string; shell: boolean } | null = null;
  let count = 0;
  lines.forEach((raw, index) => {
    if (count >= MAX_README_COMMANDS) return;
    const fenceMatch = /^\s*(`{3,}|~{3,})\s*([\w+-]*)/.exec(raw);
    if (fenceMatch) {
      if (fence && raw.trim().startsWith(fence.marker)) fence = null;
      else if (!fence)
        fence = {
          marker: fenceMatch[1]!,
          shell: README_SHELL_LANGS.has(fenceMatch[2]!.toLowerCase()),
        };
      return;
    }
    if (!fence) return;
    const line = raw.trim();
    const prompt = /^(\$|>|PS>|PS [^>]*>)\s+(.+)$/.exec(line);
    if (prompt) {
      add({ kind: 'readme_command', name: null, value: prompt[2]!, path, line: index + 1 });
      count++;
    } else if (fence.shell && line && !line.startsWith('#') && !line.startsWith('//')) {
      add({ kind: 'readme_command', name: null, value: line, path, line: index + 1 });
      count++;
    }
  });
}
