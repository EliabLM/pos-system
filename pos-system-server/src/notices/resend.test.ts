import { describe, expect, it } from 'vitest';
import { EmailSendError } from './email-sender.js';
import { createResendSender, emailSenderFromEnv, RESEND_URL } from './resend.js';

const message = {
  to: 'propietaria@ejemplo.test',
  subject: 'Tienda La Esquina: 1 cuota por vencer',
  html: '<p>Hola</p>',
  text: 'Hola',
  idempotencyKey: 'notice-delivery/0193f0a1-0000-7000-8000-000000000001',
};

const recording = (status: number, body: unknown) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof globalThis.fetch;
  return { calls, fetch };
};

describe('envío por Resend', () => {
  it('sin llave configurada no hay con qué enviar', () => {
    expect(emailSenderFromEnv({})).toBeNull();
    expect(emailSenderFromEnv({ RESEND_API_KEY: '   ' })).toBeNull();
    expect(emailSenderFromEnv({ RESEND_API_KEY: 're_prueba' })).not.toBeNull();
  });

  it('manda la clave de idempotencia de la fila, el remitente de POS, las dos versiones y la etiqueta de POS', async () => {
    const { calls, fetch } = recording(200, { id: 'resend-1' });
    const sender = createResendSender({ apiKey: 're_prueba', fetch });
    await expect(sender.send(message)).resolves.toEqual({ id: 'resend-1' });
    expect(calls).toHaveLength(1);
    const [{ url, init }] = calls as [{ url: string; init: RequestInit }];
    expect(url).toBe(RESEND_URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      authorization: 'Bearer re_prueba',
      'idempotency-key': message.idempotencyKey,
    });
    expect(JSON.parse(String(init.body))).toEqual({
      from: 'POS Ágil <no-responder@posagil.com>',
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
      tags: [{ name: 'app', value: 'pos' }],
    });
  });

  it('con cabeceras las manda tal cual, para la baja con un clic', async () => {
    const { calls, fetch } = recording(200, { id: 'resend-3' });
    const headers = { 'List-Unsubscribe': '<https://pos.ejemplo.test/api/v1/notice-unsubscribe?token=a.b.c>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
    await createResendSender({ apiKey: 're_prueba', fetch }).send({ ...message, headers });
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ headers });
  });

  it('con RESEND_API_URL el envío va a esa dirección y no a Resend', async () => {
    const { calls, fetch } = recording(200, { id: 'resend-2' });
    const sender = createResendSender({ apiKey: 'llave-de-prueba', url: 'http://127.0.0.1:9/emails', fetch });
    await sender.send(message);
    expect(calls.map((call) => call.url)).toEqual(['http://127.0.0.1:9/emails']);
    expect(emailSenderFromEnv({ RESEND_API_KEY: 'llave-de-prueba', RESEND_API_URL: 'http://127.0.0.1:9/emails' })).not.toBeNull();
  });

  it('una respuesta de error falla con su estado y sin el correo en el mensaje', async () => {
    const { fetch } = recording(422, { message: `Invalid to: ${message.to}` });
    const failure = await createResendSender({ apiKey: 're_prueba', fetch }).send(message).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(EmailSendError);
    expect((failure as EmailSendError).status).toBe(422);
    expect((failure as EmailSendError).message).not.toContain(message.to);
  });
});
