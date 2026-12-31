import nodemailer from 'nodemailer';
import { env } from '../config.js';

export async function sendOtpEmail(email: string, code: string): Promise<void> {
  if (!env.SMTP_HOST || !env.SMTP_PORT || !env.SMTP_USER || !env.SMTP_PASS || !env.SMTP_FROM) {
    throw new Error('SMTP configuration is incomplete');
  }
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    },
  });
  await transporter.sendMail({
    from: env.SMTP_FROM,
    to: email,
    subject: 'Bazarboss OTP Verification Code',
    text: `Your Bazarboss OTP is ${code}. Valid for 5 minutes. Do not share it.`,
  });
}
