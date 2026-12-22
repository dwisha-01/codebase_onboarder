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
export const LogoutResponseSchema = z.object({ ok: z.literal(true) });
