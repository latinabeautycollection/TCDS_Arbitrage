import { AuthApiError } from '../services/authApi';

/**
 * Maps a failed Face ID / passkey enrollment to an AuthApiError the screen can act on.
 * - The phone refuses to create a passkey it already holds for this account (the server's excludeCredentials matched):
 *   browsers report this as InvalidStateError. Face ID sign-in already works on this phone, so this is not a failure.
 *   Typical cause: the browser's site data (device key, "Face ID offered" flag) was cleared, but the iCloud passkey survived.
 * - A dismissed or timed-out Face ID prompt is NotAllowedError (or AbortError): a cancellation, not a fault.
 * Everything else keeps the existing PASSKEY_ENROLLMENT_FAILED.
 */
export function passkeyEnrollmentError(error: unknown): AuthApiError {
  if (error instanceof AuthApiError) return error;
  const name = error && typeof error === 'object' && 'name' in error ? String((error as { name: unknown }).name) : '';
  if (name === 'InvalidStateError') {
    return new AuthApiError(409, { error: { code: 'PASSKEY_ALREADY_ON_DEVICE', message: 'A passkey for this account is already saved on this device.' } });
  }
  if (name === 'NotAllowedError' || name === 'AbortError') {
    return new AuthApiError(499, { error: { code: 'PASSKEY_CANCELLED', message: 'Face ID setup was cancelled or timed out.' } });
  }
  return new AuthApiError(409, { error: { code: 'PASSKEY_ENROLLMENT_FAILED', message: 'Passkey enrollment could not be completed.' } });
}
