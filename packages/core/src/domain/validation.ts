import { COMMON_PASSWORD_WORDS } from './common-passwords.js';

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const DISPOSABLE_EMAIL_DOMAINS = [
  'tempmail.com',
  'throwaway.email',
  'guerrillamail.com',
  '10minutemail.com',
  'mailinator.com',
  'maildrop.cc',
  'temp-mail.org',
];

const EMAIL_MAX_LENGTH = 254;

export class InvalidEmailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidEmailError';
  }
}

export function validateEmail(email: string): boolean {
  if (!email || email.trim().length === 0) {
    throw new InvalidEmailError('El correo electrónico no puede estar vacío');
  }

  const normalizedEmail = email.toLowerCase().trim();

  if (normalizedEmail.length > EMAIL_MAX_LENGTH) {
    throw new InvalidEmailError(`El correo electrónico no puede tener más de ${EMAIL_MAX_LENGTH} caracteres`);
  }

  if (!EMAIL_REGEX.test(normalizedEmail)) {
    throw new InvalidEmailError('Formato de correo electrónico inválido');
  }

  if (DISPOSABLE_EMAIL_DOMAINS.includes(normalizedEmail.split('@')[1])) {
    throw new InvalidEmailError('No se permiten direcciones de correo electrónico desechables');
  }

  return true;
}

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export interface PasswordValidationResult {
  valid: boolean;
  errors: string[];
}

const passwordWord = (password: string): string =>
  password
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/^\P{L}+|\P{L}+$/gu, '');

export function validatePassword(password: string): PasswordValidationResult {
  if (!password || password.trim().length === 0) {
    return { valid: false, errors: ['La contraseña no puede estar vacía'] };
  }

  if (password.length > PASSWORD_MAX_LENGTH) {
    return { valid: false, errors: [`La contraseña no puede tener más de ${PASSWORD_MAX_LENGTH} caracteres`] };
  }

  const errors: string[] = [];

  if (password.length < PASSWORD_MIN_LENGTH) {
    errors.push(`La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres`);
  }

  if (!/[A-Z]/.test(password)) {
    errors.push('La contraseña debe contener al menos una letra mayúscula');
  }

  if (!/[a-z]/.test(password)) {
    errors.push('La contraseña debe contener al menos una letra minúscula');
  }

  if (!/\d/.test(password)) {
    errors.push('La contraseña debe contener al menos un número');
  }

  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
    errors.push('La contraseña debe contener al menos un carácter especial');
  }

  if (COMMON_PASSWORD_WORDS.has(passwordWord(password))) {
    errors.push('La contraseña es muy común, aunque lleve números o símbolos. Elige una más difícil de adivinar');
  }

  if (/(.)\1{3,}/.test(password)) {
    errors.push('La contraseña no puede contener caracteres repetitivos');
  }

  return { valid: errors.length === 0, errors };
}
