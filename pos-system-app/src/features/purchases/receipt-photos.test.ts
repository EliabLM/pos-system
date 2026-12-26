import { describe, expect, it } from 'vitest';

import { sendReceipt, type ReceiptTarget } from './receipt-photos';

const targets: ReceiptTarget[] = [
  { purchaseId: 'pu-C-0214', paymentId: 'sp-1' },
  { purchaseId: 'pu-SI-1', paymentId: 'sp-2' },
];

function steps(failUpload = false, failLinkOn: string | null = null) {
  const calls: string[] = [];
  return {
    calls,
    steps: {
      upload: async (uri: string) => {
        calls.push(`upload ${uri}`);
        if (failUpload) throw new Error('sin señal');
        return 'o1/payment-receipts/a.webp';
      },
      link: async (key: string, target: ReceiptTarget) => {
        calls.push(`link ${key} ${target.paymentId}`);
        if (target.paymentId === failLinkOn) throw new Error('sin señal');
      },
    },
  };
}

describe('una foto para varios pagos', () => {
  it('se sube una sola vez y se asocia a cada pago del reparto', async () => {
    const run = steps();
    await sendReceipt({ uri: 'file:///recibo.jpg', key: null }, targets, run.steps, () => undefined);

    expect(run.calls).toEqual([
      'upload file:///recibo.jpg',
      'link o1/payment-receipts/a.webp sp-1',
      'link o1/payment-receipts/a.webp sp-2',
    ]);
  });

  it('si falla al asociar al segundo pago, la clave ya quedó recordada y no se sube otra vez', async () => {
    const run = steps(false, 'sp-2');
    let remembered: string | null = null;
    await expect(
      sendReceipt({ uri: 'file:///recibo.jpg', key: null }, targets, run.steps, (key) => (remembered = key)),
    ).rejects.toThrow('sin señal');
    expect(remembered).toBe('o1/payment-receipts/a.webp');

    const retry = steps();
    await sendReceipt({ uri: 'file:///recibo.jpg', key: remembered }, targets, retry.steps, () => undefined);
    expect(retry.calls.filter((call) => call.startsWith('upload'))).toEqual([]);
  });

  it('si no sube, no asocia nada', async () => {
    const run = steps(true);
    await expect(sendReceipt({ uri: 'file:///recibo.jpg', key: null }, targets, run.steps, () => undefined)).rejects.toThrow();
    expect(run.calls).toEqual(['upload file:///recibo.jpg']);
  });
});
