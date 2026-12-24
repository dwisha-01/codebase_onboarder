import type { AskResponse, AskSource } from '@onboarder/shared';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { radius, spacing, useTheme } from '@/lib/theme';
import { Answer, citationTarget } from './answer';
import { CommandBox } from './copy-button';
import { FileLink } from './file-link';
import { Badge, Note, Text } from './ui';

/** The validation badge and its one-line explanation (same wording as the web app). */
export function validationBadge(response: Pick<AskResponse, 'mode' | 'validation'>) {
  const { mode, validation } = response;
  if (mode === 'generated' && validation.status === 'validated')
    return {
      label: 'Validated against sources',
      tone: 'success' as const,
      explanation:
        'Every citation exists and every named file and identifier appears in the cited sources.',
    };
  if (mode === 'generated' && validation.status === 'partial')
    return {
      label: 'Partly verified (paraphrase)',
      tone: 'warning' as const,
      explanation:
        'Some names in this answer were not found in its cited sources; check them before relying on them.',
    };
  if (mode === 'extractive')
    return {
      label: 'Excerpts only',
      tone: 'default' as const,
      explanation:
        'No model wrote this answer: these are the most relevant code excerpts, quoted as they are.',
    };
  return {
    label: 'Insufficient evidence',
    tone: 'default' as const,
    explanation: 'The repository did not contain enough matching evidence to answer this question.',
  };
}

export function QuestionBubble({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityLabel={`You asked: ${text}`}
      style={{
        alignSelf: 'flex-end',
        maxWidth: '88%',
        backgroundColor: colors.accent,
        borderRadius: radius.lg,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
      }}
    >
      <Text style={{ color: colors.accentForeground }}>{text}</Text>
    </View>
  );
}

export function SourceChips({ analysisId, sources }: { analysisId: string; sources: AskSource[] }) {
  const router = useRouter();
  const { colors } = useTheme();
  if (sources.length === 0) return null;
  return (
    <View style={{ gap: spacing.xs }}>
      <Text size="xs" tone="muted" weight="500">
        Sources
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
        {sources.map((source) => {
          const href = citationTarget(analysisId, source);
          const lines =
            source.path && source.startLine
              ? `:${source.startLine}${source.endLine && source.endLine !== source.startLine ? `–${source.endLine}` : ''}`
              : '';
          const label = source.path ? `${source.path.split('/').at(-1)}${lines}` : source.label;
          return (
            <Pressable
              key={source.n}
              accessibilityRole={href ? 'link' : 'text'}
              accessibilityLabel={`Source ${source.n}: ${source.path ?? source.label}${lines}`}
              disabled={!href}
              onPress={() => href && router.push(href)}
              style={{
                minHeight: 36,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: radius.full,
                paddingHorizontal: spacing.md,
                backgroundColor: colors.card,
              }}
            >
              <Text size="xs" weight="700" tone="primary">
                {source.n}
              </Text>
              <Text size="xs" mono={!!source.path} tone={href ? 'link' : 'muted'} numberOfLines={1}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function GenerationNotice({ response }: { response: AskResponse }) {
  const g = response.generation;
  if (g.status === 'model_missing')
    return (
      <View style={{ gap: spacing.sm }}>
        <Note>{`${g.message ?? 'The Ask model is not installed.'} Install it, then restart the API to get written answers:`}</Note>
        {g.fixCommand ? <CommandBox command={g.fixCommand} /> : null}
      </View>
    );
  if ((g.status === 'timeout' || g.status === 'failed' || g.status === 'busy') && g.message)
    return <Note>{g.message}</Note>;
  if (response.validation.status === 'partial')
    return (
      <Text size="xs" tone="muted">
        Not everything named in this answer appears in its cited sources:{' '}
        {response.validation.issues.map((i) => i.detail).join(' ')}
      </Text>
    );
  return null;
}

/** One finished question and answer. */
export function AskTurn({ analysisId, response }: { analysisId: string; response: AskResponse }) {
  const { colors } = useTheme();
  const badge = validationBadge(response);
  return (
    <View style={{ gap: spacing.sm }}>
      <QuestionBubble text={response.question} />
      <View
        style={{
          gap: spacing.sm,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: radius.lg,
          padding: spacing.md,
          backgroundColor: colors.card,
        }}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
          <Badge label={badge.label} tone={badge.tone} />
          <Badge label={response.intent.replace('_', ' ')} />
          {response.evidenceStatus === 'limited' ? (
            <Badge label="Limited evidence" tone="info" />
          ) : null}
        </View>
        <Text size="xs" tone="muted">
          {badge.explanation}
        </Text>
        {response.mode === 'extractive' ? (
          <Excerpts analysisId={analysisId} response={response} />
        ) : (
          <Answer text={response.answer} analysisId={analysisId} sources={response.sources} />
        )}
        <GenerationNotice response={response} />
        <SourceChips analysisId={analysisId} sources={response.sources} />
      </View>
    </View>
  );
}

function Excerpts({ analysisId, response }: { analysisId: string; response: AskResponse }) {
  const { colors } = useTheme();
  if (response.excerpts.length === 0)
    return <Answer text={response.answer} analysisId={analysisId} sources={response.sources} />;
  return (
    <View style={{ gap: spacing.md }}>
      {response.excerpts.map((e) => (
        <View key={e.n} style={{ gap: spacing.xs }}>
          <FileLink
            analysisId={analysisId}
            path={e.path}
            line={e.startLine}
            endLine={e.endLine}
            label={`[${e.n}] ${e.path}:${e.startLine}–${e.endLine}`}
          />
          <View
            style={{ backgroundColor: colors.codeBg, borderRadius: radius.sm, padding: spacing.sm }}
          >
            <Text mono size="xs" selectable numberOfLines={16}>
              {e.text}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}
