import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EmailConfirmationReminder, type ReminderProps } from './email-confirmation-reminder';

Object.assign(globalThis, { React });

const text = (props: ReminderProps) =>
  renderToStaticMarkup(React.createElement(EmailConfirmationReminder, props))
    .replace(/<!-- -->/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const base: ReminderProps = {
  variant: 'panel',
  email: 'andres.gomez@ejemplo.com',
  outcome: { kind: 'idle' },
  pending: false,
  error: null,
  onResend: () => undefined,
};

test('en el Panel pide confirmar, dice a qué correo se envió y ofrece Reenviar', () => {
  assert.equal(
    text(base),
    'Confirma tu correo para recibir el aviso de vencimientos Te enviamos el enlace a andres.gomez@ejemplo.com. Si no lo encuentras, revisa spam o pide otro. Reenviar',
  );
});

test('en Mi perfil dice que falta confirmar y que hasta abrir el enlace no llega el aviso', () => {
  assert.equal(
    text({ ...base, variant: 'profile' }),
    'Falta confirmar tu correo Te enviamos el enlace a andres.gomez@ejemplo.com. Hasta que lo abras no te llega el aviso. Reenviar',
  );
});

test('al reenviar confirma que salió y quita el botón', () => {
  assert.equal(
    text({ ...base, outcome: { kind: 'sent' } }),
    'Confirma tu correo para recibir el aviso de vencimientos Te enviamos un enlace nuevo a andres.gomez@ejemplo.com. Dura 7 días.',
  );
  assert.equal(
    text({ ...base, variant: 'profile', outcome: { kind: 'sent' } }),
    'Falta confirmar tu correo Te enviamos un enlace nuevo a andres.gomez@ejemplo.com. Dura 7 días.',
  );
});

test('pasado el límite dice a qué hora volver a pedir', () => {
  const outcome = { kind: 'limit', retryAt: '4:40 p. m.' } as const;
  assert.equal(
    text({ ...base, outcome }),
    'Confirma tu correo para recibir el aviso de vencimientos Ya pediste varios enlaces. Podrás pedir otro a las 4:40 p. m.',
  );
  assert.equal(
    text({ ...base, variant: 'profile', outcome }),
    'Ya pediste varios enlaces Podrás pedir otro a las 4:40 p. m. Mientras tanto, busca el último en tu correo, también en spam.',
  );
});

test('pasado el límite sin hora conocida, pide esperar un rato', () => {
  assert.equal(
    text({ ...base, outcome: { kind: 'limit', retryAt: null } }),
    'Confirma tu correo para recibir el aviso de vencimientos Ya pediste varios enlaces. Podrás pedir otro en un rato.',
  );
});

test('mientras reenvía el botón queda deshabilitado y si falla lo dice sin quitarlo', () => {
  const pending = renderToStaticMarkup(React.createElement(EmailConfirmationReminder, { ...base, pending: true }));
  assert.match(pending, /<button[^>]*disabled/);
  assert.equal(
    text({ ...base, error: 'Los correos de POS no están activos todavía' }),
    'Confirma tu correo para recibir el aviso de vencimientos Te enviamos el enlace a andres.gomez@ejemplo.com. Si no lo encuentras, revisa spam o pide otro. Los correos de POS no están activos todavía Reenviar',
  );
});
