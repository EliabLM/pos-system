import { describe, expect, it } from 'vitest';
import { renderEmailConfirmationEmail } from './email-confirmation-email.js';

const link = 'https://pos.ejemplo.test/confirmar-correo?token=abc.def.ghi';

describe('correo Confirme su correo', () => {
  it('habla de usted, no trae cifras y lleva el enlace en las dos versiones', () => {
    const email = renderEmailConfirmationEmail({ organizationName: 'Comercializadora Andrés', link });
    expect(email.subject).toBe('Confirme su correo para el aviso de vencimientos de Comercializadora Andrés');
    expect(email.text).toBe(
      [
        'Confirme su correo',
        '',
        'POS Ágil le enviará a este correo el aviso de vencimientos de Comercializadora Andrés: lo que debe a sus proveedores. Antes de enviarle cifras del negocio, confirme que este correo es suyo.',
        '',
        `Confirmar mi correo: ${link}`,
        '',
        'El enlace dura 7 días. Puede seguir entrando a POS aunque no lo confirme.',
        '',
        '¿No tiene cuenta en POS Ágil? Ignore este correo: no le enviaremos nada más.',
      ].join('\n'),
    );
    expect(email.html).toContain('<h1');
    expect(email.html).toContain('Confirme su correo</h1>');
    expect(email.html).toContain('<strong>Comercializadora Andrés</strong>');
    expect(email.html).toContain(`href="${link}"`);
    expect(email.html).toContain('Confirmar mi correo</a>');
    expect(email.html).toContain('background:#15803d');
    expect(email.html).toContain('name="viewport"');
    for (const version of [email.subject, email.text, email.html]) expect(version).not.toMatch(/\$\s?\d/);
  });

  it('escapa en el HTML el nombre del negocio', () => {
    const email = renderEmailConfirmationEmail({ organizationName: 'Tienda <script>alert(1)</script> & "Cía"', link });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('Tienda &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Cía&quot;');
  });
});
