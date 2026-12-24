import { parseAnswer, type AnswerPart, type AskSource } from '@onboarder/shared';
import { useRouter } from 'expo-router';
import { Fragment } from 'react';
import { View } from 'react-native';
import { fileHref } from '@/lib/deep-links';
import { MONO, spacing, useTheme } from '@/lib/theme';
import { Text } from './ui';

/** Where a citation goes: the cited code (with its lines) or the first file of an analysis fact. */
export function citationTarget(analysisId: string, source: AskSource | undefined): string | null {
  if (!source) return null;
  const path = source.path ?? source.relatedPaths[0] ?? null;
  if (!path) return null;
  return fileHref({
    analysisId,
    path,
    start: source.path ? (source.startLine ?? undefined) : undefined,
    end: source.path ? (source.endLine ?? undefined) : undefined,
  });
}

function Inline({
  parts,
  analysisId,
  sources,
}: {
  parts: AnswerPart[];
  analysisId: string;
  sources: AskSource[];
}) {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <Text>
      {parts.map((part, i) => {
        if (part.type === 'text') return <Fragment key={i}>{part.value}</Fragment>;
        if (part.type === 'code')
          return (
            <Text key={i} style={{ fontFamily: MONO, backgroundColor: colors.codeBg }}>
              {part.value}
            </Text>
          );
        const href = citationTarget(
          analysisId,
          sources.find((s) => s.n === part.n),
        );
        return (
          <Text
            key={i}
            tone="link"
            weight="600"
            accessibilityRole="link"
            accessibilityLabel={`Source ${part.n}`}
            onPress={href ? () => router.push(href) : undefined}
          >
            {` [${part.n}]`}
          </Text>
        );
      })}
    </Text>
  );
}

/** A model answer: paragraphs, lists, inline code, and [SOURCE n] citations that open the file. */
export function Answer({
  text,
  analysisId,
  sources,
}: {
  text: string;
  analysisId: string;
  sources: AskSource[];
}) {
  return (
    <View style={{ gap: spacing.sm }}>
      {parseAnswer(text).map((block, i) =>
        block.type === 'paragraph' ? (
          <Inline key={i} parts={block.parts} analysisId={analysisId} sources={sources} />
        ) : (
          <View key={i} style={{ gap: spacing.xs }}>
            {block.items.map((item, j) => (
              <View key={j} style={{ flexDirection: 'row', gap: spacing.sm }}>
                <Text>•</Text>
                <View style={{ flex: 1 }}>
                  <Inline parts={item} analysisId={analysisId} sources={sources} />
                </View>
              </View>
            ))}
          </View>
        ),
      )}
    </View>
  );
}
