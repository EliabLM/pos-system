export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
  headers?: Record<string, string>;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<{ id: string }>;
}

export class EmailSendError extends Error {
  readonly status: number | null;

  constructor(status: number | null) {
    super(status === null ? 'El proveedor de correo no respondió' : `El proveedor de correo respondió ${status}`);
    this.name = 'EmailSendError';
    this.status = status;
  }
}
