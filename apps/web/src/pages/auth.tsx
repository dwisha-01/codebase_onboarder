import { useMutation } from '@tanstack/react-query';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { PASSWORD_MIN_LENGTH } from '@onboarder/shared';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { GitHubMark } from '@/components/github-mark';
import { LogoMark } from '@/components/logo';
import { RepoMapIllustration } from '@/components/repo-map-illustration';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { API_BASE_URL, api } from '@/lib/api';
import { safeNext, useLogin, useMe, useResetPassword, useSignup } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/document-title';
import { describeError } from '@/lib/errors';

function useNext(): string {
  return safeNext(new URLSearchParams(useSearch()).get('next'));
}

/** Two-column frame for the login and sign-up pages; the sketch column hides on small screens. */
function AuthFrame({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-h-[calc(100dvh-8rem)] items-center gap-10 py-4 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-16">
      <div className="mx-auto flex w-full max-w-sm flex-col gap-6 lg:mx-0">
        <div className="flex flex-col gap-3">
          <LogoMark className="size-10" />
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="text-muted-foreground">{intro}</p>
        </div>
        {children}
      </div>
      <div className="bg-accent/40 hidden flex-col gap-6 rounded-2xl border border-border p-10 lg:flex">
        <RepoMapIllustration className="w-full" />
        <p className="text-muted-foreground max-w-[46ch] text-lg leading-relaxed">
          Paste a GitHub link and get a map of the code: where it starts, how the files connect, and
          how to run it. Your analyses stay in your account.
        </p>
      </div>
    </div>
  );
}

function GitHubButton({ next }: { next: string }) {
  const me = useMe();
  if (!me.data?.providers.github) return null;
  return (
    <>
      <Button asChild variant="outline" size="lg" className="w-full">
        <a href={`${API_BASE_URL}/api/auth/github?next=${encodeURIComponent(next)}`}>
          <GitHubMark /> Continue with GitHub
        </a>
      </Button>
      <div className="text-muted-foreground flex items-center gap-3 text-sm" aria-hidden="true">
        <span className="bg-border h-px flex-1" />
        or with email
        <span className="bg-border h-px flex-1" />
      </div>
    </>
  );
}

function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  invalid,
  describedBy,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
  invalid?: boolean;
  describedBy?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        required
        className="h-11 pr-11"
        aria-invalid={invalid}
        aria-describedby={describedBy}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="text-muted-foreground hover:text-foreground absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-md"
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
      >
        {visible ? (
          <EyeOff className="size-4" aria-hidden="true" />
        ) : (
          <Eye className="size-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

function FormError({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="border-danger/40 bg-danger-soft text-danger-strong rounded-lg border px-3 py-2 text-sm"
    >
      {children}
    </p>
  );
}

export function LoginPage() {
  useDocumentTitle('Log in');
  const next = useNext();
  const [, navigate] = useLocation();
  const githubFailed = new URLSearchParams(useSearch()).get('error') === 'github';
  const login = useLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const emailId = useId();
  const passwordId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate({ email, password }, { onSuccess: () => navigate(next, { replace: true }) });
  };

  return (
    <AuthFrame title="Log in" intro="Welcome back. Pick up where you left off.">
      {githubFailed && (
        <FormError>GitHub sign-in didn’t finish. Try again, or log in with email.</FormError>
      )}
      <GitHubButton next={next} />
      <form onSubmit={submit} className="flex flex-col gap-4" aria-label="Log in">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={emailId}>Email</Label>
          <Input
            id={emailId}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            autoFocus
            className="h-11"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor={passwordId}>Password</Label>
            <Link
              href="/forgot-password"
              className="text-link text-sm underline-offset-2 hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <PasswordInput
            id={passwordId}
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
          />
        </div>
        {login.isError && <FormError>{describeError(login.error).message}</FormError>}
        <Button type="submit" size="lg" disabled={login.isPending}>
          {login.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Log in
        </Button>
      </form>
      <p className="text-muted-foreground text-sm">
        New here?{' '}
        <Link
          href={`/signup${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`}
          className="text-link font-medium underline-offset-2 hover:underline"
        >
          Create an account
        </Link>
      </p>
    </AuthFrame>
  );
}

export function SignupPage() {
  useDocumentTitle('Create an account');
  const next = useNext();
  const [, navigate] = useLocation();
  const signup = useSignup();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tried, setTried] = useState(false);
  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const tooShort = password.length < PASSWORD_MIN_LENGTH;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (tooShort) return;
    signup.mutate(
      { name, email, password },
      { onSuccess: () => navigate(next, { replace: true }) },
    );
  };

  return (
    <AuthFrame
      title="Create an account"
      intro="It takes a few seconds. Your analyses are saved to your account."
    >
      <GitHubButton next={next} />
      <form onSubmit={submit} className="flex flex-col gap-4" aria-label="Create an account">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={nameId}>Your name</Label>
          <Input
            id={nameId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            required
            autoFocus
            maxLength={80}
            className="h-11"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={emailId}>Email</Label>
          <Input
            id={emailId}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            className="h-11"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={passwordId}>Password</Label>
          <PasswordInput
            id={passwordId}
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            invalid={tried && tooShort}
            describedBy={`${passwordId}-hint`}
          />
          <p
            id={`${passwordId}-hint`}
            className={
              tried && tooShort ? 'text-destructive text-sm' : 'text-muted-foreground text-sm'
            }
          >
            At least {PASSWORD_MIN_LENGTH} characters. A short sentence works well.
          </p>
        </div>
        {signup.isError && <FormError>{describeError(signup.error).message}</FormError>}
        <Button type="submit" size="lg" disabled={signup.isPending}>
          {signup.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Create account
        </Button>
      </form>
      <p className="text-muted-foreground text-sm">
        Already have an account?{' '}
        <Link
          href={`/login${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`}
          className="text-link font-medium underline-offset-2 hover:underline"
        >
          Log in
        </Link>
      </p>
    </AuthFrame>
  );
}

export function ForgotPasswordPage() {
  useDocumentTitle('Forgot password');
  const [email, setEmail] = useState('');
  const emailId = useId();
  const forgot = useMutation({
    mutationFn: (value: string) => api.forgotPassword({ body: { email: value } }),
  });
  return (
    <AuthFrame
      title="Forgot your password?"
      intro="Enter the email you signed up with and we’ll send you a link to choose a new one."
    >
      {forgot.isSuccess ? (
        <div
          role="status"
          className="border-success/40 bg-success-soft text-success-strong flex flex-col gap-1 rounded-lg border px-4 py-3 text-sm"
        >
          <p className="font-medium">Check your email</p>
          <p>
            If an account uses {email}, a reset link is on its way. It works once, for an hour. Not
            there after a few minutes? Look in spam, or try again.
          </p>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          aria-label="Send a reset link"
          onSubmit={(e) => {
            e.preventDefault();
            forgot.mutate(email);
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={emailId}>Email</Label>
            <Input
              id={emailId}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
              autoFocus
              className="h-11"
            />
          </div>
          {forgot.isError && <FormError>{describeError(forgot.error).message}</FormError>}
          <Button type="submit" size="lg" disabled={forgot.isPending}>
            {forgot.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
            Send reset link
          </Button>
        </form>
      )}
      <p className="text-muted-foreground text-sm">
        Remembered it?{' '}
        <Link href="/login" className="text-link font-medium underline-offset-2 hover:underline">
          Back to log in
        </Link>
      </p>
    </AuthFrame>
  );
}

export function ResetPasswordPage() {
  useDocumentTitle('Choose a new password');
  const token = new URLSearchParams(useSearch()).get('token') ?? '';
  const [, navigate] = useLocation();
  const reset = useResetPassword();
  const [password, setPassword] = useState('');
  const [tried, setTried] = useState(false);
  const passwordId = useId();
  const tooShort = password.length < PASSWORD_MIN_LENGTH;

  if (!token)
    return (
      <AuthFrame
        title="This link is incomplete"
        intro="Open the link from the email again, or ask for a new one."
      >
        <Button asChild size="lg">
          <Link href="/forgot-password">Send a new reset link</Link>
        </Button>
      </AuthFrame>
    );

  return (
    <AuthFrame
      title="Choose a new password"
      intro="After this you’re signed in, and every other device is signed out."
    >
      <form
        className="flex flex-col gap-4"
        aria-label="Choose a new password"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (tooShort) return;
          reset.mutate({ token, password }, { onSuccess: () => navigate('/', { replace: true }) });
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={passwordId}>New password</Label>
          <PasswordInput
            id={passwordId}
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            invalid={tried && tooShort}
            describedBy={`${passwordId}-hint`}
          />
          <p
            id={`${passwordId}-hint`}
            className={
              tried && tooShort ? 'text-destructive text-sm' : 'text-muted-foreground text-sm'
            }
          >
            At least {PASSWORD_MIN_LENGTH} characters.
          </p>
        </div>
        {reset.isError && (
          <FormError>
            {describeError(reset.error).message}{' '}
            <Link href="/forgot-password" className="font-medium underline">
              Send a new link
            </Link>
          </FormError>
        )}
        <Button type="submit" size="lg" disabled={reset.isPending}>
          {reset.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Save new password
        </Button>
      </form>
    </AuthFrame>
  );
}
