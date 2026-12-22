import {
  INSUFFICIENT_EVIDENCE_ANSWER,
  STATIC_RELATIONSHIPS_NOTE,
  type AnswerValidation,
  type AskEvent,
  type AskRequest,
  type AskResponse,
  type AskSource,
  type Excerpt,
  type GenerationInfo,
  type InvestigationStep,
  type ModelStatus,
} from '@onboarder/shared';
import type { AnalysisReadService } from '../analyses/read-service.js';
import type { AnalysisService } from '../analyses/service.js';
import type { Config } from '../config.js';
import type { Db } from '../db/database.js';
import { HttpError } from '../http/errors.js';
import { requireAskIndex } from '../http/ask-index.js';
import type { Logger } from '../logger.js';
import {
  GenerationBusyError,
  GenerationCancelledError,
  GenerationTimeoutError,
  type GenerationProvider,
} from '../providers/generation.js';
import { ConversationStore } from './conversations.js';
import { gatherEvidence } from './evidence.js';
import { classifyIntent, findMentions } from './intent.js';
import { buildMessages, packEvidence, type HistoryTurn, type NumberedEvidence } from './prompt.js';
import { validateAnswer } from './validate.js';

export const ASK_NOTE = `${STATIC_RELATIONSHIPS_NOTE} Answers come from a small local model and are checked against the cited sources; open the sources to confirm.`;

const NOT_VALIDATED: AnswerValidation = {
  status: 'not_applicable',
  issues: [],
  citedSources: [],
  checkedPaths: 0,
  checkedIdentifiers: 0,
};

const EXCERPT_LINES = 20;

export interface AskServiceDeps {
  db: Db;
  config: Config;
  logger: Logger;
  analyses: AnalysisService;
  read: AnalysisReadService;
  generation: GenerationProvider;
  generationStatus: () => ModelStatus;
  now?: () => Date;
}

export interface AskOptions {
  signal?: AbortSignal;
  /** Signed-in user: conversations are created for, and only readable by, this user. */
  userId?: string;
  emit?: (event: AskEvent) => void;
}

/** Rough token estimate for when the generation tokenizer is unavailable. */
const approxTokens = async (texts: string[]) => texts.map((t) => Math.ceil(t.length / 3.5));

/**
 * Answers one question from repository evidence: intent -> evidence (hybrid retrieval + static
 * analysis facts) -> context packed under a token budget -> local generation (streamed) ->
 * validation against the cited sources -> extractive fallback when anything fails.
 */
export class AskService {
  readonly conversations: ConversationStore;

  constructor(private readonly deps: AskServiceDeps) {
    this.conversations = new ConversationStore(
      deps.db,
      deps.config.limits.conversationTtlHours,
      deps.now,
    );
  }

  /** Checks everything that can fail before streaming starts, so errors get a normal HTTP status. */
  preflight(analysisId: string, request: AskRequest, userId?: string): HistoryTurn[] {
    requireAskIndex(this.deps.analyses, analysisId);
    this.conversations.purgeExpired();
    if (!request.conversationId) return [];
    const conversation = this.conversations.get(analysisId, request.conversationId, userId);
    if (!conversation) {
      throw new HttpError(
        404,
        'conversation_not_found',
        'This conversation has expired or does not belong to this analysis. Start a new one.',
      );
    }
    return conversation.turns.map((t) => ({ question: t.question, answer: t.answer }));
  }

  async ask(
    analysisId: string,
    request: AskRequest,
    options: AskOptions = {},
  ): Promise<AskResponse> {
    const history = this.preflight(analysisId, request, options.userId);
    const emit = options.emit ?? (() => {});
    const { db, config } = this.deps;
    const question = request.question;
    const steps: InvestigationStep[] = [];
    const step = (s: InvestigationStep) => {
      steps.push(s);
      emit({ type: 'step', step: s });
    };

    const knownPaths = (
      db.prepare('SELECT path FROM files WHERE analysis_id = ?').all(analysisId) as {
        path: string;
      }[]
    ).map((r) => r.path);
    const knownSymbols = new Set(
      (
        db.prepare('SELECT DISTINCT name FROM symbols WHERE analysis_id = ?').all(analysisId) as {
          name: string;
        }[]
      ).map((r) => r.name),
    );
    let mentions = findMentions(question, knownPaths, knownSymbols);
    const previous = history.at(-1);
    // A follow-up ("and who calls it?") borrows what the previous question named.
    if (previous && mentions.paths.length === 0 && mentions.identifiers.length === 0) {
      mentions = findMentions(previous.question, knownPaths, knownSymbols);
    }
    const intent = classifyIntent(question);
    const retrievalQuery = previous ? `${previous.question}\n${question}` : question;

    const gathered = await gatherEvidence(
      {
        db,
        analysisId,
        retriever: this.deps.analyses.retriever,
        read: this.deps.read,
        topK: config.limits.askTopK,
        minSimilarity: config.limits.askMinSimilarity,
        signal: options.signal,
      },
      retrievalQuery,
      intent,
      mentions,
    );
    gathered.steps.forEach(step);

    const conversationId =
      request.conversationId ?? this.conversations.create(analysisId, options.userId);
    const base = { conversationId, question, intent, note: ASK_NOTE };
    const generationModel = this.deps.generation.id;

    if (gathered.status === 'insufficient') {
      step({
        label: 'Stopped',
        detail: 'Nothing in the repository matched the question, so no answer was generated.',
      });
      const response: AskResponse = {
        ...base,
        answer: INSUFFICIENT_EVIDENCE_ANSWER,
        mode: 'insufficient',
        evidenceStatus: 'insufficient',
        sources: [],
        excerpts: [],
        validation: NOT_VALIDATED,
        steps,
        generation: {
          status: 'skipped',
          model: generationModel,
          durationMs: 0,
          message: null,
          fixCommand: null,
        },
      };
      return this.finish(response, emit);
    }

    const modelStatus = this.deps.generationStatus();
    let failure: GenerationInfo | null = null;
    if (!modelStatus.present) {
      failure = {
        status: 'model_missing',
        model: generationModel,
        durationMs: 0,
        message: `The generation model ${modelStatus.modelId} (${modelStatus.dtype}) is not downloaded.`,
        fixCommand: modelStatus.fixCommand,
      };
    }

    let packed: { selected: NumberedEvidence[]; dropped: number; tokens: number };
    if (failure) {
      packed = await packEvidence(gathered.items, approxTokens, config.limits.askContextTokens);
    } else {
      try {
        packed = await packEvidence(
          gathered.items,
          (texts) => this.deps.generation.countTokens(texts, options.signal),
          config.limits.askContextTokens,
        );
      } catch (error) {
        if (options.signal?.aborted) throw new GenerationCancelledError();
        failure = this.failureInfo(error, 0);
        packed = await packEvidence(gathered.items, approxTokens, config.limits.askContextTokens);
      }
    }
    const sources = packed.selected.map(toSource);
    step({
      label: 'Selected evidence',
      detail: `${sources.length} sources (${packed.tokens} tokens)${packed.dropped ? `; ${packed.dropped} left out to fit the ${config.limits.askContextTokens}-token budget` : ''}.`,
    });
    emit({ type: 'sources', intent, sources });

    let generated: { text: string; durationMs: number } | null = null;
    if (!failure) {
      const started = Date.now();
      step({ label: 'Generating', detail: `Local model ${generationModel}, greedy decoding.` });
      try {
        const result = await this.deps.generation.generate(
          buildMessages(question, packed.selected, history),
          {
            maxNewTokens: config.limits.askMaxNewTokens,
            timeoutMs: config.limits.generationTimeoutMs,
            signal: options.signal,
            onToken: (text) => emit({ type: 'token', text }),
          },
        );
        generated = { text: result.text.trim(), durationMs: Date.now() - started };
      } catch (error) {
        if (options.signal?.aborted) throw new GenerationCancelledError();
        failure = this.failureInfo(error, Date.now() - started);
        this.deps.logger.warn({ err: error, analysisId }, 'generation failed');
      }
    }

    let validation = NOT_VALIDATED;
    if (generated) {
      validation = validateAnswer(
        generated.text,
        packed.selected.map((s) => ({
          n: s.n,
          path: s.path,
          symbol: s.symbol,
          text: s.block,
          relatedPaths: s.relatedPaths,
        })),
      );
      step({
        label: 'Checked the answer',
        detail:
          validation.status === 'validated'
            ? `All citations exist; ${validation.checkedPaths} paths and ${validation.checkedIdentifiers} identifiers found in the cited sources.`
            : `${validation.status}: ${validation.issues
                .map((i) => i.detail)
                .slice(0, 3)
                .join(' ')}`,
      });
    }

    const generation: GenerationInfo = failure ?? {
      status: 'completed',
      model: generationModel,
      durationMs: generated?.durationMs ?? 0,
      message: null,
      fixCommand: null,
    };

    if (generated && (validation.status === 'validated' || validation.status === 'partial')) {
      return this.finish(
        {
          ...base,
          answer: generated.text,
          mode: 'generated',
          evidenceStatus: gathered.status,
          sources,
          excerpts: [],
          validation,
          steps,
          generation,
        },
        emit,
      );
    }

    const reason = generated
      ? 'The generated answer could not be verified against the evidence'
      : failure?.status === 'model_missing'
        ? `The local generation model is not installed (run \`${failure.fixCommand}\`)`
        : `No answer could be generated (${failure?.message ?? 'unknown error'})`;
    const excerpts = excerptsFrom(packed.selected);
    step({
      label: 'Fell back to excerpts',
      detail: `${reason}; showing the most relevant evidence instead.`,
    });
    return this.finish(
      {
        ...base,
        answer: extractiveAnswer(reason, packed.selected, excerpts),
        mode: 'extractive',
        evidenceStatus: gathered.status,
        sources,
        excerpts,
        validation,
        steps,
        generation,
      },
      emit,
    );
  }

  private failureInfo(error: unknown, durationMs: number): GenerationInfo {
    const model = this.deps.generation.id;
    if (error instanceof GenerationTimeoutError)
      return { status: 'timeout', model, durationMs, message: error.message, fixCommand: null };
    if (error instanceof GenerationBusyError)
      return { status: 'busy', model, durationMs, message: error.message, fixCommand: null };
    if (error instanceof GenerationCancelledError)
      return { status: 'cancelled', model, durationMs, message: error.message, fixCommand: null };
    const message = error instanceof Error ? error.message : String(error);
    return { status: 'failed', model, durationMs, message, fixCommand: null };
  }

  private finish(response: AskResponse, emit: (event: AskEvent) => void): AskResponse {
    this.conversations.addTurn(response.conversationId, response);
    emit({ type: 'final', response });
    return response;
  }
}

function toSource(item: NumberedEvidence): AskSource {
  return {
    n: item.n,
    kind: item.kind,
    label: item.label,
    path: item.path,
    startLine: item.startLine,
    endLine: item.endLine,
    symbol: item.symbol,
    chunkType: item.chunkType,
    score: item.score,
    relatedPaths: item.relatedPaths,
  };
}

function excerptsFrom(selected: NumberedEvidence[]): Excerpt[] {
  return selected
    .filter((s) => s.kind === 'code' && s.path && s.startLine && s.endLine)
    .slice(0, 3)
    .map((s) => {
      const lines = s.text.split('\n').slice(0, EXCERPT_LINES);
      return {
        n: s.n,
        path: s.path!,
        startLine: s.startLine!,
        endLine: s.startLine! + lines.length - 1,
        text: lines.join('\n'),
      };
    });
}

/** Excerpt-only answer: the reason, then each excerpt's location; facts are quoted briefly. */
export function extractiveAnswer(
  reason: string,
  selected: NumberedEvidence[],
  excerpts: Excerpt[],
): string {
  const parts = [`${reason}, so here are the most relevant parts of the repository instead.`];
  for (const excerpt of excerpts) {
    const source = selected.find((s) => s.n === excerpt.n);
    parts.push(
      `- [SOURCE ${excerpt.n}] ${excerpt.path} lines ${excerpt.startLine}-${excerpt.endLine}${source?.symbol ? ` (\`${source.symbol}\`)` : ''}`,
    );
  }
  for (const fact of selected.filter((s) => s.kind === 'analysis').slice(0, 2)) {
    const lines = fact.text.split('\n').slice(0, 8);
    parts.push(`- [SOURCE ${fact.n}] ${fact.label}:\n${lines.map((l) => `  ${l}`).join('\n')}`);
  }
  return parts.join('\n');
}
