export type RuntimeName = 'node' | 'python' | 'java' | 'go';

/** Runtime and version from a Docker base image, e.g. `node:20-alpine` -> node 20. */
export function versionFromImage(image: string): { runtime: RuntimeName; version: string } | null {
  const ref = image.trim().toLowerCase();
  const [name = '', tag = ''] = ref.replace(/@sha256:.*$/, '').split(':');
  const repo = name.slice(name.lastIndexOf('/') + 1);
  const leading = /^v?(\d+(?:\.\d+)*)/.exec(tag)?.[1];
  if (repo === 'node' && leading) return { runtime: 'node', version: leading };
  if (repo === 'python' && leading) return { runtime: 'python', version: leading };
  if (repo === 'golang' && leading) return { runtime: 'go', version: leading };
  if (
    ['eclipse-temurin', 'openjdk', 'amazoncorretto', 'temurin', 'ibmjava', 'sapmachine'].includes(
      repo,
    ) &&
    leading
  )
    return { runtime: 'java', version: leading.split('.')[0]! };
  // Build images that name the JDK in the tag: maven:3.9-eclipse-temurin-21, gradle:8.5-jdk21.
  const jdk = /(?:temurin|openjdk|corretto|jdk)-?(\d+)/.exec(tag)?.[1];
  if ((repo === 'maven' || repo === 'gradle') && jdk) return { runtime: 'java', version: jdk };
  return null;
}

type Version = number[];
const parse = (v: string): Version | null => {
  const m = /^v?(\d+(?:\.\d+)*)/.exec(v.trim());
  return m ? m[1]!.split('.').map(Number) : null;
};
/** Compares on the first `precision` parts (missing parts count as 0). */
const cmp = (a: Version, b: Version, precision = Math.max(a.length, b.length)) => {
  for (let i = 0; i < precision; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
};

function comparator(version: Version, part: string): boolean | null {
  const m = /^(>=|<=|>|<|==|=|~=|\^|~)?\s*v?([\d.x*]+)$/.exec(part.trim());
  if (!m) return null; // unknown syntax: no opinion
  const op = m[1] ?? '';
  const raw = m[2]!.replace(/\.[x*](\..*)?$/, '');
  if (raw === '*' || raw === 'x' || raw === '') return true;
  const target = parse(raw);
  if (!target) return null;
  const n = target.length;
  switch (op) {
    case '>=':
      return cmp(version, target) >= 0;
    case '>':
      return cmp(version, target) > 0;
    case '<=':
      return cmp(version, target, n) <= 0;
    case '<':
      return cmp(version, target) < 0;
    case '^':
      return cmp(version, target) >= 0 && version[0] === target[0];
    case '~':
      return cmp(version, target, n) >= 0 && cmp(version, target, Math.min(2, n)) === 0;
    case '~=': // Python: ~=3.11 means >=3.11, ==3.*
      return cmp(version, target) >= 0 && cmp(version, target, Math.max(1, n - 1)) === 0;
    default: // exact or prefix: "20", "3.11", "==3.11.*"
      return cmp(version, target, Math.min(n, version.length)) === 0;
  }
}

/**
 * Whether a concrete version satisfies a range (npm/Python style: `>=18`, `^20.1`, `~=3.11`,
 * `>=3.9,<4`, `18 || 20`, `3.11`). Returns null when either side cannot be read, so unknown
 * syntax never produces a false "mismatch".
 */
export function satisfies(version: string, range: string): boolean | null {
  const v = parse(version);
  if (!v) return null;
  let anyKnown = false;
  for (const alternative of range.split('||')) {
    const parts = alternative
      .replace(/([<>=~^]+)\s+/g, '$1')
      .split(/[\s,]+/)
      .filter(Boolean);
    if (parts.length === 0) continue;
    const results = parts.map((p) => comparator(v, p));
    if (results.some((r) => r === null)) continue;
    anyKnown = true;
    if (results.every(Boolean)) return true;
  }
  return anyKnown ? false : null;
}
