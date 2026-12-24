import { Redirect } from 'expo-router';

/**
 * GitHub sends the in-app browser back to onboarder://auth. The browser session hands that link
 * to the code that opened it; on some Android phones the link also opens this route, which just
 * goes Home (the sign-in itself is finished by the screen that started it).
 */
export default function AuthReturn() {
  return <Redirect href="/" />;
}
