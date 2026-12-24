import { ApiError, type AnalyzeRequest } from '@onboarder/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { PollTracker } from './polling';
import { useSession } from './session';

export const keys = {
  me: (server: string | null, token: string | null) => ['me', server, token] as const,
  account: ['account'] as const,
  recent: ['recent'] as const,
  status: (id: string) => ['analysis', id, 'status'] as const,
  overview: (id: string, scope: string) => ['analysis', id, 'overview', scope] as const,
  files: (id: string) => ['analysis', id, 'files'] as const,
  file: (id: string, path: string) => ['analysis', id, 'file', path] as const,
  askIndex: (id: string) => ['analysis', id, 'ask-index'] as const,
  conversation: (id: string, conversationId: string) =>
    ['analysis', id, 'conversation', conversationId] as const,
  impact: (id: string, path: string, depth: number) =>
    ['analysis', id, 'impact', path, depth] as const,
  symbols: (id: string, path: string) => ['analysis', id, 'symbols', path] as const,
  symbolImpact: (id: string, path: string, symbol: string, depth: number) =>
    ['analysis', id, 'symbol-impact', path, symbol, depth] as const,
  setup: (id: string) => ['analysis', id, 'setup'] as const,
  interview: (id: string) => ['analysis', id, 'interview'] as const,
  report: (id: string) => ['analysis', id, 'report'] as const,
  dependencies: (id: string) => ['analysis', id, 'dependencies'] as const,
  architecture: (id: string) => ['analysis', id, 'architecture'] as const,
  modules: (id: string, level: number) => ['analysis', id, 'modules', level] as const,
  graph: (id: string, filters: GraphFilters) => ['analysis', id, 'graph', filters] as const,
  flow: (id: string, entry: string, depth: number) =>
    ['analysis', id, 'flow', entry, depth] as const,
};

export interface GraphFilters {
  role?: 'app' | 'test';
  directory?: string;
  focus?: string;
  maxNodes: number;
}

/** Retry network hiccups and server errors, never answers that won't change (4xx). */
export function shouldRetry(failures: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failures < 2;
}

export function useMe() {
  const { api, serverUrl, token, ready } = useSession();
  return useQuery({
    queryKey: keys.me(serverUrl, token),
    queryFn: ({ signal }) => api.me({ signal }),
    enabled: ready && !!serverUrl,
    staleTime: 60_000,
  });
}

export function useRecentAnalyses() {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.recent,
    queryFn: ({ signal }) => api.recentAnalyses({ query: { limit: 20 }, signal }),
  });
}

/** Polls an analysis with the shared rules: 2 s, backing off on errors and while idle. */
export function useAnalysisStatus(id: string) {
  const { api } = useSession();
  const tracker = useRef(new PollTracker());
  return useQuery({
    queryKey: keys.status(id),
    queryFn: async ({ signal }) => {
      try {
        const status = await api.analysisStatus({ params: { id }, signal });
        tracker.current.success(status);
        return status;
      } catch (error) {
        tracker.current.failure(error);
        throw error;
      }
    },
    retry: false,
    refetchInterval: () => tracker.current.delay(),
    // Keep polling while the error screen shows; the next success clears it.
    refetchIntervalInBackground: false,
  });
}

export function useAnalyze() {
  const { api } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: AnalyzeRequest) => api.analyzeRepository({ body }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: keys.recent }),
  });
}

export function useRetryAnalysis(id: string) {
  const { api } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.retryAnalysis({ params: { id } }),
    onSuccess: () => queryClient.resetQueries({ queryKey: keys.status(id) }),
  });
}

export function useOverview(id: string, scope: 'app' | 'all' = 'app') {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.overview(id, scope),
    queryFn: ({ signal }) => api.overview({ params: { id }, query: { scope }, signal }),
  });
}

export function useFiles(id: string) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.files(id),
    queryFn: ({ signal }) => api.files({ params: { id }, signal }),
  });
}

export function useFileContent(id: string, path: string | null) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.file(id, path ?? ''),
    queryFn: ({ signal }) => api.fileContent({ params: { id }, query: { path: path! }, signal }),
    enabled: !!path,
  });
}

export function useAccount() {
  const { api } = useSession();
  return useQuery({ queryKey: keys.account, queryFn: ({ signal }) => api.account({ signal }) });
}

/** Account changes refresh the account and the signed-in user. */
function useAccountMutation<T, R>(fn: (input: T) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.account });
      void queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

export function useRenameAccount() {
  const { api } = useSession();
  return useAccountMutation((name: string) => api.updateAccount({ body: { name } }));
}

export function useChangePassword() {
  const { api } = useSession();
  return useAccountMutation((body: { currentPassword: string; newPassword: string }) =>
    api.changePassword({ body }),
  );
}

export function useEndOtherSessions() {
  const { api } = useSession();
  return useAccountMutation(() => api.endOtherSessions({}));
}

export function useDisconnectGithub() {
  const { api } = useSession();
  return useAccountMutation(() => api.disconnectGithub({}));
}

/** Q&A index state; polls while the index is still being built. */
export function useAskIndex(id: string) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.askIndex(id),
    queryFn: ({ signal }) => api.askIndex({ params: { id }, signal }),
    refetchInterval: (query) =>
      query.state.data?.state === 'pending' || query.state.data?.state === 'indexing'
        ? 3000
        : false,
  });
}

export function useConversation(id: string, conversationId: string | null) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.conversation(id, conversationId ?? ''),
    queryFn: ({ signal }) =>
      api.conversation({ params: { id, conversationId: conversationId! }, signal }),
    enabled: !!conversationId,
    retry: false,
  });
}

export function useImpact(id: string, path: string | null, depth: number) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.impact(id, path ?? '', depth),
    queryFn: ({ signal }) =>
      api.impact({ params: { id }, query: { path: path!, maxDepth: depth }, signal }),
    enabled: !!path,
  });
}

export function useFileSymbols(id: string, path: string | null) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.symbols(id, path ?? ''),
    queryFn: ({ signal }) => api.fileSymbols({ params: { id }, query: { path: path! }, signal }),
    enabled: !!path,
  });
}

export function useSymbolImpact(
  id: string,
  path: string | null,
  symbol: string | null,
  depth: number,
) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.symbolImpact(id, path ?? '', symbol ?? '', depth),
    queryFn: ({ signal }) =>
      api.symbolImpact({
        params: { id },
        query: { path: path!, symbol: symbol!, maxDepth: depth },
        signal,
      }),
    enabled: !!path && !!symbol,
  });
}

export function useSetupGuide(id: string) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.setup(id),
    queryFn: ({ signal }) => api.setupGuide({ params: { id }, signal }),
  });
}

export function useInterview(id: string) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.interview(id),
    queryFn: ({ signal }) => api.interview({ params: { id }, signal }),
  });
}

export function usePolishQuestion(id: string) {
  const { api } = useSession();
  return useMutation({
    mutationFn: (questionId: string) =>
      api.interviewPolish({ params: { id }, body: { questionId } }),
  });
}

export function usePullRequest(id: string) {
  const { api } = useSession();
  return useMutation({
    mutationFn: (url: string) => api.pullRequest({ params: { id }, body: { url } }),
  });
}

export function useReport(id: string) {
  const { api } = useSession();
  return useMutation({ mutationFn: () => api.report({ params: { id } }) });
}

export function useDependencies(id: string) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.dependencies(id),
    queryFn: ({ signal }) => api.dependencies({ params: { id }, signal }),
  });
}

export function useArchitecture(id: string) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.architecture(id),
    queryFn: ({ signal }) => api.architecture({ params: { id }, signal }),
  });
}

export function useModules(id: string, level: number) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.modules(id, level),
    queryFn: ({ signal }) => api.modules({ params: { id }, query: { level }, signal }),
  });
}

export function useGraph(id: string, filters: GraphFilters) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.graph(id, filters),
    queryFn: ({ signal }) =>
      api.graph({
        params: { id },
        query: {
          maxNodes: filters.maxNodes,
          ...(filters.role ? { role: filters.role } : {}),
          ...(filters.directory ? { directory: filters.directory } : {}),
          ...(filters.focus ? { focus: filters.focus, depth: 1 } : {}),
        },
        signal,
      }),
    placeholderData: (previous) => previous,
  });
}

export function useFlow(id: string, entry: string | null, depth: number) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.flow(id, entry ?? '', depth),
    queryFn: ({ signal }) => api.flow({ params: { id }, query: { entry: entry!, depth }, signal }),
    enabled: !!entry,
  });
}
