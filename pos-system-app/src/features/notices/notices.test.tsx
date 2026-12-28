import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const SWITCH = 'Avisarme por correo de lo que debo y lo que me deben';
const ADDRESS = ME.user.email;

async function openApp() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
}

async function openProfile() {
  await openApp();
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Mi perfil/ }));
}

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

const noticeRequests = () => api.requests.filter((request) => request.includes('/api/v1/me/'));

const needsConfirmation = () => {
  api.confirmation = { email: ADDRESS, verified: false, sent: true, available: true, needsConfirmation: true, stoppedBy: null };
};

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  api.notices = { dueNoticeEnabled: true, email: ADDRESS, available: true };
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('el interruptor de Avisos en Mi perfil', () => {
  it('muestra el interruptor encendido con lo que explica la tarjeta', async () => {
    await openProfile();

    expect(await screen.findByText('Avisos')).toBeTruthy();
    expect(await screen.findByRole('switch', { name: SWITCH }, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole('switch', { name: SWITCH, checked: true })).toBeTruthy();
    expect(
      screen.getByText('A las 7:00 a. m., cuando una cuota vence en 3 días, hoy o ayer, o una venta a crédito venció ayer, y cada lunes si algo sigue vencido. Apaga todo el aviso. Solo cambia el tuyo.'),
    ).toBeTruthy();
  });

  it('lo muestra apagado cuando el propietario ya lo apagó', async () => {
    api.notices = { ...api.notices, dueNoticeEnabled: false };

    await openProfile();

    expect(await screen.findByRole('switch', { name: SWITCH, checked: false })).toBeTruthy();
  });

  it('apagarlo manda un solo cambio sin Idempotency-Key y queda apagado al volver', async () => {
    await openProfile();
    await fireEvent(await screen.findByRole('switch', { name: SWITCH }), 'valueChange', false);

    await waitFor(() => expect(screen.getByRole('switch', { name: SWITCH, checked: false })).toBeTruthy());
    expect(api.noticeWrites).toEqual([{ body: { dueNoticeEnabled: false }, key: null }]);
    expect(api.notices.dueNoticeEnabled).toBe(false);
    expect(screen.queryByText('No se pudo guardar')).toBeNull();
  });

  it('volver a encenderlo manda el cambio contrario', async () => {
    api.notices = { ...api.notices, dueNoticeEnabled: false };
    await openProfile();

    await fireEvent(await screen.findByRole('switch', { name: SWITCH }), 'valueChange', true);

    await waitFor(() => expect(screen.getByRole('switch', { name: SWITCH, checked: true })).toBeTruthy());
    expect(api.noticeWrites.map((write) => write.body)).toEqual([{ dueNoticeEnabled: true }]);
  });

  it('mientras guarda muestra el valor nuevo y no deja tocarlo', async () => {
    await openProfile();
    const toggle = await screen.findByRole('switch', { name: SWITCH });
    api.delayMs = 800;

    await fireEvent(toggle, 'valueChange', false);

    expect(await screen.findByRole('switch', { name: SWITCH, checked: false, disabled: true })).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('switch', { name: SWITCH, checked: false, disabled: false })).toBeTruthy(), { timeout: 4000 });
  });

  it('sin conexión vuelve como estaba y lo dice', async () => {
    await openProfile();
    const toggle = await screen.findByRole('switch', { name: SWITCH });
    api.offlinePaths.add('/api/v1/me/notice-preferences');

    await fireEvent(toggle, 'valueChange', false);

    expect(await screen.findByText('No se pudo guardar')).toBeTruthy();
    expect(screen.getByText('Revisa tu conexión. El aviso sigue encendido.')).toBeTruthy();
    expect(screen.getByRole('switch', { name: SWITCH, checked: true, disabled: false })).toBeTruthy();
  });

  it('si el servidor lo rechaza, vuelve como estaba y dice cómo quedó, también apagado', async () => {
    api.notices = { ...api.notices, dueNoticeEnabled: false };
    api.failNoticeWrite = true;
    await openProfile();

    await fireEvent(await screen.findByRole('switch', { name: SWITCH }), 'valueChange', true);

    expect(await screen.findByText('Revisa tu conexión. El aviso sigue apagado.')).toBeTruthy();
    expect(screen.getByRole('switch', { name: SWITCH, checked: false })).toBeTruthy();
  });

  it('tocar el interruptor otra vez después del error quita el aviso y vuelve a guardar', async () => {
    api.failNoticeWrite = true;
    await openProfile();
    await fireEvent(await screen.findByRole('switch', { name: SWITCH }), 'valueChange', false);
    await screen.findByText('No se pudo guardar');

    api.failNoticeWrite = false;
    await fireEvent(screen.getByRole('switch', { name: SWITCH }), 'valueChange', false);

    await waitFor(() => expect(screen.queryByText('No se pudo guardar')).toBeNull());
    expect(api.notices.dueNoticeEnabled).toBe(false);
  });

  it('sin llave de Resend no aparece la sección', async () => {
    api.notices = { ...api.notices, available: false };

    await openProfile();

    await screen.findByText('Asistentes conectados');
    await waitFor(() => expect(noticeRequests()).toContain('GET /api/v1/me/notice-preferences'));
    expect(screen.queryByText('Avisos')).toBeNull();
    expect(screen.queryByRole('switch', { name: SWITCH })).toBeNull();
  });

  it('el administrador no ve la sección ni la pide', async () => {
    api.role = 'ADMIN';
    api.store = { id: 'store-1', name: 'Sucursal Centro' };

    await openProfile();

    await screen.findByText('Asistentes conectados');
    expect(screen.queryByText('Avisos')).toBeNull();
    expect(noticeRequests()).toEqual([]);
  });

  it('si no carga, lo dice y Reintentar lo pide otra vez', async () => {
    api.offlinePaths.add('/api/v1/me/notice-preferences');
    await openProfile();
    expect(await screen.findByText('Avisos', {}, { timeout: 5000 })).toBeTruthy();
    const alert = await screen.findByText(/Revisa tu conexión e inténtalo de nuevo/);
    expect(alert).toBeTruthy();

    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await screen.findByRole('switch', { name: SWITCH, checked: true })).toBeTruthy();
  });
});

describe('el recordatorio de confirmar el correo en Mi perfil', () => {
  it('con el aviso encendido dice a qué correo salió el enlace y ofrece Reenviar', async () => {
    needsConfirmation();

    await openProfile();

    expect(await screen.findByText('Falta confirmar tu correo')).toBeTruthy();
    expect(screen.getByText(`Te enviamos el enlace a ${ADDRESS}. Hasta que lo abras no te llega el aviso.`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reenviar' })).toBeTruthy();
  });

  it('Reenviar pide un enlace nuevo, lo confirma y quita el botón', async () => {
    needsConfirmation();
    await openProfile();
    await screen.findByText('Falta confirmar tu correo');

    await press('Reenviar');

    expect(await screen.findByText(`Te enviamos un enlace nuevo a ${ADDRESS}. Dura 7 días.`)).toBeTruthy();
    expect(screen.getByText('Enlace enviado. Revisa también spam.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reenviar' })).toBeNull();
    expect(api.resendRequests).toEqual([{ key: null }]);
  });

  it('pasado el límite de intentos dice a qué hora puede pedir otro', async () => {
    needsConfirmation();
    api.resendRefusal = { status: 429, detail: 'Ya pediste varios enlaces. Busca el último en tu correo', retryAfter: 1800 };
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-25T21:10:00.000Z'));
    await openProfile();
    await screen.findByText('Falta confirmar tu correo');

    await press('Reenviar');

    expect(await screen.findByText('Ya pediste varios enlaces')).toBeTruthy();
    expect(screen.getByText(/^Podrás pedir otro a las 4:40\sp\.\sm\.$/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reenviar' })).toBeNull();
  });

  it('si POS no puede enviar ahora, dice el motivo y deja volver a intentar', async () => {
    needsConfirmation();
    api.resendRefusal = { status: 503, detail: 'No pudimos enviar el correo. Intenta de nuevo en unos minutos' };
    await openProfile();
    await screen.findByText('Falta confirmar tu correo');

    await press('Reenviar');

    expect(await screen.findByText('No pudimos enviar el correo. Intenta de nuevo en unos minutos')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reenviar' })).toBeTruthy();
  });

  it('con el aviso apagado no aparece', async () => {
    needsConfirmation();
    api.notices = { ...api.notices, dueNoticeEnabled: false };

    await openProfile();

    await screen.findByRole('switch', { name: SWITCH, checked: false });
    expect(screen.queryByText('Falta confirmar tu correo')).toBeNull();
  });

  it('apagar el aviso lo quita y encenderlo lo devuelve', async () => {
    needsConfirmation();
    await openProfile();
    await screen.findByText('Falta confirmar tu correo');

    await fireEvent(screen.getByRole('switch', { name: SWITCH }), 'valueChange', false);
    await waitFor(() => expect(screen.queryByText('Falta confirmar tu correo')).toBeNull());

    await fireEvent(screen.getByRole('switch', { name: SWITCH }), 'valueChange', true);
    expect(await screen.findByText('Falta confirmar tu correo')).toBeTruthy();
  });

  it.each([
    ['ya confirmado', { verified: true, sent: true, needsConfirmation: false }],
    ['sin ninguna confirmación enviada todavía', { verified: false, sent: false, needsConfirmation: false }],
  ])('%s no aparece', async (_name, fields) => {
    api.confirmation = { email: ADDRESS, available: true, stoppedBy: null, ...fields };

    await openProfile();

    await screen.findByRole('switch', { name: SWITCH });
    await waitFor(() => expect(noticeRequests()).toContain('GET /api/v1/me/email-confirmation'));
    expect(screen.queryByText('Falta confirmar tu correo')).toBeNull();
  });
});

describe('el recordatorio de confirmar el correo en Inicio', () => {
  it('aparece con el correo y Reenviar', async () => {
    needsConfirmation();

    await openApp();

    expect(await screen.findByText('Confirma tu correo')).toBeTruthy();
    expect(screen.getByText(`Para recibir el aviso de vencimientos, abre el enlace que te enviamos a ${ADDRESS}.`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reenviar' })).toBeTruthy();
  });

  it('Reenviar confirma que salió el enlace nuevo', async () => {
    needsConfirmation();
    await openApp();
    await screen.findByText('Confirma tu correo');

    await press('Reenviar');

    expect(await screen.findByText(`Te enviamos un enlace nuevo a ${ADDRESS}. Dura 7 días.`)).toBeTruthy();
    expect(screen.getByText('Enlace enviado.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reenviar' })).toBeNull();
    expect(api.resendRequests).toHaveLength(1);
  });

  it('pasado el límite de intentos dice cuándo volver a pedirlo', async () => {
    needsConfirmation();
    api.resendRefusal = { status: 429, detail: 'Ya pediste varios enlaces', retryAfter: 1800 };
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-25T21:10:00.000Z'));
    await openApp();
    await screen.findByText('Confirma tu correo');

    await press('Reenviar');

    expect(await screen.findByText(/^Ya pediste varios enlaces\. Podrás pedir otro a las 4:40\sp\.\sm\.$/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reenviar' })).toBeNull();
  });

  it('con el aviso apagado no aparece', async () => {
    needsConfirmation();
    api.notices = { ...api.notices, dueNoticeEnabled: false };

    await openApp();

    await screen.findByText('Alertas de stock');
    await waitFor(() => expect(noticeRequests()).toContain('GET /api/v1/me/notice-preferences'));
    expect(screen.queryByText('Confirma tu correo')).toBeNull();
  });

  it('sin llave de Resend no aparece', async () => {
    api.notices = { ...api.notices, available: false };
    api.confirmation = { email: ADDRESS, verified: false, sent: true, available: false, needsConfirmation: false, stoppedBy: null };

    await openApp();

    await screen.findByText('Alertas de stock');
    await waitFor(() => expect(noticeRequests()).toContain('GET /api/v1/me/email-confirmation'));
    expect(screen.queryByText('Confirma tu correo')).toBeNull();
  });

  it('con el correo confirmado no aparece', async () => {
    api.confirmation = { email: ADDRESS, verified: true, sent: true, available: true, needsConfirmation: false, stoppedBy: null };

    await openApp();

    await screen.findByText('Alertas de stock');
    await waitFor(() => expect(noticeRequests()).toContain('GET /api/v1/me/email-confirmation'));
    expect(screen.queryByText('Confirma tu correo')).toBeNull();
  });

  it('el administrador no lo ve ni lo pide', async () => {
    needsConfirmation();
    api.role = 'ADMIN';
    api.store = { id: 'store-1', name: 'Sucursal Centro' };

    await openApp();

    await screen.findByText('Alertas de stock');
    expect(screen.queryByText('Confirma tu correo')).toBeNull();
    expect(noticeRequests()).toEqual([]);
  });

  it('si no cargan los datos del recordatorio, Inicio sigue igual', async () => {
    api.offlinePaths.add('/api/v1/me/email-confirmation');

    await openApp();

    expect(await screen.findByText('Alertas de stock')).toBeTruthy();
    expect(screen.queryByText('Confirma tu correo')).toBeNull();
  });
});

describe('el correo que rebota, en Mi perfil', () => {
  const stopped = (stoppedBy: 'BOUNCE' | 'COMPLAINT' | 'SUPPRESSED') => {
    api.confirmation = { email: ADDRESS, verified: true, sent: true, available: true, needsConfirmation: false, stoppedBy };
  };

  it('con un rebote dice que el correo no llega y ofrece Intentar otra vez', async () => {
    stopped('BOUNCE');
    await openProfile();

    expect(await screen.findByText('Tu correo rebota')).toBeTruthy();
    expect(
      screen.getByText(`Los correos a ${ADDRESS} no llegan, así que dejamos de enviarte avisos. Revisa que la dirección exista.`),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Intentar otra vez' })).toBeTruthy();
    expect(screen.queryByText('Falta confirmar tu correo')).toBeNull();
  });

  it('si Resend suprimió la dirección dice lo mismo que con un rebote', async () => {
    stopped('SUPPRESSED');
    await openProfile();

    expect(await screen.findByText('Tu correo rebota')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Intentar otra vez' })).toBeTruthy();
  });

  it('con una queja dice que marcó un aviso como spam', async () => {
    stopped('COMPLAINT');
    await openProfile();

    expect(await screen.findByText('Marcaste un aviso como spam')).toBeTruthy();
    expect(screen.getByText('Por eso dejamos de escribirte. Si fue sin querer, toca «Intentar otra vez».')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Intentar otra vez' })).toBeTruthy();
  });

  it('Intentar otra vez pide una confirmación nueva sin Idempotency-Key y deja la franja de confirmar', async () => {
    stopped('BOUNCE');
    api.confirmationAfterResend = { email: ADDRESS, verified: false, sent: true, available: true, needsConfirmation: true, stoppedBy: null };
    await openProfile();
    await screen.findByText('Tu correo rebota');

    await press('Intentar otra vez');

    expect(await screen.findByText(`Te enviamos una confirmación nueva a ${ADDRESS}. Al abrirla vuelven los avisos.`)).toBeTruthy();
    expect(screen.getByText('Falta confirmar tu correo')).toBeTruthy();
    expect(screen.getByText('Confirmación enviada.')).toBeTruthy();
    expect(screen.queryByText('Tu correo rebota')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Intentar otra vez' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reenviar' })).toBeNull();
    expect(api.resendRequests).toEqual([{ key: null }]);
  });

  it('pasado el límite de intentos dice a qué hora volver a pedir y sigue la franja', async () => {
    stopped('BOUNCE');
    api.resendRefusal = { status: 429, detail: 'Ya pediste varios enlaces', retryAfter: 1800 };
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-25T21:10:00.000Z'));
    await openProfile();
    await screen.findByText('Tu correo rebota');

    await press('Intentar otra vez');

    expect(await screen.findByText(/^Ya pediste varios enlaces\. Podrás pedir otro a las 4:40\sp\.\sm\.$/)).toBeTruthy();
    expect(screen.getByText('Tu correo rebota')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Intentar otra vez' })).toBeNull();
  });

  it('si la confirmación no sale, dice el motivo y deja volver a intentar', async () => {
    stopped('COMPLAINT');
    api.resendRefusal = { status: 503, detail: 'No pudimos enviar el correo. Intenta de nuevo en unos minutos' };
    await openProfile();
    await screen.findByText('Marcaste un aviso como spam');

    await press('Intentar otra vez');

    expect(await screen.findByText('No pudimos enviar el correo. Intenta de nuevo en unos minutos')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Intentar otra vez' })).toBeTruthy();
  });

  it('con el aviso apagado no aparece', async () => {
    stopped('BOUNCE');
    api.notices = { ...api.notices, dueNoticeEnabled: false };
    await openProfile();

    expect(await screen.findByRole('switch', { name: SWITCH, checked: false })).toBeTruthy();
    expect(screen.queryByText('Tu correo rebota')).toBeNull();
  });

  it('Inicio no muestra ni la franja roja ni la de confirmar', async () => {
    stopped('BOUNCE');
    await openApp();

    await screen.findByText('Alertas de stock');
    await waitFor(() => expect(noticeRequests()).toContain('GET /api/v1/me/email-confirmation'));
    expect(screen.queryByText('Tu correo rebota')).toBeNull();
    expect(screen.queryByText('Confirma tu correo')).toBeNull();
  });
});
