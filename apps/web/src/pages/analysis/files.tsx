import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import type { FileEntry } from '@onboarder/shared';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { ErrorState, EmptyState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FileSymbolBar, SymbolImpactPanel } from '@/components/symbol-impact';
import { fileHref, parseDepth, parseFileDeepLink, type LineRange } from '@/lib/deep-link';
import { formatBytes, formatNumber, omissionText } from '@/lib/format';
import { highlightLines } from '@/lib/highlight';
import { useFileContent, useFiles } from '@/lib/queries';
import { ancestorsOf, buildFileTree, filterFiles, type TreeNode } from '@/lib/tree';
import { cn } from '@/lib/utils';

const INITIAL_LINES = 1000;
const MORE_LINES = 2000;
const MAX_FILTER_RESULTS = 300;

// --- Tree ------------------------------------------------------------------------------------

const TreeItem = memo(function TreeItem({
  node,
  depth,
  expanded,
  toggle,
  selected,
  hrefFor,
}: {
  node: TreeNode;
  depth: number;
  expanded: Set<string>;
  toggle: (path: string) => void;
  selected: string | null;
  hrefFor: (path: string) => string;
}) {
  const indent = { paddingLeft: `${depth * 12 + 4}px` };
  if (node.type === 'dir') {
    const open = expanded.has(node.path);
    return (
      <li role="treeitem" aria-expanded={open} aria-selected={false}>
        <button
          type="button"
          onClick={() => toggle(node.path)}
          style={indent}
          className="hover:bg-accent focus-visible:ring-ring/50 flex w-full items-center gap-1 rounded py-0.5 pr-2 text-left text-sm outline-none focus-visible:ring-[3px]"
          title={node.omittedReason ? `Skipped: ${omissionText(node.omittedReason)}` : undefined}
        >
          {open ? (
            <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          {open ? (
            <FolderOpen
              className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400"
              aria-hidden="true"
            />
          ) : (
            <Folder
              className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400"
              aria-hidden="true"
            />
          )}
          <span
            className={cn('truncate', node.omittedReason && 'text-muted-foreground line-through')}
          >
            {node.name}
          </span>
          {node.omittedReason ? (
            <span className="text-muted-foreground ml-auto text-[10px]">skipped</span>
          ) : (
            <span className="text-muted-foreground ml-auto text-[10px] tabular-nums">
              {node.fileCount}
            </span>
          )}
        </button>
        {open && node.children.length > 0 && (
          <ul role="group">
            {node.children.map((child) => (
              <TreeItem
                key={child.path}
                node={child}
                depth={depth + 1}
                expanded={expanded}
                toggle={toggle}
                selected={selected}
                hrefFor={hrefFor}
              />
            ))}
          </ul>
        )}
      </li>
    );
  }
  const isSelected = node.path === selected;
  return (
    <li role="treeitem" aria-selected={isSelected}>
      <Link
        href={hrefFor(node.path)}
        style={indent}
        aria-current={isSelected ? 'page' : undefined}
        className={cn(
          'focus-visible:ring-ring/50 flex items-center gap-1 rounded py-0.5 pr-2 pl-5 text-sm outline-none focus-visible:ring-[3px]',
          isSelected ? 'bg-accent font-medium' : 'hover:bg-accent',
          node.omittedReason && 'text-muted-foreground',
        )}
      >
        <FileText className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{node.name}</span>
      </Link>
    </li>
  );
});

function FileTree({
  id,
  files,
  omitted,
  selected,
}: {
  id: string;
  files: FileEntry[];
  omitted: { path: string; reason: string }[];
  selected: string | null;
}) {
  const [filter, setFilter] = useState('');
  const tree = useMemo(
    () =>
      buildFileTree([
        ...files.map((f) => ({ path: f.path })),
        ...omitted.map((o) => ({ path: o.path, omittedReason: o.reason })),
      ]),
    [files, omitted],
  );
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(selected ? ancestorsOf(selected) : []),
  );
  // Opening a file (e.g. from a deep link) expands its folders; adjusted during render, not in an effect.
  const [expandedFor, setExpandedFor] = useState(selected);
  if (selected !== expandedFor) {
    setExpandedFor(selected);
    if (selected) setExpanded((current) => new Set([...current, ...ancestorsOf(selected)]));
  }
  const toggle = useMemo(
    () => (path: string) =>
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      }),
    [],
  );
  const hrefFor = useMemo(() => (path: string) => fileHref(id, path), [id]);
  const allEntries = useMemo(
    () => [
      ...files.map((f) => ({ path: f.path })),
      ...omitted.filter((o) => !o.path.endsWith('/')).map((o) => ({ path: o.path })),
    ],
    [files, omitted],
  );
  const filtered = useMemo(
    () => filterFiles(allEntries, filter, MAX_FILTER_RESULTS),
    [allEntries, filter],
  );

  return (
    <div className="flex min-h-0 flex-col gap-2">
      <Input
        type="search"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filter by file name…"
        aria-label="Filter files by name"
      />
      {filter.trim() ? (
        <div className="min-h-0 overflow-auto">
          <p className="text-muted-foreground px-1 pb-1 text-xs" aria-live="polite">
            {filtered.total === 0
              ? 'No matching files'
              : `${formatNumber(filtered.total)} matching files${filtered.total > MAX_FILTER_RESULTS ? ` (first ${MAX_FILTER_RESULTS} shown)` : ''}`}
          </p>
          <ul>
            {filtered.matches.map((f) => (
              <li key={f.path}>
                <Link
                  href={hrefFor(f.path)}
                  className={cn(
                    'hover:bg-accent focus-visible:ring-ring/50 block rounded px-2 py-0.5 font-mono text-xs break-all outline-none focus-visible:ring-[3px]',
                    f.path === selected && 'bg-accent',
                  )}
                >
                  {f.path}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <ul role="tree" aria-label="Repository files" className="min-h-0 overflow-auto">
          {tree.children.map((child) => (
            <TreeItem
              key={child.path}
              node={child}
              depth={0}
              expanded={expanded}
              toggle={toggle}
              selected={selected}
              hrefFor={hrefFor}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

// --- Code view -------------------------------------------------------------------------------

export function CodeView({
  id,
  path,
  text,
  language,
  range,
}: {
  id: string;
  path: string;
  text: string;
  language: string | null;
  range: LineRange | null;
}) {
  const { lines, highlighted } = useMemo(
    () => highlightLines(text.replace(/\n$/, ''), language),
    [text, language],
  );
  const minimum = range ? range.end + 50 : 0;
  const [extra, setExtra] = useState(0);
  const limit = Math.max(INITIAL_LINES, minimum) + extra;
  const firstHighlighted = useRef<HTMLTableRowElement | null>(null);

  useEffect(() => {
    if (range) firstHighlighted.current?.scrollIntoView({ block: 'center' });
  }, [range, path]);

  const visible = lines.slice(0, limit);
  const gutterWidth = `${String(lines.length).length + 1}ch`;
  return (
    <div className="flex flex-col">
      <div className="overflow-auto rounded-md border">
        <table
          className={cn('w-full border-collapse font-mono text-xs leading-5', highlighted && 'hl')}
        >
          <tbody>
            {visible.map((html, index) => {
              const number = index + 1;
              const inRange = !!range && number >= range.start && number <= range.end;
              return (
                <tr
                  key={number}
                  id={`L${number}`}
                  ref={inRange && number === range!.start ? firstHighlighted : undefined}
                  className={cn(inRange && 'bg-amber-100 dark:bg-amber-500/20')}
                >
                  <td
                    className="text-muted-foreground border-r px-2 text-right align-top select-none"
                    style={{ width: gutterWidth }}
                  >
                    <Link
                      href={fileHref(id, path, number)}
                      className="hover:text-foreground"
                      aria-label={`Line ${number}`}
                    >
                      {number}
                    </Link>
                  </td>
                  <td
                    className="px-3 align-top whitespace-pre"
                    dangerouslySetInnerHTML={{ __html: html || ' ' }}
                  />
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {lines.length > limit && (
        <div className="flex items-center gap-3 py-2">
          <Button variant="outline" size="sm" onClick={() => setExtra((x) => x + MORE_LINES)}>
            Show {formatNumber(Math.min(MORE_LINES, lines.length - limit))} more lines
          </Button>
          <span className="text-muted-foreground text-xs">
            Showing {formatNumber(limit)} of {formatNumber(lines.length)} lines
          </span>
        </div>
      )}
      {!highlighted && language && lines.length > 1 && (
        <p className="text-muted-foreground pt-1 text-xs">
          Syntax highlighting is off for this file (unsupported language or very large file).
        </p>
      )}
    </div>
  );
}

// --- Viewer ----------------------------------------------------------------------------------

function FileViewer({
  id,
  path,
  range,
  entry,
  omittedReason,
  symbol,
  depth,
}: {
  id: string;
  path: string;
  range: LineRange | null;
  entry: FileEntry | undefined;
  omittedReason: string | null;
  symbol: string | null;
  depth: number;
}) {
  const content = useFileContent(id, omittedReason ? null : path);

  const header = (
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="font-mono text-sm font-medium break-all">{path}</h2>
      {entry?.language && <Badge variant="secondary">{entry.language}</Badge>}
      {entry && <Badge variant="outline">{entry.role}</Badge>}
      {entry && (
        <span className="text-muted-foreground text-xs">
          {formatNumber(entry.lineCount)} lines · {formatBytes(entry.sizeBytes)}
          {entry.parseStatus && ` · parsed: ${entry.parseStatus}`}
        </span>
      )}
    </div>
  );

  if (omittedReason) {
    return (
      <div className="flex flex-col gap-3">
        {header}
        <EmptyState title="This file's content was not analyzed">
          <p>It was left out because {omissionText(omittedReason)}.</p>
        </EmptyState>
      </div>
    );
  }
  if (!entry) {
    return (
      <div className="flex flex-col gap-3">
        {header}
        <EmptyState title="File not found in this analysis">
          <p>
            The link may be mistyped, or the file does not exist at this commit. Pick a file from
            the tree.
          </p>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {header}
      {entry.kind === 'source' && (
        <FileSymbolBar id={id} path={path} selected={symbol} depth={depth} />
      )}
      {symbol && (
        <SymbolImpactPanel
          key={`${path}#${symbol}`}
          id={id}
          path={path}
          symbol={symbol}
          depth={depth}
        />
      )}
      {content.isPending && <LoadingBlock rows={12} label="Loading file" />}
      {content.isError && (
        <ErrorState error={content.error} onRetry={() => void content.refetch()} />
      )}
      {content.isSuccess && (
        <>
          {content.data.source === 'preview' && (
            <p
              className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs"
              role="note"
            >
              Only a preview is shown: the full text was not kept because{' '}
              {omissionText(content.data.textOmittedReason)}.
              {content.data.truncated && ' The preview ends before the end of the file.'}
            </p>
          )}
          {content.data.source === 'full' && content.data.truncated && (
            <p
              className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs"
              role="note"
            >
              This file is larger than the viewer limit ({formatBytes(content.data.maxBytes)}); only
              the beginning is shown.
            </p>
          )}
          {content.data.text.length === 0 ? (
            <EmptyState title="This file is empty" />
          ) : (
            <CodeView
              key={path}
              id={id}
              path={path}
              text={content.data.text}
              language={content.data.language}
              range={range}
            />
          )}
        </>
      )}
    </div>
  );
}

export function FilesTab({ id }: { id: string }) {
  const files = useFiles(id);
  const search = useSearch();
  const link = useMemo(() => parseFileDeepLink(search), [search]);
  const { symbol, depth } = useMemo(() => {
    const params = new URLSearchParams(search);
    const raw = params.get('symbol');
    return {
      symbol: raw && raw.length <= 300 ? raw : null,
      depth: parseDepth(params.get('depth')),
    };
  }, [search]);
  const [, navigate] = useLocation();
  // On phones a deep-linked file comes first; the tree is one tap away.
  const [showTree, setShowTree] = useState(
    () =>
      !(
        link.path &&
        typeof window !== 'undefined' &&
        window.matchMedia?.('(max-width: 1023px)').matches
      ),
  );

  const entries = useMemo(
    () => new Map((files.data?.files ?? []).map((f) => [f.path, f])),
    [files.data],
  );
  const omitted = useMemo(
    () => new Map((files.data?.omitted ?? []).map((o) => [o.path, o.reason])),
    [files.data],
  );

  // Without a selection, open the README (or the first file) so the viewer is never blank.
  useEffect(() => {
    if (!files.data || link.path) return;
    const readme =
      files.data.files.find((f) => /^readme(\.|$)/i.test(f.path)) ?? files.data.files[0];
    if (readme) navigate(fileHref(id, readme.path), { replace: true });
  }, [files.data, link.path, id, navigate]);

  if (files.isPending) return <LoadingBlock rows={10} label="Loading files" />;
  if (files.isError) return <ErrorState error={files.error} onRetry={() => void files.refetch()} />;
  if (files.data.files.length === 0)
    return <EmptyState title="No files were analyzed in this repository" />;

  return (
    <div className={cn('grid gap-4', showTree && 'lg:grid-cols-[300px_minmax(0,1fr)]')}>
      <div className={cn('flex flex-col gap-2', !showTree && 'hidden')}>
        <div className="max-h-[45vh] overflow-hidden lg:sticky lg:top-4 lg:max-h-[calc(100vh-8rem)]">
          <FileTree
            id={id}
            files={files.data.files}
            omitted={files.data.omitted}
            selected={link.path}
          />
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => setShowTree((v) => !v)}
          aria-expanded={showTree}
        >
          {showTree ? <PanelLeftClose aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
          {showTree ? 'Hide file tree' : 'Show file tree'}
        </Button>
        {link.path ? (
          <FileViewer
            id={id}
            path={link.path}
            range={link.range}
            entry={entries.get(link.path)}
            omittedReason={omitted.get(link.path) ?? null}
            symbol={symbol}
            depth={depth}
          />
        ) : (
          <EmptyState title="Pick a file from the tree" />
        )}
      </div>
    </div>
  );
}
