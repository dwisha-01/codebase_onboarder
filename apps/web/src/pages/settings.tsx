import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PASSWORD_MIN_LENGTH, type AccountResponse } from '@onboarder/shared';
import { Loader2, LockKeyhole, MonitorSmartphone, Trash2, UserRound } from 'lucide-react';
import { GitHubMark } from '@/components/github-mark';
import {
  useEffect,
  useId,
  useState,
  type ComponentType,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useLocation, useSearch } from 'wouter';
import { ErrorState, LoadingBlock } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { API_BASE_URL, api } from '@/lib/api';
import { meKey } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/document-title';
import { describeError } from '@/lib/errors';
import { notify } from '@/lib/notify';
import { cn } from '@/lib/utils';

const accountKey = ['account'] as const;

function Section({
  icon: Icon,
  title,
  description,
  danger,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
  danger?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn(
        'bg-card grid gap-5 rounded-xl border p-5 sm:p-6 md:grid-cols-[16rem_minmax(0,1fr)]',
        danger ? 'border-danger/40' : 'border-border',
      )}
    >
      <div className="flex flex-col gap-1">
        <h2
          id={id}
          className={cn('flex items-center gap-2 font-semibold', danger && 'text-danger')}
        >
          <Icon className="size-4" />
          {title}
        </h2>
        <p className="text-muted-foreground text-sm">{description}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </section>
  );
}

function FieldError({ error }: { error: unknown }) {
  return (
    <p role="alert" className="text-destructive text-sm">
      {describeError(error).message}
    </p>
  );
}

function ProfileSection({ account }: { account: AccountResponse }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(account.user.name);
  const nameId = useId();
  const save = useMutation({
    mutationFn: () => api.updateAccount({ body: { name } }),
    onSuccess: (data) => {
      queryClient.setQueryData(accountKey, data);
      void queryClient.invalidateQueries({ queryKey: meKey });
      notify('Name saved');
    },
  });
  return (
    <Section icon={UserRound} title="Profile" description="How you appear in the app.">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={nameId}>Name</Label>
          <Input
            id={nameId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            required
            className="max-w-sm"
          />
        </div>
        <div className="flex flex-col gap-1.5 text-sm">
          <span className="text-muted-foreground">Signed in as</span>
          <span>
            {account.user.email ?? `@${account.user.githubLogin} on GitHub`}
            {account.user.email && account.user.githubLogin && (
              <span className="text-muted-foreground"> · GitHub @{account.user.githubLogin}</span>
            )}
          </span>
        </div>
        {save.isError && <FieldError error={save.error} />}
        <Button
          type="submit"
          variant="outline"
          className="w-max"
          disabled={save.isPending || name.trim() === account.user.name}
        >
          Save name
        </Button>
      </form>
    </Section>
  );
}

function PasswordSection({ account }: { account: AccountResponse }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [tried, setTried] = useState(false);
  const currentId = useId();
  const nextId = useId();
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: () => api.changePassword({ body: { currentPassword: current, newPassword: next } }),
    onSuccess: () => {
      setCurrent('');
      setNext('');
      setTried(false);
      void queryClient.invalidateQueries({ queryKey: accountKey });
      notify('Password changed. Other devices were signed out.');
    },
  });
  if (!account.hasPassword)
    return (
      <Section icon={LockKeyhole} title="Password" description="Used to log in with your email.">
        <p className="text-muted-foreground text-sm">
          You sign in with GitHub, so this account has no password to change.
        </p>
      </Section>
    );
  const tooShort = next.length < PASSWORD_MIN_LENGTH;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!tooShort) change.mutate();
  };
  return (
    <Section
      icon={LockKeyhole}
      title="Password"
      description="Changing it signs you out on every other device."
    >
      <form className="flex max-w-sm flex-col gap-4" onSubmit={submit}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={currentId}>Current password</Label>
          <Input
            id={currentId}
            type="password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            required
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={nextId}>New password</Label>
          <Input
            id={nextId}
            type="password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
            required
            aria-invalid={tried && tooShort}
            aria-describedby={`${nextId}-hint`}
          />
          <p
            id={`${nextId}-hint`}
            className={
              tried && tooShort ? 'text-destructive text-sm' : 'text-muted-foreground text-sm'
            }
          >
            At least {PASSWORD_MIN_LENGTH} characters.
          </p>
        </div>
        {change.isError && <FieldError error={change.error} />}
        <Button type="submit" variant="outline" className="w-max" disabled={change.isPending}>
          Change password
        </Button>
      </form>
    </Section>
  );
}

function GithubSection({ account }: { account: AccountResponse }) {
  const queryClient = useQueryClient();
  const disconnect = useMutation({
    mutationFn: () => api.disconnectGithub({}),
    onSuccess: (data) => {
      queryClient.setQueryData(accountKey, data);
      notify('GitHub disconnected');
    },
  });
  const connection = account.github.privateRepos;
  return (
    <Section
      icon={GitHubMark}
      title="Private repositories"
      description="Let the app read your private GitHub repositories. Their analyses are visible only to you."
    >
      {!account.github.available ? (
        <p className="text-muted-foreground text-sm">
          GitHub isn’t set up on this server yet. Whoever runs it needs to add GITHUB_CLIENT_ID and
          GITHUB_CLIENT_SECRET (see the README).
        </p>
      ) : connection ? (
        <>
          <p className="text-sm">
            Connected as <span className="font-medium">@{connection.login}</span>. Paste a private
            repository’s link on the home page to analyze it.
          </p>
          {disconnect.isError && <FieldError error={disconnect.error} />}
          <Button
            variant="outline"
            className="w-max"
            onClick={() => disconnect.mutate()}
            disabled={disconnect.isPending}
          >
            Disconnect GitHub
          </Button>
        </>
      ) : (
        <>
          <p className="text-muted-foreground text-sm">
            GitHub asks for full “repo” access, because it has no read-only option for this. The app
            only reads, the token is stored encrypted, and you can disconnect at any time.
          </p>
          <Button asChild className="w-max">
            <a href={`${API_BASE_URL}/api/auth/github?intent=private`}>
              <GitHubMark /> Connect GitHub
            </a>
          </Button>
        </>
      )}
    </Section>
  );
}

function SessionsSection({ account }: { account: AccountResponse }) {
  const queryClient = useQueryClient();
  const end = useMutation({
    mutationFn: () => api.endOtherSessions({}),
    onSuccess: ({ ended }) => {
      void queryClient.invalidateQueries({ queryKey: accountKey });
      notify(ended === 1 ? 'Signed out 1 other device' : `Signed out ${ended} other devices`);
    },
  });
  const others = Math.max(0, account.sessions - 1);
  return (
    <Section
      icon={MonitorSmartphone}
      title="Devices"
      description="Browsers and devices where you’re signed in."
    >
      <p className="text-sm">
        {others === 0
          ? 'You’re signed in only here.'
          : `You’re signed in here and on ${others} other ${others === 1 ? 'device' : 'devices'}.`}
      </p>
      {end.isError && <FieldError error={end.error} />}
      <Button
        variant="outline"
        className="w-max"
        onClick={() => end.mutate()}
        disabled={end.isPending || others === 0}
      >
        Sign out other devices
      </Button>
    </Section>
  );
}

function DeleteSection({ account }: { account: AccountResponse }) {
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const passwordId = useId();
  const confirmId = useId();
  const remove = useMutation({
    mutationFn: () =>
      api.deleteAccount({
        body: {
          password: account.hasPassword ? password : undefined,
          confirmation: confirmation as 'DELETE',
        },
      }),
    onSuccess: async () => {
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== meKey[0] });
      await queryClient.invalidateQueries({ queryKey: meKey });
      navigate('/login', { replace: true });
    },
  });
  return (
    <Section
      icon={Trash2}
      title="Delete account"
      danger
      description="Removes your account, your list of analyses and your private repositories’ analyses. This can’t be undone."
    >
      <form
        className="flex max-w-sm flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          remove.mutate();
        }}
      >
        {account.hasPassword && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={passwordId}>Your password</Label>
            <Input
              id={passwordId}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={confirmId}>Type DELETE to confirm</Label>
          <Input
            id={confirmId}
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            autoComplete="off"
            required
          />
        </div>
        {remove.isError && <FieldError error={remove.error} />}
        <Button
          type="submit"
          variant="destructive"
          className="w-max"
          disabled={remove.isPending || confirmation !== 'DELETE'}
        >
          {remove.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Delete my account
        </Button>
      </form>
    </Section>
  );
}

const GITHUB_MESSAGES: Record<string, { text: string; tone: 'success' | 'error' }> = {
  connected: {
    text: 'GitHub connected. You can analyze private repositories now.',
    tone: 'success',
  },
  'no-access': {
    text: 'GitHub didn’t grant repository access, so nothing was connected.',
    tone: 'error',
  },
  taken: {
    text: 'That GitHub account is already linked to another Codebase Onboarder account.',
    tone: 'error',
  },
};

export function SettingsPage() {
  useDocumentTitle('Account settings');
  const account = useQuery({
    queryKey: accountKey,
    queryFn: ({ signal }) => api.account({ signal }),
  });
  const github = new URLSearchParams(useSearch()).get('github');
  const [, navigate] = useLocation();
  useEffect(() => {
    // Coming back from GitHub: say how it went once, then drop the ?github= from the address.
    const message = github ? GITHUB_MESSAGES[github] : undefined;
    if (!message) return;
    notify(message.text, message.tone);
    navigate('/settings', { replace: true });
  }, [github, navigate]);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 pt-2">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">Account settings</h1>
        <p className="text-muted-foreground">Your profile, password, GitHub access and devices.</p>
      </div>
      {account.isPending && <LoadingBlock rows={6} label="Loading your account" shape="document" />}
      {account.isError && (
        <ErrorState error={account.error} onRetry={() => void account.refetch()} />
      )}
      {account.data && (
        <>
          <ProfileSection key={account.data.user.name} account={account.data} />
          <PasswordSection account={account.data} />
          <GithubSection account={account.data} />
          <SessionsSection account={account.data} />
          <DeleteSection account={account.data} />
        </>
      )}
    </div>
  );
}
