import type { HealthResponse } from '@onboarder/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Screen } from '@/components/screen';
import { LoadingState } from '@/components/states';
import { Badge, Button, Card, Heading, Text, TextField } from '@/components/ui';
import { testConnection } from '@/lib/api';
import { describeError } from '@/lib/errors';
import { useMe } from '@/lib/queries';
import { normalizeServerUrl } from '@/lib/server-url';
import { useSession } from '@/lib/session';
import { spacing } from '@/lib/theme';

type TestResult =
  | { state: 'idle' }
  | { state: 'testing' }
  | { state: 'ok'; health: HealthResponse }
  | { state: 'error'; title: string; message: string };

function AccountCard() {
  const router = useRouter();
  const { token, signOut } = useSession();
  const me = useMe();
  const [busy, setBusy] = useState(false);
  if (!token || !me.data?.user) return null;
  return (
    <Card>
      <Heading level={2}>Account</Heading>
      <Text>{me.data.user.name}</Text>
      {me.data.user.email ? <Text tone="muted">{me.data.user.email}</Text> : null}
      <Button
        variant="outline"
        title="Log out"
        loading={busy}
        onPress={async () => {
          setBusy(true);
          await signOut();
          setBusy(false);
          router.replace('/sign-in');
        }}
      />
    </Card>
  );
}

function ServerCard() {
  const router = useRouter();
  const session = useSession();
  const [url, setUrl] = useState(session.serverUrl ?? '');
  const [apiKey, setApiKey] = useState(session.apiKey ?? '');
  const [urlError, setUrlError] = useState<string>();
  const [result, setResult] = useState<TestResult>({ state: 'idle' });
  const [saving, setSaving] = useState(false);

  const parsed = () => {
    const n = normalizeServerUrl(url);
    setUrlError(n.ok ? undefined : n.error);
    return n.ok ? n.url : null;
  };

  const test = async () => {
    const serverUrl = parsed();
    if (!serverUrl) return;
    setResult({ state: 'testing' });
    try {
      setResult({ state: 'ok', health: await testConnection(serverUrl, apiKey.trim() || null) });
    } catch (error) {
      setResult({ state: 'error', ...describeError(error) });
    }
  };

  const save = async () => {
    const serverUrl = parsed();
    if (!serverUrl) return;
    setSaving(true);
    await session.saveServer(serverUrl, apiKey.trim() || null);
    setSaving(false);
    setUrl(serverUrl);
    router.replace('/');
  };

  return (
    <Card>
      <Heading level={2}>Server</Heading>
      <Text tone="muted">
        The address of a running Codebase Onboarder: your computer on the same Wi-Fi (for example
        http://192.168.1.20:5173 after `pnpm dev:lan`), a tunnel, or a deployed site.
      </Text>
      <TextField
        label="Server address"
        placeholder="http://192.168.1.20:5173"
        value={url}
        onChangeText={(v) => {
          setUrl(v);
          setResult({ state: 'idle' });
        }}
        error={urlError}
        keyboardType="url"
        textContentType="URL"
      />
      <TextField
        label="API key (optional)"
        hint="Only if the server was started with API_KEY. Kept in this phone's secure storage."
        value={apiKey}
        onChangeText={setApiKey}
        secureTextEntry
        textContentType="password"
        autoComplete="off"
      />
      <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
        <Button
          variant="outline"
          title="Test connection"
          loading={result.state === 'testing'}
          onPress={() => void test()}
        />
        <Button title="Save" loading={saving} onPress={() => void save()} />
      </View>
      {result.state === 'ok' ? (
        <View accessibilityLiveRegion="polite" style={{ gap: spacing.xs }}>
          <Badge
            label={result.health.status === 'ok' ? 'Connected' : 'Connected, some parts need setup'}
            tone={result.health.status === 'ok' ? 'success' : 'warning'}
          />
          <Text size="sm" tone="muted">
            Codebase Onboarder {result.health.version} answered.
          </Text>
        </View>
      ) : result.state === 'error' ? (
        <View accessibilityLiveRegion="polite" style={{ gap: spacing.xs }}>
          <Text tone="danger" weight="600">
            {result.title}
          </Text>
          <Text size="sm" tone="muted">
            {result.message}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

export default function SettingsScreen() {
  const { ready } = useSession();
  return (
    <Screen>
      {/* The form starts from the saved values, so it waits until they have been read. */}
      {ready ? <ServerCard /> : <LoadingState />}
      <AccountCard />
    </Screen>
  );
}
