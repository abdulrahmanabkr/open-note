import type { RowDataPacket } from 'mysql2';
import { config } from '../config';
import { pool } from '../db/pool';
import { sendNotificationEmail } from './mail';
import { sendTelegramMessage } from './telegram';

interface RecipientRow extends RowDataPacket {
  id: number;
  full_name: string;
  email: string;
  notify_email: number;
  notify_telegram: number;
  telegram_chat_id: number | null;
}

interface NoteRow extends RowDataPacket {
  id: number;
  title: string;
  description: string | null;
  subject: string;
  course_code: string | null;
  level: string;
  publisher_id: number;
  publisher_name: string;
  department_name: string | null;
}

interface AnnouncementRow extends RowDataPacket {
  id: number;
  title: string;
  body: string;
  category: string;
  author_id: number | null;
  author_name: string | null;
}

interface RegistrationRow extends RowDataPacket {
  id: number;
  full_name: string;
  email: string;
  level: string | null;
  matric_no: string | null;
  created_at: Date;
  school_name: string | null;
  department_name: string | null;
}

function excerpt(value: string | null, limit = 280): string {
  if (!value) return '';
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.length > limit ? `${normalized.slice(0, limit - 1)}…` : normalized;
}

/** Runs a worker over items with a small concurrency limit. */
async function mapLimit<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      await worker(current);
    }
  });
  await Promise.all(runners);
}

async function getRecipients(excludeUserId: number): Promise<RecipientRow[]> {
  const [rows] = await pool.execute<RecipientRow[]>(
    `SELECT id, full_name, email, notify_email, notify_telegram, telegram_chat_id
       FROM users
      WHERE email_verified = 1
        AND id <> ?
        AND (notify_email = 1 OR (notify_telegram = 1 AND telegram_chat_id IS NOT NULL))`,
    [excludeUserId],
  );
  return rows;
}

/** Registration alerts are operational, so they go to superadmins only. */
async function getSuperadminRecipients(): Promise<RecipientRow[]> {
  const [rows] = await pool.execute<RecipientRow[]>(
    `SELECT id, full_name, email, notify_email, notify_telegram, telegram_chat_id
       FROM users
      WHERE role = 'superadmin'
        AND email_verified = 1
        AND (notify_email = 1 OR (notify_telegram = 1 AND telegram_chat_id IS NOT NULL))`,
  );
  return rows;
}

async function deliver(
  label: string,
  recipients: RecipientRow[],
  email: { subject: string; heading: string; intro: string; lines: string[]; ctaLabel: string; ctaUrl: string },
  telegramText: string,
): Promise<void> {
  if (recipients.length === 0) return;

  let emailSent = 0;
  let emailFailed = 0;
  let telegramSent = 0;
  let telegramFailed = 0;

  await mapLimit(recipients, 5, async (recipient) => {
    if (recipient.notify_email) {
      const result = await sendNotificationEmail({ to: recipient.email, ...email });
      if (result.ok) emailSent += 1;
      else emailFailed += 1;
    }

    if (recipient.notify_telegram && recipient.telegram_chat_id) {
      const result = await sendTelegramMessage(recipient.telegram_chat_id, telegramText);
      if (result.ok) telegramSent += 1;
      else telegramFailed += 1;
    }
  });

  // eslint-disable-next-line no-console
  console.log(
    `[notify] ${label}: email ${emailSent} sent, ${emailFailed} failed; telegram ${telegramSent} sent, ${telegramFailed} failed`,
  );
}

/** Notifies opted-in users about a newly published note. */
export async function notifyNewNote(noteId: number): Promise<void> {
  try {
    const [rows] = await pool.execute<NoteRow[]>(
      `SELECT n.id, n.title, n.description, n.subject, n.course_code, n.level, n.publisher_id,
              u.full_name AS publisher_name, d.name AS department_name
         FROM notes n
         JOIN users u ON u.id = n.publisher_id
         LEFT JOIN departments d ON d.id = n.department_id
        WHERE n.id = ? AND n.status = 'published'
        LIMIT 1`,
      [noteId],
    );

    const note = rows[0];
    if (!note) return;

    const recipients = await getRecipients(note.publisher_id);
    const url = `${config.appUrl}/notes/${note.id}`;
    const details = [
      note.subject + (note.course_code ? ` (${note.course_code})` : ''),
      [note.department_name, note.level ? `Level ${note.level}` : null].filter(Boolean).join(' · '),
      excerpt(note.description),
    ].filter((line) => line && line.trim().length > 0);

    const telegramText = [
      '📚 New note on CampusNotes',
      '',
      note.title,
      note.subject + (note.course_code ? ` · ${note.course_code}` : ''),
      [note.department_name, note.level ? `Level ${note.level}` : null].filter(Boolean).join(' · '),
      `Shared by ${note.publisher_name}`,
      '',
      url,
    ]
      .join('\n')
      .replace(/\n{3,}/g, '\n\n');

    await deliver(
      `note ${note.id}`,
      recipients,
      {
        subject: `New note: ${note.title}`,
        heading: 'A new note was published',
        intro: `${note.publisher_name} shared a new note on CampusNotes.`,
        lines: details,
        ctaLabel: 'Open the note',
        ctaUrl: url,
      },
      telegramText,
    );
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`[notify] could not send note ${noteId} notifications:`, (error as Error).message);
  }
}

/** Notifies opted-in users about a newly published announcement. */
export async function notifyNewAnnouncement(announcementId: number): Promise<void> {
  try {
    const [rows] = await pool.execute<AnnouncementRow[]>(
      `SELECT a.id, a.title, a.body, a.category, a.author_id, u.full_name AS author_name
         FROM announcements a
         LEFT JOIN users u ON u.id = a.author_id
        WHERE a.id = ?
        LIMIT 1`,
      [announcementId],
    );

    const announcement = rows[0];
    if (!announcement) return;

    const categoryLabel =
      announcement.category === 'educational'
        ? 'Educational'
        : announcement.category === 'business'
          ? 'Business'
          : 'School';

    const recipients = await getRecipients(announcement.author_id ?? 0);
    const url = `${config.appUrl}/announcements`;
    const details = [categoryLabel, excerpt(announcement.body)].filter((line) => line.trim().length > 0);

    const telegramText = [
      '📣 New announcement on CampusNotes',
      '',
      announcement.title,
      categoryLabel,
      '',
      excerpt(announcement.body, 500),
      '',
      url,
    ].join('\n');

    await deliver(
      `announcement ${announcement.id}`,
      recipients,
      {
        subject: `Announcement: ${announcement.title}`,
        heading: 'A new announcement was posted',
        intro: announcement.author_name
          ? `${announcement.author_name} posted an update for the CampusNotes community.`
          : 'An update was posted for the CampusNotes community.',
        lines: details,
        ctaLabel: 'Read the announcement',
        ctaUrl: url,
      },
      telegramText,
    );
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      `[notify] could not send announcement ${announcementId} notifications:`,
      (error as Error).message,
    );
  }
}

/**
 * Tells superadmins when a new account is created. Unlike note/announcement
 * alerts this is sent at registration time and only ever targets the
 * superadmin role, so ordinary students are never notified.
 */
export async function notifyNewRegistration(userId: number): Promise<void> {
  try {
    const [rows] = await pool.execute<RegistrationRow[]>(
      `SELECT u.id, u.full_name, u.email, u.level, u.matric_no, u.created_at,
              s.name AS school_name, d.name AS department_name
         FROM users u
         LEFT JOIN schools s ON s.id = u.school_id
         LEFT JOIN departments d ON d.id = u.department_id
        WHERE u.id = ?
        LIMIT 1`,
      [userId],
    );

    const registration = rows[0];
    if (!registration) return;

    const recipients = await getSuperadminRecipients();
    if (recipients.length === 0) return;

    const created = new Date(registration.created_at);
    const registeredAt = Number.isNaN(created.getTime())
      ? ''
      : `${created.toISOString().replace('T', ' ').slice(0, 16)} UTC`;

    const details = [
      `Email: ${registration.email}`,
      registration.school_name ? `School: ${registration.school_name}` : '',
      registration.department_name ? `Department: ${registration.department_name}` : '',
      registration.level ? `Level: ${registration.level}` : '',
      registration.matric_no ? `Matric number: ${registration.matric_no}` : '',
      registeredAt ? `Registered: ${registeredAt}` : '',
    ].filter((line) => line.length > 0);

    const url = `${config.appUrl}/admin`;
    const telegramText = [
      '🆕 New CampusNotes registration',
      '',
      registration.full_name,
      ...details,
      '',
      `Review users: ${url}`,
    ].join('\n');

    await deliver(
      `registration ${registration.id}`,
      recipients,
      {
        subject: `New CampusNotes registration: ${registration.full_name}`,
        heading: 'A new student registered',
        intro: `${registration.full_name} just created a CampusNotes account. Only superadmins receive this alert.`,
        lines: details,
        ctaLabel: 'Review users',
        ctaUrl: url,
      },
      telegramText,
    );
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      `[notify] could not send registration ${userId} notification:`,
      (error as Error).message,
    );
  }
}
