import { config } from '../config';

export interface SendResult {
  ok: boolean;
  error?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderHtml(name: string, url: string): string {
  const safeName = escapeHtml(name || 'there');
  const safeUrl = escapeHtml(url);
  const hours = config.emailVerification.ttlHours;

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
                <h1 style="margin:24px 0 12px;font-size:24px;line-height:1.25;color:#241a3d;">Verify your email address</h1>
                <p style="margin:0 0 12px;font-size:15px;line-height:1.6;">Hi ${safeName},</p>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.6;">
                  Welcome to OpenNote. Confirm this email address to activate your account and start sharing notes with your campus.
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
                  If you did not create an OpenNote account, you can safely ignore this email.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function renderText(name: string, url: string): string {
  return [
    `Hi ${name || 'there'},`,
    '',
    'Welcome to OpenNote. Confirm your email address to activate your account:',
    url,
    '',
    `This link expires in ${config.emailVerification.ttlHours} hour(s).`,
    'If you did not create an OpenNote account, you can ignore this email.',
  ].join('\n');
}

/** Sends the verification link through the Resend HTTP API. */
export async function sendVerificationEmail(params: { to: string; name: string; url: string }): Promise<SendResult> {
  const { to, name, url } = params;

  if (!config.mail.resendApiKey) {
    // eslint-disable-next-line no-console
    console.warn('[mail] RESEND_API_KEY is not set — verification email was not sent.');
    return { ok: false, error: 'Email delivery is not configured.' };
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.mail.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.mail.from,
        to: [to],
        subject: 'Verify your OpenNote email address',
        html: renderHtml(name, url),
        text: renderText(name, url),
      }),
    });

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
