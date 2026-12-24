import { Stack } from 'expo-router';
import { useTheme } from '@/lib/theme';

export default function AnalysisLayout() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerTitleStyle: { fontWeight: '600' },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Analysis' }} />
      <Stack.Screen name="(tabs)" options={{ title: 'Analysis' }} />
      <Stack.Screen name="file" options={{ title: 'File' }} />
    </Stack>
  );
}
