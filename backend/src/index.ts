import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { config } from './config';
import { assertDatabaseConnection } from './db/pool';
import { errorHandler } from './lib/http';
import { issueFormToken } from './lib/form-guard';
import { setTelegramWebhook } from './lib/telegram';
import { isTurnstileEnabled } from './lib/turnstile';
import { requireAuth } from './middleware/auth';
import { adminRouter } from './routes/admin';
import { announcementsRouter } from './routes/announcements';
import { authRouter } from './routes/auth';
import { notesRouter } from './routes/notes';
import { notificationsRouter } from './routes/notifications';
import { statsRouter } from './routes/stats';
import { taxonomyRouter } from './routes/taxonomy';
import { telegramRouter } from './routes/telegram';

// Some hosts resolve external APIs to IPv6 first even when the instance has no
// working IPv6 route. Prefer IPv4 so provider calls (Telegram, Resend) do not
// fail intermittently.
dns.setDefaultResultOrder('ipv4first');

export const app = express();

const allowedOrigins = config.clientOrigin
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('Not allowed by CORS'));
    },
    credentials: false,
  }),
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
if (config.env !== 'test') {
  app.use(morgan(config.env === 'production' ? 'combined' : 'dev'));
}

fs.mkdirSync(path.join(config.uploadsDir, 'notes'), { recursive: true });

app.use(
  '/uploads',
  express.static(config.uploadsDir, {
    maxAge: config.env === 'production' ? '7d' : 0,
    fallthrough: true,
    index: false,
  }),
);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'opennote-api', time: new Date().toISOString() });
});

/**
 * Public runtime configuration. The browser uses this to decide whether to show
 * the Turnstile widget, so enabling protection does not require a frontend
 * rebuild.
 */
app.get('/api/config', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    turnstile: {
      enabled: isTurnstileEnabled(),
      siteKey: config.turnstile.siteKey,
    },
  });
});

/**
 * Issues a signed timestamp for the no-key bot checks. The browser fetches one
 * when a protected form mounts and submits it with the form.
 */
app.get('/api/form-token', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(issueFormToken());
});

app.use('/api/auth', authRouter);
app.use('/api/notifications', notificationsRouter);
// Telegram calls this endpoint directly; it authenticates with the secret token
// header instead of a user JWT.
app.use('/api/telegram', telegramRouter);
// Every content endpoint requires a signed-in user. `/api/taxonomy` stays public
// because the registration form needs the school/department lists before login.
app.use('/api/notes', requireAuth, notesRouter);
app.use('/api/announcements', requireAuth, announcementsRouter);
app.use('/api/taxonomy', taxonomyRouter);
app.use('/api/admin', adminRouter);
app.use('/api/stats', requireAuth, statsRouter);

app.use((_req, res) => {
  res.status(404).json({ message: 'Endpoint not found.' });
});

app.use(errorHandler);

async function start(): Promise<void> {
  try {
    await assertDatabaseConnection();
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[db] could not connect:', (error as Error).message);
    // eslint-disable-next-line no-console
    console.error('[db] check backend/.env, then run `npm run db:init` in the backend folder.');
  }

  const server = app.listen(config.port, () => {
    // eslint-disable-next-line no-console
    console.log(`[api] CampusNotes listening on http://localhost:${config.port}`);
  });

  // Registering is idempotent and keeps the webhook URL correct after a deploy.
  if (config.telegram.botToken) {
    void setTelegramWebhook();
  }

  const shutdown = (signal: string) => {
    // eslint-disable-next-line no-console
    console.log(`[api] ${signal} received — shutting down.`);
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

if (require.main === module) {
  void start();
}
