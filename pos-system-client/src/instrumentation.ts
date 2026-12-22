import { assertApiEnv } from '@/lib/api/forward';

export function register() {
  assertApiEnv(process.env);
}
