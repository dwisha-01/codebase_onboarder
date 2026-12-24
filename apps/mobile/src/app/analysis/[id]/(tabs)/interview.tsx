import {
  INTERVIEW_GROUPS,
  INTERVIEW_NOTE,
  interviewMarkdown,
  type InterviewPolishResponse,
  type InterviewQuestion,
  type InterviewResponse,
} from '@onboarder/shared';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { CopyButton } from '@/components/copy-button';
import { EvidenceLinks } from '@/components/file-link';
import { Screen } from '@/components/screen';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Badge, Button, Card, Heading, Note, Text } from '@/components/ui';
import { describeError } from '@/lib/errors';
import { useInterview, usePolishQuestion } from '@/lib/queries';
import { shareText } from '@/lib/share';
import { spacing, TOUCH } from '@/lib/theme';

const FALLBACK_TEXT: Record<string, string> = {
  model_unavailable: 'The AI model isn’t installed, so the template wording is shown.',
  busy: 'The AI model is busy; try again in a moment.',
  timeout: 'The AI model took too long; the template wording is shown.',
  validation_failed: 'The rewritten wording changed facts, so the template wording is kept.',
  error: 'Polishing failed; the template wording is shown.',
};

/** Code, paths and routes are in `backticks` in the template wording. */
function Wording({ text }: { text: string }) {
  return (
    <Text weight="500">
      {text.split(/(`[^`]+`)/).map((part, i) =>
        part.startsWith('`') && part.endsWith('`') ? (
          <Text key={i} mono size="sm" weight="500">
            {part.slice(1, -1)}
          </Text>
        ) : (
          part
        ),
      )}
    </Text>
  );
}

function Question({
  id,
  question,
  polish,
  onPolished,
}: {
  id: string;
  question: InterviewQuestion;
  polish: InterviewPolishResponse | undefined;
  onPolished: (p: InterviewPolishResponse) => void;
}) {
  const [open, setOpen] = useState(false);
  const polishing = usePolishQuestion(id);
  const text = polish?.polished ? polish.text : question.question;
  return (
    <View style={{ gap: spacing.sm, paddingVertical: spacing.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityHint={
          open ? 'Hides the answer outline' : 'Shows why it is asked and what to cover'
        }
        onPress={() => setOpen((v) => !v)}
        style={{ minHeight: TOUCH, flexDirection: 'row', gap: spacing.sm }}
      >
        <Text tone="muted">{open ? '▾' : '▸'}</Text>
        <View style={{ flex: 1 }}>
          <Wording text={text} />
        </View>
      </Pressable>
      {polish?.polished ? <Badge label="Polished wording" tone="accent" /> : null}
      {polish && !polish.polished && polish.fallbackReason ? (
        <Text size="xs" tone="muted">
          {FALLBACK_TEXT[polish.fallbackReason]}
        </Text>
      ) : null}
      {open ? (
        <View style={{ gap: spacing.sm, paddingLeft: spacing.lg }}>
          <Text size="sm" tone="muted">
            Why: {question.why}
          </Text>
          <Text size="sm" weight="600">
            A good answer covers
          </Text>
          {question.outline.map((point) => (
            <Text key={point} size="sm">
              • {point}
            </Text>
          ))}
          <Text size="sm" weight="600">
            Evidence
          </Text>
          <EvidenceLinks analysisId={id} evidence={question.evidence} />
          <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
            <CopyButton text={text.replace(/`/g, '')} what="Question" />
            {!polish?.polished ? (
              <Button
                variant="ghost"
                title="Polish the wording"
                loading={polishing.isPending}
                accessibilityHint="Rewords the question with the AI model; the facts stay the same"
                onPress={() => polishing.mutate(question.id, { onSuccess: onPolished })}
              />
            ) : null}
          </View>
          {polishing.isError ? (
            <Text tone="danger" size="sm">
              {describeError(polishing.error).message}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function TalkingPoints({ id, data }: { id: string; data: InterviewResponse }) {
  const tp = data.talkingPoints;
  return (
    <Card>
      <Heading level={3}>Talking points</Heading>
      <Text weight="600">What it does</Text>
      <Text size="sm">{tp.whatItDoes.text}</Text>
      <EvidenceLinks analysisId={id} evidence={tp.whatItDoes.evidence} />
      {tp.stack.length > 0 ? (
        <>
          <Text weight="600">Stack</Text>
          <View style={{ flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' }}>
            {tp.stack.map((s) => (
              <Badge key={s.name} label={s.name} />
            ))}
          </View>
        </>
      ) : null}
      {(
        [
          ['Strengths', tp.strengths],
          ['Weaknesses', tp.weaknesses],
        ] as const
      ).map(([title, points]) =>
        points.length > 0 ? (
          <View key={title} style={{ gap: spacing.xs }}>
            <Text weight="600">{title}</Text>
            {points.map((p) => (
              <View key={p.title} style={{ gap: 2 }}>
                <Text size="sm" weight="500">
                  {p.title}
                </Text>
                <Text size="sm" tone="muted">
                  {p.detail}
                </Text>
                <EvidenceLinks analysisId={id} evidence={p.evidence} />
              </View>
            ))}
          </View>
        ) : null,
      )}
    </Card>
  );
}

export default function InterviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const review = useInterview(id);
  const [polished, setPolished] = useState<Record<string, InterviewPolishResponse>>({});
  return (
    <Screen
      edges={['left', 'right', 'bottom']}
      refreshing={review.isRefetching}
      onRefresh={() => void review.refetch()}
    >
      <Note>{INTERVIEW_NOTE}</Note>
      {review.isPending ? (
        <LoadingState label="Preparing interview questions" />
      ) : review.isError ? (
        <ErrorState error={review.error} onRetry={() => void review.refetch()} />
      ) : (
        <>
          <Button
            variant="outline"
            title="Share all questions"
            onPress={() =>
              void shareText(
                `Interview questions: ${review.data.repository.owner}/${review.data.repository.name}`,
                interviewMarkdown(
                  review.data,
                  Object.fromEntries(
                    Object.values(polished)
                      .filter((p) => p.polished)
                      .map((p) => [p.questionId, p.text]),
                  ),
                ),
              )
            }
          />
          <TalkingPoints id={id} data={review.data} />
          {review.data.questions.length === 0 ? (
            <EmptyState title="No questions for this repository" />
          ) : null}
          {INTERVIEW_GROUPS.map((group) => {
            const questions = review.data.questions.filter((q) => q.group === group.id);
            if (questions.length === 0) return null;
            return (
              <Card key={group.id}>
                <Heading level={3}>
                  {group.title} ({questions.length})
                </Heading>
                {questions.map((q) => (
                  <Question
                    key={q.id}
                    id={id}
                    question={q}
                    polish={polished[q.id]}
                    onPolished={(p) => setPolished((all) => ({ ...all, [q.id]: p }))}
                  />
                ))}
              </Card>
            );
          })}
        </>
      )}
    </Screen>
  );
}
