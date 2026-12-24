import * as Clipboard from 'expo-clipboard';
import { Pressable } from 'react-native';
import { radius, spacing, TOUCH, useTheme } from '@/lib/theme';
import { useToast } from './toast';
import { Text } from './ui';

/** Copies text and confirms with a toast ("Command copied"). */
export function CopyButton({
  text,
  what = 'Text',
  label,
}: {
  text: string;
  what?: string;
  label?: string;
}) {
  const toast = useToast();
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? `Copy ${what.toLowerCase()}`}
      onPress={async () => {
        await Clipboard.setStringAsync(text);
        toast(`${what} copied`);
      }}
      style={({ pressed }) => ({
        minHeight: TOUCH - 8,
        minWidth: TOUCH,
        paddingHorizontal: spacing.md,
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? colors.muted : colors.card,
      })}
    >
      <Text size="sm" weight="500">
        Copy
      </Text>
    </Pressable>
  );
}

/** A command in a code box with a copy button, like the web app's CopyCommand. */
export function CommandBox({ command }: { command: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessible={false}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        backgroundColor: colors.codeBg,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: radius.sm,
        paddingLeft: spacing.md,
        paddingVertical: spacing.xs,
        paddingRight: spacing.xs,
      }}
    >
      <Text mono size="sm" selectable style={{ flex: 1 }}>
        {command}
      </Text>
      <CopyButton text={command} what="Command" label={`Copy ${command}`} />
    </Pressable>
  );
}
