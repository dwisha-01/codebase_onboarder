import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useMe } from '@/lib/queries';
import { radius, spacing, TOUCH, useTheme } from '@/lib/theme';
import { Text } from './ui';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')
  ).toUpperCase();
}

/** Header right side, like the web app's top bar: Settings and the account avatar. */
export function HeaderButtons() {
  const router = useRouter();
  const { colors } = useTheme();
  const me = useMe();
  const user = me.data?.user;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Server settings"
        onPress={() => router.push('/settings')}
        style={{ minHeight: TOUCH, paddingHorizontal: spacing.sm, justifyContent: 'center' }}
      >
        <Text tone="link" weight="500">
          Settings
        </Text>
      </Pressable>
      {user ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Account: ${user.name}`}
          accessibilityHint="Opens account settings"
          onPress={() => router.push('/account')}
          style={{
            minWidth: TOUCH,
            minHeight: TOUCH,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: radius.full,
              backgroundColor: colors.accent,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              size="sm"
              weight="600"
              style={{ color: colors.accentForeground }}
              importantForAccessibility="no"
            >
              {initials(user.name)}
            </Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}
