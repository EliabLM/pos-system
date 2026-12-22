import { newIdempotencyKey } from '@pos/api-client';

export class IdempotencyKeys {
  private attempt: { input: string; key: string } | null = null;

  keyFor(input: unknown): string {
    const serialized = JSON.stringify(input) ?? '';
    if (this.attempt?.input !== serialized) this.attempt = { input: serialized, key: newIdempotencyKey() };
    return this.attempt.key;
  }

  settle(): void {
    this.attempt = null;
  }
}
