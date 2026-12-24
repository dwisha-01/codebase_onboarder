import { Pressable, View } from 'react-native';
import { radius, TOUCH, useTheme } from '@/lib/theme';
import { Text } from './ui';

/** Two to four mutually exclusive options (like the web app's toggle groups). */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        backgroundColor: colors.muted,
        borderRadius: radius.md,
        padding: 2,
      }}
    >
      {options.map((o) => {
        const selected = o.id === value;
        return (
          <Pressable
            key={o.id}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onChange(o.id)}
            style={{
              flex: 1,
              minHeight: TOUCH - 8,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: radius.sm,
              backgroundColor: selected ? colors.background : 'transparent',
            }}
          >
            <Text size="sm" weight={selected ? '600' : '400'} tone={selected ? 'default' : 'muted'}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
