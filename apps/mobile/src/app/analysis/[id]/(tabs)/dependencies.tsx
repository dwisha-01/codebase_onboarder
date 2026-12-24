import {
  buildPackageDiagram,
  PACKAGE_CLASS_LABEL,
  packageNodeId,
  type PackageClass,
} from '@onboarder/diagrams';
import { STATIC_RELATIONSHIPS_NOTE, type DependenciesResponse } from '@onboarder/shared';
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { ChipToggle } from '@/components/chip-toggle';
import { Collapsible } from '@/components/collapsible';
import { DiagramCanvas } from '@/components/diagram-canvas';
import { FileLink } from '@/components/file-link';
import { Screen } from '@/components/screen';
import { Segmented } from '@/components/segmented';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Badge, Card, Heading, Note, Text, TextField } from '@/components/ui';
import { formatNumber, plural } from '@/lib/format';
import { useDependencies, useOverview } from '@/lib/queries';
import { spacing } from '@/lib/theme';

const CLASS_HINT: Record<PackageClass, string> = {
  third_party: 'Installed from a package registry',
  standard_library: 'Comes with the language, nothing to install',
  unknown: 'Matched no file in the repo and no declared package',
};
const LIMITS = ['15', '30', '60'] as const;

function Details({
  id,
  data,
  selected,
}: {
  id: string;
  data: DependenciesResponse;
  selected: string;
}) {
  if (selected.startsWith('code:')) {
    const group = selected.slice('code:'.length);
    const rows = data.usage.filter((u) => u.group === group && u.classification !== 'internal');
    return (
      <Card>
        <Heading level={3}>{group}</Heading>
        <Text size="sm" tone="muted">
          Uses {plural(rows.length, 'package')}, most used first.
        </Text>
        {rows.map((r) => (
          <Text key={`${r.classification}:${r.packageName}`} size="sm">
            <Text mono size="sm">
              {r.packageName}
            </Text>{' '}
            <Text size="sm" tone="muted">
              {PACKAGE_CLASS_LABEL[r.classification as PackageClass]} ·{' '}
              {plural(r.imports, 'import')} in {plural(r.files, 'file')}
            </Text>
          </Text>
        ))}
      </Card>
    );
  }
  const pkg = data.external.find(
    (e) => packageNodeId(e.classification, e.packageName) === selected,
  );
  if (!pkg) return null;
  const kind = pkg.classification as PackageClass;
  const declared = data.declared.flatMap((m) =>
    m.dependencies
      .filter((d) => d.name === pkg.packageName)
      .map((d) => ({ manifest: m.manifest, ...d })),
  );
  const users = data.usage.filter(
    (u) => u.packageName === pkg.packageName && u.classification === pkg.classification,
  );
  return (
    <Card>
      <View
        style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center', flexWrap: 'wrap' }}
      >
        <Text mono weight="600">
          {pkg.packageName}
        </Text>
        <Badge
          label={PACKAGE_CLASS_LABEL[kind]}
          tone={kind === 'third_party' ? 'accent' : kind === 'unknown' ? 'warning' : 'default'}
        />
      </View>
      <Text size="sm" tone="muted">
        {CLASS_HINT[kind]}. Imported {plural(pkg.importCount, 'time')} in{' '}
        {plural(pkg.fileCount, 'file')}.
      </Text>
      {declared.length > 0 ? (
        <View style={{ gap: 2 }}>
          <Text size="sm" weight="600">
            Declared in
          </Text>
          {declared.map((d) => (
            <Text key={d.manifest} size="sm">
              <FileLink analysisId={id} path={d.manifest} /> {d.version ?? 'any version'}
              {d.scope !== 'runtime' ? ` (${d.scope})` : ''}
            </Text>
          ))}
        </View>
      ) : kind === 'third_party' ? (
        <Text size="sm">Not listed in any manifest the analysis found.</Text>
      ) : null}
      <Text size="sm" weight="600">
        Used by
      </Text>
      {users.map((u) => (
        <Text key={u.group} size="sm">
          <Text mono size="sm">
            {u.group}
          </Text>{' '}
          <Text size="sm" tone="muted">
            {plural(u.imports, 'import')} in {plural(u.files, 'file')}
          </Text>
        </Text>
      ))}
      <Text size="sm" weight="600">
        For example in
      </Text>
      {pkg.sampleFiles.map((f) => (
        <FileLink key={f} analysisId={id} path={f} />
      ))}
    </Card>
  );
}

function Lists({ id, data }: { id: string; data: DependenciesResponse }) {
  return (
    <View style={{ gap: spacing.sm }}>
      <Collapsible title={`All packages (${formatNumber(data.external.length)})`}>
        {data.external.length === 0 ? <Text tone="muted">No packages.</Text> : null}
        {data.external.map((p) => (
          <View key={`${p.classification}:${p.packageName}`} style={{ gap: 2 }}>
            <Text mono size="sm">
              {p.packageName}
            </Text>
            <Text size="xs" tone="muted">
              {PACKAGE_CLASS_LABEL[p.classification as PackageClass]} ·{' '}
              {plural(p.importCount, 'import')} in {plural(p.fileCount, 'file')}
            </Text>
          </View>
        ))}
      </Collapsible>
      <Collapsible title={`Declared in manifests (${formatNumber(data.declared.length)})`}>
        {data.declared.map((m) => (
          <View key={m.manifest} style={{ gap: 2 }}>
            <FileLink analysisId={id} path={m.manifest} />
            {m.error ? (
              <Text size="sm" tone="danger">
                {m.error}
              </Text>
            ) : null}
            {m.dependencies.map((d) => (
              <Text key={`${d.name}:${d.scope}`} size="xs" tone="muted">
                {d.name} {d.version ?? ''} {d.scope !== 'runtime' ? `(${d.scope})` : ''}
              </Text>
            ))}
          </View>
        ))}
      </Collapsible>
      {data.unknown.length > 0 ? (
        <Collapsible title={`Unknown imports (${formatNumber(data.unknown.length)})`}>
          {data.unknown.map((u) => (
            <Text key={`${u.path}:${u.line}:${u.specifier}`} size="sm">
              <Text mono size="sm">
                {u.specifier}
              </Text>{' '}
              in <FileLink analysisId={id} path={u.path} line={u.line} />
            </Text>
          ))}
        </Collapsible>
      ) : null}
      <Collapsible
        title={`Imports between your own files (${formatNumber(data.internal.imports)})`}
      >
        {data.internalImports.map((i) => (
          <Text key={`${i.path}:${i.line}:${i.target}`} size="sm">
            <FileLink analysisId={id} path={i.path} line={i.line} /> →{' '}
            <FileLink analysisId={id} path={i.target} />
          </Text>
        ))}
        {data.internalImportsTruncated ? (
          <Text size="sm" tone="muted">
            Only the first imports are listed.
          </Text>
        ) : null}
      </Collapsible>
    </View>
  );
}

export default function DependenciesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const deps = useDependencies(id);
  const overview = useOverview(id);
  const [classes, setClasses] = useState<Set<PackageClass>>(new Set(['third_party', 'unknown']));
  const [limit, setLimit] = useState<(typeof LIMITS)[number]>('15');
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const repo = overview.data
    ? `${overview.data.analysis.owner}/${overview.data.analysis.name}`
    : 'Repository';
  const diagram = useMemo(
    () =>
      deps.data
        ? buildPackageDiagram(deps.data.usage, `${repo}: packages used`, {
            classes,
            limit: Number(limit),
            filter,
            selected,
          })
        : null,
    [deps.data, repo, classes, limit, filter, selected],
  );
  const counts = useMemo(() => {
    const names: Record<PackageClass, Set<string>> = {
      third_party: new Set(),
      standard_library: new Set(),
      unknown: new Set(),
    };
    for (const u of deps.data?.usage ?? [])
      if (u.classification !== 'internal') names[u.classification].add(u.packageName);
    return names;
  }, [deps.data]);

  return (
    <Screen
      edges={['left', 'right', 'bottom']}
      refreshing={deps.isRefetching}
      onRefresh={() => void deps.refetch()}
    >
      <Note>{STATIC_RELATIONSHIPS_NOTE}</Note>
      {deps.isPending ? (
        <LoadingState label="Loading dependencies" />
      ) : deps.isError ? (
        <ErrorState error={deps.error} onRetry={() => void deps.refetch()} />
      ) : (
        <>
          <View
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}
            accessibilityLabel="Which packages to show"
          >
            {(Object.keys(PACKAGE_CLASS_LABEL) as PackageClass[]).map((kind) => (
              <ChipToggle
                key={kind}
                label={`${PACKAGE_CLASS_LABEL[kind]} (${counts[kind].size})`}
                on={classes.has(kind)}
                disabled={counts[kind].size === 0}
                onPress={() => {
                  setSelected(null);
                  setClasses((c) => {
                    const next = new Set(c);
                    if (next.has(kind)) next.delete(kind);
                    else next.add(kind);
                    return next;
                  });
                }}
              />
            ))}
          </View>
          <Segmented
            label="How many packages"
            options={LIMITS.map((n) => ({ id: n, label: `Top ${n}` }))}
            value={limit}
            onChange={(v) => {
              setLimit(v);
              setSelected(null);
            }}
          />
          <TextField
            label="Find a package"
            placeholder="e.g. react"
            value={filter}
            onChangeText={(v) => {
              setFilter(v);
              setSelected(null);
            }}
          />
          {diagram && diagram.packagesTotal > 0 ? (
            <>
              <Text size="sm" tone="muted">
                Showing {formatNumber(diagram.packagesShown)} of{' '}
                {plural(diagram.packagesTotal, 'package')}, most used first. Left: parts of your
                code. Right: packages they import. Numbers count imports. Tap a box for details.
              </Text>
              <DiagramCanvas
                diagram={diagram}
                ariaLabel="Packages: parts of the code and the packages they import"
                selectedId={selected}
                onNodePress={(node) => setSelected((s) => (s === node.id ? null : node.id))}
              />
              {selected ? <Details id={id} data={deps.data} selected={selected} /> : null}
            </>
          ) : (
            <EmptyState
              title="No packages to show"
              message={
                deps.data.usage.length === 0
                  ? 'The code imports no packages, only its own files.'
                  : 'Turn on another kind above or clear the search.'
              }
            />
          )}
          <Lists id={id} data={deps.data} />
        </>
      )}
    </Screen>
  );
}
