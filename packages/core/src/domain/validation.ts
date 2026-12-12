import {
  AuthError,
  AuthErrorCode,
  type PasswordValidationResult,
  type PasswordRequirements
} from './validation-types.js';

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

export function validateEmail(
  email: string,
  options: {
    allowDisposable?: boolean;
    maxLength?: number;
  } = {}
): boolean {
  const { allowDisposable = false, maxLength = 254 } = options;

  if (!email || email.trim().length === 0) {
    throw new AuthError(
      AuthErrorCode.INVALID_EMAIL,
      'El correo electrónico no puede estar vacío'
    );
  }

  const normalizedEmail = email.toLowerCase().trim();

  if (normalizedEmail.length > maxLength) {
    throw new AuthError(
      AuthErrorCode.INVALID_EMAIL,
      `El correo electrónico no puede tener más de ${maxLength} caracteres`,
      { length: normalizedEmail.length }
    );
  }

  if (!EMAIL_REGEX.test(normalizedEmail)) {
    throw new AuthError(
      AuthErrorCode.INVALID_EMAIL,
      'Formato de correo electrónico inválido',
      { email: normalizedEmail }
    );
  }

  if (!allowDisposable) {
    const domain = normalizedEmail.split('@')[1];
    if (DISPOSABLE_EMAIL_DOMAINS.includes(domain)) {
      throw new AuthError(
        AuthErrorCode.INVALID_EMAIL,
        'No se permiten direcciones de correo electrónico desechables',
        { domain }
      );
    }
  }

  return true;
}

export function normalizeEmail(email: string): string {
  return email.toLowerCase().trim();
}

export function getEmailDomain(email: string): string {
  const normalized = normalizeEmail(email);
  const parts = normalized.split('@');
  return parts.length === 2 ? parts[1] : '';
}

const DEFAULT_PASSWORD_REQUIREMENTS: PasswordRequirements = {
  minLength: 8,
  requireUppercase: true,
  requireLowercase: true,
  requireNumber: true,
  requireSpecialChar: true,
};

const COMMON_PASSWORDS = [
  'password', 'password123', '123456', '12345678', 'qwerty',
  'abc123', 'monkey', '1234567', 'letmein', 'trustno1',
  'dragon', 'baseball', 'iloveyou', 'master', 'sunshine',
  'ashley', 'bailey', 'passw0rd', 'shadow', '123123',
  '654321', 'superman', 'qazwsx', 'michael', 'football',
];

export function validatePassword(
  password: string,
  requirements: Partial<PasswordRequirements> = {}
): PasswordValidationResult {
  const reqs = { ...DEFAULT_PASSWORD_REQUIREMENTS, ...requirements };
  const errors: string[] = [];

  if (!password || password.trim().length === 0) {
    return {
      valid: false,
      errors: ['La contraseña no puede estar vacía'],
    };
  }

  if (password.length < reqs.minLength) {
    errors.push(`La contraseña debe tener al menos ${reqs.minLength} caracteres`);
  }

  if (reqs.requireUppercase && !/[A-Z]/.test(password)) {
    errors.push('La contraseña debe contener al menos una letra mayúscula');
  }

  if (reqs.requireLowercase && !/[a-z]/.test(password)) {
    errors.push('La contraseña debe contener al menos una letra minúscula');
  }

  if (reqs.requireNumber && !/\d/.test(password)) {
    errors.push('La contraseña debe contener al menos un número');
  }

  if (reqs.requireSpecialChar && !/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
    errors.push('La contraseña debe contener al menos un carácter especial');
  }

  const lowerPassword = password.toLowerCase();
  if (COMMON_PASSWORDS.includes(lowerPassword)) {
    errors.push('Esta contraseña es muy común. Por favor elija una contraseña más única');
  }

  if (/(.)\1{3,}/.test(password)) {
    errors.push('La contraseña no puede contener caracteres repetitivos');
  }

  const strength = calculatePasswordStrength(password, errors.length === 0);

  return {
    valid: errors.length === 0,
    errors,
    strength,
  };
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function hasSequentialChars(password: string): boolean {
  const sequences = [
    'abcdefghijklmnopqrstuvwxyz',
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    '0123456789',
  ];

  for (const sequence of sequences) {
    for (let i = 0; i < sequence.length - 3; i++) {
      const substring = sequence.substring(i, i + 4);
      if (password.includes(substring)) {
        return true;
      }
      if (password.includes(substring.split('').reverse().join(''))) {
        return true;
      }
    }
  }

  return false;
}

function calculatePasswordStrength(
  password: string,
  passesValidation: boolean
): 'weak' | 'medium' | 'strong' | 'very-strong' {
  if (!passesValidation) {
    return 'weak';
  }

  let score = 0;

  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (password.length >= 16) score++;

  if (/[a-z]/.test(password)) score++;
  if (/[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) score++;

  const uniqueChars = new Set(password).size;
  if (uniqueChars >= password.length * 0.6) score++;
  if (password.length >= 20) score++;

  if (score >= 8) return 'very-strong';
  if (score >= 6) return 'strong';
  if (score >= 4) return 'medium';
  return 'weak';
}

export function getPasswordSuggestions(password: string): string[] {
  const suggestions: string[] = [];

  if (password.length < 12) {
    suggestions.push('Considere hacer su contraseña de al menos 12 caracteres');
  }

  if (!/[A-Z]/.test(password)) {
    suggestions.push('Agregue letras mayúsculas para mejor seguridad');
  }

  if (!/[a-z]/.test(password)) {
    suggestions.push('Agregue letras minúsculas para mejor seguridad');
  }

  if (!/\d/.test(password)) {
    suggestions.push('Agregue números para mejor seguridad');
  }

  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
    suggestions.push('Agregue caracteres especiales para mejor seguridad');
  }

  if (COMMON_PASSWORDS.includes(password.toLowerCase())) {
    suggestions.push('Evite contraseñas comunes. Use una combinación única');
  }

  const uniqueChars = new Set(password).size;
  if (uniqueChars < password.length * 0.5) {
    suggestions.push('Use una mayor variedad de caracteres');
  }

  return suggestions;
}

export function verifyPasswordMatch(
  password: string,
  confirmPassword: string
): boolean {
  if (password !== confirmPassword) {
    throw new AuthError(
      AuthErrorCode.PASSWORD_MISMATCH,
      'Las contraseñas no coinciden'
    );
  }

  return true;
}

export function validatePasswordComplete(
  password: string,
  confirmPassword: string,
  requirements?: Partial<PasswordRequirements>
): PasswordValidationResult {
  verifyPasswordMatch(password, confirmPassword);

  const result = validatePassword(password, requirements);

  if (!result.valid) {
    throw new AuthError(
      AuthErrorCode.WEAK_PASSWORD,
      result.errors[0] || 'La contraseña no cumple con los requisitos de seguridad',
      { errors: result.errors }
    );
  }

  return result;
}

export function estimateCrackTime(password: string): string {
  let charSpace = 0;
  if (/[a-z]/.test(password)) charSpace += 26;
  if (/[A-Z]/.test(password)) charSpace += 26;
  if (/\d/.test(password)) charSpace += 10;
  if (/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) charSpace += 32;

  const combinations = Math.pow(charSpace, password.length);

  const attemptsPerSecond = 1_000_000_000_000;
  const secondsToCrack = combinations / attemptsPerSecond;

  const minutes = secondsToCrack / 60;
  const hours = minutes / 60;
  const days = hours / 24;
  const years = days / 365;

  if (years > 1000) return '1000+ años';
  if (years > 100) return '100+ años';
  if (years > 1) return `${Math.floor(years)} años`;
  if (days > 1) return `${Math.floor(days)} días`;
  if (hours > 1) return `${Math.floor(hours)} horas`;
  if (minutes > 1) return `${Math.floor(minutes)} minutos`;
  return 'menos de un minuto';
}
