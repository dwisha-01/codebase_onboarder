import {
  ChangePasswordRequestSchema,
  UpdateAccountRequestSchema,
  type AccountResponse,
} from '@onboarder/shared';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { GitHubMark } from '@/components/github-mark';
import { Screen } from '@/components/screen';
import { ErrorState, LoadingState } from '@/components/states';
import { useToast } from '@/components/toast';
import { Button, Card, Heading, Text, TextField } from '@/components/ui';
import { describeError } from '@/lib/errors';
import { fieldErrors } from '@/lib/forms';
import { GITHUB_CONNECT_MESSAGES, githubStartUrl, openGithub, returnUrl } from '@/lib/github-auth';
import {
  useAccount,
  useChangePassword,
  useDisconnectGithub,
  useEndOtherSessions,
  useRenameAccount,
} from '@/lib/queries';
import { useSession } from '@/lib/session';
import { spacing, useTheme } from '@/lib/theme';

function Section({
  title,
  description,
  danger,
  children,
}: {
  title: string;
  description: string;
  danger?: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Card style={danger ? { borderColor: colors.danger } : undefined}>
      <Heading level={3}>{title}</Heading>
      <Text size="sm" tone="muted">
        {description}
      </Text>
      <View style={{ gap: spacing.md, marginTop: spacing.xs }}>{children}</View>
    </Card>
  );
}

function ProfileSection({ account }: { account: AccountResponse }) {
  const toast = useToast();
  const rename = useRenameAccount();
  const [name, setName] = useState(account.user.name);
  const [error, setError] = useState<string>();
  return (
    <Section title="Profile" description="Your name is shown in the app.">
      <TextField
        label="Name"
        value={name}
        onChangeText={setName}
        error={error}
        autoCapitalize="words"
        textContentType="name"
      />
      {account.user.email ? <Text tone="muted">Email: {account.user.email}</Text> : null}
      {account.user.githubLogin ? (
        <Text tone="muted">GitHub: @{account.user.githubLogin}</Text>
      ) : null}
      <Button
        variant="outline"
        title="Save name"
        loading={rename.isPending}
        disabled={name.trim() === account.user.name}
        onPress={() => {
          const parsed = UpdateAccountRequestSchema.safeParse({ name });
          if (!parsed.success) return setError(fieldErrors(parsed.error.issues).name);
          setError(undefined);
          rename.mutate(parsed.data.name, {
            onSuccess: () => toast('Name saved'),
            onError: (e) => setError(describeError(e).message),
          });
        }}
      />
    </Section>
  );
}

function PasswordSection({ account }: { account: AccountResponse }) {
  const toast = useToast();
  const change = useChangePassword();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (!account.hasPassword)
    return (
      <Section title="Password" description="Used to log in with your email.">
        <Text tone="muted">
          You sign in with GitHub, so this account has no password to change.
        </Text>
      </Section>
    );
  return (
    <Section title="Password" description="Changing it signs you out on every other device.">
      <TextField
        label="Current password"
        value={current}
        onChangeText={setCurrent}
        error={errors.currentPassword}
        secureTextEntry
        textContentType="password"
        autoComplete="current-password"
      />
      <TextField
        label="New password"
        hint="At least 8 characters."
        value={next}
        onChangeText={setNext}
        error={errors.newPassword}
        secureTextEntry
        textContentType="newPassword"
        autoComplete="new-password"
      />
      <Button
        variant="outline"
        title="Change password"
        loading={change.isPending}
        onPress={() => {
          const parsed = ChangePasswordRequestSchema.safeParse({
            currentPassword: current,
            newPassword: next,
          });
          if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
          setErrors({});
          change.mutate(parsed.data, {
            onSuccess: () => {
              setCurrent('');
              setNext('');
              toast('Password changed. Other devices were signed out.');
            },
            onError: (e) => setErrors({ currentPassword: describeError(e).message }),
          });
        }}
      />
    </Section>
  );
}

function GithubSection({ account }: { account: AccountResponse }) {
  const toast = useToast();
  const { colors } = useTheme();
  const { api, serverUrl } = useSession();
  const { refetch } = useAccount();
  const disconnect = useDisconnectGithub();
  const [busy, setBusy] = useState(false);
  const connection = account.github.privateRepos;

  const connect = async () => {
    setBusy(true);
    try {
      const { link } = await api.githubMobileLink({});
      const returnTo = returnUrl();
      const back = await openGithub(
        githubStartUrl(serverUrl ?? '', { intent: 'private', link, returnTo }),
        returnTo,
      );
      if (back?.github) {
        const message = GITHUB_CONNECT_MESSAGES[back.github] ?? GITHUB_CONNECT_MESSAGES.failed!;
        toast(message.text, message.ok ? 'success' : 'error');
      }
      await refetch();
    } catch (e) {
      toast(describeError(e).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Private repositories"
      description="Let the app read your private GitHub repositories. Their analyses are visible only to you."
    >
      {!account.github.available ? (
        <Text tone="muted">
          GitHub isn’t set up on this server yet. Whoever runs it needs to add GITHUB_CLIENT_ID and
          GITHUB_CLIENT_SECRET (see the README).
        </Text>
      ) : connection ? (
        <>
          <Text>
            Connected as @{connection.login}. Paste a private repository’s link on the home screen
            to analyze it.
          </Text>
          <Button
            variant="outline"
            title="Disconnect GitHub"
            loading={disconnect.isPending}
            onPress={() =>
              disconnect.mutate(undefined, {
                onSuccess: () => toast('GitHub disconnected'),
                onError: (e) => toast(describeError(e).message, 'error'),
              })
            }
          />
        </>
      ) : (
        <>
          <Text tone="muted">
            GitHub asks for full “repo” access, because it has no read-only option for this. The app
            only reads, the token is stored encrypted, and you can disconnect at any time.
          </Text>
          <Button
            title="Connect GitHub"
            loading={busy}
            icon={busy ? undefined : <GitHubMark color={colors.primaryForeground} />}
            accessibilityHint="Opens GitHub in a browser inside the app"
            onPress={() => void connect()}
          />
        </>
      )}
    </Section>
  );
}

function DevicesSection({ account }: { account: AccountResponse }) {
  const toast = useToast();
  const end = useEndOtherSessions();
  const others = account.sessions - 1;
  return (
    <Section title="Devices" description="Browsers and devices where you’re signed in.">
      <Text>
        {others <= 0
          ? 'You’re signed in only here.'
          : `You’re also signed in on ${others} other ${others === 1 ? 'device' : 'devices'}.`}
      </Text>
      <Button
        variant="outline"
        title="Sign out other devices"
        disabled={others <= 0}
        loading={end.isPending}
        onPress={() =>
          end.mutate(undefined, {
            onSuccess: ({ ended }) =>
              toast(
                ended === 1 ? 'Signed out 1 other device' : `Signed out ${ended} other devices`,
              ),
            onError: (e) => toast(describeError(e).message, 'error'),
          })
        }
      />
    </Section>
  );
}

function DeleteSection({ account }: { account: AccountResponse }) {
  const router = useRouter();
  const { api, dropToken } = useSession();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  return (
    <Section
      title="Delete account"
      danger
      description="Removes your account, your list of analyses and your private repositories’ analyses. This can’t be undone."
    >
      {account.hasPassword ? (
        <TextField
          label="Your password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          textContentType="password"
        />
      ) : null}
      <TextField
        label="Type DELETE to confirm"
        value={confirm}
        onChangeText={setConfirm}
        autoCapitalize="characters"
      />
      {error ? (
        <Text tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Button
        variant="danger"
        title="Delete my account"
        disabled={confirm !== 'DELETE' || (account.hasPassword && !password)}
        loading={busy}
        onPress={async () => {
          setBusy(true);
          setError(undefined);
          try {
            await api.deleteAccount({
              body: { confirmation: 'DELETE', ...(account.hasPassword ? { password } : {}) },
            });
            await dropToken();
            router.replace('/sign-in');
          } catch (e) {
            setError(describeError(e).message);
          } finally {
            setBusy(false);
          }
        }}
      />
    </Section>
  );
}

export default function AccountScreen() {
  const router = useRouter();
  const { signOut } = useSession();
  const account = useAccount();
  const [leaving, setLeaving] = useState(false);
  return (
    <Screen refreshing={account.isRefetching} onRefresh={() => void account.refetch()}>
      <Text tone="muted">Your profile, password, GitHub access and devices.</Text>
      {account.isPending ? (
        <LoadingState label="Loading your account" />
      ) : account.isError ? (
        <ErrorState error={account.error} onRetry={() => void account.refetch()} />
      ) : (
        <>
          <ProfileSection account={account.data} />
          <PasswordSection account={account.data} />
          <GithubSection account={account.data} />
          <DevicesSection account={account.data} />
          <Button
            variant="outline"
            title="Log out"
            loading={leaving}
            onPress={async () => {
              setLeaving(true);
              await signOut();
              router.replace('/sign-in');
            }}
          />
          <DeleteSection account={account.data} />
        </>
      )}
    </Screen>
  );
}
