import type { Href } from 'expo-router';

import type { Me } from '@pos/dto-types';

export interface MoreSection {
  key: string;
  title: string;
  description?: string;
  href: Href;
  roles: readonly Me['role'][];
}

export const BUSINESS_SECTIONS: readonly MoreSection[] = [
  { key: 'audit', title: 'Bitácora del negocio', description: 'Lo que pasó en tu negocio', href: '/audit', roles: ['OWNER'] },
];

export const sectionsFor = (sections: readonly MoreSection[], role: Me['role'] | undefined) =>
  role ? sections.filter((section) => section.roles.includes(role)) : [];
