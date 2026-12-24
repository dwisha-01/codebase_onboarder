import type { AskEvent, AskResponse, AskSource, InvestigationStep } from '@onboarder/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from './session';

export interface AskStreamState {
  status: 'idle' | 'streaming' | 'done' | 'error' | 'stopped';
  question: string;
  steps: InvestigationStep[];
  sources: AskSource[];
  /** Tokens so far; replaced by the validated answer when the final event arrives. */
  text: string;
  final: AskResponse | null;
  error: unknown;
}

export const IDLE: AskStreamState = {
  status: 'idle',
  question: '',
  steps: [],
  sources: [],
  text: '',
  final: null,
  error: null,
};

/** One streamed event applied to the state (the same order as the web app: steps, sources, tokens, final). */
export function applyAskEvent(state: AskStreamState, event: AskEvent): AskStreamState {
  switch (event.type) {
    case 'step':
      return { ...state, steps: [...state.steps, event.step] };
    case 'sources':
      return { ...state, sources: event.sources };
    case 'token':
      return { ...state, text: state.text + event.text };
    case 'final':
      return { ...state, status: 'done', final: event.response, text: event.response.answer };
    case 'error':
      return { ...state, status: 'error', error: new Error(event.error.message) };
  }
}

/** Streams one Ask request; `stop()` aborts it (the server then stops generating). */
export function useAskStream(analysisId: string, onFinal: (response: AskResponse) => void) {
  const { stream } = useSession();
  const [state, setState] = useState<AskStreamState>(IDLE);
  const controller = useRef<AbortController | null>(null);
  const onFinalRef = useRef(onFinal);
  useEffect(() => {
    onFinalRef.current = onFinal;
  });
  useEffect(() => () => controller.current?.abort(), []);

  const ask = useCallback(
    async (question: string, conversationId: string | null) => {
      controller.current?.abort();
      const current = new AbortController();
      controller.current = current;
      setState({ ...IDLE, status: 'streaming', question });
      try {
        await stream.askStream(
          {
            params: { id: analysisId },
            body: { question, ...(conversationId ? { conversationId } : {}) },
            signal: current.signal,
          },
          (event) => {
            setState((s) => applyAskEvent(s, event));
            if (event.type === 'final') onFinalRef.current(event.response);
          },
        );
        setState((s) =>
          s.status === 'streaming'
            ? { ...s, status: 'error', error: new Error('The answer stream ended early.') }
            : s,
        );
      } catch (error) {
        if (current.signal.aborted) setState((s) => ({ ...s, status: 'stopped' }));
        else setState((s) => ({ ...s, status: 'error', error }));
      }
    },
    [analysisId, stream],
  );

  const stop = useCallback(() => controller.current?.abort(), []);
  const reset = useCallback(() => {
    controller.current?.abort();
    setState(IDLE);
  }, []);
  return { state, ask, stop, reset };
}
