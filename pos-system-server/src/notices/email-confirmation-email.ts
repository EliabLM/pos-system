import { escapeHtml, type RenderedEmail } from './due-notice-email.js';

export interface EmailConfirmationEmailInput {
  organizationName: string;
  link: string;
}

const BUTTON = 'Confirmar mi correo';
const LASTS = 'El enlace dura 7 días. Puede seguir entrando a POS aunque no lo confirme.';
const NOT_YOURS = '¿No tiene cuenta en POS Ágil? Ignore este correo: no le enviaremos nada más.';

export function renderEmailConfirmationEmail({ organizationName, link }: EmailConfirmationEmailInput): RenderedEmail {
  const lead = 'POS Ágil le enviará a este correo el aviso de vencimientos de ';
  const rest = ': lo que debe a sus proveedores. Antes de enviarle cifras del negocio, confirme que este correo es suyo.';

  const text = [
    'Confirme su correo',
    '',
    `${lead}${organizationName}${rest}`,
    '',
    `${BUTTON}: ${link}`,
    '',
    LASTS,
    '',
    NOT_YOURS,
  ].join('\n');

  const html = [
    '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>',
    '<body style="margin:0;padding:16px;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#111827">',
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:28px">',
    '<p style="margin:0 0 20px;font-size:15px;font-weight:bold"><span style="display:inline-block;width:22px;height:22px;margin-right:8px;vertical-align:middle;background:#15803d;border-radius:5px"></span><span style="vertical-align:middle">POS Ágil</span></p>',
    '<h1 style="font-size:22px;line-height:1.3;margin:0 0 12px">Confirme su correo</h1>',
    `<p style="margin:0 0 24px">${escapeHtml(lead)}<strong>${escapeHtml(organizationName)}</strong>${escapeHtml(rest)}</p>`,
    `<p style="margin:0 0 16px"><a href="${escapeHtml(link)}" style="display:block;padding:14px 20px;background:#15803d;color:#ffffff;text-align:center;font-weight:bold;text-decoration:none;border-radius:8px">${BUTTON}</a></p>`,
    `<p style="margin:0 0 20px;font-size:13px;color:#4b5563">${escapeHtml(LASTS)}</p>`,
    `<p style="margin:0;font-size:12px;color:#4b5563">${escapeHtml(NOT_YOURS)}</p>`,
    '</div></body></html>',
  ].join('');

  return { subject: `Confirme su correo para el aviso de vencimientos de ${organizationName}`, text, html };
}
