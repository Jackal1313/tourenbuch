/**
 * E-Mail-Versand per SMTP (lokal Mailpit, in Produktion z. B. Resend SMTP).
 */
import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "./env";

let transporter: Transporter | undefined;

/** SMTP-Optionen, auch vom Auth.js-Nodemailer-Provider genutzt. */
export function smtpOptions() {
  const e = env();
  return {
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    secure: e.SMTP_SECURE,
    auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD ?? "" } : undefined,
  };
}

function getTransporter(): Transporter {
  transporter ??= nodemailer.createTransport(smtpOptions());
  return transporter;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export async function sendMail(msg: MailMessage): Promise<void> {
  const result = await getTransporter().sendMail({ from: env().EMAIL_FROM, ...msg });
  const failed = [...(result.rejected ?? []), ...(result.pending ?? [])];
  if (failed.length) throw new Error(`E-Mail konnte nicht zugestellt werden an: ${failed.join(", ")}`);
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Einfaches, einheitliches HTML-Layout fuer System-Mails mit einem Button. */
export function renderActionMail(opts: { heading: string; intro: string; buttonLabel: string; url: string; footer?: string }) {
  const { heading, intro, buttonLabel, url, footer } = opts;
  const html = `<!doctype html><html lang="de"><body style="margin:0;background:#F7F4EE;font-family:Inter,Segoe UI,Arial,sans-serif;color:#1E2422">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 0"><tr><td align="center">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border-radius:12px;padding:32px">
<tr><td style="font-family:Georgia,serif;font-size:22px;color:#1F4D3A;padding-bottom:16px">Tourenbuch</td></tr>
<tr><td style="font-size:18px;font-weight:600;padding-bottom:8px">${escapeHtml(heading)}</td></tr>
<tr><td style="font-size:15px;line-height:1.5;padding-bottom:24px">${escapeHtml(intro)}</td></tr>
<tr><td style="padding-bottom:24px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#1F4D3A;color:#F7F4EE;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${escapeHtml(buttonLabel)}</a></td></tr>
<tr><td style="font-size:13px;color:#5B6670;line-height:1.5">${escapeHtml(footer ?? "Falls du diese E-Mail nicht erwartet hast, kannst du sie ignorieren.")}</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${heading}\n\n${intro}\n\n${buttonLabel}: ${url}\n\n${footer ?? "Falls du diese E-Mail nicht erwartet hast, kannst du sie ignorieren."}\n`;
  return { html, text };
}
