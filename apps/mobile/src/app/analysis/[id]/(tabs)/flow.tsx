import { buildFlowDiagram } from '@onboarder/diagrams';
import { EXECUTION_FLOW_NOTE, STATIC_RELATIONSHIPS_NOTE } from '@onboarder/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Collapsible } from '@/components/collapsible';
import { DiagramCanvas } from '@/components/diagram-canvas';
import { FileLink } from '@/components/file-link';
import { FilePicker } from '@/components/file-picker';
import { Screen } from '@/components/screen';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Button, Card, Heading, Note, Row, Text } from '@/components/ui';
import { plural } from '@/lib/format';
import { useFiles, useFlow, useOverview } from '@/lib/queries';
import { spacing } from '@/lib/theme';

export default function FlowScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const overview = useOverview(id);
  const files = useFiles(id);
  const entryPoints = overview.data?.entryPoints ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const entry = chosen ?? entryPoints[0]?.path ?? null;
  const [depth, setDepth] = useState(3);
  const flow = useFlow(id, entry, depth);
  const repo = overview.data
    ? `${overview.data.analysis.owner}/${overview.data.analysis.name}`
    : 'Repository';
  const diagram = useMemo(
    () =>
      flow.data
        ? buildFlowDiagram(flow.data, `${repo}: what loads after ${flow.data.entry}`)
        : null,
    [flow.data, repo],
  );
  const steps = useMemo(() => {
    const byDepth = new Map<number, string[]>();
    for (const n of flow.data?.nodes ?? [])
      byDepth.set(n.depth, [...(byDepth.get(n.depth) ?? []), n.path]);
    return [...byDepth.entries()].sort((a, b) => a[0] - b[0]);
  }, [flow.data]);
  const sourcePaths = useMemo(
    () => (files.data?.files ?? []).filter((f) => f.kind === 'source').map((f) => f.path),
    [files.data],
  );

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Note>{STATIC_RELATIONSHIPS_NOTE}</Note>
      <Note>{EXECUTION_FLOW_NOTE}</Note>
      <Card>
        <Heading level={3}>Start from</Heading>
        {entryPoints.map((e) => (
          <Row
            key={e.path}
            onPress={() => setChosen(e.path)}
            accessibilityLabel={`${e.path}${e.path === entry ? ', selected' : ''}`}
          >
            <Text tone={e.path === entry ? 'primary' : 'muted'} weight="700">
              {e.path === entry ? '●' : '○'}
            </Text>
            <View style={{ flex: 1 }}>
              <Text mono size="sm">
                {e.path}
              </Text>
              <Text size="xs" tone="muted">
                {e.reasons.join(' · ')}
              </Text>
            </View>
          </Row>
        ))}
        <FilePicker label="Or any other file" files={sourcePaths} onPick={setChosen} limit={6} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Text size="sm" weight="500">
            Steps
          </Text>
          <Button
            variant="outline"
            title="−"
            accessibilityLabel="Fewer steps"
            disabled={depth <= 1}
            onPress={() => setDepth(depth - 1)}
          />
          <Text weight="600">{depth}</Text>
          <Button
            variant="outline"
            title="+"
            accessibilityLabel="More steps"
            disabled={depth >= 8}
            onPress={() => setDepth(depth + 1)}
          />
        </View>
      </Card>
      {!entry ? (
        <EmptyState
          title="No entry point was detected"
          message="Pick any file above to start from it."
        />
      ) : flow.isPending ? (
        <LoadingState label="Following the imports" />
      ) : flow.isError ? (
        <ErrorState error={flow.error} onRetry={() => void flow.refetch()} />
      ) : diagram ? (
        <>
          <Text size="sm" tone="muted">
            {plural(flow.data.nodes.length, 'file')} reached from {flow.data.entry} within{' '}
            {plural(flow.data.depth, 'step')}. Tap a file to open it.
          </Text>
          {flow.data.truncated ? (
            <Note>Some imports were not followed (step limit or too many files).</Note>
          ) : null}
          <DiagramCanvas
            diagram={diagram}
            ariaLabel={`Flow from ${flow.data.entry}`}
            onNodePress={(node) =>
              router.push(`/analysis/${id}/file?path=${encodeURIComponent(node.id)}`)
            }
            height={460}
          />
          <Collapsible title="The same as a list, step by step">
            {steps.map(([d, paths]) => (
              <View key={d} style={{ gap: 2 }}>
                <Text size="sm" weight="600">
                  {d === 0 ? 'Start' : `Step ${d}`}
                </Text>
                {paths.map((p) => (
                  <FileLink key={p} analysisId={id} path={p} />
                ))}
              </View>
            ))}
          </Collapsible>
        </>
      ) : null}
    </Screen>
  );
}
