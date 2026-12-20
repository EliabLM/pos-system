import type { Href } from 'expo-router';

import type { Me } from '@pos/dto-types';

export interface MoreSection {
  key: string;
  title: string;
  description?: string;
  href: Href;
  roles: readonly Me['role'][];
}

export const SECTIONS: readonly MoreSection[] = [
  { key: 'profile', title: 'Mi perfil', description: 'Tus datos y cerrar sesión', href: '/profile', roles: ['OWNER', 'ADMIN'] },
  {
    key: 'assistants',
    title: 'Asistentes conectados',
    description: 'Los asistentes que pueden usar tu cuenta',
    href: '/assistants',
    roles: ['OWNER', 'ADMIN'],
  },
  { key: 'audit', title: 'Bitácora del negocio', description: 'Lo que pasó en tu negocio', href: '/audit', roles: ['OWNER'] },
];

export const sectionsFor = (sections: readonly MoreSection[], role: Me['role'] | undefined) =>
  role ? sections.filter((section) => section.roles.includes(role)) : [];
