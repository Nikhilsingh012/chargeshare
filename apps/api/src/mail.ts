import nodemailer, { type Transporter } from 'nodemailer';
import { config } from './config.js';

// SMTP availability decides whether OTP codes can really leave the server.
// Without it we log the code to the server console (dev preview fallback).
export const smtpConfigured = Boolean(config.SMTP_HOST && config.SMTP_USERNAME && config.SMTP_PASSWORD);

let transporter: Transporter | null = null;

if (smtpConfigured) {
  transporter = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_PORT === 465,
    auth: { user: config.SMTP_USERNAME, pass: config.SMTP_PASSWORD },
  });
}

export type MailResult = { sent: boolean; error?: string };

/** Sends the 6-digit password-reset OTP with ChargeShare branding. */
export async function sendPasswordResetOtp(email: string, code: string, minutesValid = 10): Promise<MailResult> {
  const subject = `ChargeShare password reset code: ${code}`;
  const html = `
<div style="background:#F7F9F6;padding:32px 0;font-family:'Segoe UI',Arial,sans-serif;">
  <div style="max-width:480px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;box-shadow:0 10px 30px rgba(23,43,37,.12);border:1px solid #E2E9E2;">
    <div style="background:#123D32;padding:24px 32px;color:#F7F9F6;">
      <div style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#7BD8B8;">ChargeShare</div>
      <div style="font-size:21px;font-weight:700;margin-top:6px;color:#FFFFFF;">Password reset code</div>
      <div style="font-size:13px;margin-top:4px;color:#A8C4B4;">A one-time code was requested for your account</div>
    </div>
    <div style="padding:32px;">
      <p style="margin:0 0 18px;color:#5B6B63;font-size:14px;line-height:1.6;">
        Use the one-time code below to set a new password. It works for
        <strong style="color:#172B25;">${minutesValid} minutes</strong> and can be used once.
      </p>
      <div style="text-align:center;margin:26px 0;">
        <div style="display:inline-block;background:#DCEBE3;border:2px dashed #123D32;border-radius:12px;padding:16px 30px;font-size:34px;font-weight:800;letter-spacing:.35em;color:#123D32;">${code}</div>
      </div>
      <p style="margin:0;color:#8A9790;font-size:12.5px;line-height:1.7;">
        Didn't request this? You can safely ignore this email — your password will not change.
      </p>
    </div>
    <div style="background:#F0F4EF;padding:16px 32px;color:#8A9790;font-size:11.5px;border-top:1px solid #E2E9E2;">
      ChargeShare · share your charger, charge anywhere
    </div>
  </div>
</div>`;
  const text = `ChargeShare password reset\n\nYour one-time code is: ${code}\nIt is valid for ${minutesValid} minutes. If you didn't request it, ignore this email.`;

  if (!transporter) {
    console.warn(`[mail] SMTP is not configured. Password-reset OTP for ${email}: ${code}`);
    return { sent: false, error: 'SMTP not configured.' };
  }
  try {
    await transporter.sendMail({
      from: config.SMTP_FROM ?? config.SMTP_USERNAME,
      to: email,
      subject,
      text,
      html,
    });
    return { sent: true };
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : String(reason);
    console.error(`[mail] Failed to send password-reset OTP to ${email}: ${message}`);
    console.warn(`[mail] Password-reset OTP for ${email} (delivery failed): ${code}`);
    return { sent: false, error: message };
  }
}
