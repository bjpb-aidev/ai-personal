// Credential protection (Data Entity Spec, proposed control): secret calendar links are encrypted at rest with AES-256-GCM.
// The key lives apart from the planner database: CREDENTIAL_KEY (base64, 32 bytes) or a generated key file. Never logged.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

let cached: Buffer | null = null;

function key(): Buffer {
  if (cached) return cached;
  if (process.env.CREDENTIAL_KEY) {
    cached = Buffer.from(process.env.CREDENTIAL_KEY, 'base64');
  } else {
    const file = process.env.CREDENTIAL_KEY_FILE || 'data/credential.key';
    if (!existsSync(file)) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, randomBytes(32).toString('base64'), { mode: 0o600 });
    }
    cached = Buffer.from(readFileSync(file, 'utf8').trim(), 'base64');
  }
  if (cached.length !== 32) throw new Error('Credential key must be 32 bytes (base64).');
  return cached;
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), body.toString('base64')].join('.');
}

export function decrypt(sealed: string): string {
  const [v, iv, tag, body] = sealed.split('.');
  if (v !== 'v1') throw new Error('Unknown credential format');
  const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(body, 'base64')), d.final()]).toString('utf8');
}
