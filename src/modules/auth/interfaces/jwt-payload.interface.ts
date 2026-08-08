/**
 * What a token actually carries.
 *
 * Only the subject, plus the issued and expiry times the library adds. Role and
 * department are deliberately absent.
 *
 * Putting them in the token would make it a second source of truth that goes
 * stale the moment a user changes department or is deactivated, and the
 * permission rules read exactly those two fields. Leaving them out means there
 * is one answer to "what is this user allowed to do", and it is the database
 * row, read fresh on every request. That costs one primary key lookup, which is
 * a good trade for never acting on a permission the user no longer holds.
 */
export interface JwtPayload {
  /** The user's id. */
  sub: string;

  /** Issued at, in seconds since the epoch. Added by the signing library. */
  iat?: number;

  /** Expires at, in seconds since the epoch. Added by the signing library. */
  exp?: number;
}
