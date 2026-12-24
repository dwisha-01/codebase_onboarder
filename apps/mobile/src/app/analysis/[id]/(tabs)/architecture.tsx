import { buildLayerDiagram, buildModuleDiagram, LAYER_LABEL } from '@onboarder/diagrams';
import { STATIC_RELATIONSHIPS_NOTE, type ArchitectureResponse } from '@onboarder/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Collapsible } from '@/components/collapsible';
import { DiagramCanvas } from '@/components/diagram-canvas';
import { FileLink } from '@/components/file-link';
import { Screen } from '@/components/screen';
import { Segmented } from '@/components/segmented';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Badge, Card, Heading, Note, Text } from '@/components/ui';
import { formatNumber, plural } from '@/lib/format';
import { useArchitecture, useModules, useOverview } from '@/lib/queries';
import { spacing } from '@/lib/theme';

type View_ = 'layers' | 'folders';
const name = (layer: string) => LAYER_LABEL[layer] ?? layer;
const FILES_SHOWN = 12;

function LayerGraph({
  id,
  data,
  repo,
  onShowFolders,
}: {
  id: string;
  data: ArchitectureResponse;
  repo: string;
  onShowFolders: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const diagram = useMemo(
    () => buildLayerDiagram(data, `${repo}: layers`, selected),
    [data, repo, selected],
  );
  const layer = data.layers.find((l) => l.layer === selected) ?? null;
  if (data.layers.length === 0)
    return (
      <EmptyState
        title="No layers could be found"
        message="The folder and file names don’t follow a common pattern like routes, services and models."
        action={{ label: 'Show the folder graph instead', onPress: onShowFolders }}
      />
    );
  return (
    <>
      <Text size="sm" tone="muted">
        Files grouped by the job they do, from their folder and file names. An arrow means files in
        one layer import files in the other; the number counts those imports. Tap a layer for its
        files.
      </Text>
      <DiagramCanvas
        diagram={diagram}
        ariaLabel="Layers: kinds of files and the imports between them"
        selectedId={selected}
        onNodePress={(node) => setSelected((s) => (s === node.id ? null : node.id))}
        height={460}
      />
      {layer ? (
        <Card>
          <Heading level={3}>{name(layer.layer)}</Heading>
          <Text size="sm" tone="muted">
            {plural(layer.fileCount, 'file')}. Why these files: {layer.evidence.join('; ')}.
          </Text>
          {data.layerEdges
            .filter((e) => e.source === layer.layer)
            .map((e) => (
              <Text key={`u${e.target}`} size="sm">
                Imports{' '}
                <Text weight="600" size="sm">
                  {name(e.target)}
                </Text>{' '}
                ({plural(e.count, 'time')})
              </Text>
            ))}
          {data.layerEdges
            .filter((e) => e.target === layer.layer)
            .map((e) => (
              <Text key={`b${e.source}`} size="sm">
                Imported by{' '}
                <Text weight="600" size="sm">
                  {name(e.source)}
                </Text>{' '}
                ({plural(e.count, 'time')})
              </Text>
            ))}
          {layer.files.slice(0, FILES_SHOWN).map((f) => (
            <FileLink key={f} analysisId={id} path={f} />
          ))}
          {layer.fileCount > FILES_SHOWN ? (
            <Text size="sm" tone="muted">
              and {formatNumber(layer.fileCount - FILES_SHOWN)} more
            </Text>
          ) : null}
        </Card>
      ) : null}
      <Collapsible title="Layers as a list">
        {data.layers.map((l) => (
          <Text key={l.layer} size="sm">
            <Text weight="600" size="sm">
              {name(l.layer)}
            </Text>{' '}
            <Text size="sm" tone="muted">
              {plural(l.fileCount, 'file')}; {l.evidence.join('; ')}
            </Text>
          </Text>
        ))}
        {data.layerEdges.map((e) => (
          <Text key={`${e.source}->${e.target}`} size="sm" tone="muted">
            {name(e.source)} → {name(e.target)}: {plural(e.count, 'import')}
          </Text>
        ))}
      </Collapsible>
    </>
  );
}

function FolderGraph({ id, repo }: { id: string; repo: string }) {
  const router = useRouter();
  const [level, setLevel] = useState(1);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const modules = useModules(id, level);
  const diagram = useMemo(
    () =>
      modules.data
        ? buildModuleDiagram(
            modules.data,
            expanded,
            `${repo}: folder map (directory level ${level})`,
          )
        : null,
    [modules.data, expanded, repo, level],
  );
  const group = modules.data?.groups.find((g) => g.id === selected) ?? null;
  return (
    <>
      <View style={{ gap: spacing.xs }}>
        <Text size="sm" weight="500">
          Folder depth
        </Text>
        <Segmented
          label="Folder depth"
          options={(['1', '2', '3', '4'] as const).map((n) => ({ id: n, label: `Level ${n}` }))}
          value={String(level) as '1' | '2' | '3' | '4'}
          onChange={(v) => {
            setLevel(Number(v));
            setExpanded(new Set());
            setSelected(null);
          }}
        />
      </View>
      {modules.isPending ? (
        <LoadingState label="Loading the folder map" />
      ) : modules.isError ? (
        <ErrorState error={modules.error} onRetry={() => void modules.refetch()} />
      ) : diagram ? (
        <>
          <Text size="sm" tone="muted">
            {formatNumber(modules.data.groups.length)} folders,{' '}
            {formatNumber(modules.data.totals.edges)} imports between them. Tap a folder to show or
            hide its files.
          </Text>
          <DiagramCanvas
            diagram={diagram}
            ariaLabel="Folder map: folders and the imports between them"
            selectedId={selected}
            onNodePress={(node) => {
              const path = typeof node.data?.path === 'string' ? node.data.path : null;
              if (path && !modules.data.groups.some((g) => g.id === node.id)) {
                router.push(`/analysis/${id}/file?path=${encodeURIComponent(path)}`);
                return;
              }
              setSelected(node.id);
              setExpanded((e) => {
                const next = new Set(e);
                if (next.has(node.id)) next.delete(node.id);
                else next.add(node.id);
                return next;
              });
            }}
            height={460}
          />
          {group ? (
            <Card>
              <Heading level={3}>{group.id}</Heading>
              <Text size="sm" tone="muted">
                {plural(group.fileCount, 'file')}
                {group.languages.length ? ` · ${group.languages.join(', ')}` : ''}
              </Text>
              {modules.data.edges
                .filter((e) => e.source === group.id || e.target === group.id)
                .map((e) => (
                  <Text key={`${e.source}->${e.target}`} size="sm">
                    {e.source === group.id ? `Imports ${e.target}` : `Imported by ${e.source}`} (
                    {plural(e.count, 'time')})
                  </Text>
                ))}
            </Card>
          ) : null}
        </>
      ) : null}
    </>
  );
}

export default function ArchitectureScreen() {
  const params = useLocalSearchParams<{ id: string; view?: string }>();
  const id = params.id;
  const architecture = useArchitecture(id);
  const overview = useOverview(id);
  const repo = overview.data
    ? `${overview.data.analysis.owner}/${overview.data.analysis.name}`
    : 'Repository';
  const [chosen, setChosen] = useState<View_ | null>(
    params.view === 'folders' || params.view === 'layers' ? params.view : null,
  );
  const data = architecture.data;
  const view: View_ = chosen ?? (data && data.layers.length < 2 ? 'folders' : 'layers');

  return (
    <Screen
      edges={['left', 'right', 'bottom']}
      refreshing={architecture.isRefetching}
      onRefresh={() => void architecture.refetch()}
    >
      <Note>{STATIC_RELATIONSHIPS_NOTE}</Note>
      {architecture.isPending ? (
        <LoadingState label="Loading architecture" />
      ) : architecture.isError ? (
        <ErrorState error={architecture.error} onRetry={() => void architecture.refetch()} />
      ) : (
        <>
          <Segmented
            label="Show"
            options={[
              { id: 'layers', label: 'Layers' },
              { id: 'folders', label: 'Folders' },
            ]}
            value={view}
            onChange={setChosen}
          />
          {view === 'layers' ? (
            <LayerGraph
              id={id}
              data={architecture.data}
              repo={repo}
              onShowFolders={() => setChosen('folders')}
            />
          ) : (
            <FolderGraph id={id} repo={repo} />
          )}
          <Card>
            <Heading level={3}>Entry points</Heading>
            {architecture.data.entryPoints.length === 0 ? (
              <Text tone="muted">No entry points were detected.</Text>
            ) : (
              architecture.data.entryPoints.map((e) => (
                <View key={e.path} style={{ gap: 2 }}>
                  <FileLink analysisId={id} path={e.path} />
                  <Text size="xs" tone="muted">
                    {e.reasons.join(' · ')}
                  </Text>
                </View>
              ))
            )}
          </Card>
          <Card>
            <Heading level={3}>Technology signals</Heading>
            {architecture.data.technologies.length === 0 ? (
              <Text tone="muted">No known frameworks or tools were detected.</Text>
            ) : (
              architecture.data.technologies.map((t) => (
                <View key={t.name} style={{ gap: 2 }}>
                  <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
                    <Text weight="600">{t.name}</Text>
                    <Badge label={t.category} />
                  </View>
                  {t.evidence.map((e) => (
                    <Text key={`${e.path}:${e.reason}`} size="sm" tone="muted">
                      <FileLink analysisId={id} path={e.path} /> — {e.reason}
                    </Text>
                  ))}
                </View>
              ))
            )}
          </Card>
        </>
      )}
    </Screen>
  );
}
