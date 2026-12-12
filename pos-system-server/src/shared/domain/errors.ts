export interface InvalidField {
  field: string;
  message: string;
}

export class DomainError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 401 | 403 | 404 | 409 | 422 | 429 | 503,
  ) {
    super(message);
    this.name = this.constructor.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends DomainError {
  constructor(public readonly fields: InvalidField[]) {
    super('Revisa los campos indicados', 422);
  }
}

export class NotFoundError extends DomainError {
  constructor(message: string) {
    super(message, 404);
  }
}

export class ConflictError extends DomainError {
  constructor(message: string) {
    super(message, 409);
  }
}

export class UnavailableError extends DomainError {
  constructor(message: string) {
    super(message, 503);
  }
}

export class TooManyRequestsError extends DomainError {
  constructor(
    message: string,
    public readonly retryAfterSeconds: number,
  ) {
    super(message, 429);
  }
}
