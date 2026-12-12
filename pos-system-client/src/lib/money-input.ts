import type { NumericFormatProps } from 'react-number-format';

export const moneyInputProps = {
  thousandSeparator: '.',
  decimalSeparator: ',',
  allowedDecimalSeparators: [','],
  inputMode: 'decimal',
} satisfies NumericFormatProps;

export const moneyInputValue = (amount: number | null | undefined): number | '' => amount || '';
