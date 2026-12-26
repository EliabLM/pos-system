import { describe, expect, it } from 'vitest';
import type { Actor } from '@pos/core/actor-error';
import { recordLoanPayment, updateLoanPayment } from '@pos/core/loan-payments';
import type { Prisma } from '@pos/core/prisma/client';

const owner: Actor = { userId: 'u', organizationId: 'o', role: 'OWNER', storeId: null };
const untouched = {} as unknown as Prisma.TransactionClient;
const loanId = '01900000-0000-7000-8000-000000000001';
const base = { amount: 20_000, paymentMethodId: '01900000-0000-7000-8000-000000000002' };

describe('los intereses de un pago se validan en el núcleo, antes de tocar la base', () => {
  it.each([
    ['negativos', -1, 'Los intereses no pueden ser negativos'],
    ['con más de dos decimales', 3_333.333, 'Los intereses admiten como mucho dos decimales'],
    ['que no son un número', Number.NaN, 'Los intereses no pueden ser negativos'],
  ])('rechaza intereses %s al registrar y al corregir', async (_case, interest, message) => {
    await expect(recordLoanPayment(untouched, owner, loanId, { ...base, interest })).rejects.toMatchObject({ message });
    await expect(updateLoanPayment(untouched, owner, loanId, loanId, { interest })).rejects.toMatchObject({ message });
  });
});
