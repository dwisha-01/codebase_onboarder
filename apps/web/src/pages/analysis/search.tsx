import { FileText, Search as SearchIcon } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useLocation, useSearch as useLocationSearch } from 'wouter';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { fileHref } from '@/lib/deep-link';
import { useSearch } from '@/lib/queries';
import { flattenResults, markRanges, useDebounced, type SearchResult } from '@/lib/search';
import { cn } from '@/lib/utils';

const DEBOUNCE_MS = 300;
type Mode = 'all' | 'path' | 'content';

export function SearchTab({ id }: { id: string }) {
  const locationSearch = useLocationSearch();
  const [, navigate] = useLocation();
  const initial = useMemo(() => new URLSearchParams(locationSearch).get('q') ?? '', []); // eslint-disable-line react-hooks/exhaustive-deps
  const [input, setInput] = useState(initial);
  const [mode, setMode] = useState<Mode>('all');
  const [language, setLanguage] = useState('');
  const [role, setRole] = useState('');
  const [activeRaw, setActive] = useState(0);
  const q = useDebounced(input.trim(), DEBOUNCE_MS);
  const search = useSearch(id, q, mode);
  const listRef = useRef<HTMLUListElement>(null);

  // Keep ?q in the URL so a search can be shared or survive a reload.
  useEffect(() => {
    const target = q
      ? `/analysis/${id}/search?q=${encodeURIComponent(q)}`
      : `/analysis/${id}/search`;
    navigate(target, { replace: true });
  }, [q, id, navigate]);

  const data = search.data;
  const languages = useMemo(() => {
    if (!data) return [];
    return [
      ...new Set(
        [...data.pathMatches, ...data.contentMatches]
          .map((r) => r.language)
          .filter((l): l is string => !!l),
      ),
    ].sort();
  }, [data]);
  const roles = useMemo(
    () =>
      data
        ? [...new Set([...data.pathMatches, ...data.contentMatches].map((r) => r.role))].sort()
        : [],
    [data],
  );
  const results = useMemo(
    () => (data ? flattenResults(data, { language, role }) : []),
    [data, language, role],
  );
  const active = Math.min(activeRaw, Math.max(results.length - 1, 0));

  const open = (r: SearchResult) => navigate(fileHref(id, r.path, r.line));
  const onKeyDown = (e: KeyboardEvent) => {
    if (results.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next =
        e.key === 'ArrowDown' ? Math.min(active + 1, results.length - 1) : Math.max(active - 1, 0);
      setActive(next);
      listRef.current
        ?.querySelector<HTMLElement>(`[data-index="${next}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const r = results[active];
      if (r) open(r);
    }
  };

  const activeId = results[active] ? `search-result-${active}` : undefined;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground text-sm">
        Text search over file paths and contents (exact substrings, at least 3 characters for
        content). Semantic question answering is separate and arrives with the Ask tab.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="search-input">Search</Label>
          <div className="relative">
            <SearchIcon
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              id="search-input"
              type="search"
              autoFocus
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              placeholder="e.g. createServer or routes/"
              className="pl-8"
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls="search-results"
              aria-activedescendant={activeId}
              aria-describedby="search-help"
              maxLength={200}
            />
          </div>
          <span id="search-help" className="text-muted-foreground text-xs">
            Use ↑ and ↓ to move through results and Enter to open one.
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:flex">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="search-mode">Match</Label>
            <Select
              id="search-mode"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as Mode);
                setActive(0);
              }}
            >
              <option value="all">Paths and content</option>
              <option value="path">Paths only</option>
              <option value="content">Content only</option>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="search-language">Language</Label>
            <Select
              id="search-language"
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value);
                setActive(0);
              }}
            >
              <option value="">Any</option>
              {languages.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="search-role">Role</Label>
            <Select
              id="search-role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setActive(0);
              }}
            >
              <option value="">Any</option>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </div>

      {!q && <EmptyState title="Type to search this repository" />}
      {q && search.isPending && <LoadingBlock rows={6} label="Searching" />}
      {q && search.isError && (
        <ErrorState error={search.error} onRetry={() => void search.refetch()} />
      )}
      {q && search.isSuccess && (
        <div
          aria-live="polite"
          className={cn('flex flex-col gap-2', search.isFetching && 'opacity-60')}
        >
          <p className="text-muted-foreground text-xs">
            {results.length === 0
              ? 'No results'
              : `${results.length} result${results.length === 1 ? '' : 's'}`}
            {search.data.message && ` · ${search.data.message}`}
          </p>
          {results.length === 0 ? (
            <EmptyState title={`Nothing matched "${q}"`}>
              {language || role
                ? 'Try clearing the language or role filter.'
                : 'Check the spelling, or try a shorter or different term.'}
            </EmptyState>
          ) : (
            <ul
              id="search-results"
              ref={listRef}
              role="listbox"
              aria-label="Search results"
              className="flex flex-col rounded-md border"
            >
              {results.map((r, index) => {
                const showHeader = r.firstOfFile;
                return (
                  <Fragment key={r.key}>
                    {showHeader && (
                      <li
                        role="presentation"
                        className="bg-muted/50 flex items-center gap-2 border-t px-3 py-1 first:border-t-0"
                      >
                        <span className="font-mono text-xs font-medium break-all">{r.path}</span>
                        {r.language && <Badge variant="secondary">{r.language}</Badge>}
                        <Badge variant="outline">{r.role}</Badge>
                      </li>
                    )}
                    <li
                      id={`search-result-${index}`}
                      data-index={index}
                      role="option"
                      aria-selected={index === active}
                      onClick={() => open(r)}
                      onMouseEnter={() => setActive(index)}
                      className={cn(
                        'flex cursor-pointer items-start gap-2 border-t px-3 py-1.5 text-xs first:border-t-0',
                        index === active && 'bg-accent',
                      )}
                    >
                      {r.kind === 'path' ? (
                        <>
                          <FileText className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                          <span className="font-mono break-all">{r.path}</span>
                          <span className="text-muted-foreground ml-auto shrink-0">path match</span>
                        </>
                      ) : (
                        <>
                          <span className="text-muted-foreground w-10 shrink-0 text-right font-mono tabular-nums">
                            {r.line}
                          </span>
                          <code className="min-w-0 break-all whitespace-pre-wrap">
                            {markRanges(r.text ?? '', r.ranges ?? []).map((part, i) =>
                              part.mark ? (
                                <mark
                                  key={i}
                                  className="rounded-sm bg-amber-200 px-0.5 text-inherit dark:bg-amber-500/40"
                                >
                                  {part.text}
                                </mark>
                              ) : (
                                <Fragment key={i}>{part.text}</Fragment>
                              ),
                            )}
                          </code>
                        </>
                      )}
                    </li>
                  </Fragment>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
