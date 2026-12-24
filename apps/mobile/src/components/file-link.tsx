import { useRouter } from 'expo-router';
import { Pressable } from 'react-native';
import { fileHref } from '@/lib/deep-links';
import { Text } from './ui';

/** A repository path that opens the code viewer (at a line or range when given). */
export function FileLink({
  analysisId,
  path,
  line,
  endLine,
  label,
}: {
  analysisId: string;
  path: string;
  line?: number | null;
  endLine?: number | null;
  label?: string;
}) {
  const router = useRouter();
  const text = label ?? (line ? `${path}:${line}` : path);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={line ? `${path}, line ${line}` : path}
      hitSlop={6}
      onPress={() =>
        router.push(
          fileHref({
            analysisId,
            path,
            start: line ?? undefined,
            end: endLine ?? line ?? undefined,
          }),
        )
      }
    >
      <Text mono size="sm" tone="link">
        {text}
      </Text>
    </Pressable>
  );
}

/** "Evidence: a.ts:3 · package.json" — each opens the file. */
export function EvidenceLinks({
  analysisId,
  evidence,
}: {
  analysisId: string;
  evidence: readonly { path: string; line?: number | null; label?: string }[];
}) {
  if (evidence.length === 0) return null;
  return (
    <>
      {evidence.map((e) => (
        <Text key={`${e.path}:${e.line ?? ''}:${e.label ?? ''}`} size="sm" tone="muted">
          <FileLink analysisId={analysisId} path={e.path} line={e.line} />
          {e.label ? ` — ${e.label}` : ''}
        </Text>
      ))}
    </>
  );
}
