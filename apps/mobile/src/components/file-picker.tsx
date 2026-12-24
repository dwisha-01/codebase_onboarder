import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Row, Text, TextField } from './ui';
import { spacing } from '@/lib/theme';

/** Type part of a path, then tap a file (the phone version of the web file picker). */
export function FilePicker({
  label,
  files,
  onPick,
  limit = 8,
}: {
  label: string;
  files: readonly string[];
  onPick: (path: string) => void;
  limit?: number;
}) {
  const [query, setQuery] = useState('');
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return files
      .filter((f) => f.toLowerCase().includes(q))
      .sort((a, b) => a.length - b.length || a.localeCompare(b))
      .slice(0, limit);
  }, [files, query, limit]);
  return (
    <View style={{ gap: spacing.xs }}>
      <TextField
        label={label}
        placeholder="Type part of a file name, e.g. server"
        value={query}
        onChangeText={setQuery}
      />
      {query.trim() && matches.length === 0 ? (
        <Text size="sm" tone="muted">
          No file matches.
        </Text>
      ) : null}
      {matches.map((path) => (
        <Row
          key={path}
          accessibilityLabel={`Choose ${path}`}
          onPress={() => {
            setQuery('');
            onPick(path);
          }}
        >
          <Text mono size="sm" numberOfLines={2} style={{ flex: 1 }}>
            {path}
          </Text>
        </Row>
      ))}
    </View>
  );
}
