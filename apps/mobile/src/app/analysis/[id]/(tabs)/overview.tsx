import type { OverviewResponse } from '@onboarder/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Screen } from '@/components/screen';
import { ErrorState, LoadingState } from '@/components/states';
import { Badge, Button, Card, Heading, Note, Row, Text } from '@/components/ui';
import { fileHref } from '@/lib/deep-links';
import { formatNumber, plural } from '@/lib/format';
import { useOverview, useReport } from '@/lib/queries';
import { shareText } from '@/lib/share';
import { describeError } from '@/lib/errors';
import { radius, spacing, TOUCH, useTheme } from '@/lib/theme';

function ScopeSwitch({
  scope,
  onChange,
}: {
  scope: 'app' | 'all';
  onChange: (s: 'app' | 'all') => void;
}) {
  const { colors } = useTheme();
  const options = [
    { id: 'app', label: 'App code' },
    { id: 'all', label: 'Everything' },
  ] as const;
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Which files to count"
      style={{
        flexDirection: 'row',
        backgroundColor: colors.muted,
        borderRadius: radius.md,
        padding: 2,
      }}
    >
      {options.map((o) => {
        const selected = o.id === scope;
        return (
          <Pressable
            key={o.id}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onChange(o.id)}
            style={{
              flex: 1,
              minHeight: TOUCH - 8,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: radius.sm,
              backgroundColor: selected ? colors.background : 'transparent',
            }}
          >
            <Text weight={selected ? '600' : '400'} tone={selected ? 'default' : 'muted'}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View
      accessible
      accessibilityLabel={`${formatNumber(value)} ${label}`}
      style={{ width: '47%', gap: 2 }}
    >
      <Text size="xl" weight="600">
        {formatNumber(value)}
      </Text>
      <Text size="sm" tone="muted">
        {label}
      </Text>
    </View>
  );
}

function Body({ id, data }: { id: string; data: OverviewResponse }) {
  const router = useRouter();
  const open = (path: string, line?: number) =>
    router.push(fileHref({ analysisId: id, path, start: line, end: line }));
  const { counts } = data;
  return (
    <>
      <Card>
        <Text>{data.summary}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
          <Stat label="files" value={counts.files} />
          <Stat label="lines" value={counts.lines} />
          <Stat label="functions and classes" value={counts.symbols} />
          <Stat label="endpoints" value={counts.endpoints} />
          <Stat label="entry points" value={counts.entryPoints} />
          <Stat label="import cycles" value={counts.cycles} />
        </View>
      </Card>

      <Card>
        <Heading level={3}>Start here</Heading>
        {data.startHere.mostConnected.length === 0 ? (
          <Text tone="muted">No file is imported by others.</Text>
        ) : (
          data.startHere.mostConnected.map((f) => (
            <Row
              key={f.path}
              onPress={() => open(f.path)}
              accessibilityLabel={`${f.path}, used by ${plural(f.fanIn, 'file')}`}
            >
              <View style={{ flex: 1 }}>
                <Text mono size="sm" tone="link" numberOfLines={2}>
                  {f.path}
                </Text>
                <Text size="sm" tone="muted">
                  Used by {plural(f.fanIn, 'file')}
                </Text>
              </View>
            </Row>
          ))
        )}
      </Card>

      <Card>
        <Heading level={3}>Entry points</Heading>
        {data.entryPoints.length === 0 ? (
          <Text tone="muted">No entry points were detected.</Text>
        ) : (
          data.entryPoints.map((e) => (
            <Row
              key={e.path}
              onPress={() => open(e.path)}
              accessibilityLabel={`${e.path}: ${e.reasons.join(', ')}`}
            >
              <View style={{ flex: 1 }}>
                <Text mono size="sm" tone="link">
                  {e.path}
                </Text>
                <Text size="sm" tone="muted">
                  {e.reasons.join(' · ')}
                </Text>
              </View>
            </Row>
          ))
        )}
      </Card>

      {data.startHere.endpoints.length > 0 ? (
        <Card>
          <Heading level={3}>Endpoints</Heading>
          {data.startHere.endpoints.map((e) => (
            <Row
              key={`${e.method} ${e.route} ${e.path}:${e.line}`}
              onPress={() => open(e.path, e.line)}
              accessibilityLabel={`${e.method} ${e.route}, in ${e.path} line ${e.line}`}
            >
              <Badge label={e.method} tone="accent" />
              <View style={{ flex: 1 }}>
                <Text mono size="sm">
                  {e.route}
                </Text>
                <Text size="sm" tone="muted" numberOfLines={1}>
                  {e.path}:{e.line}
                </Text>
              </View>
            </Row>
          ))}
        </Card>
      ) : null}

      <Card>
        <Heading level={3}>Languages</Heading>
        {data.languages.length === 0 ? (
          <Text tone="muted">No source files.</Text>
        ) : (
          data.languages.map((l) => (
            <View
              key={l.language}
              style={{ flexDirection: 'row', justifyContent: 'space-between' }}
            >
              <Text>{l.language}</Text>
              <Text tone="muted">
                {plural(l.files, 'file')} · {formatNumber(l.lines)} lines
              </Text>
            </View>
          ))
        )}
      </Card>

      {data.technologies.length > 0 ? (
        <Card>
          <Heading level={3}>Technologies</Heading>
          {data.technologies.map((t) => (
            <View key={t.name} style={{ gap: 2 }}>
              <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
                <Text weight="600">{t.name}</Text>
                <Badge label={t.category} />
              </View>
              {t.evidence.slice(0, 2).map((e) => (
                <Text key={`${e.path}:${e.reason}`} size="sm" tone="muted">
                  {e.path}: {e.reason}
                </Text>
              ))}
            </View>
          ))}
        </Card>
      ) : null}
    </>
  );
}

/** The web app's "Download report": the whole analysis as Markdown, shared from the phone. */
function ShareReport({ id }: { id: string }) {
  const report = useReport(id);
  return (
    <View style={{ gap: spacing.xs }}>
      <Button
        variant="outline"
        title="Share report"
        loading={report.isPending}
        accessibilityHint="Shares the whole analysis as a Markdown text"
        onPress={() =>
          report.mutate(undefined, {
            onSuccess: (r) => void shareText(r.filename, r.markdown),
          })
        }
      />
      {report.isError ? (
        <Text size="sm" tone="danger">
          {describeError(report.error).message}
        </Text>
      ) : null}
    </View>
  );
}

export default function OverviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [scope, setScope] = useState<'app' | 'all'>('app');
  const overview = useOverview(id, scope);
  return (
    <Screen
      edges={['left', 'right', 'bottom']}
      refreshing={overview.isRefetching}
      onRefresh={() => void overview.refetch()}
    >
      <Note>Detected static relationships, not runtime behavior.</Note>
      <ScopeSwitch scope={scope} onChange={setScope} />
      {overview.isPending ? (
        <LoadingState label="Loading the overview" />
      ) : overview.isError ? (
        <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
      ) : (
        <>
          <Body id={id} data={overview.data} />
          <ShareReport id={id} />
        </>
      )}
    </Screen>
  );
}
