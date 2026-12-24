import { Slot, Stack, useLocalSearchParams, useRouter, useSegments } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { Text } from '@/components/ui';
import { useOverview } from '@/lib/queries';
import { ANALYSIS_TABS } from '@/lib/tabs';
import { radius, spacing, TOUCH, useTheme } from '@/lib/theme';

/** A scrollable row of sections under the header (more fit than in bottom tabs). */
function TabList({ id, current }: { id: string; current: string | undefined }) {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        contentContainerStyle={{ paddingHorizontal: spacing.md, gap: spacing.xs }}
      >
        {ANALYSIS_TABS.map((tab) => {
          const selected = tab.id === current;
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => router.replace(`/analysis/${id}/${tab.id}`)}
              style={{
                minHeight: TOUCH,
                paddingHorizontal: spacing.md,
                justifyContent: 'center',
                borderBottomWidth: 3,
                borderBottomColor: selected ? colors.primary : 'transparent',
                borderRadius: radius.sm,
              }}
            >
              <Text weight={selected ? '600' : '500'} tone={selected ? 'default' : 'muted'}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export default function AnalysisTabsLayout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const segments = useSegments();
  const overview = useOverview(id);
  const repo = overview.data
    ? `${overview.data.analysis.owner}/${overview.data.analysis.name}`
    : 'Analysis';
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: repo }} />
      <TabList id={id} current={segments.at(-1)} />
      <Slot />
    </View>
  );
}
