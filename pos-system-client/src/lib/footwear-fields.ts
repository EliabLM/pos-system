import * as yup from 'yup';

const optionalText = () =>
  yup
    .string()
    .nullable()
    .transform((value: unknown) => (value === undefined || value === '' ? null : value))
    .notRequired()
    .default(null);

// Optional footwear attributes: missing or empty values are stored as null.
export const footwearFields = {
  size: optionalText(),
  color: optionalText(),
  model: optionalText(),
};
