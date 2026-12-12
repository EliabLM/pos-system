import { assertAuthEnv } from '@pos/core/auth/env';

export function register() {
  assertAuthEnv(process.env);
}
