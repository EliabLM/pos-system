/**
 * Origin of the API, without `/api/v1`. Expo puts the variable into the bundle,
 * so Metro has to be restarted after changing it.
 */
export const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://api.posagil.com';
