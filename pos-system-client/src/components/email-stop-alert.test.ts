import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EmailStopAlert, type EmailStopAlertProps } from './email-stop-alert';
import { EmailConfirmationReminder } from './email-confirmation-reminder';

Object.assign(globalThis, { React });

const flatten = (html: string) =>
  html
    .replace(/<!-- -->/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const text = (props: EmailStopAlertProps) => flatten(renderToStaticMarkup(React.createElement(EmailStopAlert, props)));

const base: EmailStopAlertProps = {
  reason: 'BOUNCE',
  email: 'andres.gomez@ejemplo.com',
  pending: false,
  error: null,
  onRetry: () => undefined,
};

test('con un rebote dice que el correo no llega, que dejamos de escribir y ofrece Intentar otra vez', () => {
  assert.equal(
    text(base),
    'Tu correo rebota Los correos a andres.gomez@ejemplo.com no llegan, así que dejamos de enviarte avisos. Revisa que la dirección exista y tenga espacio. Intentar otra vez',
  );
});

test('si Resend suprimió la dirección dice lo mismo que con un rebote', () => {
  assert.equal(text({ ...base, reason: 'SUPPRESSED' }), text(base));
});

test('con una queja dice que marcó un aviso como spam', () => {
  assert.equal(
    text({ ...base, reason: 'COMPLAINT' }),
    'Marcaste un aviso como spam Por eso dejamos de escribirte. Si fue sin querer, toca «Intentar otra vez» y confirma tu correo. Intentar otra vez',
  );
});

test('mientras pide la confirmación el botón queda deshabilitado y si falla lo dice sin quitarlo', () => {
  assert.match(renderToStaticMarkup(React.createElement(EmailStopAlert, { ...base, pending: true })), /<button[^>]*disabled/);
  assert.equal(
    text({ ...base, error: 'Podrás pedir otro a las 4:40 p. m.' }),
    'Tu correo rebota Los correos a andres.gomez@ejemplo.com no llegan, así que dejamos de enviarte avisos. Revisa que la dirección exista y tenga espacio. Podrás pedir otro a las 4:40 p. m. Intentar otra vez',
  );
});

test('después de Intentar otra vez queda la franja ámbar de la confirmación nueva, sin botón', () => {
  assert.equal(
    flatten(
      renderToStaticMarkup(
        React.createElement(EmailConfirmationReminder, {
          variant: 'profile',
          email: 'andres.gomez@ejemplo.com',
          outcome: { kind: 'reopened' },
          pending: false,
          error: null,
          onResend: () => undefined,
        }),
      ),
    ),
    'Falta confirmar tu correo Te enviamos una confirmación nueva a andres.gomez@ejemplo.com. Al abrirla vuelven los avisos.',
  );
});
