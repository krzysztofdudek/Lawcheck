import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { KEY_TEXT } from '../../core/law/keys.js';

export const SIGNED_PASS = 'lawcheck-signed-pass/1';
export const SIGNATURE_CHARS = 86;
// The DER of a PKCS #8 and of an SPKI Ed25519 key before its 32 bytes (RFC 8410), so a key of 32 bytes needs no other format.
const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');

export interface Signer {
  name: string;
  key: KeyObject;
}

function signedBytes(pair: string): Buffer {
  return Buffer.from(`${SIGNED_PASS} ${pair}`, 'utf8');
}

export function signingKey(text: string): { key: KeyObject; publicKey: string } | null {
  if (!KEY_TEXT.test(text)) return null;
  const key = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, Buffer.from(text, 'base64url')]), format: 'der', type: 'pkcs8' });
  return { key, publicKey: createPublicKey(key).export({ format: 'jwk' }).x! };
}

export function verifyingKey(text: string): KeyObject | null {
  try {
    return createPublicKey({ key: Buffer.concat([SPKI_ED25519, Buffer.from(text, 'base64url')]), format: 'der', type: 'spki' });
  } catch {
    // A key that does not decode is the key of no signer, and verifies no pass.
    return null;
  }
}

export function signPass(pair: string, signer: Signer): string {
  return sign(null, signedBytes(pair), signer.key).toString('base64url');
}

export function isSignedBy(pair: string, signature: string, key: KeyObject): boolean {
  try {
    return verify(null, signedBytes(pair), key, Buffer.from(signature, 'base64url'));
  } catch {
    // A signature that does not decode was made by no signer.
    return false;
  }
}
