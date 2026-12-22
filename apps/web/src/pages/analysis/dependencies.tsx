import { ArrowRight } from 'lucide-react';
import type { DependenciesResponse } from '@onboarder/shared';
import { useMemo, useState } from 'react';
import { FileLink } from '@/components/file-link';
import { StaticNote } from '@/components/static-note';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatNumber } from '@/lib/format';
import { useDependencies } from '@/lib/queries';
import { cn } from '@/lib/utils';

const GROUPS_PER_PAGE = 40;
type External = DependenciesResponse['external'][number];
type Classification = Exclude<External['classification'], 'internal'>;

const CLASS_LABEL: Record<Classification, string> = {
  third_party: 'Third-party',
  standard_library: 'Standard library',
  unknown: 'Unknown',
};

function ClassBadge({ value }: { value: Classification }) {
  return (
    <Badge
      variant={value === 'unknown' ? 'warning' : value === 'third_party' ? 'secondary' : 'outline'}
    >
      {CLASS_LABEL[value]}
    </Badge>
  );
}

function InternalImports({ id, data }: { id: string; data: DependenciesResponse }) {
  const [filter, setFilter] = useState('');
  const [pages, setPages] = useState(1);
  const groups = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const map = new Map<string, DependenciesResponse['internalImports']>();
    for (const imp of data.internalImports) {
      if (
        needle &&
        !imp.path.toLowerCase().includes(needle) &&
        !imp.target.toLowerCase().includes(needle)
      )
        continue;
      const list = map.get(imp.path);
      if (list) list.push(imp);
      else map.set(imp.path, [imp]);
    }
    return [...map.entries()];
  }, [data.internalImports, filter]);
  const shown = groups.slice(0, pages * GROUPS_PER_PAGE);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Internal imports</CardTitle>
        <CardDescription>
          {formatNumber(data.internal.imports)} imports between{' '}
          {formatNumber(data.internal.filesWithImports)} files resolve inside the repository (
          {formatNumber(data.internal.edges)} file-to-file links).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Input
          type="search"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPages(1);
          }}
          placeholder="Filter by source or target path…"
          aria-label="Filter internal imports"
        />
        {data.internalImportsTruncated && (
          <p className="text-muted-foreground text-xs">
            Only the first {formatNumber(data.internalImports.length)} internal imports are listed.
          </p>
        )}
        {groups.length === 0 ? (
          <EmptyState
            title={filter ? 'No imports match the filter' : 'No internal imports were found'}
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {shown.map(([source, imports]) => (
              <li key={source} className="rounded-md border p-2">
                <div className="mb-1 flex items-center gap-2">
                  <FileLink analysisId={id} path={source} className="font-medium" />
                  <span className="text-muted-foreground text-xs">
                    {imports.length} import{imports.length === 1 ? '' : 's'}
                  </span>
                </div>
                <ul className="flex flex-col gap-0.5">
                  {imports.map((imp) => (
                    <li
                      key={`${imp.line}:${imp.specifier}:${imp.target}`}
                      className="flex flex-wrap items-center gap-x-2 text-xs"
                    >
                      <FileLink analysisId={id} path={imp.path} line={imp.line}>
                        line {imp.line}
                      </FileLink>
                      <code className="text-muted-foreground">{imp.specifier}</code>
                      <ArrowRight
                        className="text-muted-foreground size-3"
                        aria-label="resolves to"
                      />
                      <FileLink analysisId={id} path={imp.target} />
                      {imp.typeOnly && <Badge variant="outline">type only</Badge>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
        {groups.length > shown.length && (
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => setPages((p) => p + 1)}
          >
            Show more files ({formatNumber(groups.length - shown.length)} left)
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function ExternalPackages({ id, data }: { id: string; data: DependenciesResponse }) {
  const [classes, setClasses] = useState<Set<Classification>>(
    new Set(['third_party', 'standard_library', 'unknown']),
  );
  const [filter, setFilter] = useState('');
  const declaredNames = useMemo(
    () => new Set(data.declared.flatMap((m) => m.dependencies.map((d) => d.name))),
    [data.declared],
  );
  const rows = data.external.filter(
    (e) =>
      e.classification !== 'internal' &&
      classes.has(e.classification) &&
      e.packageName.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const toggle = (value: Classification) =>
    setClasses((current) => {
      const next = new Set(current);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Packages seen in imports</CardTitle>
        <CardDescription>
          Grouped by package. Unknown means the import matched no repository file and no declared
          dependency.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Filter by classification"
        >
          {(Object.keys(CLASS_LABEL) as Classification[]).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={classes.has(value)}
              onClick={() => toggle(value)}
              className={cn(
                ' rounded-full border px-3 py-1 text-xs',
                classes.has(value)
                  ? 'bg-primary text-primary-foreground border-transparent'
                  : 'text-muted-foreground',
              )}
            >
              {CLASS_LABEL[value]} · {formatNumber(data.totals[value] ?? 0)} imports
            </button>
          ))}
          <Input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter packages…"
            aria-label="Filter packages"
            className="h-8 w-48"
          />
        </div>
        {rows.length === 0 ? (
          <EmptyState title="No packages match these filters" />
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label="Packages table"
            className="overflow-x-auto rounded"
          >
            <table className="w-full text-sm">
              <thead className="text-muted-foreground text-left text-xs">
                <tr>
                  <th className="py-1 pr-3 font-medium">Package</th>
                  <th className="py-1 pr-3 font-medium">Class</th>
                  <th className="py-1 pr-3 text-right font-medium">Imports</th>
                  <th className="py-1 pr-3 text-right font-medium">Files</th>
                  <th className="py-1 font-medium">Used in</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 300).map((row) => (
                  <tr
                    key={`${row.classification}:${row.packageName}`}
                    className="border-t align-top"
                  >
                    <td className="py-1.5 pr-3 font-mono text-xs break-all">
                      {row.packageName}
                      {row.classification === 'third_party' &&
                        !declaredNames.has(row.packageName) && (
                          <span className="text-muted-foreground"> (via mapping)</span>
                        )}
                    </td>
                    <td className="py-1.5 pr-3">
                      <ClassBadge value={row.classification as Classification} />
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">
                      {formatNumber(row.importCount)}
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">
                      {formatNumber(row.fileCount)}
                    </td>
                    <td className="py-1.5">
                      <div className="flex flex-col">
                        {row.sampleFiles.map((file) => (
                          <FileLink key={file} analysisId={id} path={file} />
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 300 && (
              <p className="text-muted-foreground pt-2 text-xs">
                Showing the first 300 of {formatNumber(rows.length)} packages; use the filter to
                narrow down.
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DeclaredPackages({ id, data }: { id: string; data: DependenciesResponse }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Declared in manifests</CardTitle>
        <CardDescription>
          Dependencies listed in package.json, requirements.txt, pyproject.toml, pom.xml, go.mod and
          similar files.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {data.declared.length === 0 && <EmptyState title="No manifest files were found" />}
        {data.declared.map((manifest) => (
          <section
            key={manifest.manifest}
            aria-label={manifest.manifest}
            className="flex flex-col gap-1.5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <FileLink analysisId={id} path={manifest.manifest} className="font-medium" />
              <Badge variant="outline">{manifest.ecosystem}</Badge>
              {manifest.packageName && (
                <span className="text-muted-foreground text-xs">{manifest.packageName}</span>
              )}
            </div>
            {manifest.error && (
              <p className="text-destructive text-xs">Could not be parsed: {manifest.error}</p>
            )}
            {manifest.dependencies.length === 0 && !manifest.error && (
              <p className="text-muted-foreground text-xs">No dependencies declared.</p>
            )}
            {manifest.dependencies.length > 0 && (
              <ul className="grid gap-x-4 gap-y-0.5 text-xs sm:grid-cols-2 lg:grid-cols-3">
                {manifest.dependencies.map((dep) => (
                  <li key={`${dep.name}:${dep.scope}`} className="flex gap-2">
                    <span className="font-mono break-all">{dep.name}</span>
                    <span className="text-muted-foreground">{dep.version ?? 'any'}</span>
                    {dep.scope !== 'runtime' && (
                      <span className="text-muted-foreground">({dep.scope})</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </CardContent>
    </Card>
  );
}

function UnknownImports({ id, data }: { id: string; data: DependenciesResponse }) {
  if (data.unknown.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Unknown imports</CardTitle>
        <CardDescription>
          Imports that could not be classified, with the reason. Shown as-is rather than guessed.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-1 text-xs">
          {data.unknown.map((u) => (
            <li key={`${u.path}:${u.line}:${u.specifier}`} className="flex flex-wrap gap-x-2">
              <FileLink analysisId={id} path={u.path} line={u.line} />
              <code>{u.specifier}</code>
              <span className="text-muted-foreground">{u.reason}</span>
            </li>
          ))}
        </ul>
        {data.unknownTruncated && (
          <p className="text-muted-foreground pt-2 text-xs">
            Only the first {data.unknown.length} unknown imports are listed.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export function DependenciesTab({ id }: { id: string }) {
  const deps = useDependencies(id);
  if (deps.isPending) return <LoadingBlock rows={10} label="Loading dependencies" />;
  if (deps.isError) return <ErrorState error={deps.error} onRetry={() => void deps.refetch()} />;
  return (
    <div className="flex flex-col gap-4">
      <StaticNote />
      <InternalImports id={id} data={deps.data} />
      <ExternalPackages id={id} data={deps.data} />
      <DeclaredPackages id={id} data={deps.data} />
      <UnknownImports id={id} data={deps.data} />
    </div>
  );
}
