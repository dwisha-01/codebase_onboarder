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
};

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
