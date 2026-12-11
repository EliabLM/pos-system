/** Messages the auth rules answer with. No imports: the web forms use them too. */

export const INVALID_CREDENTIALS_MESSAGE = 'Correo electrónico o contraseña inválidos';

/**
 * `code` of a refused sign-in: its `message` is written for the user. The mobile
 * app reads it to tell those apart from Better Auth's own errors.
 */
export const SIGN_IN_DENIED_CODE = 'SIGN_IN_DENIED';

export const ALREADY_IN_ORGANIZATION_MESSAGE =
  'Ya perteneces a una organización. Una cuenta solo puede estar en una organización';

/** Accepting an invitation after a baja: only the owner can undo it. */
export const REMOVED_USER_MESSAGE =
  'Esta cuenta está dada de baja. Pide al propietario que la restaure antes de aceptar la invitación';

/** Accepting an invitation whose store was deactivated or deleted since. */
export const UNAVAILABLE_INVITATION_STORE_MESSAGE =
  'La tienda de esta invitación ya no está disponible. Pide al propietario una invitación nueva';
