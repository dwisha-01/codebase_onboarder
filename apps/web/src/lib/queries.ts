import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, type AnalysisStatus, type AnalyzeRequest } from '@onboarder/shared';
import { useEffect, useRef } from 'react';
import { api } from './api';
import { nextPollDelay } from './polling';

/** Query keys in one place so invalidation stays consistent. */
export const queryKeys = {
  health: ['health'] as const,
  recent: (limit: number) => ['recent', limit] as const,
  status: (id: string) => ['analysis', id, 'status'] as const,
  overview: (id: string, scope: 'app' | 'all') => ['analysis', id, 'overview', scope] as const,
  files: (id: string) => ['analysis', id, 'files'] as const,
  fileContent: (id: string, path: string) => ['analysis', id, 'file', path] as const,
  dependencies: (id: string) => ['analysis', id, 'dependencies'] as const,
  architecture: (id: string) => ['analysis', id, 'architecture'] as const,
  search: (id: string, q: string, mode: string) => ['analysis', id, 'search', mode, q] as const,
  askIndex: (id: string) => ['analysis', id, 'ask-index'] as const,
  conversation: (id: string, conversationId: string) =>
    ['analysis', id, 'conversation', conversationId] as const,
};

const isClientError = (error: unknown) =>
  error instanceof ApiError && error.status >= 400 && error.status < 500;

/** Analysis results never change once stored, so they can be cached for the session. */
const stable = {
  staleTime: Infinity,
  retry: (count: number, error: unknown) => !isClientError(error) && count < 2,
};

export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => api.health({ signal }),
    retry: false,
    refetchInterval: 60_000,
  });
}

export function useRecentAnalyses(limit = 10) {
  return useQuery({
    queryKey: queryKeys.recent(limit),
    queryFn: ({ signal }) => api.recentAnalyses({ query: { limit }, signal }),
    refetchInterval: 15_000,
  });
}

/**
 * Polls /status every 2 s, backing off on errors and while nothing changes, and stops for good once
 * the analysis is ready, failed or does not exist. Reloading the page simply starts polling again.
 */
export function useAnalysisStatus(id: string) {
  const unchanged = useRef({ key: '', count: 0 });
  const query = useQuery({
    queryKey: queryKeys.status(id),
    queryFn: ({ signal }) => api.analysisStatus({ params: { id }, signal }),
    retry: false,
    refetchInterval: (q) =>
      nextPollDelay({
        stage: q.state.data?.stage ?? null,
        consecutiveErrors: q.state.fetchFailureCount,
        unchangedPolls: unchanged.current.count,
        notFound: q.state.error instanceof ApiError && q.state.error.status === 404,
      }),
  });
  useEffect(() => {
    if (!query.data) return;
    const key = `${query.data.stage}:${query.data.progress}`;
    if (key === unchanged.current.key) unchanged.current.count++;
    else unchanged.current = { key, count: 0 };
  }, [query.data, query.dataUpdatedAt]);
  return query;
}

export function useAnalyzeRepository() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: AnalyzeRequest) => api.analyzeRepository({ body: input }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['recent'] }),
  });
}

export function useRetryAnalysis(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.retryAnalysis({ params: { id } }),
    onSuccess: () => {
      // Show "queued" immediately, then let polling take over again.
      client.setQueryData<AnalysisStatus>(queryKeys.status(id), (old) =>
        old ? { ...old, stage: 'queued', progress: 0, error: null, canRetry: false } : old,
      );
      void client.invalidateQueries({ queryKey: queryKeys.status(id) });
    },
  });
}

export function useOverview(id: string, scope: 'app' | 'all') {
  return useQuery({
    queryKey: queryKeys.overview(id, scope),
    queryFn: ({ signal }) => api.overview({ params: { id }, query: { scope }, signal }),
    placeholderData: keepPreviousData,
    ...stable,
  });
}

export function useFiles(id: string) {
  return useQuery({
    queryKey: queryKeys.files(id),
    queryFn: ({ signal }) => api.files({ params: { id }, signal }),
    ...stable,
  });
}

export function useFileContent(id: string, path: string | null) {
  return useQuery({
    queryKey: queryKeys.fileContent(id, path ?? ''),
    queryFn: ({ signal }) => api.fileContent({ params: { id }, query: { path: path! }, signal }),
    enabled: path !== null,
    ...stable,
  });
}

export function useDependencies(id: string) {
  return useQuery({
    queryKey: queryKeys.dependencies(id),
    queryFn: ({ signal }) => api.dependencies({ params: { id }, signal }),
    ...stable,
  });
}

export function useArchitecture(id: string) {
  return useQuery({
    queryKey: queryKeys.architecture(id),
    queryFn: ({ signal }) => api.architecture({ params: { id }, signal }),
    ...stable,
  });
}

export function useSearch(id: string, q: string, mode: 'all' | 'path' | 'content') {
  return useQuery({
    queryKey: queryKeys.search(id, q, mode),
    queryFn: ({ signal }) => api.search({ params: { id }, query: { q, mode, limit: 50 }, signal }),
    enabled: q.trim().length > 0,
    placeholderData: keepPreviousData,
    ...stable,
  });
}

/** Q&A index state; polls while it is being built (for example right after models were downloaded). */
export function useAskIndex(id: string) {
  return useQuery({
    queryKey: queryKeys.askIndex(id),
    queryFn: ({ signal }) => api.askIndex({ params: { id }, signal }),
    retry: (count, error) => !isClientError(error) && count < 2,
    refetchInterval: (query) => {
      const state = query.state.data?.state;
      return state === 'pending' || state === 'indexing' ? 3000 : false;
    },
  });
}

/** Earlier turns of a conversation (kept on the server, so a reload shows them again). */
export function useConversation(id: string, conversationId: string | null) {
  return useQuery({
    queryKey: queryKeys.conversation(id, conversationId ?? ''),
    queryFn: ({ signal }) =>
      api.conversation({ params: { id, conversationId: conversationId! }, signal }),
    enabled: !!conversationId,
    retry: false,
    staleTime: Infinity,
  });
}
