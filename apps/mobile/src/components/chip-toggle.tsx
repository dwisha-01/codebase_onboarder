import { Pressable } from 'react-native';
import { radius, spacing, TOUCH, useTheme } from '@/lib/theme';
import { Text } from './ui';

/** An on/off filter chip (like the web app's "Third-party (12)" toggles). */
export function ChipToggle({
  label,
  on,
  disabled,
  onPress,
}: {
  label: string;
  on: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on && !disabled, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: TOUCH - 8,
        justifyContent: 'center',
        paddingHorizontal: spacing.md,
        borderRadius: radius.full,
        borderWidth: 1,
        borderColor: on && !disabled ? 'transparent' : colors.border,
        backgroundColor: on && !disabled ? colors.primary : colors.card,
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <Text
        size="sm"
        weight="500"
        style={{ color: on && !disabled ? colors.primaryForeground : colors.mutedForeground }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
