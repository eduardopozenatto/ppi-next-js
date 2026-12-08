import { env } from '../config/env';

export async function sendSmsCode(phone: string, code: string): Promise<void> {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_PHONE_NUMBER: from } = env;
  if (!sid || !token || !from) throw new Error('Provedor SMS indisponível');

  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      To: `+55${phone}`,
      From: from,
      Body: `LabControl — Seu código de verificação é: ${code}. Válido por 15 minutos.`,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) throw new Error('Falha no envio do SMS');
}
