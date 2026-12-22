import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Bot,
  CircleHelp,
  FileText,
  Info,
  Loader2,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  type LucideIcon,
} from 'lucide-react';
import type {
  AskResponse,
  AskSource,
  ConversationResponse,
  InvestigationStep,
} from '@onboarder/shared';
import { Fragment, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { FileLink } from '@/components/file-link';
import { ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { CopyButton } from '@/components/code-block';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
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
  return (
    <div className="bg-code-bg flex items-center gap-2 rounded-md border border-border px-3 py-2">
      <code
        tabIndex={0}
        className="min-w-0 flex-1 overflow-x-auto rounded font-mono text-sm whitespace-nowrap"
      >
        {command}
      </code>
      <CopyButton text={command} label={`Copy ${command}`} what="Command" />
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
          'mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded border border-info/40 bg-info-soft px-1 align-text-top font-mono text-[10px] font-medium text-info-strong no-underline hover:border-info';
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
            className={cn(
              className,
              !source && 'border-danger/40 bg-danger-soft text-danger-strong',
            )}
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

/** A badge whose meaning is one tap or hover away (tap toggles a line of text under it). */
function ExplainedBadge({
  variant,
  icon: Icon,
  label,
  explanation,
}: {
  variant: 'success' | 'warning' | 'secondary' | 'outline' | 'info';
  icon: LucideIcon;
  label: string;
  explanation: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="contents">
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-expanded={open}
              aria-describedby={id}
              onClick={() => setOpen((v) => !v)}
              className="rounded-md"
            >
              <Badge variant={variant} className="cursor-help gap-1">
                <Icon className="size-3" aria-hidden="true" />
                {label}
              </Badge>
            </button>
          </TooltipTrigger>
          <TooltipContent className="max-w-xs">{explanation}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <span id={id} className={cn('text-muted-foreground basis-full text-xs', !open && 'sr-only')}>
        {explanation}
      </span>
    </span>
  );
}

export function StatusBadges({ response }: { response: AskResponse }) {
  const { validation, mode } = response;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {mode === 'generated' && validation.status === 'validated' && (
        <ExplainedBadge
          variant="success"
          icon={ShieldCheck}
          label="Validated against sources"
          explanation="Every citation exists and every named file and identifier appears in the cited sources."
        />
      )}
      {mode === 'generated' && validation.status === 'partial' && (
        <ExplainedBadge
          variant="warning"
          icon={ShieldAlert}
          label="Partly verified (paraphrase)"
          explanation="Some names in this answer were not found in its cited sources; check them before relying on them."
        />
      )}
      {mode === 'extractive' && (
        <ExplainedBadge
          variant="secondary"
          icon={FileText}
          label="Excerpts only"
          explanation="No model wrote this answer: these are the most relevant code excerpts, quoted as they are."
        />
      )}
      {mode === 'insufficient' && (
        <ExplainedBadge
          variant="outline"
          icon={CircleHelp}
          label="Insufficient evidence"
          explanation="The repository did not contain enough matching evidence to answer this question."
        />
      )}
      <Badge variant="outline">{response.intent.replace('_', ' ')}</Badge>
      {response.evidenceStatus === 'limited' && (
        <ExplainedBadge
          variant="outline"
          icon={Info}
          label="Limited evidence"
          explanation="Only a few sources matched, so the answer may be incomplete."
        />
      )}
    </div>
  );
}

function GenerationNotice({ response }: { response: AskResponse }) {
  const g = response.generation;
  if (g.status === 'model_missing') {
    return (
      <div
        role="note"
        className="flex flex-col gap-2 rounded-md border border-note-border bg-note text-note-foreground p-3 text-sm"
      >
        <p>{g.message} Install it, then restart the API to get written answers:</p>
        {g.fixCommand && <CopyCommand command={g.fixCommand} />}
      </div>
    );
  }
  if (g.status === 'timeout' || g.status === 'failed' || g.status === 'busy') {
    return (
      <p
        role="note"
        className="rounded-md border border-note-border bg-note text-note-foreground p-2 text-xs"
      >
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
    <div className="flex flex-col gap-1.5">
      <h4 className="text-muted-foreground text-xs font-medium">Sources</h4>
      <ol className="flex flex-wrap gap-1.5 text-xs">
        {sources.map((source) => {
          const line =
            source.startLine && source.endLine
              ? { start: source.startLine, end: source.endLine }
              : null;
          return (
            <li
              key={source.n}
              id={`${anchor}-source-${source.n}`}
              className="bg-muted/60 flex max-w-full min-w-0 scroll-mt-40 items-center gap-1.5 rounded-full border border-border py-0.5 pr-2.5 pl-0.5"
              title={source.kind === 'analysis' ? source.relatedPaths.join(', ') : undefined}
            >
              <span className="bg-info-soft text-info-strong grid size-5 shrink-0 place-items-center rounded-full font-mono text-[10px] font-medium">
                {source.n}
              </span>
              {source.path ? (
                <FileLink
                  analysisId={analysisId}
                  path={source.path}
                  line={line}
                  className="truncate"
                />
              ) : (
                <span className="truncate font-medium">Static analysis: {source.label}</span>
              )}
              {source.symbol && (
                <code className="text-muted-foreground hidden truncate sm:inline">
                  {source.symbol}
                </code>
              )}
              {source.kind === 'analysis' && source.relatedPaths.length > 0 && (
                <span className="text-muted-foreground shrink-0">
                  · {source.relatedPaths.length} file{source.relatedPaths.length === 1 ? '' : 's'}
                </span>
              )}
            </li>
          );
        })}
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
    <div className="flex justify-end">
      <p className="bg-primary text-primary-foreground max-w-[85%] rounded-2xl rounded-br-md px-4 py-2 text-sm whitespace-pre-wrap shadow-sm">
        <span className="sr-only">You asked: </span>
        {text}
      </p>
    </div>
  );
}

/** The assistant side of a turn: an avatar and a bubble. */
function AnswerBubble({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <div className="flex items-start gap-2.5">
      <span
        aria-hidden="true"
        className="bg-accent text-accent-foreground mt-0.5 grid size-7 shrink-0 place-items-center rounded-full"
      >
        <Bot className={cn('size-4', busy && 'motion-safe:animate-pulse')} />
      </span>
      <div className="bg-card flex min-w-0 flex-1 flex-col gap-3 rounded-2xl rounded-tl-md border border-border p-4 shadow-sm">
        {children}
      </div>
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
      <AnswerBubble>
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
            <pre
              tabIndex={0}
              aria-label={`Excerpt ${excerpt.n}: ${excerpt.path}`}
              className="bg-code-bg max-h-72 overflow-auto rounded-md border border-border p-2 font-mono text-xs"
            >
              {excerpt.text}
            </pre>
          </figure>
        ))}
        <SourceList analysisId={analysisId} sources={response.sources} anchor={anchor} />
        <Steps steps={response.steps} />
      </AnswerBubble>
    </article>
  );
}

function IndexGate({ id, children }: { id: string; children: React.ReactNode }) {
  const index = useAskIndex(id);
  if (index.isPending) return <LoadingBlock rows={4} label="Checking the Q&A index" shape="chat" />;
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
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <p className="text-muted-foreground text-sm">
        Answers use only evidence from this repository: retrieved code plus static-analysis facts,
        cited as numbered sources that open in the Files tab. A small local model writes them and
        every answer is checked against its sources.
      </p>

      {conversationId && conversation.isPending && (
        <LoadingBlock rows={3} label="Loading conversation" shape="chat" />
      )}
      {expired && (
        <p role="note" className="rounded-md border border-border p-2 text-xs">
          That conversation has expired, so your next question starts a new one.
        </p>
      )}

      {turns.map((turn, i) => (
        <TurnView key={i} analysisId={id} response={turn} index={i} />
      ))}

      {state.status !== 'idle' && state.status !== 'done' && (
        <article className="flex flex-col gap-3" aria-live="polite" aria-busy={streaming}>
          <Question text={state.question} />
          <AnswerBubble busy={streaming}>
            {streaming && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-muted-foreground flex items-center gap-2 text-xs">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  {state.steps.at(-1)?.label ?? 'Starting'}...
                </p>
                <Button type="button" variant="outline" size="sm" onClick={stop}>
                  <Square className="fill-current" aria-hidden="true" /> Stop generating
                </Button>
              </div>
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
          </AnswerBubble>
        </article>
      )}

      {turns.length === 0 && state.status === 'idle' && (
        <section
          aria-labelledby="ask-examples"
          className="flex flex-col items-center gap-4 py-6 text-center"
        >
          <span className="bg-accent text-accent-foreground grid size-12 place-items-center rounded-full">
            <Sparkles className="size-6" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <h2 id="ask-examples" className="text-lg font-semibold">
              Ask anything about this code
            </h2>
            <p className="text-muted-foreground text-sm">Start with an example question:</p>
          </div>
          <ul className="grid w-full gap-2 sm:grid-cols-2" aria-label="Example questions">
            {SUGGESTIONS.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onClick={() => submit(s)}
                  className="bg-card hover:border-primary/50 hover:bg-accent/40 flex h-full w-full items-center justify-between gap-2 rounded-xl border border-border px-4 py-3 text-left text-sm shadow-sm transition-colors duration-(--duration-fast)"
                >
                  {s}
                  <ArrowUpRight
                    className="text-muted-foreground size-4 shrink-0"
                    aria-hidden="true"
                  />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <form
        className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky bottom-0 z-10 -mx-1 flex flex-col gap-1.5 px-1 pt-2 pb-3 backdrop-blur"
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
      >
        <Label htmlFor="ask-input" className="sr-only">
          {turns.length > 0 ? 'Ask a follow-up question' : 'Ask about this repository'}
        </Label>
        <div className="bg-card focus-within:border-ring flex items-end gap-2 rounded-2xl border border-input p-2 shadow-md">
          <textarea
            id="ask-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            rows={2}
            maxLength={1000}
            data-shortcut="search"
            placeholder={
              turns.length > 0
                ? 'Ask a follow-up question…'
                : 'e.g. Where is the request router defined?'
            }
            aria-describedby="ask-help"
            className="max-h-48 min-h-12 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm focus-visible:outline-none"
          />
          {streaming ? (
            <Button type="button" variant="destructive" onClick={stop} className="shrink-0">
              <Square className="fill-current" aria-hidden="true" /> Stop
            </Button>
          ) : (
            <Button type="submit" disabled={input.trim().length < 3} className="shrink-0">
              <Send aria-hidden="true" /> Ask
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 px-1">
          <span id="ask-help" className="text-muted-foreground text-xs">
            Enter sends, Shift+Enter adds a line.
          </span>
          {(turns.length > 0 || conversationId) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={newConversation}
              disabled={streaming}
              className="ml-auto"
            >
              <MessageSquarePlus aria-hidden="true" /> New conversation
            </Button>
          )}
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
