import {
  failedStageIndex,
  graphDataAvailable,
  STAGE_ORDER,
  STAGE_TEXT,
  type AnalysisStatus,
} from '@onboarder/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Screen } from '@/components/screen';
import { ErrorState, LoadingState } from '@/components/states';
import { Button, Card, Heading, Text } from '@/components/ui';
import { describeError } from '@/lib/errors';
import { useAnalysisStatus, useRetryAnalysis } from '@/lib/queries';
import { KEYS, writeValue } from '@/lib/storage';
import { radius, spacing, useTheme } from '@/lib/theme';

function ProgressBar({ value }: { value: number }) {
  const { colors } = useTheme();
  const percent = Math.round(value * 100);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="Analysis progress"
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{ height: 8, borderRadius: radius.full, backgroundColor: colors.muted }}
    >
      <View
        style={{
          width: `${percent}%`,
          height: 8,
          borderRadius: radius.full,
          backgroundColor: colors.primary,
        }}
      />
    </View>
  );
}

function StageList({ status }: { status: AnalysisStatus }) {
  const { colors } = useTheme();
  const failed = status.stage === 'failed';
  const current = failed ? failedStageIndex(status.progress) : STAGE_ORDER.indexOf(status.stage);
  return (
    <View accessibilityLabel="Analysis stages" style={{ gap: spacing.sm }}>
      {STAGE_ORDER.map((stage, index) => {
        const done = index < current || status.stage === 'ready';
        const active = index === current && !done;
        const mark = done ? '✓' : active ? (failed ? '✕' : '…') : '○';
        const state = done ? 'done' : active ? (failed ? 'failed here' : 'in progress') : 'waiting';
        return (
          <View
            key={stage}
            accessible
            accessibilityLabel={`${STAGE_TEXT[stage]}: ${state}`}
            style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}
          >
            {active && !failed ? (
              <ActivityIndicator size="small" color={colors.primary} style={{ width: 20 }} />
            ) : (
              <Text
                tone={done ? 'success' : active ? 'danger' : 'muted'}
                weight="700"
                style={{ width: 20, textAlign: 'center' }}
              >
                {mark}
              </Text>
            )}
            <Text tone={done || active ? 'default' : 'muted'} weight={active ? '600' : '400'}>
              {STAGE_TEXT[stage]}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export default function ProgressScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const status = useAnalysisStatus(id);
  const retry = useRetryAnalysis(id);
  const data = status.data;

  // Remember this analysis while it runs, so the app reopens it after a restart.
  useEffect(() => {
    if (!data) return;
    void writeValue(
      KEYS.activeAnalysis,
      data.stage === 'ready' || data.stage === 'failed' ? null : id,
    );
    if (data.stage === 'ready') router.replace(`/analysis/${id}/overview`);
  }, [data, id, router]);

  if (status.isPending) return <LoadingState label="Checking the analysis" />;
  if (!data)
    return (
      <Screen>
        <ErrorState error={status.error} onRetry={() => void status.refetch()} />
      </Screen>
    );

  const failed = data.stage === 'failed';
  return (
    <Screen>
      <Card>
        <Heading level={2}>{failed ? 'The analysis stopped' : 'Analyzing the repository'}</Heading>
        {!failed ? (
          <>
            <ProgressBar value={data.progress} />
            <Text tone="muted" accessibilityLiveRegion="polite">
              {Math.round(data.progress * 100)}% · {STAGE_TEXT[data.stage]}
            </Text>
          </>
        ) : (
          <Text tone="danger" accessibilityLiveRegion="assertive">
            {data.error?.message ?? 'Something went wrong.'}
          </Text>
        )}
        {status.isError ? (
          <Text size="sm" tone="muted">
            {describeError(status.error).title}. Trying again…
          </Text>
        ) : null}
        <StageList status={data} />
        {failed && data.canRetry ? (
          <Button title="Retry" loading={retry.isPending} onPress={() => retry.mutate()} />
        ) : null}
        {retry.isError ? <Text tone="danger">{describeError(retry.error).message}</Text> : null}
        {!failed && graphDataAvailable(data.stage) ? (
          <Button
            variant="outline"
            title="Open the results now"
            accessibilityHint="Everything except Ask is ready"
            onPress={() => router.push(`/analysis/${id}/overview`)}
          />
        ) : null}
        <Text size="sm" tone="muted">
          You can leave this screen; the analysis keeps running on the server.
        </Text>
      </Card>
    </Screen>
  );
}
