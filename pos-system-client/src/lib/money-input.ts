import type { NumericFormatProps } from 'react-number-format';

/**
 * Shared by every editable money field (`<NumericFormat {...moneyInputProps}>`):
 * a typed "." is a thousands mark, never the decimal one, so "25.000" is not read
 * as 25. `test/money-input-guard.test.mjs` fails if a money field skips it.
 */
export const moneyInputProps = {
  thousandSeparator: '.',
  decimalSeparator: ',',
  allowedDecimalSeparators: [','],
  // Phone keypad with the decimal comma.
  inputMode: 'decimal',
} satisfies NumericFormatProps;
