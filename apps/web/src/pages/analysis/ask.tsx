import { useQueryClient } from '@tanstack/react-query';
import { Copy, Loader2, MessageSquarePlus, Send, Square } from 'lucide-react';
import type {
  AskResponse,
  AskSource,
  ConversationResponse,
  InvestigationStep,
} from '@onboarder/shared';
import { Fragment, useMemo, useState, type KeyboardEvent } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { FileLink } from '@/components/file-link';
import { ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { parseAnswer, type AnswerPart } from '@/lib/answer-format';
import { useAskStream } from '@/lib/ask-stream';
import { fileHref } from '@/lib/deep-link';
import { isApiError } from '@/lib/errors';
import { formatNumber } from '@/lib/format';
import { queryKeys, useAskIndex, useConversation } from '@/lib/queries';
import { cn } from '@/lib/utils';

const SUGGESTIONS = [
  'What does this project do?',
  'How does the application start?',
  'Which packages does it depend on?',
  'How is the code organized?',
];

export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="bg-muted flex items-center gap-2 rounded-md px-3 py-2">
      <code className="flex-1 font-mono text-sm">{command}</code>
      <Button
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label={copied ? 'Copied' : `Copy ${command}`}
        onClick={() => void navigator.clipboard?.writeText(command).then(() => setCopied(true))}
      >
        <Copy className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
}

function sourceHref(analysisId: string, source: AskSource): string | null {
  if (!source.path) return null;
  return fileHref(
    analysisId,
    source.path,
    source.startLine && source.endLine ? { start: source.startLine, end: source.endLine } : null,
  );
}

function Inline({
  parts,
  analysisId,
  sources,
  anchor,
}: {
  parts: AnswerPart[];
  analysisId: string;
  sources: AskSource[];
  anchor: string;
}) {
  return (
    <>
      {parts.map((part, i) => {
        if (part.type === 'text') return <Fragment key={i}>{part.value}</Fragment>;
        if (part.type === 'code')
          return (
            <code key={i} className="bg-muted rounded px-1 py-0.5 font-mono text-[0.85em]">
              {part.value}
            </code>
          );
        const source = sources.find((s) => s.n === part.n);
        const href = source ? sourceHref(analysisId, source) : null;
        const label = source
          ? `Source ${part.n}: ${source.label}`
          : `Source ${part.n} (does not exist)`;
        const className =
          'mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-sky-100 px-1 align-text-top font-mono text-[10px] font-medium text-sky-800 no-underline hover:bg-sky-200 dark:bg-sky-500/20 dark:text-sky-200';
        if (href)
          return (
            <Link key={i} href={href} className={className} aria-label={label} title={label}>
              {part.n}
            </Link>
          );
        return (
          <a
            key={i}
            href={`#${anchor}-source-${part.n}`}
            className={cn(className, !source && 'bg-destructive/20 text-destructive')}
            aria-label={label}
            title={label}
          >
            {part.n}
          </a>
        );
      })}
    </>
  );
}

export function AnswerText({
  text,
  analysisId,
  sources,
  anchor,
}: {
  text: string;
  analysisId: string;
  sources: AskSource[];
  anchor: string;
}) {
  const blocks = useMemo(() => parseAnswer(text), [text]);
  return (
    <div className="flex flex-col gap-2 text-sm leading-relaxed">
      {blocks.map((block, i) =>
        block.type === 'paragraph' ? (
          <p key={i} className="whitespace-pre-wrap">
            <Inline parts={block.parts} analysisId={analysisId} sources={sources} anchor={anchor} />
          </p>
        ) : (
          <ul key={i} className="ml-5 list-disc space-y-1">
            {block.items.map((item, j) => (
              <li key={j} className="whitespace-pre-wrap">
                <Inline parts={item} analysisId={analysisId} sources={sources} anchor={anchor} />
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

export function StatusBadges({ response }: { response: AskResponse }) {
  const { validation, mode } = response;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {mode === 'generated' && validation.status === 'validated' && (
        <Badge
          variant="success"
          title="Every citation exists and every named file and identifier appears in the cited sources."
        >
          Validated against sources
        </Badge>
      )}
      {mode === 'generated' && validation.status === 'partial' && (
        <Badge variant="warning" title={validation.issues.map((i) => i.detail).join(' ')}>
          Partly verified (paraphrase)
        </Badge>
      )}
      {mode === 'extractive' && <Badge variant="secondary">Excerpts only</Badge>}
      {mode === 'insufficient' && <Badge variant="outline">Insufficient evidence</Badge>}
      <Badge variant="outline">{response.intent.replace('_', ' ')}</Badge>
      {response.evidenceStatus === 'limited' && <Badge variant="outline">Limited evidence</Badge>}
    </div>
  );
}

function GenerationNotice({ response }: { response: AskResponse }) {
  const g = response.generation;
  if (g.status === 'model_missing') {
    return (
      <div
        role="note"
        className="flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm"
      >
        <p>{g.message} Install it, then restart the API to get written answers:</p>
        {g.fixCommand && <CopyCommand command={g.fixCommand} />}
      </div>
    );
  }
  if (g.status === 'timeout' || g.status === 'failed' || g.status === 'busy') {
    return (
      <p role="note" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
        {g.message}
      </p>
    );
  }
  if (response.validation.status === 'partial') {
    return (
      <p role="note" className="text-muted-foreground text-xs">
        Not everything named in this answer appears in its cited sources:{' '}
        {response.validation.issues.map((i) => i.detail).join(' ')}
      </p>
    );
  }
  return null;
}

function SourceList({
  analysisId,
  sources,
  anchor,
}: {
  analysisId: string;
  sources: AskSource[];
  anchor: string;
}) {
  if (sources.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <h4 className="text-muted-foreground text-xs font-medium">Sources</h4>
      <ol className="flex flex-col gap-1 text-xs">
        {sources.map((source) => (
          <li
            key={source.n}
            id={`${anchor}-source-${source.n}`}
            className="flex flex-wrap items-baseline gap-x-2 scroll-mt-20"
          >
            <span className="text-muted-foreground w-5 shrink-0 text-right font-mono">
              {source.n}
            </span>
            {source.path ? (
              <FileLink
                analysisId={analysisId}
                path={source.path}
                line={
                  source.startLine && source.endLine
                    ? { start: source.startLine, end: source.endLine }
                    : null
                }
              />
            ) : (
              <span className="font-medium">Static analysis: {source.label}</span>
            )}
            {source.symbol && <code className="text-muted-foreground">{source.symbol}</code>}
            {source.kind === 'analysis' && source.relatedPaths.length > 0 && (
              <span className="text-muted-foreground flex flex-wrap gap-x-2">
                about{' '}
                {source.relatedPaths.slice(0, 6).map((p) => (
                  <FileLink key={p} analysisId={analysisId} path={p} />
                ))}
                {source.relatedPaths.length > 6 && (
                  <span>and {source.relatedPaths.length - 6} more</span>
                )}
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Steps({ steps, open }: { steps: InvestigationStep[]; open?: boolean }) {
  if (steps.length === 0) return null;
  return (
    <details open={open} className="text-xs">
      <summary className="text-muted-foreground hover:text-foreground cursor-pointer select-none">
        How this answer was found ({steps.length} steps)
      </summary>
      <ol className="mt-1 ml-5 list-decimal space-y-0.5">
        {steps.map((step, i) => (
          <li key={i}>
            <span className="font-medium">{step.label}.</span>{' '}
            <span className="text-muted-foreground">{step.detail}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Question({ text }: { text: string }) {
  return (
    <div className="bg-primary text-primary-foreground max-w-[85%] self-end rounded-lg px-3 py-2 text-sm whitespace-pre-wrap">
      {text}
    </div>
  );
}

export function TurnView({
  analysisId,
  response,
  index,
}: {
  analysisId: string;
  response: AskResponse;
  index: number;
}) {
  const anchor = `turn-${index}`;
  return (
    <article className="flex flex-col gap-3" aria-label={`Question ${index + 1}`}>
      <Question text={response.question} />
      <div className="flex flex-col gap-3 rounded-lg border p-3">
        <StatusBadges response={response} />
        <AnswerText
          text={response.answer}
          analysisId={analysisId}
          sources={response.sources}
          anchor={anchor}
        />
        <GenerationNotice response={response} />
        {response.excerpts.map((excerpt) => (
          <figure key={excerpt.n} className="flex flex-col gap-1">
            <figcaption className="text-xs">
              <span className="text-muted-foreground font-mono">[{excerpt.n}]</span>{' '}
              <FileLink
                analysisId={analysisId}
                path={excerpt.path}
                line={{ start: excerpt.startLine, end: excerpt.endLine }}
              />
            </figcaption>
            <pre className="bg-muted max-h-72 overflow-auto rounded-md p-2 font-mono text-xs">
              {excerpt.text}
            </pre>
          </figure>
        ))}
        <SourceList analysisId={analysisId} sources={response.sources} anchor={anchor} />
        <Steps steps={response.steps} />
      </div>
    </article>
  );
}

function IndexGate({ id, children }: { id: string; children: React.ReactNode }) {
  const index = useAskIndex(id);
  if (index.isPending) return <LoadingBlock rows={4} label="Checking the Q&A index" />;
  if (index.isError) return <ErrorState error={index.error} onRetry={() => void index.refetch()} />;
  const data = index.data;
  if (data.state === 'ready') return <>{children}</>;
  if (data.state === 'unavailable') {
    return (
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Ask is not available for this analysis yet</CardTitle>
          <CardDescription>
            The rest of the dashboard works; only questions and answers need the index.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p>{data.reason?.message ?? 'The Q&A index could not be built.'}</p>
          {data.reason?.fixCommand && (
            <>
              <p>Run this in the project folder, then restart the API (stop and rerun pnpm dev):</p>
              <CopyCommand command={data.reason.fixCommand} />
            </>
          )}
        </CardContent>
      </Card>
    );
  }
  const toEmbed = Math.max(0, data.chunks - data.keywordOnly);
  const percent = toEmbed === 0 ? 0 : Math.min(100, Math.round((data.embedded / toEmbed) * 100));
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Building the Q&amp;A index</CardTitle>
        <CardDescription>
          Embedding code chunks so questions can find the right evidence. This page updates by
          itself.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <Progress value={percent} label="Q&A index progress" />
        <p className="text-muted-foreground text-xs" aria-live="polite">
          {formatNumber(data.embedded)} of {formatNumber(toEmbed)} chunks embedded
        </p>
        {data.keywordOnly > 0 && (
          <p className="text-muted-foreground text-xs">
            {formatNumber(data.keywordOnly)} chunks from tests and tiny files are searched by
            keyword only, which keeps indexing fast.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Chat({ id }: { id: string }) {
  const search = useSearch();
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();
  const conversationId = useMemo(() => new URLSearchParams(search).get('c'), [search]);
  const conversation = useConversation(id, conversationId);
  const [input, setInput] = useState('');

  const { state, ask, stop, reset } = useAskStream(id, (response) => {
    const key = queryKeys.conversation(id, response.conversationId);
    queryClient.setQueryData<ConversationResponse>(key, (old) => ({
      conversationId: response.conversationId,
      analysisId: id,
      expiresAt: old?.expiresAt ?? new Date().toISOString(),
      turns: [...(old?.turns ?? []), response],
    }));
    if (response.conversationId !== conversationId) {
      navigate(`/analysis/${id}/ask?c=${response.conversationId}`, { replace: true });
    }
  });

  const expired =
    conversationId &&
    conversation.isError &&
    isApiError(conversation.error, 'conversation_not_found');
  const turns = expired ? [] : (conversation.data?.turns ?? []);
  const streaming = state.status === 'streaming';
  const submit = (question: string) => {
    const q = question.trim();
    if (q.length < 3 || streaming) return;
    setInput('');
    void ask(q, expired ? null : conversationId);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit(input);
    }
  };
  const newConversation = () => {
    reset();
    navigate(`/analysis/${id}/ask`, { replace: true });
  };

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <p className="text-muted-foreground text-sm">
        Answers use only evidence from this repository: retrieved code plus static-analysis facts,
        cited as numbered sources that open in the Files tab. A small local model writes them and
        every answer is checked against its sources.
      </p>

      {conversationId && conversation.isPending && (
        <LoadingBlock rows={3} label="Loading conversation" />
      )}
      {expired && (
        <p role="note" className="rounded-md border p-2 text-xs">
          That conversation has expired, so your next question starts a new one.
        </p>
      )}

      {turns.map((turn, i) => (
        <TurnView key={i} analysisId={id} response={turn} index={i} />
      ))}

      {state.status !== 'idle' && state.status !== 'done' && (
        <article className="flex flex-col gap-3" aria-live="polite" aria-busy={streaming}>
          <Question text={state.question} />
          <div className="flex flex-col gap-3 rounded-lg border p-3">
            {streaming && (
              <p className="text-muted-foreground flex items-center gap-2 text-xs">
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                {state.steps.at(-1)?.label ?? 'Starting'}...
              </p>
            )}
            {state.text && (
              <AnswerText text={state.text} analysisId={id} sources={state.sources} anchor="live" />
            )}
            {state.status === 'stopped' && (
              <p className="text-muted-foreground text-xs">
                Stopped. Ask again to get a full answer.
              </p>
            )}
            {state.status === 'error' && <ErrorState error={state.error} />}
            <SourceList analysisId={id} sources={state.sources} anchor="live" />
            <Steps steps={state.steps} open />
          </div>
        </article>
      )}

      {turns.length === 0 && state.status === 'idle' && (
        <div className="flex flex-wrap gap-2" aria-label="Example questions">
          {SUGGESTIONS.map((s) => (
            <Button key={s} variant="outline" size="sm" onClick={() => submit(s)}>
              {s}
            </Button>
          ))}
        </div>
      )}

      <form
        className="bg-background sticky bottom-0 flex flex-col gap-2 border-t pt-3 pb-1"
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
      >
        <Label htmlFor="ask-input">
          {turns.length > 0 ? 'Ask a follow-up question' : 'Ask about this repository'}
        </Label>
        <textarea
          id="ask-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          rows={2}
          maxLength={1000}
          placeholder="e.g. Where is the request router defined?"
          aria-describedby="ask-help"
          className="border-input focus-visible:border-ring focus-visible:ring-ring/50 min-h-16 w-full resize-y rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-[3px]"
        />
        <div className="flex flex-wrap items-center gap-2">
          {streaming ? (
            <Button type="button" variant="outline" onClick={stop}>
              <Square aria-hidden="true" /> Stop
            </Button>
          ) : (
            <Button type="submit" disabled={input.trim().length < 3}>
              <Send aria-hidden="true" /> Ask
            </Button>
          )}
          {(turns.length > 0 || conversationId) && (
            <Button type="button" variant="ghost" onClick={newConversation} disabled={streaming}>
              <MessageSquarePlus aria-hidden="true" /> New conversation
            </Button>
          )}
          <span id="ask-help" className="text-muted-foreground text-xs">
            Enter sends, Shift+Enter adds a line.
          </span>
        </div>
      </form>
    </div>
  );
}

export function AskTab({ id }: { id: string }) {
  return (
    <IndexGate id={id}>
      <Chat id={id} />
    </IndexGate>
  );
}
