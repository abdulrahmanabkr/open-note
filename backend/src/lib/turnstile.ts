import type { Request } from 'express';
import { config } from '../config';
import { ApiError, isLocalRequest } from './http';

interface SiteVerifyResponse {
  success?: boolean;
  action?: string;
  'error-codes'?: string[];
}

/**
 * Turnstile is only enforced when both keys are configured. This keeps the app
 * fully usable while the widget is being rolled out and avoids locking anyone
 * out if the secret is missing.
 */
export function isTurnstileEnabled(): boolean {
  return Boolean(config.turnstile.siteKey && config.turnstile.secretKey);
}

async function verifyToken(token: string, remoteIp?: string): Promise<SiteVerifyResponse> {
  const body = new URLSearchParams();
  body.set('secret', config.turnstile.secretKey);
  body.set('response', token);
  if (remoteIp) body.set('remoteip', remoteIp);

  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new ApiError(503, 'Could not verify the bot check right now. Please try again.');
  }

  return (await response.json().catch(() => ({}))) as SiteVerifyResponse;
}

/**
 * Verifies the `turnstileToken` field on a request. Loopback requests without a
 * forwarding header skip the check so local smoke tests keep working.
 */
export async function assertTurnstile(req: Request, action: string): Promise<void> {
  if (!isTurnstileEnabled() || isLocalRequest(req)) return;

  const rawToken = typeof req.body?.turnstileToken === 'string' ? req.body.turnstileToken.trim() : '';
  if (!rawToken) {
    throw new ApiError(400, 'Please complete the bot check and try again.', {
      turnstile: 'Complete the bot check.',
    });
  }

  let result: SiteVerifyResponse;
  try {
    result = await verifyToken(rawToken, req.ip);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    // eslint-disable-next-line no-console
    console.error('[turnstile] verification request failed:', (error as Error).message);
    throw new ApiError(503, 'Could not verify the bot check right now. Please try again.');
  }

  if (!result.success) {
    // eslint-disable-next-line no-console
    console.error('[turnstile] rejected', action, result['error-codes'] ?? []);
    throw new ApiError(400, 'The bot check could not be verified. Please try again.', {
      turnstile: 'Complete the bot check again.',
    });
  }

  // Cloudflare returns the action the token was created with. Reject tokens
  // minted for a different form so one challenge cannot be reused elsewhere.
  if (result.action && result.action !== action) {
    // eslint-disable-next-line no-console
    console.error('[turnstile] action mismatch', { expected: action, received: result.action });
    throw new ApiError(400, 'The bot check could not be verified. Please try again.', {
      turnstile: 'Complete the bot check again.',
    });
  }
}
