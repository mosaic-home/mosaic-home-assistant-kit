/** Errors raised by ha-client. Callers branch on `kind`, never on message text. */
export type HaErrorKind =
  /** The token was rejected or the refresh token was revoked: the user must log in again. */
  | 'auth'
  /** Network failure, DNS, TLS or the socket closed. Retrying later may work. */
  | 'network'
  /** No response within the deadline. */
  | 'timeout'
  /** HA answered the command with an error result. `code` carries HA's error code. */
  | 'command'
  /** The server does not support the command (older HA or missing integration). */
  | 'unsupported'
  /** The user lacks permission (non-admin). */
  | 'forbidden'
  /** The run was cancelled by the caller. */
  | 'cancelled'
  /** Malformed input or response. */
  | 'protocol';

export class HaError extends Error {
  readonly kind: HaErrorKind;
  readonly code: string | undefined;

  constructor(kind: HaErrorKind, message: string, code?: string) {
    super(message);
    this.name = 'HaError';
    this.kind = kind;
    this.code = code;
  }
}

export function isHaError(error: unknown, kind?: HaErrorKind): error is HaError {
  return error instanceof HaError && (kind === undefined || error.kind === kind);
}

/** Maps a WebSocket command error code onto an error kind. */
export function commandError(code: string, message: string): HaError {
  switch (code) {
    case 'unknown_command':
      return new HaError('unsupported', message, code);
    case 'unauthorized':
      return new HaError('forbidden', message, code);
    case 'timeout':
      return new HaError('timeout', message, code);
    default:
      return new HaError('command', message, code);
  }
}
