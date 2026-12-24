import { useRouter } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { describeError } from '@/lib/errors';
import { spacing, useTheme } from '@/lib/theme';
import { Button, Text } from './ui';

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={{ padding: spacing.xl, alignItems: 'center', gap: spacing.md }}
    >
      <ActivityIndicator color={colors.primary} size="large" />
      <Text tone="muted">{label}</Text>
    </View>
  );
}

export function EmptyState({
  title,
  message,
  action,
}: {
  title: string;
  message?: string;
  action?: { label: string; onPress: () => void };
}) {
  return (
    <View style={{ padding: spacing.xl, alignItems: 'center', gap: spacing.sm }}>
      <Text weight="600" style={{ textAlign: 'center' }}>
        {title}
      </Text>
      {message ? (
        <Text tone="muted" style={{ textAlign: 'center' }}>
          {message}
        </Text>
      ) : null}
      {action ? <Button variant="outline" title={action.label} onPress={action.onPress} /> : null}
    </View>
  );
}

/** Error with a plain-language message, Retry, and a way to Settings when the fix is there. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const router = useRouter();
  const text = describeError(error);
  return (
    <View
      accessibilityRole="alert"
      style={{ padding: spacing.xl, alignItems: 'center', gap: spacing.sm }}
    >
      <Text weight="600" tone="danger" style={{ textAlign: 'center' }}>
        {text.title}
      </Text>
      <Text tone="muted" style={{ textAlign: 'center' }}>
        {text.message}
      </Text>
      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
        {onRetry ? <Button title="Retry" onPress={onRetry} /> : null}
        {text.checkSettings ? (
          <Button
            variant="outline"
            title="Open Settings"
            onPress={() => router.push('/settings')}
          />
        ) : null}
      </View>
    </View>
  );
}
