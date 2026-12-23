import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LoginRequest, ResetPasswordRequest, SignupRequest } from '@onboarder/shared';
import { api } from './api';

export const meKey = ['auth', 'me'] as const;

/** Who is signed in, whether this server needs a login, and which sign-in methods it offers. */
export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: ({ signal }) => api.me({ signal }),
    retry: 1,
    staleTime: 5 * 60_000,
  });
}

/** After signing in or out, drop everything cached for the previous user. */
function useResetForUser() {
  const queryClient = useQueryClient();
  return async () => {
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== meKey[0] });
    await queryClient.invalidateQueries({ queryKey: meKey });
  };
}

export function useLogin() {
  const reset = useResetForUser();
  return useMutation({
    mutationFn: (body: LoginRequest) => api.login({ body }),
    onSuccess: reset,
  });
}

export function useSignup() {
  const reset = useResetForUser();
  return useMutation({
    mutationFn: (body: SignupRequest) => api.signup({ body }),
    onSuccess: reset,
  });
}

export function useResetPassword() {
  const reset = useResetForUser();
  return useMutation({
    mutationFn: (body: ResetPasswordRequest) => api.resetPassword({ body }),
    onSuccess: reset,
  });
}

export function useLogout() {
  const reset = useResetForUser();
  return useMutation({ mutationFn: () => api.logout({}), onSettled: reset });
}

/** Where to go after signing in: only same-site paths, never back to the login pages. */
export function safeNext(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\'))
    return '/';
  if (PUBLIC_PATHS.some((p) => value.startsWith(p))) return '/';
  return value;
}

export const PUBLIC_PATHS = ['/login', '/signup', '/forgot-password', '/reset-password'];
