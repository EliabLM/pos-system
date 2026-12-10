/**
 * A blank optional field is stored as `null`: forms send `''`, and values under
 * a unique index per organization (tax id, email) would collide otherwise.
 * `undefined` stays: the field was not sent.
 */
export function blankToNull<Value extends string | null | undefined>(value: Value): Value | null {
  return typeof value === 'string' && value.trim() === '' ? null : value;
}
