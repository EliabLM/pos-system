import { EmailSendError, type EmailMessage, type EmailSender } from '../notices/email-sender.js';

export class FakeSender implements EmailSender {
  readonly attempts: EmailMessage[] = [];
  readonly outbox: EmailMessage[] = [];
  private readonly failures = new Map<string, number>();
  private readonly lostAnswers = new Map<string, number>();

  constructor(private readonly delayMs = 5) {}

  failFor(email: string, times: number): void {
    this.failures.set(email, times);
  }

  loseAnswerFor(email: string, times: number): void {
    this.lostAnswers.set(email, times);
  }

  to(email: string): EmailMessage[] {
    return this.outbox.filter((message) => message.to === email);
  }

  triesFor(email: string): EmailMessage[] {
    return this.attempts.filter((message) => message.to === email);
  }

  async send(message: EmailMessage): Promise<{ id: string }> {
    this.attempts.push(message);
    await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    const left = this.failures.get(message.to) ?? 0;
    if (left > 0) {
      this.failures.set(message.to, left - 1);
      throw new EmailSendError(503);
    }
    const earlier = this.outbox.find((sent) => sent.idempotencyKey === message.idempotencyKey);
    if (earlier) {
      if (earlier.subject !== message.subject || earlier.text !== message.text || earlier.html !== message.html) {
        throw new EmailSendError(409);
      }
      return { id: `re-${message.idempotencyKey}` };
    }
    this.outbox.push(message);
    const lost = this.lostAnswers.get(message.to) ?? 0;
    if (lost > 0) {
      this.lostAnswers.set(message.to, lost - 1);
      throw new EmailSendError(null);
    }
    return { id: `fake-${this.outbox.length}` };
  }
}
