export const TAMANOS = {
  laptop: { width: 1366, height: 800 },
  celular: { width: 390, height: 844 },
};

export const USUARIOS = {
  propietario: { correo: 'propietario@pos.test', clave: 'Propietario123!' },
  administrador: { correo: 'administrador@pos.test', clave: 'Administrador123!' },
  turno: { correo: 'turno@pos.test', clave: 'Turno123!' },
  conflict: { correo: 'conflict@pos.test', clave: 'Conflict123!' },
  lock: { correo: 'lock@pos.test', clave: 'Lock123!' },
  trash: { correo: 'trash@pos.test', clave: 'Trash123!' },
  'aislamiento-propietario': { correo: 'propietario.isolation@pos.test', clave: 'Propietario123!' },
  'aislamiento-administrador': { correo: 'administrador.isolation@pos.test', clave: 'Administrador123!' },
};

export function slug(texto) {
  const limpio = String(texto)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (limpio === '') throw new Error('El nombre de la pantalla no tiene letras ni números.');
  return limpio;
}

export function nombreCaptura(pantalla, tamano) {
  const medida = TAMANOS[tamano];
  if (!medida) throw new Error(`Tamaño desconocido: ${tamano}. Usa ${Object.keys(TAMANOS).join(' o ')}.`);
  return `${slug(pantalla)}-${tamano}-${medida.width}.png`;
}

const LECTURA = /^\s*(select|with|table|values|explain|show)\b/i;

export function esConsultaDeLectura(sql) {
  return LECTURA.test(sql);
}
