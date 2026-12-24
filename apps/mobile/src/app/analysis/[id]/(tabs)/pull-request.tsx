import {
  parsePullRequestUrl,
  PULL_REQUEST_NOTE,
  type PullRequestResponse,
} from '@onboarder/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { FileLink } from '@/components/file-link';
import { Screen } from '@/components/screen';
import { ErrorState, LoadingState } from '@/components/states';
import { Badge, Button, Card, Heading, Note, Text, TextField } from '@/components/ui';
import { formatNumber, plural } from '@/lib/format';
import { useOverview, usePullRequest } from '@/lib/queries';
import { spacing } from '@/lib/theme';

function Panel({ title, children, empty }: { title: string; children: ReactNode; empty?: string }) {
  return (
    <Card>
      <Heading level={3}>{title}</Heading>
      {children ?? (empty ? <Text tone="muted">{empty}</Text> : null)}
    </Card>
  );
}

function Paths({ id, paths, empty }: { id: string; paths: string[]; empty: string }) {
  if (paths.length === 0) return <Text tone="muted">{empty}</Text>;
  return (
    <View style={{ gap: spacing.xs }}>
      {paths.map((p) => (
        <FileLink key={p} analysisId={id} path={p} />
      ))}
    </View>
  );
}

const STATUS_TONE = {
  added: 'success',
  removed: 'danger',
  modified: 'info',
  renamed: 'accent',
  other: 'default',
} as const;

function Report({ id, data }: { id: string; data: PullRequestResponse }) {
  const { pr, summary } = data;
  return (
    <>
      <Card>
        <Heading level={2}>
          #{pr.number} {pr.title}
        </Heading>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
          <Badge
            label={pr.draft ? 'draft' : pr.state}
            tone={pr.state === 'merged' ? 'accent' : pr.state === 'open' ? 'success' : 'default'}
          />
          <Badge label={`${pr.headRef} → ${pr.baseRef}`} />
        </View>
        <Text tone="muted" size="sm">
          {pr.author ? `by @${pr.author} · ` : ''}
          {plural(pr.changedFiles, 'file')} changed, +{formatNumber(pr.additions)} −
          {formatNumber(pr.deletions)}
        </Text>
        <Text>
          Reaches {plural(summary.affectedCount, 'other file')} within three import steps
          {summary.endpoints.length ? `, and ${plural(summary.endpoints.length, 'endpoint')}` : ''}.
        </Text>
        {!data.baseMatches ? (
          <Note>
            This analysis is of a different commit than the pull request’s base, so some files may
            have moved. Analyze the base branch for exact results.
          </Note>
        ) : null}
        {data.truncated ? (
          <Note>GitHub lists at most 300 changed files; the rest are not shown.</Note>
        ) : null}
      </Card>
      {summary.brokenImports.length > 0 ? (
        <Panel title="May break">
          {summary.brokenImports.map((b) => (
            <View key={`${b.path}->${b.imports}`} style={{ gap: 2 }}>
              <FileLink analysisId={id} path={b.path} />
              <Text size="xs" tone="danger">
                still imports {b.imports}, which this pull request deletes or renames
              </Text>
            </View>
          ))}
        </Panel>
      ) : null}
      <Panel title="Review first">
        <Paths id={id} paths={summary.reviewFirst} empty="Nothing stands out." />
      </Panel>
      <Panel title="Tests to run">
        <Paths id={id} paths={summary.tests} empty="No test file covers the changed files." />
      </Panel>
      <Panel title="Changed code without tests">
        <Paths id={id} paths={summary.untested} empty="Every changed source file has a test." />
      </Panel>
      {summary.endpoints.length > 0 ? (
        <Panel title="Endpoints involved">
          {summary.endpoints.map((e) => (
            <Text key={`${e.method}${e.route}${e.path}${e.line}`} size="sm">
              <Text weight="600" size="sm">
                {e.method}
              </Text>{' '}
              {e.route} · <FileLink analysisId={id} path={e.path} line={e.line} />
              {e.changedDirectly ? ' (changed)' : ''}
            </Text>
          ))}
        </Panel>
      ) : null}
      {summary.entryPointsTouched.length > 0 ? (
        <Panel title="Entry points touched">
          <Paths id={id} paths={summary.entryPointsTouched} empty="" />
        </Panel>
      ) : null}
      <Panel title={`Changed files (${data.files.length})`}>
        {data.files.map((f) => (
          <View key={f.path} style={{ gap: 2, paddingVertical: spacing.xs }}>
            <View
              style={{
                flexDirection: 'row',
                gap: spacing.xs,
                alignItems: 'center',
                flexWrap: 'wrap',
              }}
            >
              <Badge label={f.status} tone={STATUS_TONE[f.status]} />
              {f.inAnalysis ? (
                <FileLink analysisId={id} path={f.path} />
              ) : (
                <Text mono size="sm">
                  {f.path}
                </Text>
              )}
            </View>
            <Text size="xs" tone="muted">
              +{f.additions} −{f.deletions}
              {f.inAnalysis
                ? ` · used by ${plural(f.usedBy, 'file')} · reaches ${plural(f.affected, 'file')}`
                : ' · new file'}
              {f.tests.length ? ` · ${plural(f.tests.length, 'test')}` : ''}
            </Text>
          </View>
        ))}
      </Panel>
    </>
  );
}

export default function PullRequestScreen() {
  const params = useLocalSearchParams<{ id: string; pr?: string }>();
  const id = params.id;
  const router = useRouter();
  const overview = useOverview(id);
  const report = usePullRequest(id);
  const [url, setUrl] = useState(params.pr ?? '');
  const [error, setError] = useState<string>();
  const ran = useRef(false);

  const run = (value = url) => {
    if (!parsePullRequestUrl(value))
      return setError(
        'Paste a GitHub pull request link, like https://github.com/owner/name/pull/123.',
      );
    setError(undefined);
    router.setParams({ pr: value.trim() });
    report.mutate(value.trim());
  };

  // A link with ?pr= runs right away.
  useEffect(() => {
    if (params.pr && !ran.current) {
      ran.current = true;
      run(params.pr);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.pr]);

  const repo = overview.data?.analysis;
  const example = repo
    ? `https://github.com/${repo.owner}/${repo.name}/pull/123`
    : 'https://github.com/owner/name/pull/123';
  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Note>{PULL_REQUEST_NOTE}</Note>
      <Card>
        <Heading level={2}>What does this pull request touch?</Heading>
        <TextField
          label="Pull request link"
          placeholder={example}
          value={url}
          onChangeText={setUrl}
          error={error}
          keyboardType="url"
          returnKeyType="go"
          onSubmitEditing={() => run()}
        />
        <Button title="Check pull request" loading={report.isPending} onPress={() => run()} />
      </Card>
      {report.isPending ? <LoadingState label="Reading the pull request from GitHub" /> : null}
      {report.isError ? <ErrorState error={report.error} onRetry={() => run()} /> : null}
      {report.data ? <Report id={id} data={report.data} /> : null}
    </Screen>
  );
}
