import crypto from 'node:crypto';
import { config } from '../config';
import { pool } from '../db/pool';

/** Tokens are stored as SHA-256 hashes so a database leak cannot be replayed. */
export function hashVerificationToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function createVerificationToken(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(32).toString('hex');
  return { raw, hash: hashVerificationToken(raw) };
}

/**
 * Generates a fresh token for a user and stores only its hash plus an expiry.
 * Returns the raw token, which is safe to put in the email link.
 */
export async function issueVerificationToken(userId: number): Promise<string> {
  const { raw, hash } = createVerificationToken();
  const now = Math.floor(Date.now() / 1000);
  const expires = now + config.emailVerification.ttlHours * 60 * 60;

  await pool.execute(
    `UPDATE users
        SET email_verification_token = ?,
            email_verification_expires = ?,
            email_verification_sent_at = ?
      WHERE id = ?`,
    [hash, expires, now, userId],
  );
  return raw;
}

export function verificationUrl(rawToken: string): string {
  return `${config.appUrl}/verify-email?token=${encodeURIComponent(rawToken)}`;
}
