import { View } from 'react-native';
import { spacing } from '@/lib/theme';
import { Button, Text } from './ui';

/** Max. distance (1–10 import steps), the phone version of the web select. */
export function DepthStepper({
  value,
  onChange,
}: {
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Max. distance"
      accessibilityValue={{
        min: 1,
        max: 10,
        now: value,
        text: `${value} step${value > 1 ? 's' : ''}`,
      }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) =>
        onChange(
          Math.max(1, Math.min(10, value + (e.nativeEvent.actionName === 'increment' ? 1 : -1))),
        )
      }
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
    >
      <Text size="sm" weight="500">
        Max. distance
      </Text>
      <Button
        variant="outline"
        title="−"
        disabled={value <= 1}
        onPress={() => onChange(value - 1)}
      />
      <Text weight="600">
        {value} step{value > 1 ? 's' : ''}
      </Text>
      <Button
        variant="outline"
        title="+"
        disabled={value >= 10}
        onPress={() => onChange(value + 1)}
      />
    </View>
  );
}
