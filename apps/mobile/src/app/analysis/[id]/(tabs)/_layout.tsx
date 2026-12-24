import { Slot, Stack, useLocalSearchParams, useRouter, useSegments } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { Text } from '@/components/ui';
import { useOverview } from '@/lib/queries';
import { TAB_GROUPS, tabsInGroup } from '@/lib/tabs';
import { radius, spacing, TOUCH, useTheme } from '@/lib/theme';

/** The web app's sections in a scrollable bar under the header, grouped the same way. */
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
        {TAB_GROUPS.map((group) => {
          const tabs = tabsInGroup(group.id);
          if (tabs.length === 0) return null;
          return (
            <View
              key={group.id}
              style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}
            >
              <Text
                size="xs"
                tone="muted"
                style={{ marginLeft: spacing.sm }}
                accessibilityRole="header"
              >
                {group.label}
              </Text>
              {tabs.map((tab) => {
                const selected = tab.id === current;
                return (
                  <Pressable
                    key={tab.id}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${tab.label}, ${group.label}`}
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
            </View>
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
