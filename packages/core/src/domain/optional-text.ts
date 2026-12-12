export function blankToNull<Value extends string | null | undefined>(value: Value): Value | null {
  return typeof value === 'string' && value.trim() === '' ? null : value;
}
