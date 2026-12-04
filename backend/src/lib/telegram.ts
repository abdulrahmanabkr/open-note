import crypto from 'node:crypto';
import { config } from '../config';

export interface TelegramResult {
  ok: boolean;
  error?: string;
}

export function isTelegramConfigured(): boolean {
  return Boolean(config.telegram.botToken && config.telegram.botUsername);
}

/** Link codes are stored only as SHA-256 hashes, like verification tokens. */
export function hashTelegramLinkToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function createTelegramLinkToken(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(18).toString('hex');
  return { raw, hash: hashTelegramLinkToken(raw) };
}

const MAX_SEND_ATTEMPTS = 3;
const RETRY_DELAY_MS = 700;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Sends a plain-text message to one Telegram chat, retrying transient failures. */
export async function sendTelegramMessage(chatId: number | string, text: string): Promise<TelegramResult> {
  if (!config.telegram.botToken) {
    return { ok: false, error: 'Telegram is not configured.' };
  }

  let lastError = 'Could not reach Telegram.';

  for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(`https://api.telegram.org/bot${config.telegram.botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          chat_id: chatId,
          text,
          disable_web_page_preview: true,
        }),
      });

      if (response.ok) return { ok: true };

      const body = await response.text().catch(() => '');
      // eslint-disable-next-line no-console
      console.error(
        `[telegram] sendMessage responded ${response.status} (attempt ${attempt}/${MAX_SEND_ATTEMPTS})`,
        body.slice(0, 300),
      );
      lastError = `Telegram responded with ${response.status}.`;

      // A bad chat ID or malformed request will never succeed on a retry.
      if (response.status !== 429 && response.status < 500) {
        return { ok: false, error: lastError };
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(
        `[telegram] could not reach Telegram (attempt ${attempt}/${MAX_SEND_ATTEMPTS}):`,
        (error as Error).message,
      );
      lastError = 'Could not reach Telegram.';
    }

    if (attempt < MAX_SEND_ATTEMPTS) await wait(RETRY_DELAY_MS * attempt);
  }

  return { ok: false, error: lastError };
}

/** Registers the public webhook with Telegram. Safe to call on every deploy. */
export async function setTelegramWebhook(): Promise<TelegramResult> {
  if (!config.telegram.botToken) {
    return { ok: false, error: 'Telegram bot token is not set.' };
  }

  const url = `${config.publicApiUrl}/telegram/webhook`;
  const body: Record<string, unknown> = {
    url,
    allowed_updates: ['message'],
  };
  if (config.telegram.webhookSecret) {
    body.secret_token = config.telegram.webhookSecret;
  }

  try {
    const response = await fetch(`https://api.telegram.org/bot${config.telegram.botToken}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      // eslint-disable-next-line no-console
      console.error('[telegram] setWebhook responded', response.status, text.slice(0, 300));
      return { ok: false, error: `Telegram responded with ${response.status}.` };
    }

    // eslint-disable-next-line no-console
    console.log(`[telegram] webhook registered at ${url}`);
    return { ok: true };
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[telegram] could not register webhook:', (error as Error).message);
    return { ok: false, error: 'Could not reach Telegram.' };
  }
}
