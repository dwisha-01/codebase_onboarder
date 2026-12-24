import { SignupRequestSchema } from '@onboarder/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { GithubButton } from '@/components/github-button';
import { Screen } from '@/components/screen';
import { Button, Card, Heading, Text, TextField } from '@/components/ui';
import { describeError } from '@/lib/errors';
import { fieldErrors } from '@/lib/forms';
import { useSession } from '@/lib/session';

export default function SignUpScreen() {
  const router = useRouter();
  const { signUp } = useSession();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const parsed = SignupRequestSchema.safeParse({ name, email, password });
    setFormError(undefined);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    setBusy(true);
    try {
      await signUp(parsed.data);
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
        <Heading level={2}>Create an account</Heading>
        <GithubButton />
        <TextField
          label="Your name"
          value={name}
          onChangeText={setName}
          error={errors.name}
          autoCapitalize="words"
          textContentType="name"
        />
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          error={errors.email}
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
        />
        <TextField
          label="Password"
          hint="At least 8 characters."
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          secureTextEntry
          textContentType="newPassword"
          autoComplete="new-password"
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
        />
        {formError ? (
          <Text tone="danger" accessibilityLiveRegion="polite">
            {formError}
          </Text>
        ) : null}
        <Button title="Create account" loading={busy} onPress={() => void submit()} />
        <Button variant="ghost" title="I already have an account" onPress={() => router.back()} />
      </Card>
    </Screen>
  );
}
