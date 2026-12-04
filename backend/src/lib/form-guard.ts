import crypto from 'node:crypto';
import type { Request } from 'express';
import { config } from '../config';
import { ApiError, isLocalRequest } from './http';

/**
 * Minimum time a form must be open before it can be submitted. This stops
 * naive bots that fetch a page and post immediately, while being far below the
 * time a human needs to fill a real form.
 */
const MIN_FORM_AGE_MS = 1000;
const FORM_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;
export const HONEYPOT_FIELD = 'websiteUrl';

function sign(payload: string): string {
  // Domain-separated HMAC so form tokens cannot be confused with JWTs.
  return crypto
    .createHmac('sha256', config.jwt.secret)
    .update(`opennote-form:${payload}`)
    .digest('base64url');
}

/** Issues a short-lived, signed token that proves when the form was loaded. */
export function issueFormToken(): { token: string; issuedAt: number } {
  const issuedAt = Date.now();
  const nonce = crypto.randomBytes(12).toString('base64url');
  const payload = `${issuedAt}.${nonce}`;
  return { token: `${payload}.${sign(payload)}`, issuedAt };
}

/**
 * Hidden field that humans never see. Bots that fill every input give
 * themselves away. The field is read before Zod strips unknown keys.
 */
export function assertHoneypot(req: Request): void {
  const value = req.body?.[HONEYPOT_FIELD];
  if (typeof value === 'string' && value.trim().length > 0) {
    throw new ApiError(400, 'Could not submit this form. Please refresh the page and try again.');
  }
}

/**
 * Verifies the signed form token and enforces a minimum fill time. Loopback
 * requests skip this so local smoke tests do not need to fetch tokens.
 */
export function assertFormToken(req: Request): void {
  if (isLocalRequest(req)) return;

  const token = typeof req.body?.formToken === 'string' ? req.body.formToken.trim() : '';
  const invalid = () =>
    new ApiError(400, 'Please refresh the page and try again.', {
      formToken: 'Refresh the page and submit again.',
    });

  if (!token) throw invalid();

  const parts = token.split('.');
  if (parts.length !== 3) throw invalid();

  const [issuedAtRaw, nonce, signature] = parts;
  const payload = `${issuedAtRaw}.${nonce}`;
  const expected = sign(payload);
  const providedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (
    providedBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    throw invalid();
  }

  const issuedAt = Number(issuedAtRaw);
  if (!Number.isInteger(issuedAt)) throw invalid();

  const age = Date.now() - issuedAt;
  if (age < MIN_FORM_AGE_MS) {
    throw new ApiError(400, 'The form was submitted too quickly. Please try again.', {
      formToken: 'Wait a moment and submit again.',
    });
  }
  if (age > FORM_TOKEN_TTL_MS) {
    throw new ApiError(400, 'This form has expired. Please refresh the page and try again.', {
      formToken: 'Refresh the page and submit again.',
    });
  }
}
