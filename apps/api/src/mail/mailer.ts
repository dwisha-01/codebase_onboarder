import nodemailer from 'nodemailer';
import type { Config } from '../config.js';
import type { Logger } from '../logger.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  /** "smtp" sends real email; "console" prints messages to the server log (development). */
  readonly kind: 'smtp' | 'console';
  send(message: MailMessage): Promise<void>;
}

/** SMTP when SMTP_HOST is set (Gmail app password, Resend, Brevo, ...); otherwise the log. */
export function createMailer(config: Config, logger: Logger): Mailer {
  const smtp = config.mail.smtp;
  if (!smtp) {
    return {
      kind: 'console',
      async send(message) {
        // Development fallback: the link is shown where the developer can see it.
        logger.warn(
          { to: message.to, subject: message.subject },
          `Email is not set up (SMTP_HOST is empty), so here is the message instead:\n\n${message.text}\n`,
        );
      },
    };
  }
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass ?? '' } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  return {
    kind: 'smtp',
    async send(message) {
      await transport.sendMail({ from: config.mail.from, ...message });
    },
  };
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function passwordResetEmail(
  name: string,
  link: string,
  minutes: number,
): MailMessage & { to: '' } {
  const text = [
    `Hi ${name},`,
    '',
    'Someone (hopefully you) asked to reset the password of your Codebase Onboarder account.',
    `Open this link to choose a new password. It works once, for ${minutes} minutes:`,
    '',
    link,
    '',
    'If you did not ask for this, ignore this email; your password stays the same.',
  ].join('\n');
  const html = `<p>Hi ${escapeHtml(name)},</p>
<p>Someone (hopefully you) asked to reset the password of your Codebase Onboarder account.</p>
<p><a href="${escapeHtml(link)}">Choose a new password</a>. The link works once, for ${minutes} minutes.</p>
<p>If you did not ask for this, ignore this email; your password stays the same.</p>`;
  return { to: '', subject: 'Reset your Codebase Onboarder password', text, html };
}
