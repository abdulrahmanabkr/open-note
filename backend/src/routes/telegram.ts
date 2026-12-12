import { Router } from 'express';
import type { RowDataPacket } from 'mysql2';
import { config } from '../config';
import { pool } from '../db/pool';
import { hashTelegramLinkToken, sendTelegramMessage } from '../lib/telegram';

export const telegramRouter = Router();

interface LinkRow extends RowDataPacket {
  id: number;
  full_name: string;
}

interface TelegramUpdate {
  message?: {
    text?: string;
    chat?: { id?: number };
    from?: { username?: string; first_name?: string };
  };
}

function helpText(): string {
  return [
    'CampusNotes bot',
    '',
    'Use the “Connect Telegram” button on your CampusNotes profile to link this chat.',
    'After linking, you will receive a message when a new note or announcement is published.',
    '',
    `/stop — pause Telegram notifications`,
    `/start — show this help`,
  ].join('\n');
}

/** POST /api/telegram/webhook — Telegram bot updates. */
telegramRouter.post('/webhook', async (req, res) => {
  if (
    config.telegram.webhookSecret &&
    req.header('x-telegram-bot-api-secret-token') !== config.telegram.webhookSecret
  ) {
    res.status(401).json({ ok: false });
    return;
  }

  const update = req.body as TelegramUpdate;
  const message = update.message;
  const chatId = message?.chat?.id;
  const text = message?.text?.trim();

  // Always acknowledge updates so Telegram does not retry them indefinitely.
  res.json({ ok: true });

  if (!chatId || !text) return;

  const [rawCommand, ...args] = text.split(/\s+/);
  const command = rawCommand.split('@')[0].toLowerCase();

  try {
    if (command === '/start' && args[0]) {
      const hash = hashTelegramLinkToken(args[0]);
      const now = Math.floor(Date.now() / 1000);

      const [rows] = await pool.execute<LinkRow[]>(
        `SELECT id, full_name FROM users
          WHERE telegram_link_token = ?
            AND telegram_link_expires IS NOT NULL
            AND telegram_link_expires > ?
          LIMIT 1`,
        [hash, now],
      );

      const user = rows[0];
      if (!user) {
        await sendTelegramMessage(
          chatId,
          'This connection link is invalid or has expired. Open your CampusNotes profile and generate a new one.',
        );
        return;
      }

      const [taken] = await pool.execute<RowDataPacket[]>(
        'SELECT id FROM users WHERE telegram_chat_id = ? AND id <> ? LIMIT 1',
        [chatId, user.id],
      );
      if (taken[0]) {
        await sendTelegramMessage(
          chatId,
          'This Telegram account is already connected to another CampusNotes account. Disconnect it there first.',
        );
        return;
      }

      const username = message?.from?.username ?? null;
      await pool.execute(
        `UPDATE users
            SET telegram_chat_id = ?,
                telegram_username = ?,
                telegram_linked_at = ?,
                telegram_link_token = NULL,
                telegram_link_expires = NULL,
                notify_telegram = 1
          WHERE id = ?`,
        [chatId, username, now, user.id],
      );

      await sendTelegramMessage(
        chatId,
        [
          `✅ Telegram connected to CampusNotes${username ? ` (@${username})` : ''}.`,
          '',
          'You will now get a message when a new note or announcement is published.',
          `Manage notifications: ${config.appUrl}/profile#notifications`,
          '',
          'Send /stop to pause Telegram messages.',
        ].join('\n'),
      );
      return;
    }

    if (command === '/start') {
      const [linked] = await pool.execute<Array<RowDataPacket & { full_name: string }>>(
        'SELECT full_name FROM users WHERE telegram_chat_id = ? LIMIT 1',
        [chatId],
      );
      if (linked[0]) {
        await sendTelegramMessage(
          chatId,
          `You are connected as ${linked[0].full_name}. You will receive new note and announcement alerts here.\n\nSend /stop to pause them.`,
        );
      } else {
        await sendTelegramMessage(chatId, helpText());
      }
      return;
    }

    if (command === '/stop') {
      await pool.execute('UPDATE users SET notify_telegram = 0 WHERE telegram_chat_id = ?', [chatId]);
      await sendTelegramMessage(
        chatId,
        'Telegram notifications are paused. Turn them back on from your CampusNotes profile whenever you want.',
      );
      return;
    }

    await sendTelegramMessage(chatId, helpText());
  } catch (error) {
    // The response is already sent; log for the server operator.
    // eslint-disable-next-line no-console
    console.error('[telegram] webhook error:', (error as Error).message);
  }
});
