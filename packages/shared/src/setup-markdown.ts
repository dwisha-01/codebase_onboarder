import {
  ALL_OS,
  type EvidenceRef,
  type Os,
  type SetupGuideResponse,
  type SetupSection,
  type SetupStep,
} from './schemas/setup.js';

export const OS_LABEL: Record<Os, string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };

export const SECTION_TITLE: Record<SetupSection, string> = {
  prerequisites: 'Prerequisites',
  install: 'Install dependencies',
  configure: 'Configure',
  services: 'Start required services',
  run: 'Run',
  build: 'Build',
  test: 'Test',
  docker: 'Run with Docker (alternative)',
};
export const SECTION_ORDER: readonly SetupSection[] = [
  'prerequisites',
  'install',
  'configure',
  'services',
  'run',
  'build',
  'test',
  'docker',
];

/** `path:line` or `path`. */
export function evidenceLocation(e: Pick<EvidenceRef, 'path' | 'line'>): string {
  return e.line ? `${e.path}:${e.line}` : e.path;
}

/** "backed by evidence (package.json:12 "dev" script)" or "inferred: <reason>". */
export function basisText(step: Pick<SetupStep, 'basis' | 'inferredReason' | 'evidence'>): string {
  const files = step.evidence.map((e) => `${evidenceLocation(e)} ${e.label}`).join('; ');
  if (step.basis === 'evidence') return `backed by evidence: ${files}`;
  return `inferred: ${step.inferredReason ?? 'not stated in the repository'}${files ? ` (related: ${files})` : ''}`;
}

/** Commands of a step for one operating system (or all of them, grouped by OS). */
export function commandsFor(
  step: SetupStep,
  os: Os | 'all',
): { label: string | null; text: string }[] {
  if (os !== 'all')
    return step.commands
      .filter((c) => c.os.includes(os))
      .map((c) => ({ label: null, text: c.text }));
  return step.commands.map((c) => ({
    label: c.os.length === ALL_OS.length ? null : c.os.map((o) => OS_LABEL[o]).join(', '),
    text: c.text,
  }));
}

function fenceFor(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  return '`'.repeat(longest + 1);
}

/**
 * The setup guide as Markdown. `level` is the heading level of the guide's title (2 inside the
 * report, 1 for a standalone download). `os` picks one operating system's commands, or 'all'.
 */
export function setupGuideMarkdown(
  guide: SetupGuideResponse,
  options: { level?: number; os?: Os | 'all' } = {},
): string {
  const level = options.level ?? 1;
  const os = options.os ?? 'all';
  const h = (n: number) => '#'.repeat(Math.min(6, level + n));
  const out: string[] = [];
  const push = (...lines: string[]) => out.push(...lines);

  push(
    `${h(0)} Setup guide: ${guide.repository.owner}/${guide.repository.name}`,
    '',
    `> ${guide.note}`,
    '',
  );
  if (os !== 'all') push(`Commands for ${OS_LABEL[os]}.`, '');

  if (guide.stacks.length === 0) {
    push('_No supported stack was detected (Node, Python, Java, Go or Docker)._', '');
  } else {
    push(
      `**Stack:** ${guide.stacks.map((s) => `${s.name} (${s.tool}${s.basis === 'inferred' ? ', inferred' : ''}${s.root ? ` in \`${s.root}\`` : ''})`).join(', ')}`,
      '',
    );
  }
  if (guide.runtimes.length > 0) {
    push(`${h(1)} Required runtimes`, '');
    for (const r of guide.runtimes)
      push(
        `- ${r.runtime} ${r.version}: ${r.basis === 'evidence' ? `backed by evidence (${r.evidence.map(evidenceLocation).join(', ')})` : 'inferred'}`,
      );
    push('');
  }

  for (const section of SECTION_ORDER) {
    const steps = guide.steps.filter((s) => s.section === section);
    if (steps.length === 0) continue;
    push(`${h(1)} ${SECTION_TITLE[section]}`, '');
    steps.forEach((step, i) => {
      push(`${i + 1}. **${step.title}**${step.cwd ? ` (in \`${step.cwd}\`)` : ''}`);
      if (step.detail) push(`   ${step.detail}`);
      push(`   _${basisText(step)}_`);
      const commands = commandsFor(step, os);
      if (commands.length > 0) {
        push('');
        for (const c of commands) {
          if (c.label) push(`   ${c.label}:`);
          const fence = fenceFor(c.text);
          push(
            `   ${fence}${os === 'windows' ? 'powershell' : 'sh'}`,
            ...c.text.split('\n').map((l) => `   ${l}`),
            `   ${fence}`,
          );
        }
      }
      push('');
    });
  }

  if (guide.envVars.length > 0) {
    push(`${h(1)} Environment variables`, '');
    push('| Name | Documented in | Used in code |', '| --- | --- | --- |');
    for (const v of guide.envVars) {
      const doc =
        v.documentedIn.map(evidenceLocation).join(', ') ||
        (v.platform ? 'set by the platform' : '**not documented**');
      const used =
        v.usedIn.slice(0, 3).map(evidenceLocation).join(', ') +
        (v.usedIn.length > 3 ? ` and ${v.usedIn.length - 3} more` : '');
      push(`| \`${v.name}\` | ${doc} | ${used || 'not found in code'} |`);
    }
    if (guide.envScanTruncated)
      push('', '_The code scan for environment variables stopped at its size limit._');
    push('');
  }
  if (guide.ports.length > 0) {
    push(`${h(1)} Ports`, '');
    for (const p of guide.ports)
      push(`- ${p.port}: ${p.label} (${p.evidence.map(evidenceLocation).join(', ')})`);
    push('');
  }
  if (guide.services.length > 0) {
    push(`${h(1)} Required services`, '');
    for (const s of guide.services)
      push(
        `- ${s.name}${s.composeService ? ` (compose service \`${s.composeService}\`)` : ' (suggested by a dependency; no compose service)'}: ${s.evidence.map((e) => `${evidenceLocation(e)} ${e.label}`).join('; ')}`,
      );
    push('');
  }

  push(`${h(1)} Likely to break`, '');
  if (guide.likelyToBreak.length === 0) push('_Nothing detected._', '');
  for (const r of guide.likelyToBreak) {
    push(
      `- **${r.severity === 'warning' ? 'Warning' : 'Note'}: ${r.title}.** ${r.detail}${r.suggestion ? ` Suggestion: ${r.suggestion}` : ''}${r.evidence.length ? ` (${r.evidence.slice(0, 5).map(evidenceLocation).join(', ')}${r.evidence.length > 5 ? `, and ${r.evidence.length - 5} more` : ''})` : ''}`,
    );
  }
  if (guide.likelyToBreak.length > 0) push('');

  if (guide.generated) {
    push(`${h(1)} Suggested Docker files`, '', `> ${guide.generated.label}`, '');
    for (const f of guide.generated.files) {
      const fence = fenceFor(f.content);
      push(
        `**${f.filename}** (generated suggestion)`,
        '',
        `${fence}${f.filename.startsWith('Dockerfile') ? 'dockerfile' : 'yaml'}`,
        f.content.trimEnd(),
        fence,
        '',
      );
    }
  }
  return `${out.join('\n').trimEnd()}\n`;
}
