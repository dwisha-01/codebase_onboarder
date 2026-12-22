import type { InterviewPolishResponse, InterviewQuestion, ModelStatus } from '@onboarder/shared';
import { namedIdentifiers, namedPaths } from '../ask/validate.js';
import {
  GenerationBusyError,
  GenerationTimeoutError,
  type ChatMessage,
  type GenerationProvider,
} from '../providers/generation.js';

const SYSTEM_PROMPT = `You improve the wording of one interview question about a software repository.
Rules:
- Keep every \`code\` span exactly as written, including the backticks.
- Do not add names, files, numbers or facts that are not in the question.
- Reply with the improved question only: one sentence or two, ending with a question mark. No preamble.`;

const spans = (text: string) => [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[0]);
const numbers = (text: string) =>
  [...text.replace(/`[^`]*`/g, ' ').matchAll(/\b\d+\b/g)].map((m) => m[0]);

/** The model's reply as one question: first non-empty line, without quotes or a "Question:" prefix. */
export function cleanPolished(raw: string): string {
  const line =
    raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 0) ?? '';
  return line
    .replace(/^(improved question|question|rewritten)\s*:\s*/i, '')
    .replace(/^["“'](.*)["”']$/, '$1')
    .trim();
}

/**
 * Accepts polished wording only when it says nothing the template does not: the same code spans,
 * no new paths, identifiers or numbers, and still one question. Returns the problems found.
 */
export function validatePolished(text: string, question: InterviewQuestion): string[] {
  const issues: string[] = [];
  if (text.length < 10) issues.push('The reply is empty or too short.');
  if (text.length > 400) issues.push('The reply is too long.');
  if (!text.endsWith('?')) issues.push('The reply is not a question.');
  if ((text.match(/\?/g) ?? []).length > 2) issues.push('The reply asks several questions.');
  const templateSpans = spans(question.question);
  const replySpans = spans(text);
  for (const s of templateSpans) if (!text.includes(s)) issues.push(`It dropped or changed ${s}.`);
  for (const s of replySpans) if (!templateSpans.includes(s)) issues.push(`It added ${s}.`);
  const known = [question.question, ...question.evidence.map((e) => `${e.path} ${e.label}`)].join(
    '\n',
  );
  for (const p of namedPaths(text))
    if (!known.includes(p)) issues.push(`It names a file that is not in the evidence: ${p}.`);
  for (const id of namedIdentifiers(text))
    if (!known.includes(id)) issues.push(`It names code that is not in the evidence: ${id}.`);
  const allowed = new Set(numbers(question.question));
  for (const n of numbers(text)) if (!allowed.has(n)) issues.push(`It added the number ${n}.`);
  return [...new Set(issues)];
}

export interface PolishDeps {
  generation: GenerationProvider;
  generationStatus: () => ModelStatus;
  timeoutMs: number;
  signal?: AbortSignal;
}

/** Polishes the wording of one question, or returns the evidence-based template unchanged. */
export async function polishQuestion(
  question: InterviewQuestion,
  deps: PolishDeps,
): Promise<InterviewPolishResponse> {
  const fallback = (
    reason: NonNullable<InterviewPolishResponse['fallbackReason']>,
    issues: string[] = [],
    model: string | null = deps.generation.id,
  ): InterviewPolishResponse => ({
    questionId: question.id,
    text: question.question,
    polished: false,
    fallbackReason: reason,
    issues,
    model,
  });
  if (!deps.generationStatus().present) return fallback('model_unavailable', [], null);

  const messages: ChatMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: `Question: ${question.question}\n\nFacts it is based on:\n${question.evidence
        .map((e) => `- ${e.path}${e.line ? `:${e.line}` : ''} (${e.label})`)
        .join('\n')}`,
    },
  ];
  let raw: string;
  try {
    raw = (
      await deps.generation.generate(messages, {
        maxNewTokens: 96,
        timeoutMs: deps.timeoutMs,
        signal: deps.signal,
      })
    ).text;
  } catch (error) {
    if (error instanceof GenerationBusyError) return fallback('busy');
    if (error instanceof GenerationTimeoutError) return fallback('timeout');
    return fallback('error', [error instanceof Error ? error.message : String(error)]);
  }
  const text = cleanPolished(raw);
  const issues = validatePolished(text, question);
  if (issues.length > 0) return fallback('validation_failed', issues);
  return {
    questionId: question.id,
    text,
    polished: text !== question.question,
    fallbackReason: null,
    issues: [],
    model: deps.generation.id,
  };
}
