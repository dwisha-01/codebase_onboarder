import { Download, Sparkles, Square } from 'lucide-react';
import {
  INTERVIEW_GROUPS,
  interviewMarkdown,
  type EvidenceRef,
  type InterviewPolishResponse,
  type InterviewQuestion,
  type InterviewResponse,
  type TalkingPoint,
} from '@onboarder/shared';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { CodeBlock } from '@/components/code-block';
import { FileLink } from '@/components/file-link';
import { StaticNote } from '@/components/static-note';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { downloadBlob } from '@/lib/diagram';
import { useInterview } from '@/lib/queries';

/** Text with `code` spans rendered as <code>. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(`[^`\n]+`)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('`') && part.endsWith('`') && part.length > 2 ? (
          <code key={i} className="bg-muted rounded px-1 font-mono text-[0.85em] break-words">
            {part.slice(1, -1)}
          </code>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

function Evidence({ id, evidence }: { id: string; evidence: EvidenceRef[] }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
      <span className="text-muted-foreground">Evidence:</span>
      {evidence.map((e) => (
        <span key={`${e.path}:${e.line}:${e.label}`} className="flex items-center gap-1">
          <FileLink analysisId={id} path={e.path} line={e.line} />
          <span className="text-muted-foreground">{e.label}</span>
        </span>
      ))}
    </span>
  );
}

function PointList({ id, title, points }: { id: string; title: string; points: TalkingPoint[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h4 className="text-sm font-semibold">{title}</h4>
      {points.length === 0 ? (
        <p className="text-muted-foreground text-sm">None found in the evidence.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {points.map((p) => (
            <li key={p.title} className="flex flex-col gap-0.5">
              <span className="text-sm">
                <span className="font-medium">{p.title}.</span> {p.detail}
              </span>
              <Evidence id={id} evidence={p.evidence.slice(0, 3)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function talkingPointsText(review: InterviewResponse): string {
  const tp = review.talkingPoints;
  return [
    `What it does: ${tp.whatItDoes.text}`,
    `Stack: ${tp.stack.map((s) => s.name).join(', ') || 'not detected'}`,
    'Strengths:',
    ...tp.strengths.map((p) => `- ${p.title}: ${p.detail}`),
    'Weaknesses:',
    ...tp.weaknesses.map((p) => `- ${p.title}: ${p.detail}`),
  ].join('\n');
}

function TalkingPoints({ id, review }: { id: string; review: InterviewResponse }) {
  const tp = review.talkingPoints;
  return (
    <Card className="gap-3 py-4" aria-label="Talking points">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">Talking points</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 px-4">
        <div className="flex flex-col gap-1">
          <h4 className="text-sm font-semibold">What it does</h4>
          <p className="text-sm">{tp.whatItDoes.text}</p>
          <div className="flex flex-wrap items-center gap-2">
            {tp.whatItDoes.source === 'derived' && (
              <Badge variant="warning">Summarised from the analysis</Badge>
            )}
            <Evidence id={id} evidence={tp.whatItDoes.evidence} />
          </div>
        </div>
        {tp.stack.length > 0 && (
          <div className="flex flex-col gap-1">
            <h4 className="text-sm font-semibold">Stack</h4>
            <ul className="flex flex-wrap gap-1.5">
              {tp.stack.map((s) => (
                <li key={s.name}>
                  <Badge variant="secondary" title={s.evidence.map((e) => e.path).join(', ')}>
                    {s.name}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <PointList id={id} title="Strengths" points={tp.strengths} />
          <PointList id={id} title="Weaknesses" points={tp.weaknesses} />
        </div>
        <CodeBlock text={talkingPointsText(review)} label="talking points" />
      </CardContent>
    </Card>
  );
}

function QuestionItem({
  id,
  question,
  polish,
}: {
  id: string;
  question: InterviewQuestion;
  polish: InterviewPolishResponse | undefined;
}) {
  const text = polish?.polished ? polish.text : question.question;
  const copy = [
    text.replace(/`/g, ''),
    '',
    `Why: ${question.why}`,
    'Outline:',
    ...question.outline.map((o) => `- ${o.replace(/`/g, '')}`),
  ].join('\n');
  return (
    <li>
      <details className="rounded-md border p-3">
        <summary className="cursor-pointer text-sm font-medium">
          <Inline text={text} />
          {polish?.polished && (
            <Badge variant="outline" className="ml-2 align-middle">
              Polished wording
            </Badge>
          )}
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          {polish?.polished && (
            <p className="text-muted-foreground text-xs">
              Evidence-based wording: <Inline text={question.question} />
            </p>
          )}
          {polish && !polish.polished && polish.fallbackReason === 'validation_failed' && (
            <p className="text-muted-foreground text-xs">
              The model's wording did not pass the evidence check, so the evidence-based question is
              shown.
            </p>
          )}
          <div className="flex flex-col gap-1">
            <h5 className="text-muted-foreground text-xs font-medium">Why an interviewer asks</h5>
            <p className="text-sm">{question.why}</p>
          </div>
          <div className="flex flex-col gap-1">
            <h5 className="text-muted-foreground text-xs font-medium">Answer outline</h5>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
              {question.outline.map((o) => (
                <li key={o}>
                  <Inline text={o} />
                </li>
              ))}
            </ul>
          </div>
          <Evidence id={id} evidence={question.evidence} />
          <CodeBlock text={copy} label={`question: ${question.question.slice(0, 40)}`} />
        </div>
      </details>
    </li>
  );
}

type PolishState =
  | { state: 'idle' }
  | { state: 'running'; done: number; total: number }
  | { state: 'done'; polished: number; total: number }
  | { state: 'unavailable' }
  | { state: 'stopped'; done: number; total: number };

function PolishStatus({ status }: { status: PolishState }): ReactNode {
  if (status.state === 'running') return `Polishing wording: ${status.done} of ${status.total}…`;
  if (status.state === 'done')
    return `${status.polished} of ${status.total} questions polished; the rest keep their evidence-based wording.`;
  if (status.state === 'stopped') return `Stopped after ${status.done} of ${status.total}.`;
  if (status.state === 'unavailable')
    return 'The local model is not available, so the evidence-based questions are shown. Everything else works without it.';
  return null;
}

export function InterviewTab({ id }: { id: string }) {
  const review = useInterview(id);
  const [polished, setPolished] = useState<Record<string, InterviewPolishResponse>>({});
  const [status, setStatus] = useState<PolishState>({ state: 'idle' });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  if (review.isPending)
    return <LoadingBlock rows={8} label="Building interview questions" shape="document" />;
  if (review.isError)
    return <ErrorState error={review.error} onRetry={() => void review.refetch()} />;
  const data = review.data;

  const polishAll = async () => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const total = data.questions.length;
    let count = 0;
    setStatus({ state: 'running', done: 0, total });
    for (const [i, q] of data.questions.entries()) {
      if (controller.signal.aborted) return;
      try {
        const result = await api.interviewPolish({
          params: { id },
          body: { questionId: q.id },
          signal: controller.signal,
        });
        if (result.fallbackReason === 'model_unavailable') {
          setStatus({ state: 'unavailable' });
          return;
        }
        if (result.polished) count++;
        setPolished((prev) => ({ ...prev, [q.id]: result }));
      } catch {
        if (controller.signal.aborted) return;
        // A failed request keeps the evidence-based question.
      }
      setStatus({ state: 'running', done: i + 1, total });
    }
    setStatus({ state: 'done', polished: count, total });
  };
  const stop = () => {
    abort.current?.abort();
    setStatus((s) =>
      s.state === 'running' ? { state: 'stopped', done: s.done, total: s.total } : s,
    );
  };
  const polishedText = Object.fromEntries(
    Object.values(polished)
      .filter((p) => p.polished)
      .map((p) => [p.questionId, p.text]),
  );

  return (
    <div className="flex flex-col gap-4">
      <StaticNote text={data.note} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {status.state === 'running' ? (
            <Button variant="outline" size="sm" onClick={stop}>
              <Square aria-hidden="true" />
              Stop polishing
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void polishAll()}
              disabled={data.questions.length === 0}
            >
              <Sparkles aria-hidden="true" />
              Polish wording with the local model
            </Button>
          )}
          <p className="text-muted-foreground text-xs" aria-live="polite">
            <PolishStatus status={status} />
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            downloadBlob(
              `${data.repository.owner}-${data.repository.name}-interview.md`.replace(
                /[^A-Za-z0-9._-]+/g,
                '-',
              ),
              new Blob([interviewMarkdown(data, polishedText)], {
                type: 'text/markdown;charset=utf-8',
              }),
            )
          }
        >
          <Download aria-hidden="true" />
          Download as Markdown
        </Button>
      </div>

      <TalkingPoints id={id} review={data} />

      {data.questions.length === 0 ? (
        <EmptyState title="No questions could be built">
          The analysis found too little evidence (layers, endpoints, imports, tests) to base
          questions on.
        </EmptyState>
      ) : (
        INTERVIEW_GROUPS.map((group) => {
          const questions = data.questions.filter((q) => q.group === group.id);
          if (questions.length === 0) return null;
          return (
            <section key={group.id} aria-label={group.title} className="flex flex-col gap-2">
              <h3 className="text-base font-semibold">
                {group.title}{' '}
                <span className="text-muted-foreground font-normal">({questions.length})</span>
              </h3>
              <ul className="flex flex-col gap-2">
                {questions.map((q) => (
                  <QuestionItem key={q.id} id={id} question={q} polish={polished[q.id]} />
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
