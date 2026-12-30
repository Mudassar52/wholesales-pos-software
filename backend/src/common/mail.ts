import { ServiceUnavailableException } from '@nestjs/common';

/** Sends over HTTPS (Brevo), which works on hosts that block SMTP ports. */
export async function sendMail(to: string, subject: string, text: string) {
  const { BREVO_API_KEY, MAIL_FROM, MAIL_API_URL } = process.env;
  if (!BREVO_API_KEY || !MAIL_FROM) {
    throw new ServiceUnavailableException('Email service unavailable. Contact your administrator to change the password.');
  }
  const res = await fetch(MAIL_API_URL || 'https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': BREVO_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ sender: { email: MAIL_FROM }, to: [{ email: to }], subject, textContent: text }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new ServiceUnavailableException('Could not send email. Please retry later.');
}
