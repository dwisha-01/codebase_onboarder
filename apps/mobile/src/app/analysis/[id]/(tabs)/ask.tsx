import { ApiError, type AskResponse, type ConversationResponse } from '@onboarder/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AskTurn, QuestionBubble, SourceChips } from '@/components/ask-turn';
import { Answer } from '@/components/answer';
import { CommandBox } from '@/components/copy-button';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Button, Note, Row, Text } from '@/components/ui';
import { useAskStream } from '@/lib/ask-stream';
import { describeError } from '@/lib/errors';
import { keys, useAskIndex, useConversation } from '@/lib/queries';
import { conversationKey, readValue, writeValue } from '@/lib/storage';
import { fontFor, radius, spacing, TOUCH, type, useTheme } from '@/lib/theme';

const SUGGESTIONS = [
  'What does this project do?',
  'How does the application start?',
  'Which packages does it depend on?',
  'How is the code organized?',
];

function IndexNotReady({ id }: { id: string }) {
  const index = useAskIndex(id);
  if (index.isPending) return <LoadingState label="Checking the Q&A index" />;
  if (index.isError) return <ErrorState error={index.error} onRetry={() => void index.refetch()} />;
  const data = index.data;
  if (data.state === 'ready') return null;
  if (data.state === 'unavailable')
    return (
      <View style={{ gap: spacing.sm }}>
        <Note>{data.reason?.message ?? 'Ask is not available for this analysis.'}</Note>
        {data.reason?.fixCommand ? <CommandBox command={data.reason.fixCommand} /> : null}
      </View>
    );
  return (
    <LoadingState
      label={`Preparing Q&A: ${data.embedded.toLocaleString('en-US')} of ${data.chunks.toLocaleString('en-US')} pieces of code done`}
    />
  );
}

export default function AskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const index = useAskIndex(id);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [question, setQuestion] = useState('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const conversation = useConversation(id, conversationId);

  // The conversation open for this analysis survives a restart.
  useEffect(() => {
    void readValue(conversationKey(id)).then((saved) => {
      setConversationId(saved);
      setRestored(true);
    });
  }, [id]);

  const expired =
    conversation.error instanceof ApiError && conversation.error.code === 'conversation_not_found';
  useEffect(() => {
    if (expired) void writeValue(conversationKey(id), null);
  }, [expired, id]);

  const { state, ask, stop, reset } = useAskStream(id, (response: AskResponse) => {
    queryClient.setQueryData<ConversationResponse>(
      keys.conversation(id, response.conversationId),
      (old) => ({
        conversationId: response.conversationId,
        analysisId: id,
        expiresAt: old?.expiresAt ?? new Date(Date.now() + 3_600_000).toISOString(),
        turns: [...(old?.turns ?? []), response],
      }),
    );
    void writeValue(conversationKey(id), response.conversationId);
    setConversationId(response.conversationId);
  });

  const turns = expired ? [] : (conversation.data?.turns ?? []);
  const streaming = state.status === 'streaming';
  // A finished stream is already in `turns`; show the live one only until then.
  const live = state.status !== 'idle' && state.status !== 'done' ? state : null;

  const send = (text = question) => {
    const q = text.trim();
    if (q.length < 3 || streaming) return;
    setQuestion('');
    void ask(q, expired ? null : conversationId);
  };

  const startOver = async () => {
    reset();
    await writeValue(conversationKey(id), null);
    setConversationId(null);
  };

  const ready = index.data?.state === 'ready';
  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1 }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}
      >
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg }}
        >
          <IndexNotReady id={id} />
          {expired ? (
            <Note>That conversation has expired, so your next question starts a new one.</Note>
          ) : null}
          {!restored || (conversationId && conversation.isPending) ? (
            <LoadingState label="Loading conversation" />
          ) : null}
          {ready &&
          restored &&
          turns.length === 0 &&
          !live &&
          !(conversationId && conversation.isPending) ? (
            <View style={{ gap: spacing.sm }}>
              <EmptyState
                title="Ask about this repository"
                message="Answers cite the exact files and lines they come from. Try one of these:"
              />
              {SUGGESTIONS.map((s) => (
                <Row key={s} onPress={() => send(s)} accessibilityLabel={`Ask: ${s}`}>
                  <Text tone="link">{s}</Text>
                </Row>
              ))}
            </View>
          ) : null}
          {turns.map((turn, i) => (
            <AskTurn key={`${turn.conversationId}:${i}`} analysisId={id} response={turn} />
          ))}
          {live ? (
            <View style={{ gap: spacing.sm }}>
              <QuestionBubble text={live.question} />
              <View
                style={{
                  gap: spacing.sm,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: radius.lg,
                  padding: spacing.md,
                }}
              >
                {live.steps.map((step, i) => (
                  <Text key={i} size="sm" tone="muted">
                    ✓ {step.label}
                  </Text>
                ))}
                {live.text ? (
                  <Answer text={live.text} analysisId={id} sources={live.sources} />
                ) : streaming ? (
                  <Text tone="muted" accessibilityLiveRegion="polite">
                    Looking through the code…
                  </Text>
                ) : null}
                <SourceChips analysisId={id} sources={live.sources} />
                {live.status === 'stopped' ? <Text tone="muted">Stopped.</Text> : null}
                {live.status === 'error' ? (
                  <Text tone="danger" accessibilityLiveRegion="polite">
                    {describeError(live.error).message}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}
        </ScrollView>
        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: colors.border,
            padding: spacing.md,
            gap: spacing.sm,
            backgroundColor: colors.background,
          }}
        >
          <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-end' }}>
            <TextInput
              accessibilityLabel="Your question"
              placeholder={ready ? 'Ask about the code…' : 'Ask is not ready yet'}
              placeholderTextColor={colors.mutedForeground}
              editable={ready && !streaming}
              value={question}
              onChangeText={setQuestion}
              multiline
              maxLength={1000}
              style={{
                flex: 1,
                minHeight: TOUCH,
                maxHeight: 120,
                borderWidth: 1,
                borderColor: colors.input,
                borderRadius: radius.md,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm,
                color: colors.foreground,
                fontSize: type.md,
                fontFamily: fontFor('400'),
              }}
            />
            {streaming ? (
              <Button variant="outline" title="Stop" onPress={stop} />
            ) : (
              <Button
                title="Ask"
                disabled={!ready || question.trim().length < 3}
                onPress={() => send()}
              />
            )}
          </View>
          {turns.length > 0 || conversationId ? (
            <Button variant="ghost" title="New conversation" onPress={() => void startOver()} />
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
