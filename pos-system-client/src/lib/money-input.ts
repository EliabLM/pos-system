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

/**
 * `value` of a money field whose state cannot hold "empty" (a plain number, or a
 * form that restores its default). Without it, erasing the field brings back a
 * figure with the caret before it, and "25.000" is stored as 250.000 (#263).
 * Zero is shown as the empty field; a typed "0" stays on screen.
 */
export const moneyInputValue = (amount: number | null | undefined): number | '' => amount || '';
