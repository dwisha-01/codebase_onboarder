import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 200;

export const AuthUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Null for accounts created with GitHub only. */
  email: z.string().nullable(),
  githubLogin: z.string().nullable(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const MeResponseSchema = z.object({
  /** False when the server runs with AUTH_REQUIRED=false (no accounts at all). */
  authRequired: z.boolean(),
  user: AuthUserSchema.nullable(),
  providers: z.object({ password: z.boolean(), github: z.boolean() }),
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

const newPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH, { message: `Use at least ${PASSWORD_MIN_LENGTH} characters.` })
  .max(PASSWORD_MAX_LENGTH, { message: `Use at most ${PASSWORD_MAX_LENGTH} characters.` });

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ message: 'Enter a valid email address.' }));

export const SignupRequestSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { message: 'Enter your name.' })
    .max(80, { message: 'Use at most 80 characters.' }),
  email,
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, {
      message: `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
    })
    .max(PASSWORD_MAX_LENGTH, { message: `Use at most ${PASSWORD_MAX_LENGTH} characters.` }),
});
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const LoginRequestSchema = z.object({
  email,
  password: z.string().min(1, { message: 'Enter your password.' }).max(PASSWORD_MAX_LENGTH),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthUserResponseSchema = z.object({ user: AuthUserSchema });

/**
 * Sign-in for native apps, which can't rely on cookies: the session token comes back in the body
 * and is sent as `Authorization: Bearer <token>` afterwards. Same session as the cookie one.
 */
export const TokenAuthResponseSchema = z.object({
  user: AuthUserSchema,
  token: z.string(),
  /** ISO time when the session ends. */
  expiresAt: z.string(),
});
export type TokenAuthResponse = z.infer<typeof TokenAuthResponseSchema>;

/** Mobile GitHub sign-in: the one-time code from the link back to the app, and the PKCE verifier. */
export const TokenGithubRequestSchema = z.object({
  code: z.string().min(20).max(100),
  verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/, { message: 'Invalid verifier.' }),
});
export type TokenGithubRequest = z.infer<typeof TokenGithubRequestSchema>;

/** One-time code that lets the mobile app's in-app browser connect GitHub for this user. */
export const GithubMobileLinkResponseSchema = z.object({ link: z.string() });
export const LogoutResponseSchema = z.object({ ok: z.literal(true) });

export const OkResponseSchema = z.object({ ok: z.literal(true) });

// --- Forgot / reset password -----------------------------------------------------------------

export const ForgotPasswordRequestSchema = z.object({ email });
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export const ResetPasswordRequestSchema = z.object({
  token: z.string().min(20).max(200),
  password: newPassword,
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

// --- Account settings ------------------------------------------------------------------------

export const AccountResponseSchema = z.object({
  user: AuthUserSchema,
  /** False for accounts created with GitHub only (they have no email and password). */
  hasPassword: z.boolean(),
  /** Signed-in browsers and devices, including this one. */
  sessions: z.number().int(),
  github: z.object({
    /** GitHub sign-in is set up on this server. */
    available: z.boolean(),
    /** Access to private repositories, if the user connected it. */
    privateRepos: z.object({ login: z.string(), connectedAt: z.string() }).nullable(),
  }),
});
export type AccountResponse = z.infer<typeof AccountResponseSchema>;

export const UpdateAccountRequestSchema = z.object({
  name: z.string().trim().min(1, { message: 'Enter your name.' }).max(80),
});

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z
    .string()
    .min(1, { message: 'Enter your current password.' })
    .max(PASSWORD_MAX_LENGTH),
  newPassword,
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const DeleteAccountRequestSchema = z.object({
  /** Required for accounts that have a password. */
  password: z.string().max(PASSWORD_MAX_LENGTH).optional(),
  confirmation: z.literal('DELETE', { message: 'Type DELETE to confirm.' }),
});
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequestSchema>;

export const EndSessionsResponseSchema = z.object({ ended: z.number().int() });
