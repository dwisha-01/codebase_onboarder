import { Share } from 'react-native';

/** Opens the phone's share sheet (WhatsApp, email, Notes, Drive...) with plain text. */
export async function shareText(title: string, message: string): Promise<void> {
  await Share.share({ title, message });
}
