import { Prisma } from '@/generated/prisma/client';

export const unitMeasureInclude = {
  _count: {
    select: {
      products: true,
      saleItems: true,
    },
  },
} satisfies Prisma.UnitMeasureInclude;

export const unitMeasureNotFound = () =>
  ({ status: 404, message: 'Unidad de medida no encontrada', data: null }) as const;
