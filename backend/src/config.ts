import 'dotenv/config';
import path from 'node:path';

function num(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const jwtSecret = process.env.JWT_SECRET ?? 'opennote-dev-secret-change-me';

if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  // Fail loudly rather than shipping a predictable secret.
  throw new Error('JWT_SECRET must be set in production.');
}

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  port: num(process.env.PORT, 4000),
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  // Public URL of the web app, used to build verification links.
  appUrl: (process.env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
  jwt: {
    secret: jwtSecret,
    expiresIn: '7d' as const,
  },
  mail: {
    resendApiKey: process.env.RESEND_API_KEY ?? '',
    from: process.env.MAIL_FROM ?? 'CampusNotes <onboarding@resend.dev>',
  },
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN ?? '',
    botUsername: (process.env.TELEGRAM_BOT_USERNAME ?? '').replace(/^@/, ''),
    webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET ?? '',
  },
  turnstile: {
    // Both values are required before the API enforces challenges. The site key
    // is public and served to the browser through GET /api/config.
    siteKey: (process.env.TURNSTILE_SITE_KEY ?? '').trim(),
    secretKey: (process.env.TURNSTILE_SECRET_KEY ?? '').trim(),
  },
  // Externally reachable API base (including /api), used to register the
  // Telegram webhook. Local development usually leaves this at the default.
  publicApiUrl: (process.env.PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/$/, ''),
  emailVerification: {
    ttlHours: num(process.env.VERIFY_TOKEN_TTL_HOURS, 24),
    resendCooldownSeconds: num(process.env.VERIFY_RESEND_COOLDOWN_SECONDS, 60),
  },
  notifications: {
    // Minimum wait between generating Telegram connection links for one user.
    telegramLinkCooldownSeconds: num(process.env.TELEGRAM_LINK_COOLDOWN_SECONDS, 60),
  },
  db: {
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: num(process.env.DB_PORT, 3306),
    user: process.env.DB_USER ?? 'opennote',
    password: process.env.DB_PASSWORD ?? 'opennote',
    database: process.env.DB_NAME ?? 'opennote',
  },
  uploadsDir: path.resolve(process.cwd(), 'uploads'),
  maxImagesPerNote: 5000,
  maxImageBytes: 8 * 1024 * 1024,
  maxDocumentBytes: 50 * 1024 * 1024,
};
