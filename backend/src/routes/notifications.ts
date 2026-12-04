import { Router } from 'express';
import type { RowDataPacket } from 'mysql2';
import { z } from 'zod';
import { config } from '../config';
import { pool } from '../db/pool';
import { createTelegramLinkToken, isTelegramConfigured } from '../lib/telegram';
import { ApiError, asyncHandler } from '../lib/http';
import { rateLimit } from '../lib/rate-limit';
import { requireAuth } from '../middleware/auth';

export const notificationsRouter = Router();

const notificationsWriteLimiter = rateLimit({
  name: 'notifications-write',
  windowMs: 60 * 60 * 1000,
  max: 60,
  message: 'Too many notification changes. Please wait a little and try again.',
});

interface SettingsRow extends RowDataPacket {
  email_verified: number;
  notify_email: number;
  notify_telegram: number;
  telegram_chat_id: number | null;
  telegram_username: string | null;
  telegram_link_sent_at: number | null;
}

const settingsSchema = z
  .object({
    emailEnabled: z.boolean().optional(),
    telegramEnabled: z.boolean().optional(),
  })
  .refine((value) => value.emailEnabled !== undefined || value.telegramEnabled !== undefined, {
    message: 'Choose at least one notification setting.',
  });

async function loadSettings(userId: number): Promise<SettingsRow> {
  const [rows] = await pool.execute<SettingsRow[]>(
    `SELECT email_verified, notify_email, notify_telegram, telegram_chat_id, telegram_username, telegram_link_sent_at
       FROM users WHERE id = ? LIMIT 1`,
    [userId],
  );
  const row = rows[0];
  if (!row) throw new ApiError(404, 'Account not found.');
  return row;
}

function mapSettings(row: SettingsRow) {
  return {
    emailEnabled: Boolean(row.notify_email),
    telegramEnabled: Boolean(row.notify_telegram),
    telegramConnected: Boolean(row.telegram_chat_id),
    telegramUsername: row.telegram_username,
    telegramBotUsername: config.telegram.botUsername || null,
    emailVerified: Boolean(row.email_verified),
  };
}

/** GET /api/notifications/settings */
notificationsRouter.get(
  '/settings',
  requireAuth,
  asyncHandler(async (req, res) => {
    const row = await loadSettings(req.user!.id);
    res.json(mapSettings(row));
  }),
);

/** PATCH /api/notifications/settings */
notificationsRouter.patch(
  '/settings',
  requireAuth,
  notificationsWriteLimiter,
  asyncHandler(async (req, res) => {
    const input = settingsSchema.parse(req.body);
    const updates: string[] = [];
    const params: number[] = [];

    if (input.emailEnabled !== undefined) {
      updates.push('notify_email = ?');
      params.push(input.emailEnabled ? 1 : 0);
    }
    if (input.telegramEnabled !== undefined) {
      updates.push('notify_telegram = ?');
      params.push(input.telegramEnabled ? 1 : 0);
    }

    params.push(req.user!.id);
    await pool.execute(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

    const row = await loadSettings(req.user!.id);
    res.json(mapSettings(row));
  }),
);

/**
 * POST /api/notifications/telegram/link
 * Returns a t.me deep link. Opening it and pressing Start connects the chat.
 */
notificationsRouter.post(
  '/telegram/link',
  requireAuth,
  notificationsWriteLimiter,
  asyncHandler(async (req, res) => {
    if (!isTelegramConfigured()) {
      throw new ApiError(503, 'Telegram notifications are not configured yet. Ask the administrator to connect a bot.');
    }

    const row = await loadSettings(req.user!.id);
    if (row.telegram_chat_id) {
      throw new ApiError(409, 'Telegram is already connected. Disconnect it first to link a different account.');
    }

    const now = Math.floor(Date.now() / 1000);
    const lastSent = Number(row.telegram_link_sent_at ?? 0);
    if (now - lastSent < config.notifications.telegramLinkCooldownSeconds) {
      throw new ApiError(429, 'Please wait a minute before requesting another Telegram link.');
    }

    const { raw, hash } = createTelegramLinkToken();
    const expiresInSeconds = 15 * 60;

    await pool.execute(
      `UPDATE users
          SET telegram_link_token = ?, telegram_link_expires = ?, telegram_link_sent_at = ?
        WHERE id = ?`,
      [hash, now + expiresInSeconds, now, req.user!.id],
    );

    res.json({
      url: `https://t.me/${config.telegram.botUsername}?start=${encodeURIComponent(raw)}`,
      botUsername: config.telegram.botUsername,
      expiresInSeconds,
    });
  }),
);

/** DELETE /api/notifications/telegram — disconnect the chat. */
notificationsRouter.delete(
  '/telegram',
  requireAuth,
  notificationsWriteLimiter,
  asyncHandler(async (req, res) => {
    await pool.execute(
      `UPDATE users
          SET telegram_chat_id = NULL,
              telegram_username = NULL,
              telegram_linked_at = NULL,
              telegram_link_token = NULL,
              telegram_link_expires = NULL,
              notify_telegram = 0
        WHERE id = ?`,
      [req.user!.id],
    );

    const row = await loadSettings(req.user!.id);
    res.json(mapSettings(row));
  }),
);
