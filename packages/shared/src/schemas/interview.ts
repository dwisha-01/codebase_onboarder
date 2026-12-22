import { z } from 'zod';
import { EvidenceRefSchema } from './setup.js';

/** Shown with every interview view and download. */
export const INTERVIEW_NOTE =
  "Questions are generated from static evidence in the repository (files, imports, endpoints, tests), not from the author's intent. Check each one against the linked evidence before relying on it." as const;

export const InterviewGroupSchema = z.enum([
  'architecture',
  'design',
  'scaling',
  'testing',
  'security',
  'explain',
]);
export type InterviewGroup = z.infer<typeof InterviewGroupSchema>;

export const INTERVIEW_GROUPS: readonly { id: InterviewGroup; title: string }[] = [
  { id: 'architecture', title: 'Architecture' },
  { id: 'design', title: 'Design decisions' },
  { id: 'scaling', title: 'Scaling and reliability' },
  { id: 'testing', title: 'Testing' },
  { id: 'security', title: 'Security' },
  { id: 'explain', title: 'Explain this file' },
];

export const InterviewQuestionSchema = z.object({
  id: z.string(),
  group: InterviewGroupSchema,
  /** What produced it, e.g. "cycle", "no_tests", "endpoint", "fan_in". */
  kind: z.string(),
  /** Evidence-based template wording. Code, paths and routes are in `backticks`. */
  question: z.string(),
  why: z.string(),
  /** Points a good answer would cover; facts come from the evidence. */
  outline: z.array(z.string()).min(1),
  evidence: z.array(EvidenceRefSchema).min(1),
});
export type InterviewQuestion = z.infer<typeof InterviewQuestionSchema>;

export const TalkingPointSchema = z.object({
  title: z.string(),
  detail: z.string(),
  evidence: z.array(EvidenceRefSchema).min(1),
});
export type TalkingPoint = z.infer<typeof TalkingPointSchema>;

export const InterviewResponseSchema = z.object({
  note: z.literal(INTERVIEW_NOTE),
  repository: z.object({ owner: z.string(), name: z.string(), url: z.string() }),
  talkingPoints: z.object({
    whatItDoes: z.object({
      text: z.string(),
      /** `readme`/`manifest`: quoted from that file. `derived`: summarised from the analysis. */
      source: z.enum(['readme', 'manifest', 'derived']),
      evidence: z.array(EvidenceRefSchema).min(1),
    }),
    stack: z.array(
      z.object({
        name: z.string(),
        category: z.string(),
        evidence: z.array(EvidenceRefSchema).min(1),
      }),
    ),
    /** Up to three each, strongest evidence first. */
    strengths: z.array(TalkingPointSchema).max(3),
    weaknesses: z.array(TalkingPointSchema).max(3),
  }),
  questions: z.array(InterviewQuestionSchema),
});
export type InterviewResponse = z.infer<typeof InterviewResponseSchema>;

export const InterviewPolishRequestSchema = z.object({
  questionId: z.string().min(1).max(300),
});

export const InterviewPolishResponseSchema = z.object({
  questionId: z.string(),
  /** The polished wording, or the template question when polishing was not used. */
  text: z.string(),
  polished: z.boolean(),
  /** Why the template is shown instead (null when polished). */
  fallbackReason: z
    .enum(['model_unavailable', 'busy', 'timeout', 'validation_failed', 'error'])
    .nullable(),
  /** Validation problems when fallbackReason is validation_failed. */
  issues: z.array(z.string()),
  model: z.string().nullable(),
});
export type InterviewPolishResponse = z.infer<typeof InterviewPolishResponseSchema>;
