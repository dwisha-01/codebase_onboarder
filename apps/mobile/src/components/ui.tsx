import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Text as RNText,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { fontFor, MONO, radius, spacing, TOUCH, type, useTheme, type Colors } from '@/lib/theme';

type Tone = 'default' | 'muted' | 'primary' | 'danger' | 'success' | 'link';
type Size = keyof typeof type;

/** Themed text; follows the system font size (allowFontScaling is on by default). */
export function Text({
  tone = 'default',
  size = 'md',
  weight,
  mono,
  style,
  ...props
}: TextProps & {
  tone?: Tone;
  size?: Size;
  weight?: '400' | '500' | '600' | '700';
  mono?: boolean;
}) {
  const { colors } = useTheme();
  const color: Record<Tone, string> = {
    default: colors.foreground,
    muted: colors.mutedForeground,
    primary: colors.primary,
    danger: colors.danger,
    success: colors.success,
    link: colors.link,
  };
  return (
    <RNText
      {...props}
      style={[
        {
          color: color[tone],
          fontSize: type[size],
          lineHeight: Math.round(type[size] * 1.4),
          fontFamily: mono ? MONO : fontFor(weight),
        },
        style,
      ]}
    />
  );
}

export function Heading({ children, level = 1 }: { children: ReactNode; level?: 1 | 2 | 3 }) {
  const size: Size = level === 1 ? 'xxl' : level === 2 ? 'xl' : 'lg';
  return (
    <Text size={size} weight="600" accessibilityRole="header">
      {children}
    </Text>
  );
}

type Variant = 'primary' | 'outline' | 'ghost' | 'danger';

export function Button({
  title,
  variant = 'primary',
  loading,
  disabled,
  style,
  icon,
  ...props
}: Omit<PressableProps, 'style' | 'children'> & {
  title: string;
  variant?: Variant;
  loading?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const look = buttonLook(colors, variant);
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      hitSlop={4}
      style={({ pressed }) => [
        {
          minHeight: TOUCH,
          paddingHorizontal: spacing.lg,
          borderRadius: radius.md,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: spacing.sm,
          backgroundColor: look.background,
          borderWidth: variant === 'outline' ? 1 : 0,
          borderColor: colors.border,
          opacity: off ? 0.55 : pressed ? 0.8 : 1,
        },
        style,
      ]}
      {...props}
    >
      {loading ? <ActivityIndicator color={look.text} /> : icon}
      <RNText style={{ color: look.text, fontSize: type.md, fontFamily: fontFor('600') }}>
        {title}
      </RNText>
    </Pressable>
  );
}

function buttonLook(colors: Colors, variant: Variant) {
  switch (variant) {
    case 'primary':
      return { background: colors.primary, text: colors.primaryForeground };
    case 'danger':
      return { background: colors.danger, text: colors.primaryForeground };
    case 'outline':
      return { background: colors.card, text: colors.foreground };
    case 'ghost':
      return { background: 'transparent', text: colors.link };
  }
}

export function TextField({
  label,
  error,
  hint,
  ...props
}: TextInputProps & { label: string; error?: string | undefined; hint?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      <Text size="sm" weight="500" nativeID={`${label}-label`}>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={colors.mutedForeground}
        autoCapitalize="none"
        autoCorrect={false}
        {...props}
        style={[
          {
            minHeight: TOUCH,
            borderWidth: 1,
            borderColor: error ? colors.danger : colors.input,
            borderRadius: radius.md,
            paddingHorizontal: spacing.md,
            color: colors.foreground,
            backgroundColor: colors.background,
            fontSize: type.md,
            fontFamily: fontFor('400'),
          },
          props.style,
        ]}
      />
      {error ? (
        <Text size="sm" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text size="sm" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: radius.lg,
          padding: spacing.lg,
          gap: spacing.sm,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Badge({
  label,
  tone = 'default',
}: {
  label: string;
  tone?: 'default' | 'success' | 'warning' | 'danger' | 'info' | 'accent';
}) {
  const { colors } = useTheme();
  const look = {
    default: [colors.muted, colors.mutedForeground],
    success: [colors.successSoft, colors.success],
    warning: [colors.warningSoft, colors.warning],
    danger: [colors.dangerSoft, colors.danger],
    info: [colors.infoSoft, colors.info],
    accent: [colors.accent, colors.accentForeground],
  }[tone];
  return (
    <View
      style={{
        backgroundColor: look[0],
        borderRadius: radius.full,
        paddingHorizontal: spacing.sm,
        paddingVertical: 2,
        alignSelf: 'flex-start',
      }}
    >
      <RNText
        style={{ color: look[1], fontSize: type.xs, fontFamily: fontFor('600') } as TextStyle}
      >
        {label}
      </RNText>
    </View>
  );
}

/** The "detected static relationships, not runtime behavior" label, and other honesty notes. */
export function Note({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="text"
      style={{
        backgroundColor: colors.note,
        borderColor: colors.noteBorder,
        borderLeftWidth: 3,
        borderRadius: radius.sm,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
      }}
    >
      <RNText
        style={{ color: colors.noteForeground, fontSize: type.sm, fontFamily: fontFor('400') }}
      >
        {children}
      </RNText>
    </View>
  );
}

/** A full-width pressable row (list item) with a minimum touch height. */
export function Row({
  children,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  style,
}: {
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [
        {
          minHeight: TOUCH,
          paddingVertical: spacing.sm,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          backgroundColor: pressed ? colors.muted : 'transparent',
        },
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}
