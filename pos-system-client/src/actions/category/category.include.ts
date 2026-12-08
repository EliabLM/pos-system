import { Prisma } from '@/generated/prisma/client';

export const categoryInclude = {
  _count: { select: { products: true } },
} satisfies Prisma.CategoryInclude;

export const categoryNotFound = () =>
  ({ status: 404, message: 'Categoría no encontrada', data: null }) as const;
