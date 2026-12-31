import { env } from '../config.js';

export async function sendOtpSms(phone: string, code: string): Promise<void> {
  if (!env.SMS_API_URL || !env.SMS_API_KEY || !env.SMS_SENDER_ID) {
    throw new Error('SMS gateway configuration is incomplete');
  }
  const message = `Your Bazarboss OTP is ${code}. Valid for 5 minutes. Do not share it.`;
  const res = await fetch(env.SMS_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: env.SMS_API_KEY,
      senderid: env.SMS_SENDER_ID,
      number: phone,
      message,
    }),
  });
  if (!res.ok) {
    throw new Error(`SMS gateway HTTP ${res.status}`);
  }
}
