import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { radius, spacing, TOUCH, useTheme } from '@/lib/theme';
import { Text } from './ui';

/** A folded section (the web app's <details>), for the long lists under a graph. */
export function Collapsible({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.card,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={{
          minHeight: TOUCH,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          paddingHorizontal: spacing.lg,
        }}
      >
        <Text tone="muted">{open ? '▾' : '▸'}</Text>
        <Text weight="500" style={{ flex: 1 }}>
          {title}
        </Text>
      </Pressable>
      {open ? (
        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: colors.border,
            padding: spacing.lg,
            gap: spacing.sm,
          }}
        >
          {children}
        </View>
      ) : null}
    </View>
  );
}
