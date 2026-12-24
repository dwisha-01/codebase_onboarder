import {
  DEMO_ANALYSIS_ID,
  validateAnalyzeForm,
  type AnalysisStage,
  type AnalyzeFormErrors,
} from '@onboarder/shared';
import { Link, Redirect, Stack, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { HeaderButtons } from '@/components/header-buttons';
import { Screen } from '@/components/screen';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Badge, Button, Card, Heading, Row, Text, TextField } from '@/components/ui';
import { describeError } from '@/lib/errors';
import { relativeTime } from '@/lib/format';
import { useAnalysisStatus, useAnalyze, useMe, useRecentAnalyses } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { KEYS, readValue } from '@/lib/storage';
import { radius, spacing, useTheme } from '@/lib/theme';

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

function AnalyzeForm() {
  const router = useRouter();
  const analyze = useAnalyze();
  const [url, setUrl] = useState('');
  const [ref, setRef] = useState('');
  const [errors, setErrors] = useState<AnalyzeFormErrors>({});

  const submit = () => {
    const found = validateAnalyzeForm({ url, ref });
    setErrors(found);
    if (found.url || found.ref) return;
    analyze.mutate(
      { url: url.trim(), ...(ref.trim() ? { ref: ref.trim() } : {}) },
      { onSuccess: (result) => router.push(`/analysis/${result.analysisId}`) },
    );
  };

  return (
    <Card>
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
    </Card>
  );
}

function RecentList() {
  const router = useRouter();
  const recent = useRecentAnalyses();
  return (
    <Card>
      <Heading level={2}>Recent analyses</Heading>
      {recent.isPending ? (
        <LoadingState label="Loading your analyses" />
      ) : recent.isError ? (
        <ErrorState error={recent.error} onRetry={() => void recent.refetch()} />
      ) : recent.data.analyses.length === 0 ? (
        <EmptyState
          title="No analyses yet"
          message="Paste a GitHub link above to analyze your first repository."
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

/** Shown when the server runs in DEMO_MODE: the bundled sample needs no internet or models. */
function DemoCard() {
  const router = useRouter();
  const demo = useAnalysisStatus(DEMO_ANALYSIS_ID);
  if (!demo.data) return null;
  return (
    <Card>
      <Text>
        <Text weight="600">Try the demo:</Text> a small notes API, already analyzed on this server.
      </Text>
      <Button
        variant="outline"
        title="Open the demo"
        onPress={() => router.push(`/analysis/${DEMO_ANALYSIS_ID}/overview`)}
      />
    </Card>
  );
}

const STEPS = [
  {
    title: 'Paste a link',
    text: 'Any public GitHub repository. Add a branch or tag if you want something other than the default.',
  },
  {
    title: 'It reads the code',
    text: 'The repository is downloaded and read file by file. Nothing in it is run. Small projects take under a minute.',
  },
  {
    title: 'Find your way around',
    text: 'See where the app starts, how files depend on each other, how to run it, and ask questions about the code.',
  },
];

function HowItWorks() {
  const { colors } = useTheme();
  return (
    <View style={{ gap: spacing.md }}>
      <Heading level={2}>How it works</Heading>
      {STEPS.map((step, i) => (
        <View key={step.title} style={{ flexDirection: 'row', gap: spacing.md }}>
          <View
            importantForAccessibility="no"
            style={{
              width: 32,
              height: 32,
              borderRadius: radius.full,
              borderWidth: 2,
              borderColor: colors.primary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text size="sm" weight="600" tone="primary">
              {i + 1}
            </Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text weight="600">{step.title}</Text>
            <Text size="sm" tone="muted">
              {step.text}
            </Text>
          </View>
        </View>
      ))}
    </View>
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
        <Stack.Screen options={{ headerRight: () => <HeaderButtons /> }} />
        <ErrorState error={me.error} onRetry={() => void me.refetch()} />
      </Screen>
    );
  if (signedOut) return <Redirect href="/sign-in" />;

  return (
    <Screen refreshing={recent.isRefetching} onRefresh={() => void recent.refetch()}>
      <Stack.Screen options={{ headerRight: () => <HeaderButtons /> }} />
      <View style={{ gap: spacing.sm }}>
        <Text size="xxl" weight="600" accessibilityRole="header">
          Understand a codebase before you touch it
        </Text>
        <Text tone="muted" size="lg">
          Paste a link to a GitHub repository. You get a map of the code: where it starts, how the
          files connect, and how to get it running.
        </Text>
      </View>
      {!me.data.user ? (
        <Text tone="muted">
          This server runs without accounts. <Link href="/settings">Change server</Link>
        </Text>
      ) : null}
      <AnalyzeForm />
      <DemoCard />
      <HowItWorks />
      <RecentList />
    </Screen>
  );
}
