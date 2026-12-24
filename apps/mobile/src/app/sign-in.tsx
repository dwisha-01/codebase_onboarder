import { LoginRequestSchema } from '@onboarder/shared';
import { Link, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { View } from 'react-native';
import { Screen } from '@/components/screen';
import { Button, Card, Heading, Text, TextField } from '@/components/ui';
import { describeError } from '@/lib/errors';
import { fieldErrors } from '@/lib/forms';
import { useSession } from '@/lib/session';
import { spacing } from '@/lib/theme';

export default function SignInScreen() {
  const router = useRouter();
  const { signIn, serverUrl } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const parsed = LoginRequestSchema.safeParse({ email, password });
    setFormError(undefined);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    setBusy(true);
    try {
      await signIn(parsed.data);
      router.replace('/');
    } catch (error) {
      setFormError(describeError(error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <Heading level={2}>Log in</Heading>
        <Text size="sm" tone="muted" numberOfLines={1}>
          Server: {serverUrl} · <Link href="/settings">Change</Link>
        </Text>
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          error={errors.email}
          keyboardType="email-address"
          textContentType="username"
          autoComplete="email"
        />
        <TextField
          label="Password"
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          secureTextEntry
          textContentType="password"
          autoComplete="current-password"
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
        />
        {formError ? (
          <Text tone="danger" accessibilityLiveRegion="polite">
            {formError}
          </Text>
        ) : null}
        <Button title="Log in" loading={busy} onPress={() => void submit()} />
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            gap: spacing.sm,
            flexWrap: 'wrap',
          }}
        >
          <Button
            variant="ghost"
            title="Create an account"
            onPress={() => router.push('/sign-up')}
          />
          <Button
            variant="ghost"
            title="Forgot password?"
            accessibilityHint="Opens the reset page of the web app in your browser"
            onPress={() => void Linking.openURL(`${serverUrl}/forgot-password`)}
          />
        </View>
        <Text size="sm" tone="muted">
          Sign in with GitHub is only on the web app for now.
        </Text>
      </Card>
    </Screen>
  );
}
