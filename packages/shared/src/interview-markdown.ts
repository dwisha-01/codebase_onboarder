import { INTERVIEW_GROUPS, type InterviewResponse } from './schemas/interview.js';
import type { EvidenceRef } from './schemas/setup.js';

const where = (e: EvidenceRef) => `${e.line ? `${e.path}:${e.line}` : e.path} (${e.label})`;

/**
 * The interview review as Markdown. `polished` maps question ids to polished wording; questions
 * without an entry use their evidence-based template, so the result is complete without a model.
 */
export function interviewMarkdown(
  review: InterviewResponse,
  polished: Record<string, string> = {},
): string {
  const out: string[] = [];
  const push = (...lines: string[]) => out.push(...lines);
  const tp = review.talkingPoints;
  push(
    `# Interview review: ${review.repository.owner}/${review.repository.name}`,
    '',
    `> ${review.note}`,
    '',
    '## Talking points',
    '',
    `**What it does** (${tp.whatItDoes.source === 'derived' ? 'summarised from the analysis' : `from ${tp.whatItDoes.evidence[0]!.path}`}): ${tp.whatItDoes.text}`,
    '',
  );
  if (tp.stack.length > 0)
    push(
      `**Stack:** ${tp.stack
        .map(
          (s) =>
            `${s.name} (${s.evidence
              .map((e) => e.path)
              .slice(0, 2)
              .join(', ')})`,
        )
        .join(', ')}`,
      '',
    );
  for (const [title, list] of [
    ['Strengths', tp.strengths],
    ['Weaknesses', tp.weaknesses],
  ] as const) {
    push(`**${title}**`, '');
    if (list.length === 0) push('- _None found in the evidence._');
    for (const p of list)
      push(
        `- **${p.title}.** ${p.detail} Evidence: ${p.evidence.slice(0, 3).map(where).join('; ')}`,
      );
    push('');
  }

  for (const group of INTERVIEW_GROUPS) {
    const questions = review.questions.filter((q) => q.group === group.id);
    if (questions.length === 0) continue;
    push(`## ${group.title}`, '');
    questions.forEach((q, i) => {
      push(`${i + 1}. **${polished[q.id] ?? q.question}**`, '');
      push(`   _Why an interviewer asks:_ ${q.why}`, '');
      push('   _Answer outline:_', ...q.outline.map((o) => `   - ${o}`), '');
      push(`   _Evidence:_ ${q.evidence.map(where).join('; ')}`, '');
    });
  }
  if (review.questions.length === 0) push('_No questions could be built from the evidence._', '');
  return `${out.join('\n').trimEnd()}\n`;
}
