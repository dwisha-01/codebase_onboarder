import {
  DEMO_ANALYSIS_ID,
  EXAMPLE_REPOSITORIES,
  validateAnalyzeForm,
  type AnalysisStage,
  type AnalyzeFormErrors,
} from '@onboarder/shared';
import { Link, Redirect, Stack, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Screen } from '@/components/screen';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Badge, Button, Card, Heading, Row, Text, TextField } from '@/components/ui';
import { describeError } from '@/lib/errors';
import { relativeTime } from '@/lib/format';
import { useAnalyze, useMe, useRecentAnalyses } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { KEYS, readValue } from '@/lib/storage';
import { spacing, TOUCH } from '@/lib/theme';

/** Reopen an analysis that was in progress when the app was closed, once per launch. */
let resumeChecked = false;

const STAGE_BADGE: Record<AnalysisStage, { label: string; tone: 'success' | 'danger' | 'info' }> = {
  queued: { label: 'Waiting', tone: 'info' },
  cloning: { label: 'Running', tone: 'info' },
  scanning: { label: 'Running', tone: 'info' },
  analyzing: { label: 'Running', tone: 'info' },
  graphing: { label: 'Running', tone: 'info' },
  chunking: { label: 'Almost done', tone: 'info' },
  embedding: { label: 'Almost done', tone: 'info' },
  ready: { label: 'Ready', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
};

function SettingsButton() {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Settings"
      onPress={() => router.push('/settings')}
      style={{ minWidth: TOUCH, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text tone="link" weight="600">
        Settings
      </Text>
    </Pressable>
  );
}

function AnalyzeForm() {
  const router = useRouter();
  const analyze = useAnalyze();
  const [url, setUrl] = useState('');
  const [ref, setRef] = useState('');
  const [errors, setErrors] = useState<AnalyzeFormErrors>({});

  const submit = (values = { url, ref }) => {
    const found = validateAnalyzeForm(values);
    setErrors(found);
    if (found.url || found.ref) return;
    analyze.mutate(
      { url: values.url.trim(), ...(values.ref.trim() ? { ref: values.ref.trim() } : {}) },
      { onSuccess: (result) => router.push(`/analysis/${result.analysisId}`) },
    );
  };

  return (
    <Card>
      <Heading level={2}>Analyze a repository</Heading>
      <Text tone="muted">
        Paste a GitHub link. The code is read, never run, and you get a map of how it fits together.
      </Text>
      <TextField
        label="GitHub repository URL"
        placeholder="https://github.com/owner/name"
        value={url}
        onChangeText={setUrl}
        error={errors.url}
        keyboardType="url"
        returnKeyType="go"
        onSubmitEditing={() => submit()}
      />
      <TextField
        label="Branch or tag (optional)"
        placeholder="main"
        value={ref}
        onChangeText={setRef}
        error={errors.ref}
        returnKeyType="go"
        onSubmitEditing={() => submit()}
      />
      {analyze.isError ? (
        <Text tone="danger" accessibilityLiveRegion="polite">
          {describeError(analyze.error).message}
        </Text>
      ) : null}
      <Button title="Analyze" loading={analyze.isPending} onPress={() => submit()} />
      <Text size="sm" tone="muted">
        Or try one:
      </Text>
      <View style={{ gap: spacing.xs }}>
        {EXAMPLE_REPOSITORIES.map((example) => (
          <Row
            key={example.url}
            accessibilityLabel={`Analyze ${example.label}, ${example.description}`}
            onPress={() => {
              setUrl(example.url);
              setRef('');
              submit({ url: example.url, ref: '' });
            }}
          >
            <View style={{ flex: 1 }}>
              <Text weight="500" mono>
                {example.label}
              </Text>
              <Text size="sm" tone="muted">
                {example.description}
              </Text>
            </View>
            <Text tone="link">Analyze</Text>
          </Row>
        ))}
      </View>
    </Card>
  );
}

function RecentList() {
  const router = useRouter();
  const recent = useRecentAnalyses();
  return (
    <Card>
      <Heading level={2}>Your analyses</Heading>
      <Row
        accessibilityLabel="Open the example analysis"
        onPress={() => router.push(`/analysis/${DEMO_ANALYSIS_ID}`)}
      >
        <View style={{ flex: 1 }}>
          <Text weight="500">Example analysis</Text>
          <Text size="sm" tone="muted">
            A small notes API, ready to explore (when the server runs in demo mode).
          </Text>
        </View>
      </Row>
      {recent.isPending ? (
        <LoadingState label="Loading your analyses" />
      ) : recent.isError ? (
        <ErrorState error={recent.error} onRetry={() => void recent.refetch()} />
      ) : recent.data.analyses.length === 0 ? (
        <EmptyState
          title="No analyses yet"
          message="Paste a GitHub link above or pick an example to start."
        />
      ) : (
        recent.data.analyses.map((a) => {
          const badge = STAGE_BADGE[a.stage];
          return (
            <Row
              key={a.analysisId}
              accessibilityLabel={`${a.owner}/${a.name}, ${badge.label}, ${relativeTime(a.createdAt)}`}
              onPress={() => router.push(`/analysis/${a.analysisId}`)}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text weight="500" mono numberOfLines={1}>
                  {a.owner}/{a.name}
                </Text>
                <Text size="sm" tone="muted">
                  {a.resolvedRef ?? a.requestedRef ?? 'default branch'} ·{' '}
                  {relativeTime(a.createdAt)}
                </Text>
              </View>
              <Badge label={badge.label} tone={badge.tone} />
            </Row>
          );
        })
      )}
    </Card>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const { ready, serverUrl, token, dropToken } = useSession();
  const me = useMe();
  const recent = useRecentAnalyses();
  const signedOut = !!me.data?.authRequired && !me.data.user;

  useEffect(() => {
    if (signedOut && token) void dropToken();
  }, [signedOut, token, dropToken]);

  useEffect(() => {
    if (resumeChecked || !me.data || signedOut) return;
    resumeChecked = true;
    void readValue(KEYS.activeAnalysis).then((id) => {
      if (id) router.push(`/analysis/${id}`);
    });
  }, [me.data, signedOut, router]);

  if (!ready) return <LoadingState />;
  if (!serverUrl) return <Redirect href="/settings" />;
  if (me.isPending) return <LoadingState label="Connecting to the server" />;
  if (me.isError)
    return (
      <Screen>
        <Stack.Screen options={{ headerRight: () => <SettingsButton /> }} />
        <ErrorState error={me.error} onRetry={() => void me.refetch()} />
      </Screen>
    );
  if (signedOut) return <Redirect href="/sign-in" />;

  return (
    <Screen refreshing={recent.isRefetching} onRefresh={() => void recent.refetch()}>
      <Stack.Screen options={{ headerRight: () => <SettingsButton /> }} />
      {me.data.user ? (
        <Text tone="muted">Signed in as {me.data.user.name}</Text>
      ) : (
        <Text tone="muted">
          This server runs without accounts. <Link href="/settings">Change server</Link>
        </Text>
      )}
      <AnalyzeForm />
      <RecentList />
    </Screen>
  );
}
