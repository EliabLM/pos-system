import * as yup from 'yup';
import { validatePassword } from '@pos/core/validation';

export const registerSchema = yup.object({
  name: yup
    .string()
    .required('El nombre es requerido')
    .min(3, 'El nombre debe tener al menos 3 caracteres')
    .max(100, 'El nombre no puede tener más de 100 caracteres')
    .matches(
      /^[a-zA-ZáéíóúÁÉÍÓÚñÑ\s]+$/,
      'El nombre solo puede contener letras'
    ),
  email: yup
    .string()
    .required('El email es requerido')
    .email('Ingresa un email válido'),
  password: yup
    .string()
    .required('La contraseña es requerida')
    .test('password-rules', (value, context) => {
      const result = validatePassword(value);
      return result.valid || context.createError({ message: result.errors[0] });
    }),
  confirmPassword: yup
    .string()
    .required('Confirma tu contraseña')
    .oneOf([yup.ref('password')], 'Las contraseñas no coinciden'),
});

export type RegisterFormData = yup.InferType<typeof registerSchema>;
