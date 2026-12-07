import * as yup from 'yup';
import { validatePassword } from '@/lib/auth/validation';

/**
 * Edit-user form. An empty password means "do not change it"; a new one follows
 * the registration rules, the same ones `updateUser` enforces on the server.
 */
export const editUserSchema = yup.object({
  name: yup
    .string()
    .min(3, 'Debe ingresar mínimo 3 caracteres')
    .required('El nombre es requerido'),
  email: yup
    .string()
    .email('Debe ingresar un email válido')
    .required('El email es requerido'),
  storeId: yup.string().nullable().notRequired().defined(),
  active: yup.bool().default(true),
  password: yup
    .string()
    .default('')
    .defined()
    .max(128, 'La contraseña no puede tener más de 128 caracteres')
    .test('password-rules', (value, context) => {
      if (!value) return true;
      const result = validatePassword(value);
      return result.valid || context.createError({ message: result.errors[0] });
    }),
  confirmPassword: yup
    .string()
    .default('')
    .defined()
    .oneOf([yup.ref('password')], 'Las contraseñas no coinciden'),
});

export type EditUserFormData = yup.InferType<typeof editUserSchema>;
