import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../config/env.js";
import { logger } from "./logger.js";
import { renderEmail, type EmailKind } from "./emailTemplates.js";

let transporter: Transporter | null = null;
export const devOutbox: { to: string; subject: string; text: string; html: string }[] = [];

export function mailConfigured() {
  const e = env();
  return Boolean(process.env.BREVO_API_KEY || (e.SMTP_HOST && e.SMTP_USER && e.SMTP_PASSWORD));
}

// Plain address for HTTP providers: accepts "you@x.com" or "Name <you@x.com>".
function senderEmail() {
  const e = env();
  const raw = e.SMTP_FROM || e.APP_EMAIL;
  const m = raw.match(/<([^>]+)>/);
  return (m ? m[1]! : raw).trim();
}

function getTransport() {
  if (transporter) return transporter;
  const e = env();
  transporter = nodemailer.createTransport({
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    secure: e.SMTP_SECURE || e.SMTP_PORT === 465,
    auth: { user: e.SMTP_USER, pass: e.SMTP_PASSWORD },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15000
  });
  return transporter;
}

export async function sendEmail(to: string, kind: EmailKind, locale: "en" | "fr", data: Record<string, string>) {
  const e = env();
  const message = renderEmail(kind, locale, data);
  if (!mailConfigured()) {
    if (e.NODE_ENV === "production") {
      logger.error({ kind }, "SMTP is not configured; email not sent");
      return false;
    }
    devOutbox.push({ to, ...message });
    if (devOutbox.length > 200) devOutbox.shift();
    logger.info({ to, subject: message.subject, text: message.text }, "development email (SMTP not configured)");
    return true;
  }
  try {
    const brevoKey = process.env.BREVO_API_KEY;
    if (brevoKey) {
      // HTTPS (port 443) API: works on hosts that block outbound SMTP ports.
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": brevoKey, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          sender: { name: e.APP_NAME, email: senderEmail() },
          to: [{ email: to }],
          subject: message.subject,
          htmlContent: message.html,
          textContent: message.text
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        const detail = (await res.text().catch(() => "")).slice(0, 300);
        throw new Error(`Brevo API ${res.status} ${detail}`);
      }
      return true;
    }
    await getTransport().sendMail({
      from: `"${e.APP_NAME}" <${e.SMTP_FROM || e.SMTP_USER}>`,
      to,
      subject: message.subject,
      text: message.text,
      html: message.html
    });
    return true;
  } catch (err) {
    logger.error({ kind, err: (err as Error).message }, "email delivery failed");
    return false;
  }
          }
