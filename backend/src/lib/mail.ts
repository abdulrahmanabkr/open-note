import { config } from '../config';

export interface SendResult {
  ok: boolean;
  error?: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function emailShell(inner: string): string {
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f6f3ff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#2b2440;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3ff;padding:32px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:36px 32px;box-shadow:0 12px 32px rgba(60,30,120,0.10);">
            <tr>
              <td>
                <div style="font-size:22px;font-weight:700;color:#5b21b6;letter-spacing:-0.02em;">Open<span style="color:#d97706;">Note</span></div>
                ${inner}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function renderVerificationHtml(name: string, url: string): string {
  const safeName = escapeHtml(name || 'there');
  const safeUrl = escapeHtml(url);
  const hours = config.emailVerification.ttlHours;

  return emailShell(`
    <h1 style="margin:24px 0 12px;font-size:24px;line-height:1.25;color:#241a3d;">Verify your email address</h1>
    <p style="margin:0 0 12px;font-size:15px;line-height:1.6;">Hi ${safeName},</p>
    <p style="margin:0 0 24px;font-size:15px;line-height:1.6;">
      Welcome to CampusNotes. Confirm this email address to activate your account and start sharing notes with your campus.
    </p>
    <p style="margin:0 0 28px;">
      <a href="${safeUrl}" style="display:inline-block;padding:13px 26px;border-radius:10px;background:#7c3aed;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">
        Verify my email
      </a>
    </p>
    <p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#6b6480;">
      This link expires in ${hours} hour${hours === 1 ? '' : 's'}. If the button does not work, copy and paste this address into your browser:
    </p>
    <p style="margin:0 0 24px;font-size:12px;line-height:1.6;word-break:break-all;">
      <a href="${safeUrl}" style="color:#7c3aed;">${safeUrl}</a>
    </p>
    <hr style="border:0;border-top:1px solid #ece6f8;margin:0 0 20px;" />
    <p style="margin:0;font-size:12px;line-height:1.6;color:#6b6480;">
      If you did not create a CampusNotes account, you can safely ignore this email.
    </p>
  `);
}

function renderVerificationText(name: string, url: string): string {
  return [
    `Hi ${name || 'there'},`,
    '',
    'Welcome to CampusNotes. Confirm your email address to activate your account:',
    url,
    '',
    `This link expires in ${config.emailVerification.ttlHours} hour(s).`,
    'If you did not create a CampusNotes account, you can ignore this email.',
  ].join('\n');
}

/**
 * Resend allows 10 requests per second. Note and announcement deliveries can
 * overlap, so space every send globally instead of bursting past that limit.
 */
const EMAIL_SPACING_MS = 110;
let emailQueue: Promise<void> = Promise.resolve();
let lastEmailAt = 0;

function scheduleEmailSend<T>(task: () => Promise<T>): Promise<T> {
  const run = emailQueue.then(async () => {
    const wait = Math.max(0, EMAIL_SPACING_MS - (Date.now() - lastEmailAt));
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      return await task();
    } finally {
      lastEmailAt = Date.now();
    }
  });
  emailQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** Sends one email through the Resend HTTP API. */
export async function sendEmail(message: EmailMessage): Promise<SendResult> {
  if (!config.mail.resendApiKey) {
    // eslint-disable-next-line no-console
    console.warn('[mail] RESEND_API_KEY is not set — email was not sent.');
    return { ok: false, error: 'Email delivery is not configured.' };
  }

  try {
    const response = await scheduleEmailSend(() =>
      fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.mail.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          from: config.mail.from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      }),
    );

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      // eslint-disable-next-line no-console
      console.error('[mail] Resend responded', response.status, body.slice(0, 500));
      return { ok: false, error: `Resend responded with ${response.status}.` };
    }

    return { ok: true };
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[mail] could not reach Resend:', (error as Error).message);
    return { ok: false, error: 'Could not reach the email service.' };
  }
}

/** Sends the verification link through the Resend HTTP API. */
export async function sendVerificationEmail(params: { to: string; name: string; url: string }): Promise<SendResult> {
  const { to, name, url } = params;
  return sendEmail({
    to,
    subject: 'Verify your CampusNotes email address',
    html: renderVerificationHtml(name, url),
    text: renderVerificationText(name, url),
  });
}

export interface NotificationEmail {
  to: string;
  subject: string;
  heading: string;
  intro: string;
  lines: string[];
  ctaLabel: string;
  ctaUrl: string;
}

/** Sends a new-note or new-announcement notification. */
export async function sendNotificationEmail(message: NotificationEmail): Promise<SendResult> {
  const safeHeading = escapeHtml(message.heading);
  const safeIntro = escapeHtml(message.intro);
  const safeCtaUrl = escapeHtml(message.ctaUrl);
  const manageUrl = escapeHtml(`${config.appUrl}/profile#notifications`);
  const paragraphs = message.lines
    .filter((line) => line.trim().length > 0)
    .map((line) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${escapeHtml(line)}</p>`)
    .join('\n');

  const html = emailShell(`
    <h1 style="margin:24px 0 12px;font-size:24px;line-height:1.25;color:#241a3d;">${safeHeading}</h1>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.6;">${safeIntro}</p>
    ${paragraphs}
    <p style="margin:24px 0 28px;">
      <a href="${safeCtaUrl}" style="display:inline-block;padding:13px 26px;border-radius:10px;background:#7c3aed;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">
        ${escapeHtml(message.ctaLabel)}
      </a>
    </p>
    <p style="margin:0 0 20px;font-size:12px;line-height:1.6;word-break:break-all;color:#6b6480;">
      If the button does not work, open <a href="${safeCtaUrl}" style="color:#7c3aed;">${safeCtaUrl}</a>
    </p>
    <hr style="border:0;border-top:1px solid #ece6f8;margin:0 0 20px;" />
    <p style="margin:0;font-size:12px;line-height:1.6;color:#6b6480;">
      You are receiving this because you enabled notifications on CampusNotes.
      <a href="${manageUrl}" style="color:#7c3aed;">Manage or turn them off</a>.
    </p>
  `);

  const text = [
    message.heading,
    '',
    message.intro,
    ...message.lines.filter((line) => line.trim().length > 0),
    '',
    `${message.ctaLabel}: ${message.ctaUrl}`,
    '',
    `Manage notifications: ${config.appUrl}/profile#notifications`,
  ].join('\n');

  return sendEmail({
    to: message.to,
    subject: message.subject,
    html,
    text,
  });
}
