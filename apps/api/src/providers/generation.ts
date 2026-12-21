export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GenerateOptions {
  maxNewTokens: number;
  /** Hard limit; the generation is killed when it passes. */
  timeoutMs: number;
  signal?: AbortSignal;
  onToken?: (text: string) => void;
}

export interface GenerationResult {
  text: string;
  finishReason: 'stop' | 'length';
}

export class GenerationTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Generation took longer than ${Math.round(timeoutMs / 1000)} s and was stopped.`);
    this.name = 'GenerationTimeoutError';
  }
}

export class GenerationCancelledError extends Error {
  constructor() {
    super('Generation was cancelled.');
    this.name = 'GenerationCancelledError';
  }
}

export class GenerationBusyError extends Error {
  constructor() {
    super('The local model is busy with other questions. Try again in a moment.');
    this.name = 'GenerationBusyError';
  }
}

/**
 * Text generation behind one interface: local ONNX in a worker thread, a scripted fake for tests;
 * Ollama or a hosted API can be added as another implementation selected by config.
 * Implementations must use greedy decoding and honour `timeoutMs` and `signal`.
 */
export interface GenerationProvider {
  /** Stable identifier shown to users, e.g. "transformers:onnx-community/Qwen2.5-Coder-0.5B-Instruct:q4". */
  readonly id: string;
  /** Token counts with the generation model's own tokenizer (used to pack evidence under a budget). */
  countTokens(texts: string[], signal?: AbortSignal): Promise<number[]>;
  generate(messages: ChatMessage[], options: GenerateOptions): Promise<GenerationResult>;
  dispose?(): Promise<void>;
}

export type FakeScript =
  string | ((messages: ChatMessage[]) => string | { text?: string; hang?: boolean; fail?: string });

/** Reads the numbered sources out of the prompt (the fake answers from them). */
export function sourcesInPrompt(prompt: string): { n: number; header: string }[] {
  return [...prompt.matchAll(/^\[SOURCE (\d+)\] (.+)$/gm)].map((m) => ({
    n: Number(m[1]),
    header: m[2]!,
  }));
}

/**
 * Deterministic test double. By default it writes one cited sentence per source from the prompt
 * (always valid), so pipelines can be tested end to end without a model. A script can return a
 * fixed answer, hang (to test timeouts and cancellation) or fail.
 */
export class FakeGenerationProvider implements GenerationProvider {
  readonly id = 'fake:scripted';
  calls: ChatMessage[][] = [];

  constructor(private readonly script?: FakeScript) {}

  async countTokens(texts: string[]): Promise<number[]> {
    return texts.map((t) => Math.ceil(t.length / 4));
  }

  async generate(messages: ChatMessage[], options: GenerateOptions): Promise<GenerationResult> {
    this.calls.push(messages);
    const scripted =
      typeof this.script === 'function' ? this.script(messages) : (this.script ?? null);
    const plan = typeof scripted === 'string' ? { text: scripted } : (scripted ?? {});
    if (plan.fail) throw new Error(plan.fail);
    if (plan.hang) {
      await new Promise<never>((_, reject) => {
        const timer = setTimeout(
          () => reject(new GenerationTimeoutError(options.timeoutMs)),
          options.timeoutMs,
        );
        options.signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new GenerationCancelledError());
        });
      });
    }
    const text = plan.text ?? this.defaultAnswer(messages);
    for (const word of text.split(/(?<=\s)/)) {
      if (options.signal?.aborted) throw new GenerationCancelledError();
      options.onToken?.(word);
    }
    return { text, finishReason: 'stop' };
  }

  private defaultAnswer(messages: ChatMessage[]): string {
    const prompt = messages.at(-1)?.content ?? '';
    const sources = sourcesInPrompt(prompt).slice(0, 2);
    if (sources.length === 0) return 'The evidence does not answer this question.';
    return sources.map((s) => `See ${s.header.split(' ')[0]} [SOURCE ${s.n}].`).join(' ');
  }
}
