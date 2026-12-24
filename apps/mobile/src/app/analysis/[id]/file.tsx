import { RepoPathSchema } from '@onboarder/shared';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Button, Note, Row, Text } from '@/components/ui';
import { initialLineCount, LINE_STEP, scrollIndexFor, splitLines } from '@/lib/code-lines';
import { lineRange } from '@/lib/deep-links';
import { formatNumber, plural } from '@/lib/format';
import { useFileContent, useFileSymbols } from '@/lib/queries';
import { MONO, spacing, useTheme } from '@/lib/theme';

const LINE_HEIGHT = 20;
const FONT_SIZE = 13;

/** "Impact" and "Functions": what depends on this file, or on one function in it. */
function FileActions({ id, path }: { id: string; path: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const symbols = useFileSymbols(id, path);
  const list = symbols.data?.symbolImpact ? symbols.data.symbols : [];
  const impact = (symbol?: string) =>
    router.push(
      `/analysis/${id}/impact?path=${encodeURIComponent(path)}${symbol ? `&symbol=${encodeURIComponent(symbol)}` : ''}`,
    );
  return (
    <View style={{ gap: spacing.xs }}>
      <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
        <Button
          variant="outline"
          title="Impact"
          accessibilityHint="Shows which files import this one"
          onPress={() => impact()}
        />
        {list.length > 0 ? (
          <Button
            variant="outline"
            title={open ? 'Hide functions' : `Functions (${list.length})`}
            accessibilityHint="Lists the functions and classes; tap one to see where it is used"
            onPress={() => setOpen((v) => !v)}
          />
        ) : null}
      </View>
      {open
        ? list.map((s) => (
            <Row
              key={`${s.name}:${s.startLine}`}
              onPress={() => impact(s.name)}
              accessibilityLabel={`${s.kind} ${s.name}, line ${s.startLine}. Shows where it is used`}
            >
              <Text mono size="sm" style={{ flex: 1 }}>
                {s.parent ? `${s.parent}.` : ''}
                {s.name}
              </Text>
              <Text size="xs" tone="muted">
                {s.kind} · line {s.startLine}
              </Text>
            </Row>
          ))
        : null}
    </View>
  );
}

export default function FileScreen() {
  const params = useLocalSearchParams<{
    id: string;
    path?: string;
    start?: string;
    end?: string;
  }>();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const parsedPath = RepoPathSchema.safeParse(params.path ?? '');
  const path = parsedPath.success ? parsedPath.data : null;
  const range = lineRange(params.start, params.end);
  const content = useFileContent(params.id, path);
  const lines = useMemo(() => (content.data ? splitLines(content.data.text) : []), [content.data]);
  const [extra, setExtra] = useState(0);
  const shown = Math.min(lines.length, initialLineCount(lines.length, range.end) + extra);
  const gutter = String(lines.length).length * 9 + spacing.md;
  const name = path?.split('/').at(-1) ?? 'File';

  const title = <Stack.Screen options={{ title: name }} />;
  if (!path)
    return (
      <>
        {title}
        <EmptyState title="This link has no valid file path" />
      </>
    );
  if (content.isPending)
    return (
      <>
        {title}
        <LoadingState label={`Loading ${name}`} />
      </>
    );
  if (content.isError)
    return (
      <>
        {title}
        <ErrorState error={content.error} onRetry={() => void content.refetch()} />
      </>
    );
  const file = content.data;
  if (file.textOmittedReason || lines.length === 0)
    return (
      <>
        {title}
        <EmptyState
          title="No text to show"
          message={file.textOmittedReason ?? 'This file is empty.'}
        />
      </>
    );

  const inRange = (n: number) =>
    !!range.start && n >= range.start && n <= (range.end ?? range.start);

  return (
    <SafeAreaView
      edges={['left', 'right', 'bottom']}
      style={{ flex: 1, backgroundColor: colors.codeBg }}
    >
      {title}
      <View style={{ padding: spacing.md, gap: spacing.xs, backgroundColor: colors.background }}>
        <Text mono size="sm" tone="muted" numberOfLines={2}>
          {file.path}
        </Text>
        <Text size="sm" tone="muted">
          {[
            file.language,
            plural(file.lineCount, 'line'),
            range.start
              ? range.end && range.end !== range.start
                ? `lines ${range.start}–${range.end} highlighted`
                : `line ${range.start} highlighted`
              : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <FileActions id={params.id} path={file.path} />
        {file.truncated ? (
          <Note>
            Only the first {formatNumber(file.maxBytes)} bytes of this file were kept, so the end is
            missing.
          </Note>
        ) : null}
      </View>
      <ScrollView horizontal bounces={false} contentContainerStyle={{ minWidth: width }}>
        <FlatList
          data={lines.slice(0, shown)}
          keyExtractor={(_, index) => String(index)}
          initialNumToRender={60}
          initialScrollIndex={scrollIndexFor(range.start, shown)}
          getItemLayout={(_, index) => ({
            length: LINE_HEIGHT,
            offset: LINE_HEIGHT * index,
            index,
          })}
          renderItem={({ item, index }) => {
            const n = index + 1;
            const hit = inRange(n);
            return (
              <View
                accessible
                accessibilityLabel={`Line ${n}${hit ? ', highlighted' : ''}: ${item}`}
                style={{
                  flexDirection: 'row',
                  height: LINE_HEIGHT,
                  backgroundColor: hit ? colors.highlight : 'transparent',
                  paddingRight: spacing.lg,
                }}
              >
                <Text
                  style={{
                    width: gutter,
                    textAlign: 'right',
                    paddingRight: spacing.sm,
                    fontFamily: MONO,
                    fontSize: FONT_SIZE,
                    lineHeight: LINE_HEIGHT,
                  }}
                  tone="muted"
                  allowFontScaling={false}
                >
                  {n}
                </Text>
                <Text
                  style={{ fontFamily: MONO, fontSize: FONT_SIZE, lineHeight: LINE_HEIGHT }}
                  allowFontScaling={false}
                  selectable
                >
                  {item || ' '}
                </Text>
              </View>
            );
          }}
          ListFooterComponent={
            shown < lines.length ? (
              <View style={{ padding: spacing.lg, width: width - spacing.lg }}>
                <Button
                  variant="outline"
                  title={`Show ${formatNumber(Math.min(LINE_STEP, lines.length - shown))} more lines`}
                  accessibilityHint={`${formatNumber(lines.length - shown)} lines are not shown yet`}
                  onPress={() => setExtra((e) => e + LINE_STEP)}
                />
              </View>
            ) : undefined
          }
        />
      </ScrollView>
    </SafeAreaView>
  );
}
