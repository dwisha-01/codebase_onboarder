import type { AskResponse, AskSource, InvestigationStep } from '@onboarder/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { streamApi } from './api';

export interface AskStreamState {
  status: 'idle' | 'streaming' | 'done' | 'error' | 'stopped';
  question: string;
  steps: InvestigationStep[];
  sources: AskSource[];
  /** Tokens received so far (replaced by the validated answer when the final event arrives). */
  text: string;
  final: AskResponse | null;
  error: unknown;
}

const IDLE: AskStreamState = {
  status: 'idle',
  question: '',
  steps: [],
  sources: [],
  text: '',
  final: null,
  error: null,
};

/** Streams one Ask request; `stop()` aborts it (the server then stops generating). */
export function useAskStream(analysisId: string, onFinal: (response: AskResponse) => void) {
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
        await streamApi.askStream(
          {
            params: { id: analysisId },
            body: { question, conversationId: conversationId ?? undefined },
            signal: current.signal,
          },
          (event) => {
            setState((s) => {
              switch (event.type) {
                case 'step':
                  return { ...s, steps: [...s.steps, event.step] };
                case 'sources':
                  return { ...s, sources: event.sources };
                case 'token':
                  return { ...s, text: s.text + event.text };
                case 'final':
                  return {
                    ...s,
                    status: 'done',
                    final: event.response,
                    text: event.response.answer,
                  };
                case 'error':
                  return { ...s, status: 'error', error: new Error(event.error.message) };
              }
            });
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
    [analysisId],
  );

  const stop = useCallback(() => controller.current?.abort(), []);
  const reset = useCallback(() => {
    controller.current?.abort();
    setState(IDLE);
  }, []);
  return { state, ask, stop, reset };
}
