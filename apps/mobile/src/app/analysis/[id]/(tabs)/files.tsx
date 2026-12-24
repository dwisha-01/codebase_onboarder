import type { FileEntry } from '@onboarder/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Button, Row, Text } from '@/components/ui';
import { fileHref } from '@/lib/deep-links';
import { buildTree, visibleRows, type TreeRow } from '@/lib/file-tree';
import { formatNumber, plural } from '@/lib/format';
import { useFiles } from '@/lib/queries';
import { spacing, useTheme } from '@/lib/theme';

export default function FilesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const files = useFiles(id);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const tree = useMemo(() => (files.data ? buildTree(files.data.files) : null), [files.data]);
  const rows = useMemo(
    () => (tree ? visibleRows<FileEntry>(tree, expanded) : []),
    [tree, expanded],
  );

  const toggle = (path: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  if (files.isPending) return <LoadingState label="Loading files" />;
  if (files.isError) return <ErrorState error={files.error} onRetry={() => void files.refetch()} />;
  if (files.data.files.length === 0)
    return <EmptyState title="No files" message="The scan kept no files from this repository." />;

  const renderRow = ({ item }: { item: TreeRow<FileEntry> }) => {
    const indent = { paddingLeft: spacing.lg + item.depth * spacing.lg, paddingRight: spacing.lg };
    if (item.node.kind === 'folder') {
      const folder = item.node;
      return (
        <Row
          style={indent}
          onPress={() => toggle(folder.path)}
          accessibilityLabel={`Folder ${folder.name}, ${plural(folder.fileCount, 'file')}, ${item.expanded ? 'open' : 'closed'}`}
          accessibilityHint={item.expanded ? 'Closes the folder' : 'Opens the folder'}
        >
          <Text tone="muted" style={{ width: 16 }}>
            {item.expanded ? '▾' : '▸'}
          </Text>
          <Text weight="500" style={{ flex: 1 }} numberOfLines={1}>
            {folder.name}
          </Text>
          <Text size="sm" tone="muted">
            {formatNumber(folder.fileCount)}
          </Text>
        </Row>
      );
    }
    const { file } = item.node;
    return (
      <Row
        style={indent}
        onPress={() => router.push(fileHref({ analysisId: id, path: file.path }))}
        accessibilityLabel={`File ${item.node.name}, ${file.language ?? file.kind}, ${plural(file.lineCount, 'line')}`}
      >
        <View style={{ width: 16 }} />
        <View style={{ flex: 1 }}>
          <Text mono size="sm" numberOfLines={1}>
            {item.node.name}
          </Text>
          <Text size="xs" tone="muted">
            {[file.language, file.role, plural(file.lineCount, 'line')].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </Row>
    );
  };

  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={{ flex: 1 }}>
      <FlatList
        data={rows}
        keyExtractor={(row) => row.node.path}
        renderItem={renderRow}
        ItemSeparatorComponent={() => (
          <View style={{ height: 1, backgroundColor: colors.border, marginLeft: spacing.lg }} />
        )}
        ListHeaderComponent={
          <View style={{ padding: spacing.lg, gap: spacing.sm }}>
            <Text tone="muted">
              {plural(files.data.files.length, 'file')}
              {files.data.omitted.length > 0
                ? `, ${formatNumber(files.data.omitted.length)} skipped (too large, binary or generated)`
                : ''}
              . Tap a folder to open it.
            </Text>
            {expanded.size > 0 ? (
              <Button
                variant="outline"
                title="Close all folders"
                onPress={() => setExpanded(new Set())}
              />
            ) : null}
          </View>
        }
        refreshControl={
          <RefreshControl
            refreshing={files.isRefetching}
            onRefresh={() => void files.refetch()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      />
    </SafeAreaView>
  );
}
