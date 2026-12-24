import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { describeError } from '@/lib/errors';
import { useMe } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { spacing, useTheme } from '@/lib/theme';
import { GitHubMark } from './github-mark';
import { Button, Text } from './ui';

/** "Continue with GitHub" and an "or", shown only when the server has GitHub sign-in set up. */
export function GithubButton() {
  const router = useRouter();
  const { colors } = useTheme();
  const { signInWithGithub } = useSession();
  const me = useMe();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  if (!me.data?.providers.github) return null;
  return (
    <View style={{ gap: spacing.sm }}>
      <Button
        variant="outline"
        title="Continue with GitHub"
        icon={busy ? undefined : <GitHubMark color={colors.foreground} />}
        loading={busy}
        accessibilityHint="Opens GitHub in a browser inside the app"
        onPress={async () => {
          setError(undefined);
          setBusy(true);
          try {
            if (await signInWithGithub()) router.replace('/');
          } catch (e) {
            setError(describeError(e).message);
          } finally {
            setBusy(false);
          }
        }}
      />
      {error ? (
        <Text tone="danger" size="sm" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <OrDivider />
    </View>
  );
}

/** "or" between GitHub and the email form, as on the web login page. */
function OrDivider() {
  const { colors } = useTheme();
  const line = { flex: 1, height: 1, backgroundColor: colors.border };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <View style={line} />
      <Text size="sm" tone="muted">
        or
      </Text>
      <View style={line} />
    </View>
  );
}
