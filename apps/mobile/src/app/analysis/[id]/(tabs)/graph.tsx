import {
  buildClusterDiagram,
  buildGraphDiagram,
  CLUSTER_THRESHOLD,
  clusterGraph,
  directoryOptions,
  neighbours,
  truncationText,
  withoutIsolated,
} from '@onboarder/diagrams';
import { STATIC_RELATIONSHIPS_NOTE, type GraphResponse } from '@onboarder/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { DiagramCanvas } from '@/components/diagram-canvas';
import { FileLink } from '@/components/file-link';
import { FilePicker } from '@/components/file-picker';
import { Screen } from '@/components/screen';
import { Segmented } from '@/components/segmented';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Badge, Button, Card, Note, Text } from '@/components/ui';
import { plural } from '@/lib/format';
import { useFiles, useGraph, useOverview, type GraphFilters } from '@/lib/queries';
import { spacing } from '@/lib/theme';

type Role = 'app' | 'test' | 'all';
const SIZES = ['30', '60', '120'] as const;

/** The selected file: what it imports, what imports it, and where to go next. */
function FileDetails({
  id,
  graph,
  path,
  onFocus,
}: {
  id: string;
  graph: GraphResponse;
  path: string;
  onFocus: (path: string) => void;
}) {
  const router = useRouter();
  const node = graph.nodes.find((n) => n.id === path);
  const near = neighbours(graph.edges, path);
  return (
    <Card>
      <FileLink analysisId={id} path={path} />
      <View style={{ flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' }}>
        {node?.isEntry ? <Badge label="entry point" tone="success" /> : null}
        {node?.cycleId != null ? (
          <Badge label={`in import cycle ${node.cycleId}`} tone="danger" />
        ) : null}
        {node ? <Badge label={`imported by ${node.fanIn} · imports ${node.fanOut}`} /> : null}
      </View>
      <Text size="sm" weight="600">
        Depends on ({near.dependencies.length})
      </Text>
      {near.dependencies.length === 0 ? (
        <Text size="sm" tone="muted">
          Nothing shown here.
        </Text>
      ) : (
        near.dependencies.map((p) => <FileLink key={p} analysisId={id} path={p} />)
      )}
      <Text size="sm" weight="600">
        Used by ({near.dependents.length})
      </Text>
      {near.dependents.length === 0 ? (
        <Text size="sm" tone="muted">
          Nothing shown here.
        </Text>
      ) : (
        near.dependents.map((p) => <FileLink key={p} analysisId={id} path={p} />)
      )}
      <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
        <Button variant="outline" title="Focus on this file" onPress={() => onFocus(path)} />
        <Button
          variant="outline"
          title="Impact"
          onPress={() => router.push(`/analysis/${id}/impact?path=${encodeURIComponent(path)}`)}
        />
      </View>
    </Card>
  );
}

export default function GraphScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const overview = useOverview(id);
  const files = useFiles(id);
  const [role, setRole] = useState<Role>('app');
  const [size, setSize] = useState<(typeof SIZES)[number]>('60');
  const [directory, setDirectory] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const filters: GraphFilters = {
    maxNodes: Number(size),
    ...(role !== 'all' ? { role } : {}),
    ...(directory ? { directory } : {}),
    ...(focus ? { focus } : {}),
  };
  const graph = useGraph(id, filters);
  const repo = overview.data
    ? `${overview.data.analysis.owner}/${overview.data.analysis.name}`
    : 'Repository';
  const directories = useMemo(
    () =>
      directoryOptions(
        (files.data?.files ?? []).filter((f) => f.kind === 'source').map((f) => f.path),
      ),
    [files.data],
  );
  const shown = useMemo(
    () => (graph.data ? withoutIsolated(graph.data, focus) : null),
    [graph.data, focus],
  );
  const clustered = useMemo(
    () =>
      shown && shown.graph.nodes.length > CLUSTER_THRESHOLD ? clusterGraph(shown.graph) : null,
    [shown],
  );
  const diagram = useMemo(() => {
    if (!shown) return null;
    const title = `${repo}: dependency graph`;
    if (clustered) return buildClusterDiagram(clustered, `${title} (grouped by folder)`);
    return buildGraphDiagram(shown.graph, { focus, selected, title });
  }, [shown, clustered, focus, selected, repo]);
  const note = graph.data ? truncationText(graph.data) : null;

  return (
    <Screen
      edges={['left', 'right', 'bottom']}
      refreshing={graph.isRefetching}
      onRefresh={() => void graph.refetch()}
    >
      <Note>{STATIC_RELATIONSHIPS_NOTE}</Note>
      <Segmented
        label="Which files"
        options={[
          { id: 'app', label: 'App code' },
          { id: 'test', label: 'Tests' },
          { id: 'all', label: 'Everything' },
        ]}
        value={role}
        onChange={(r) => {
          setRole(r);
          setSelected(null);
        }}
      />
      <Segmented
        label="Max. files"
        options={SIZES.map((n) => ({ id: n, label: `${n} files` }))}
        value={size}
        onChange={setSize}
      />
      <FilePicker
        label="Only this folder (optional)"
        files={directories}
        onPick={(d) => {
          setDirectory(d);
          setSelected(null);
        }}
        limit={6}
      />
      {directory || focus ? (
        <View style={{ gap: spacing.xs }}>
          {directory ? (
            <Text size="sm">
              Folder:{' '}
              <Text mono size="sm">
                {directory}
              </Text>
            </Text>
          ) : null}
          {focus ? (
            <Text size="sm">
              Focus:{' '}
              <Text mono size="sm">
                {focus}
              </Text>{' '}
              and the files next to it
            </Text>
          ) : null}
          <Button
            variant="ghost"
            title="Show all files again"
            onPress={() => {
              setDirectory(null);
              setFocus(null);
              setSelected(null);
            }}
          />
        </View>
      ) : null}
      {graph.isPending ? (
        <LoadingState label="Loading the dependency graph" />
      ) : graph.isError ? (
        <ErrorState error={graph.error} onRetry={() => void graph.refetch()} />
      ) : !diagram || diagram.nodes.length === 0 ? (
        <EmptyState title="No files to show" message="Try another folder or show everything." />
      ) : (
        <>
          <Text size="sm" tone="muted">
            {plural(shown?.graph.nodes.length ?? 0, 'file')},{' '}
            {plural(shown?.graph.edges.length ?? 0, 'import')}. Green: entry points. Red: files in
            an import cycle. Tap a file to see what it depends on and what uses it.
          </Text>
          {note ? <Note>{note}</Note> : null}
          {clustered ? (
            <Note>
              Too many files to draw one by one, so they are grouped by folder. Pick a folder above
              to see its files.
            </Note>
          ) : null}
          <DiagramCanvas
            diagram={diagram}
            ariaLabel="Dependency graph: files and their imports"
            selectedId={selected}
            onNodePress={(node) => {
              if (clustered) {
                const folder = node.data?.cluster;
                if (typeof folder === 'string' && folder !== '(root)') setDirectory(folder);
                return;
              }
              setSelected((s) => (s === node.id ? null : node.id));
            }}
            height={480}
          />
          {selected && graph.data ? (
            <FileDetails
              id={id}
              graph={graph.data}
              path={selected}
              onFocus={(p) => {
                setFocus(p);
                setSelected(p);
              }}
            />
          ) : null}
        </>
      )}
    </Screen>
  );
}
