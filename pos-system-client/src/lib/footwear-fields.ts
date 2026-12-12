import * as yup from 'yup';

const optionalText = () =>
  yup
    .string()
    .nullable()
    .transform((value: unknown) => (value === undefined || value === '' ? null : value))
    .notRequired()
    .default(null);

export const footwearFields = {
  size: optionalText(),
  color: optionalText(),
  model: optionalText(),
};
