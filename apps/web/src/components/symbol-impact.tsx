import { ArrowRight, Network, X } from 'lucide-react';
import {
  STATIC_REFERENCES_NOTE,
  type SymbolDependent,
  type SymbolImpactResponse,
} from '@onboarder/shared';
import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { FileLink } from '@/components/file-link';
import { StaticNote } from '@/components/static-note';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { fileHref, symbolHref, symbolImpactHref } from '@/lib/deep-link';
import { symbolImpactLayers, symbolLabel } from '@/lib/diagram-views';
import { formatNumber } from '@/lib/format';
import { useFileSymbols, useSymbolImpact } from '@/lib/queries';
import { cn } from '@/lib/utils';

const DEPTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const SYMBOL_LIMIT = 40;

/** Depth selector shared by the panel and the Impact tab. */
export function DepthSelect({
  id,
  value,
  onChange,
  disabled,
}: {
  id: string;
  value: number;
  onChange: (depth: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Max. distance</Label>
      <Select
        id={id}
        value={String(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        disabled={disabled}
      >
        {DEPTHS.map((d) => (
          <option key={d} value={d}>
            {d} step{d > 1 ? 's' : ''}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** "Symbol-level impact is not available" with a way to the file-level view. */
export function FileOnlyNotice({
  id,
  path,
  language,
  reason,
}: {
  id: string;
  path: string;
  language: string | null;
  reason?: string | null;
}) {
  return (
    <div
      role="note"
      className="rounded-md border border-note-border bg-note text-note-foreground p-2 text-xs"
    >
      <p>
        {reason ??
          `Symbol-level impact is not available for ${language ?? 'this language'} (lexical parsing only finds declarations and imports, not where names are used). File-level impact is.`}
      </p>
      <Link
        href={`/analysis/${encodeURIComponent(id)}/impact?path=${path.split('/').map(encodeURIComponent).join('/')}`}
        className="mt-1 inline-block text-link underline-offset-2 hover:underline"
      >
        Show file-level impact of {path}
      </Link>
    </div>
  );
}

/** Exported symbols of a file as buttons; selecting one opens its impact panel. */
export function FileSymbolBar({
  id,
  path,
  selected,
  depth,
}: {
  id: string;
  path: string;
  selected: string | null;
  depth: number;
}) {
  const symbols = useFileSymbols(id, path);
  const [, navigate] = useLocation();
  const [showAll, setShowAll] = useState(false);

  if (symbols.isPending) return <p className="text-muted-foreground text-xs">Loading symbols…</p>;
  if (symbols.isError)
    return (
      <p className="text-destructive flex items-center gap-2 text-xs">
        Symbols could not be loaded.
        <Button variant="outline" size="sm" onClick={() => void symbols.refetch()}>
          Retry
        </Button>
      </p>
    );
  const data = symbols.data;
  const exported = data.symbols.filter((s) => s.exported);
  if (data.parser === null) return null; // documentation, config: nothing to select
  if (!data.symbolImpact)
    return data.symbols.length > 0 ? (
      <FileOnlyNotice id={id} path={path} language={data.language} />
    ) : null;
  if (exported.length === 0)
    return <p className="text-muted-foreground text-xs">No exported symbols in this file.</p>;

  const visible = showAll ? exported : exported.slice(0, SYMBOL_LIMIT);
  return (
    <section aria-label="Exported symbols" className="flex flex-col gap-1.5">
      <h3 className="text-muted-foreground text-xs font-medium">
        Exported symbols: select one to see what uses it
      </h3>
      <ul className="flex flex-wrap gap-1.5">
        {visible.map((s) => {
          const name = s.parent ? `${s.parent}.${s.name}` : s.name;
          const active = name === selected;
          return (
            <li key={`${name}:${s.startLine}`}>
              <Button
                variant={active ? 'default' : 'outline'}
                size="sm"
                className="font-mono text-xs"
                aria-pressed={active}
                title={`${s.kind}, lines ${s.startLine}-${s.endLine}`}
                onClick={() =>
                  navigate(
                    active
                      ? fileHref(id, path)
                      : symbolHref(id, path, name, { start: s.startLine, end: s.endLine }, depth),
                    { replace: true },
                  )
                }
              >
                {name}
              </Button>
            </li>
          );
        })}
        {exported.length > SYMBOL_LIMIT && !showAll && (
          <li>
            <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
              Show all {formatNumber(exported.length)}
            </Button>
          </li>
        )}
      </ul>
    </section>
  );
}

/** The panel under the symbol list in the Files tab. */
export function SymbolImpactPanel({
  id,
  path,
  symbol,
  depth,
}: {
  id: string;
  path: string;
  symbol: string;
  depth: number;
}) {
  const impact = useSymbolImpact(id, path, symbol, depth);
  const [, navigate] = useLocation();
  const setDepth = (d: number) => {
    const t = impact.data?.target;
    navigate(symbolHref(id, path, symbol, t ? { start: t.startLine, end: t.endLine } : null, d), {
      replace: true,
    });
  };

  return (
    <Card className="gap-3 py-4" aria-label={`Impact of changing ${symbol}`}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 px-4">
        <CardTitle className="text-sm">
          Impact of changing <code className="font-mono">{symbol}</code>
        </CardTitle>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate(fileHref(id, path), { replace: true })}
          aria-label="Close symbol impact"
        >
          <X aria-hidden="true" />
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 px-4">
        <StaticNote text={STATIC_REFERENCES_NOTE} />
        <div className="flex flex-wrap items-end gap-3">
          <DepthSelect id="symbol-depth" value={depth} onChange={setDepth} />
          <Button variant="outline" size="sm" asChild>
            <Link href={symbolImpactHref(id, path, symbol, depth)}>
              <Network aria-hidden="true" />
              Open impact graph
            </Link>
          </Button>
        </div>
        {impact.isPending && <LoadingBlock rows={4} label="Finding references" />}
        {impact.isError && (
          <ErrorState error={impact.error} onRetry={() => void impact.refetch()} />
        )}
        {impact.data && <SymbolImpactDetails id={id} impact={impact.data} />}
      </CardContent>
    </Card>
  );
}

const LEVEL: Record<
  NonNullable<SymbolImpactResponse['safety']>['level'],
  { label: string; variant: 'success' | 'warning' | 'destructive' }
> = {
  low: { label: 'Low risk', variant: 'success' },
  medium: { label: 'Medium risk', variant: 'warning' },
  high: { label: 'High risk', variant: 'destructive' },
};

function SafetyHint({
  id,
  safety,
}: {
  id: string;
  safety: NonNullable<SymbolImpactResponse['safety']>;
}) {
  const level = LEVEL[safety.level];
  return (
    <section aria-label="Safety hint" className="flex flex-col gap-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={level.variant}>{level.label}</Badge>
        <p className="text-sm">{safety.summary}</p>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Dependents</dt>
        <dd>
          {formatNumber(safety.dependentFiles)} other file{safety.dependentFiles === 1 ? '' : 's'} ·{' '}
          {formatNumber(safety.directDependents)} direct ·{' '}
          {formatNumber(safety.transitiveDependents)} transitive
        </dd>
        <dt className="text-muted-foreground">Tests</dt>
        <dd className="flex flex-wrap gap-x-2">
          {safety.testFiles.length === 0
            ? 'No test references it'
            : safety.testFiles.map((t) => <FileLink key={t} analysisId={id} path={t} />)}
        </dd>
        <dt className="text-muted-foreground">Entry point</dt>
        <dd>
          {safety.isEntryFile
            ? `Its file is a detected entry point (${safety.entryReasons.join('; ') || 'detected'})`
            : 'No'}
        </dd>
        <dt className="text-muted-foreground">Endpoints</dt>
        <dd className="flex flex-col gap-0.5">
          {safety.endpoints.length === 0
            ? 'Not an HTTP endpoint handler, and no detected route depends on it'
            : safety.endpoints.map((e) => (
                <span key={`${e.method}:${e.route}:${e.path}:${e.line}`}>
                  <span className="font-mono">
                    {e.method} {e.route}
                  </span>{' '}
                  <FileLink analysisId={id} path={e.path} line={e.line} />{' '}
                  <span className="text-muted-foreground">
                    {e.direct ? '(handled by this symbol)' : '(registered by a dependent)'}
                  </span>
                </span>
              ))}
        </dd>
      </dl>
      <p className="text-muted-foreground text-xs">
        The risk level is a rough guide from these counts; it does not know what you are changing.
      </p>
    </section>
  );
}

function DependentItem({ id, dependent }: { id: string; dependent: SymbolDependent }) {
  return (
    <li className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
      {/* The last step is the selected symbol itself (the panel title), so it is left out. */}
      {dependent.chain.slice(0, -1).map((step, i) => (
        <span key={`${step.path}#${step.symbol}:${i}`} className="flex items-center gap-1.5">
          {i > 0 && <ArrowRight className="text-muted-foreground size-3" aria-label="uses" />}
          <FileLink
            analysisId={id}
            path={step.path}
            line={i === 0 ? dependent.via.line : null}
            className={i === 0 ? 'font-semibold' : undefined}
          >
            <span className="font-sans font-medium">{symbolLabel(step.symbol)}</span>{' '}
            <span className="opacity-80">
              {step.path}
              {i === 0 ? `:${dependent.via.line}` : ''}
            </span>
          </FileLink>
        </span>
      ))}
      {dependent.role === 'test' && <Badge variant="outline">test</Badge>}
      {dependent.isEntryFile && <Badge variant="outline">entry file</Badge>}
      {dependent.topLevel && (
        <span className="text-muted-foreground">
          (runs when the file loads; not followed further)
        </span>
      )}
    </li>
  );
}

/** What static references cannot see. */
export function BlindSpots({ items }: { items: string[] }) {
  return (
    <details className="rounded-md border p-2">
      <summary className="cursor-pointer text-sm font-medium">
        Known blind spots of detected static references
      </summary>
      <ul className="text-muted-foreground mt-2 flex list-disc flex-col gap-1 pl-5 text-xs">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </details>
  );
}

/** Safety hint, references, dependents by distance, re-exports and blind spots. */
export function SymbolImpactDetails({ id, impact }: { id: string; impact: SymbolImpactResponse }) {
  if (impact.support === 'file_only')
    return (
      <>
        <FileOnlyNotice
          id={id}
          path={impact.target.path}
          language={impact.target.language}
          reason={impact.unsupportedReason}
        />
        <BlindSpots items={impact.blindSpots} />
      </>
    );
  const layers = symbolImpactLayers(impact);
  return (
    <div className="flex flex-col gap-3">
      {impact.safety && <SafetyHint id={id} safety={impact.safety} />}

      <section aria-label="References" className="flex flex-col gap-1.5">
        <h3 className="text-sm font-semibold">
          References ({formatNumber(impact.references.length)})
        </h3>
        {impact.references.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            No detected static references. Nothing in the analyzed code imports and uses it.
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {impact.references.map((r) => (
              <li
                key={`${r.path}:${r.line}:${r.localName}:${r.member ?? ''}`}
                className="flex flex-wrap items-center gap-x-1.5 text-xs"
              >
                <FileLink analysisId={id} path={r.path} line={r.line} />
                <span className="text-muted-foreground">
                  {r.enclosingSymbol ? `in ${r.enclosingSymbol}` : 'at the top level'}
                  {r.localName !== impact.target.symbol.split('.').pop() &&
                    ` · as ${r.localName}${r.member ? `.${r.member}` : ''}`}
                  {r.sameFile && ' · same file'}
                </span>
                {r.role === 'test' && <Badge variant="outline">test</Badge>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Dependents by distance" className="flex flex-col gap-1.5">
        <h3 className="text-sm font-semibold">
          Dependents ({formatNumber(impact.dependents.length)})
        </h3>
        {impact.dependents.length === 0 ? (
          <EmptyState title="Nothing depends on it">
            No detected static references within {impact.maxDepth} step
            {impact.maxDepth > 1 ? 's' : ''}.
          </EmptyState>
        ) : (
          layers.map((layer) => (
            <details
              key={layer.distance}
              open={layer.distance <= 2}
              className="rounded-md border p-2"
            >
              <summary className="cursor-pointer text-sm font-medium">
                {layer.distance === 1 ? 'Direct' : `Transitive, distance ${layer.distance}`} (
                {formatNumber(layer.dependents.length)})
              </summary>
              <ul className="mt-2 flex flex-col gap-1.5">
                {layer.dependents.map((d) => (
                  <DependentItem key={d.id} id={id} dependent={d} />
                ))}
              </ul>
            </details>
          ))
        )}
        {impact.moreBeyondMaxDepth && (
          <p className="text-muted-foreground text-xs">
            More dependents are further away: increase the distance to see them.
          </p>
        )}
        {impact.truncated && (
          <p className="text-muted-foreground text-xs">
            Only the first {formatNumber(impact.dependents.length)} dependents are shown.
          </p>
        )}
      </section>

      {impact.reexportedBy.length > 0 && (
        <section aria-label="Re-exported by" className="flex flex-col gap-1.5">
          <h3 className="text-sm font-semibold">Re-exported by</h3>
          <p className="text-muted-foreground text-xs">
            These files pass it on without using it; uses through them are already counted above.
          </p>
          <ul className={cn('flex flex-wrap gap-x-3 gap-y-1')}>
            {impact.reexportedBy.map((r) => (
              <li key={r.path}>
                <FileLink analysisId={id} path={r.path} line={r.line} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <BlindSpots items={impact.blindSpots} />
    </div>
  );
}
