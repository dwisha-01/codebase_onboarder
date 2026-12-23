import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.js';

/**
 * The key that encrypts stored GitHub tokens: TOKEN_ENCRYPTION_KEY, or a random key generated
 * once into DATA_DIR/secret.key (readable only by the owner). Losing the key only means users
 * connect GitHub again.
 */
export function loadSecretKey(config: Config): Buffer {
  const configured = config.auth.tokenEncryptionKey;
  if (configured) {
    const key = Buffer.from(configured, 'base64');
    if (key.length !== 32)
      throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded.');
    return key;
  }
  const file = path.join(config.paths.dataDir, 'secret.key');
  try {
    const key = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
    if (key.length === 32) return key;
  } catch {
    // not created yet
  }
  fs.mkdirSync(config.paths.dataDir, { recursive: true });
  const key = randomBytes(32);
  fs.writeFileSync(file, key.toString('base64'), { mode: 0o600 });
  return key;
}

/** AES-256-GCM: random 12-byte IV, auth tag checked on decrypt. Format: iv.tag.data (base64). */
export function encrypt(key: Buffer, plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}

export function decrypt(key: Buffer, ciphertext: string): string | null {
  const [iv, tag, data] = ciphertext.split('.').map((part) => Buffer.from(part, 'base64'));
  if (!iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null; // wrong key or tampered value
  }
}
