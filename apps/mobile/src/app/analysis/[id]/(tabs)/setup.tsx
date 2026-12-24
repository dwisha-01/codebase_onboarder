import {
  commandsFor,
  OS_LABEL,
  SECTION_ORDER,
  SECTION_TITLE,
  SETUP_GUIDE_NOTE,
  setupGuideMarkdown,
  type Os,
  type SetupGuideResponse,
  type SetupStep,
} from '@onboarder/shared';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { CommandBox, CopyButton } from '@/components/copy-button';
import { EvidenceLinks } from '@/components/file-link';
import { Screen } from '@/components/screen';
import { Segmented } from '@/components/segmented';
import { ErrorState, LoadingState } from '@/components/states';
import { Badge, Button, Card, Heading, Note, Text } from '@/components/ui';
import { useSetupGuide } from '@/lib/queries';
import { shareText } from '@/lib/share';
import { radius, spacing, useTheme } from '@/lib/theme';

function BasisBadge({ step }: { step: Pick<SetupStep, 'basis'> }) {
  return step.basis === 'evidence' ? (
    <Badge label="Backed by evidence" tone="success" />
  ) : (
    <Badge label="Inferred" tone="warning" />
  );
}

function Step({ id, step, os }: { id: string; step: SetupStep; os: Os }) {
  const commands = commandsFor(step, os);
  return (
    <View style={{ gap: spacing.sm, paddingVertical: spacing.sm }}>
      <View
        style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center', flexWrap: 'wrap' }}
      >
        <Text weight="600">{step.title}</Text>
        <BasisBadge step={step} />
      </View>
      {step.detail ? <Text size="sm">{step.detail}</Text> : null}
      {step.cwd ? (
        <Text size="sm" tone="muted">
          In the folder{' '}
          <Text mono size="sm">
            {step.cwd}
          </Text>
        </Text>
      ) : null}
      {commands.map((c, i) => (
        <CommandBox key={`${c.text}:${i}`} command={c.text} />
      ))}
      {step.basis === 'inferred' ? (
        <Text size="sm" tone="muted">
          Why it’s guessed: {step.inferredReason ?? 'not stated in the repository'}
        </Text>
      ) : null}
      <EvidenceLinks analysisId={id} evidence={step.evidence} />
    </View>
  );
}

function Guide({ id, data, os }: { id: string; data: SetupGuideResponse; os: Os }) {
  const { colors } = useTheme();
  return (
    <>
      {data.stacks.length > 0 ? (
        <Card>
          <Heading level={3}>Stack</Heading>
          {data.stacks.map((s) => (
            <View key={`${s.id}:${s.root}`} style={{ gap: 2 }}>
              <Text weight="600">
                {s.name} <Text tone="muted">({s.tool})</Text>
              </Text>
              {s.root ? (
                <Text size="sm" tone="muted">
                  in {s.root}
                </Text>
              ) : null}
              <EvidenceLinks analysisId={id} evidence={s.evidence} />
            </View>
          ))}
          {data.runtimes.map((r) => (
            <Text key={`${r.runtime}:${r.version}`} size="sm">
              {r.runtime} {r.version}{' '}
              <Text size="sm" tone="muted">
                ({r.basis === 'evidence' ? 'backed by evidence' : 'inferred'})
              </Text>
            </Text>
          ))}
        </Card>
      ) : null}

      {SECTION_ORDER.map((section) => {
        const steps = data.steps.filter((s) => s.section === section);
        if (steps.length === 0) return null;
        return (
          <Card key={section}>
            <Heading level={3}>{SECTION_TITLE[section]}</Heading>
            {steps.map((step) => (
              <Step key={step.id} id={id} step={step} os={os} />
            ))}
          </Card>
        );
      })}

      {data.envVars.length > 0 ? (
        <Card>
          <Heading level={3}>Environment variables</Heading>
          {data.envScanTruncated ? (
            <Note>The scan stopped early, so this list may be incomplete.</Note>
          ) : null}
          {data.envVars.map((v) => (
            <View key={v.name} style={{ gap: 2, paddingVertical: spacing.xs }}>
              <View
                style={{
                  flexDirection: 'row',
                  gap: spacing.xs,
                  flexWrap: 'wrap',
                  alignItems: 'center',
                }}
              >
                <Text mono size="sm" weight="600">
                  {v.name}
                </Text>
                {v.documented ? (
                  <Badge label="documented" tone="success" />
                ) : (
                  <Badge label="not in .env example" tone="warning" />
                )}
                {v.platform ? <Badge label="set by the platform" /> : null}
                {v.hasDefaultInCode ? <Badge label="has a default" /> : null}
              </View>
              <EvidenceLinks
                analysisId={id}
                evidence={[...v.documentedIn, ...v.usedIn].slice(0, 3)}
              />
            </View>
          ))}
        </Card>
      ) : null}

      {data.ports.length > 0 ? (
        <Card>
          <Heading level={3}>Ports</Heading>
          {data.ports.map((p) => (
            <View key={`${p.port}:${p.label}`} style={{ gap: 2 }}>
              <Text>
                <Text weight="600">{p.port}</Text> — {p.label}
              </Text>
              <EvidenceLinks analysisId={id} evidence={p.evidence} />
            </View>
          ))}
        </Card>
      ) : null}

      {data.services.length > 0 ? (
        <Card>
          <Heading level={3}>Required services</Heading>
          {data.services.map((s) => (
            <View key={s.id} style={{ gap: 2 }}>
              <Text weight="600">
                {s.name}
                {s.defaultPort ? <Text tone="muted"> (port {s.defaultPort})</Text> : null}
              </Text>
              <Text size="sm" tone="muted">
                {s.source === 'compose'
                  ? `In the compose file${s.image ? ` (${s.image})` : ''}`
                  : 'A client library suggests it; no compose service runs it'}
              </Text>
              <EvidenceLinks analysisId={id} evidence={s.evidence} />
            </View>
          ))}
        </Card>
      ) : null}

      <Card>
        <Heading level={3}>Likely to break ({data.likelyToBreak.length})</Heading>
        {data.likelyToBreak.length === 0 ? (
          <Text tone="muted">Nothing obvious.</Text>
        ) : (
          data.likelyToBreak.map((risk) => (
            <View key={risk.id} style={{ gap: 4, paddingVertical: spacing.xs }}>
              <View
                style={{
                  flexDirection: 'row',
                  gap: spacing.xs,
                  alignItems: 'center',
                  flexWrap: 'wrap',
                }}
              >
                <Badge
                  label={risk.severity}
                  tone={risk.severity === 'warning' ? 'warning' : 'info'}
                />
                <Text weight="600" style={{ flexShrink: 1 }}>
                  {risk.title}
                </Text>
              </View>
              <Text size="sm">{risk.detail}</Text>
              {risk.suggestion ? (
                <Text size="sm" tone="muted">
                  Fix: {risk.suggestion}
                </Text>
              ) : null}
              <EvidenceLinks analysisId={id} evidence={risk.evidence} />
            </View>
          ))
        )}
      </Card>

      {data.generated ? (
        <Card>
          <Heading level={3}>Suggested Docker files</Heading>
          <Note>{data.generated.label}</Note>
          {data.generated.files.map((f) => (
            <View key={f.filename} style={{ gap: spacing.xs }}>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Text mono weight="600">
                  {f.filename}
                </Text>
                <CopyButton text={f.content} what="File" label={`Copy ${f.filename}`} />
              </View>
              <View
                style={{
                  backgroundColor: colors.codeBg,
                  borderRadius: radius.sm,
                  padding: spacing.sm,
                }}
              >
                <Text mono size="xs" selectable>
                  {f.content}
                </Text>
              </View>
            </View>
          ))}
        </Card>
      ) : null}
    </>
  );
}

export default function SetupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const guide = useSetupGuide(id);
  const [os, setOs] = useState<Os>('windows');
  return (
    <Screen
      edges={['left', 'right', 'bottom']}
      refreshing={guide.isRefetching}
      onRefresh={() => void guide.refetch()}
    >
      <Note>{SETUP_GUIDE_NOTE}</Note>
      <Segmented
        label="Operating system"
        options={(['windows', 'macos', 'linux'] as const).map((o) => ({
          id: o,
          label: OS_LABEL[o],
        }))}
        value={os}
        onChange={setOs}
      />
      {guide.isPending ? (
        <LoadingState label="Building the setup guide" />
      ) : guide.isError ? (
        <ErrorState error={guide.error} onRetry={() => void guide.refetch()} />
      ) : (
        <>
          <Button
            variant="outline"
            title="Share the guide"
            accessibilityHint="Shares the setup guide as text"
            onPress={() =>
              void shareText(
                `Setup guide: ${guide.data.repository.owner}/${guide.data.repository.name}`,
                setupGuideMarkdown(guide.data, { os }),
              )
            }
          />
          <Guide id={id} data={guide.data} os={os} />
        </>
      )}
    </Screen>
  );
}
