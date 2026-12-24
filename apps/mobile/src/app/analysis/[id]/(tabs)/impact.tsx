import {
  IMPACT_NOTE,
  STATIC_RELATIONSHIPS_NOTE,
  type SymbolImpactResponse,
} from '@onboarder/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { DepthStepper } from '@/components/depth-stepper';
import { FileLink } from '@/components/file-link';
import { FilePicker } from '@/components/file-picker';
import { Screen } from '@/components/screen';
import { Segmented } from '@/components/segmented';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Badge, Button, Card, Heading, Note, Row, Text } from '@/components/ui';
import { byDistance, dependentLabel, distanceTitle, impactSummary, viaText } from '@/lib/impact';
import { useFiles, useFileSymbols, useImpact, useSymbolImpact } from '@/lib/queries';
import { spacing } from '@/lib/theme';

type Mode = 'file' | 'function';

function FileImpact({ id, path, depth }: { id: string; path: string; depth: number }) {
  const impact = useImpact(id, path, depth);
  if (impact.isPending) return <LoadingState label="Computing impact" />;
  if (impact.isError)
    return <ErrorState error={impact.error} onRetry={() => void impact.refetch()} />;
  const data = impact.data;
  return (
    <>
      <Text accessibilityLiveRegion="polite">{impactSummary(data)}</Text>
      {data.affected.length === 0 ? (
        <EmptyState
          title="No file imports it"
          message="Changing it affects no other file through imports."
        />
      ) : (
        byDistance(data.affected).map((group) => (
          <Card key={group.distance}>
            <Heading level={3}>{distanceTitle(group.distance)}</Heading>
            {group.items.map((item) => (
              <View key={item.path} style={{ gap: 2, paddingVertical: spacing.xs }}>
                <FileLink analysisId={id} path={item.path} />
                {viaText(item.chain) ? (
                  <Text size="xs" tone="muted">
                    {viaText(item.chain)}
                  </Text>
                ) : null}
              </View>
            ))}
          </Card>
        ))
      )}
    </>
  );
}

const SAFETY_TONE = { low: 'success', medium: 'warning', high: 'danger' } as const;

function SymbolImpactResult({ id, data }: { id: string; data: SymbolImpactResponse }) {
  const [showBlindSpots, setShowBlindSpots] = useState(false);
  if (data.support === 'file_only')
    return (
      <Note>
        {data.unsupportedReason ?? 'Only file-level impact is available for this language.'}
      </Note>
    );
  const safety = data.safety;
  return (
    <>
      {safety ? (
        <Card>
          <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
            <Heading level={3}>Risk of changing it</Heading>
            <Badge label={safety.level} tone={SAFETY_TONE[safety.level]} />
          </View>
          <Text>{safety.summary}</Text>
          {safety.endpoints.length > 0 ? (
            <View style={{ gap: 2 }}>
              <Text weight="600" size="sm">
                Endpoints it reaches
              </Text>
              {safety.endpoints.map((e) => (
                <Text key={`${e.method}${e.route}${e.path}${e.line}`} size="sm">
                  {e.method} {e.route} · <FileLink analysisId={id} path={e.path} line={e.line} />
                </Text>
              ))}
            </View>
          ) : null}
          {safety.testFiles.length > 0 ? (
            <View style={{ gap: 2 }}>
              <Text weight="600" size="sm">
                Tests to run
              </Text>
              {safety.testFiles.map((t) => (
                <FileLink key={t} analysisId={id} path={t} />
              ))}
            </View>
          ) : (
            <Text size="sm" tone="muted">
              No test file uses it.
            </Text>
          )}
        </Card>
      ) : null}
      <Card>
        <Heading level={3}>Where it is used ({data.references.length})</Heading>
        {data.references.length === 0 ? (
          <Text tone="muted">No static reference was found.</Text>
        ) : (
          data.references.map((r) => (
            <View key={`${r.path}:${r.line}`} style={{ gap: 2, paddingVertical: spacing.xs }}>
              <FileLink analysisId={id} path={r.path} line={r.line} />
              <Text size="xs" tone="muted">
                {r.member ? `${r.localName}.${r.member}` : r.localName}
                {r.enclosingSymbol ? ` in ${r.enclosingSymbol}` : ' at the top level'}
              </Text>
            </View>
          ))
        )}
      </Card>
      {byDistance(data.dependents).map((group) => (
        <Card key={group.distance}>
          <Heading level={3}>
            {group.distance === 1 ? 'Uses it directly' : `Distance ${group.distance}`}
          </Heading>
          {group.items.map((d) => (
            <View key={d.id} style={{ gap: 2, paddingVertical: spacing.xs }}>
              <Text size="sm">{dependentLabel(d)}</Text>
              <FileLink
                analysisId={id}
                path={d.path}
                line={d.via.line}
                label={`line ${d.via.line}`}
              />
            </View>
          ))}
        </Card>
      ))}
      {data.moreBeyondMaxDepth ? (
        <Text size="sm" tone="muted">
          More code uses it further away; increase the distance.
        </Text>
      ) : null}
      <Button
        variant="ghost"
        title={showBlindSpots ? 'Hide what this can’t see' : 'What this can’t see'}
        onPress={() => setShowBlindSpots((v) => !v)}
      />
      {showBlindSpots
        ? data.blindSpots.map((b) => (
            <Text key={b} size="sm" tone="muted">
              • {b}
            </Text>
          ))
        : null}
    </>
  );
}

function SymbolList({
  id,
  path,
  onPick,
}: {
  id: string;
  path: string;
  onPick: (symbol: string) => void;
}) {
  const symbols = useFileSymbols(id, path);
  if (symbols.isPending) return <LoadingState label="Loading functions" />;
  if (symbols.isError)
    return <ErrorState error={symbols.error} onRetry={() => void symbols.refetch()} />;
  if (!symbols.data.symbolImpact)
    return (
      <Note>
        This file was only read word by word, so function-level impact isn’t available. Use file
        impact.
      </Note>
    );
  if (symbols.data.symbols.length === 0)
    return <EmptyState title="No functions or classes in this file" />;
  return (
    <Card>
      <Heading level={3}>Pick a function or class</Heading>
      {symbols.data.symbols.map((s) => (
        <Row
          key={`${s.name}:${s.startLine}`}
          onPress={() => onPick(s.name)}
          accessibilityLabel={`${s.kind} ${s.name}, line ${s.startLine}`}
        >
          <View style={{ flex: 1 }}>
            <Text mono size="sm">
              {s.parent ? `${s.parent}.` : ''}
              {s.name}
            </Text>
            <Text size="xs" tone="muted">
              {s.kind} · line {s.startLine}
              {s.exported ? ' · exported' : ''}
            </Text>
          </View>
        </Row>
      ))}
    </Card>
  );
}

export default function ImpactScreen() {
  const params = useLocalSearchParams<{
    id: string;
    path?: string;
    symbol?: string;
    depth?: string;
  }>();
  const router = useRouter();
  const id = params.id;
  const path = params.path || null;
  const symbol = params.symbol || null;
  const depth = Math.max(1, Math.min(10, Number(params.depth) || 3));
  const [mode, setMode] = useState<Mode>(symbol ? 'function' : 'file');
  const files = useFiles(id);
  const sourcePaths = useMemo(
    () => (files.data?.files ?? []).filter((f) => f.kind === 'source').map((f) => f.path),
    [files.data],
  );
  const symbolImpact = useSymbolImpact(id, mode === 'function' ? path : null, symbol, depth);

  const set = (next: { path?: string | null; symbol?: string | null; depth?: number }) =>
    router.setParams({
      path: next.path === undefined ? (path ?? '') : (next.path ?? ''),
      symbol: next.symbol === undefined ? (symbol ?? '') : (next.symbol ?? ''),
      depth: String(next.depth ?? depth),
    });

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Note>{STATIC_RELATIONSHIPS_NOTE}</Note>
      <Note>{IMPACT_NOTE}</Note>
      <Segmented
        label="What you plan to change"
        options={[
          { id: 'file', label: 'A file' },
          { id: 'function', label: 'A function' },
        ]}
        value={mode}
        onChange={(m) => {
          setMode(m);
          set({ symbol: null });
        }}
      />
      {files.isError ? (
        <ErrorState error={files.error} onRetry={() => void files.refetch()} />
      ) : null}
      <FilePicker
        label={mode === 'file' ? 'File you plan to change' : 'File with the function'}
        files={sourcePaths}
        onPick={(p) => set({ path: p, symbol: null })}
      />
      {path ? (
        <Text size="sm">
          Selected:{' '}
          <Text mono size="sm">
            {path}
          </Text>
          {symbol ? (
            <>
              {' → '}
              <Text mono size="sm" weight="600">
                {symbol}
              </Text>
            </>
          ) : null}
        </Text>
      ) : null}
      <DepthStepper value={depth} onChange={(d) => set({ depth: d })} />
      {!path ? (
        <EmptyState
          title={
            mode === 'file'
              ? 'Pick a file to see which files import it'
              : 'Pick the file that has the function'
          }
          message="Or open a file in Files and choose “Impact”."
        />
      ) : mode === 'file' ? (
        <FileImpact id={id} path={path} depth={depth} />
      ) : !symbol ? (
        <SymbolList id={id} path={path} onPick={(s) => set({ symbol: s })} />
      ) : symbolImpact.isPending ? (
        <LoadingState label="Following the references" />
      ) : symbolImpact.isError ? (
        <ErrorState error={symbolImpact.error} onRetry={() => void symbolImpact.refetch()} />
      ) : (
        <>
          <Button
            variant="ghost"
            title="Pick another function"
            onPress={() => set({ symbol: null })}
          />
          <SymbolImpactResult id={id} data={symbolImpact.data} />
        </>
      )}
    </Screen>
  );
}
