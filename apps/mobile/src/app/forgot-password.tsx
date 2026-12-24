import { ForgotPasswordRequestSchema } from '@onboarder/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Screen } from '@/components/screen';
import { Button, Card, Heading, Text, TextField } from '@/components/ui';
import { describeError } from '@/lib/errors';
import { fieldErrors } from '@/lib/forms';
import { useSession } from '@/lib/session';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { api } = useSession();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const parsed = ForgotPasswordRequestSchema.safeParse({ email });
    if (!parsed.success) return setError(fieldErrors(parsed.error.issues).email);
    setError(undefined);
    setBusy(true);
    try {
      await api.forgotPassword({ body: parsed.data });
      setSent(true);
    } catch (e) {
      setError(describeError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <Heading level={2}>Reset your password</Heading>
        {sent ? (
          <>
            <Text accessibilityLiveRegion="polite">
              If an account uses {email.trim()}, a reset link is on its way. It works once, for an
              hour.
            </Text>
            <Text tone="muted">
              Open the link on this phone or a computer; it opens the web app, where you choose the
              new password. Then log in here with it. (Without email set up on the server, the link
              is printed in the server’s terminal.)
            </Text>
            <Button title="Back to log in" onPress={() => router.back()} />
          </>
        ) : (
          <>
            <Text tone="muted">Enter your account’s email and we’ll send you a reset link.</Text>
            <TextField
              label="Email"
              value={email}
              onChangeText={setEmail}
              error={error}
              keyboardType="email-address"
              textContentType="emailAddress"
              autoComplete="email"
              returnKeyType="send"
              onSubmitEditing={() => void submit()}
            />
            <Button title="Send reset link" loading={busy} onPress={() => void submit()} />
          </>
        )}
      </Card>
    </Screen>
  );
}
