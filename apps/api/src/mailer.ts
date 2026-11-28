/** Injectable email sending (Req 10.9, 11.10). */
import nodemailer, { type Transporter } from 'nodemailer';
import type { SmtpConfig } from './config.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export interface MailLogger {
  info(obj: object, msg: string): void;
}

/** Used when SMTP is not configured: records that a mail would have been sent. */
export class LogMailer implements Mailer {
  constructor(private readonly logger: MailLogger) {}
  send(message: MailMessage): Promise<void> {
    this.logger.info(
      { to: message.to, subject: message.subject, text: message.text },
      'SMTP is not configured; email not sent',
    );
    return Promise.resolve();
  }
}

export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;
  constructor(private readonly config: SmtpConfig) {
    this.transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      ...(config.user !== undefined && config.password !== undefined
        ? { auth: { user: config.user, pass: config.password } }
        : {}),
    });
  }
  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.config.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
  }
}

export function createMailer(smtp: SmtpConfig | undefined, logger: MailLogger): Mailer {
  return smtp === undefined ? new LogMailer(logger) : new SmtpMailer(smtp);
}
