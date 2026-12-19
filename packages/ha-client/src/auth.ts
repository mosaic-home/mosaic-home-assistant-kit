import { HaError } from './errors.ts';
import { parseJsonBody, type HttpTransport } from './http.ts';

export interface OAuthClient {
  clientId: string;
  redirectUri: string;
}

export interface Tokens {
  /** `oauth` tokens refresh themselves; `llat` (long-lived access token) never expires. */
  kind: 'oauth' | 'llat';
  accessToken: string;
  refreshToken: string | null;
  /** Epoch ms when the access token expires; null for long-lived tokens. */
  expiresAt: number | null;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  token_type: string;
}

export function authorizeUrl(baseUrl: string, client: OAuthClient, state: string, codeChallenge?: string): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: client.clientId,
    redirect_uri: client.redirectUri,
    state,
  });
  if (codeChallenge) {
    params.set('code_challenge', codeChallenge);
    params.set('code_challenge_method', 'S256');
  }
  return `${baseUrl}/auth/authorize?${params.toString()}`;
}

/**
 * Whether HA supports PKCE (2026.10+). Older HA rejects `code_challenge` and newer HA rejects a
 * stray `code_verifier`, so PKCE is only used when the server advertises it.
 */
export async function supportsPkce(http: HttpTransport, baseUrl: string): Promise<boolean> {
  try {
    const response = await http({ method: 'GET', url: `${baseUrl}/.well-known/oauth-authorization-server`, timeoutMs: 8_000 });
    if (response.status !== 200) return false;
    const body = parseJsonBody<{ code_challenge_methods_supported?: string[] }>(response);
    return body.code_challenge_methods_supported?.includes('S256') ?? false;
  } catch {
    return false;
  }
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A PKCE verifier and its S256 challenge (RFC 7636). */
export async function createPkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

/** True when a navigation is the OAuth redirect for this client (and so must not be loaded). */
export function isRedirect(url: string, client: OAuthClient): boolean {
  try {
    const target = new URL(url);
    const expected = new URL(client.redirectUri);
    return target.origin === expected.origin && target.pathname === expected.pathname;
  } catch {
    return false;
  }
}

/** Reads the authorisation code from the redirect, checking state to stop forged callbacks. */
export function parseRedirect(url: string, client: OAuthClient, expectedState: string): string {
  if (!isRedirect(url, client)) throw new HaError('protocol', 'Not a login redirect');
  const params = new URL(url).searchParams;
  const error = params.get('error');
  if (error) throw new HaError('auth', params.get('error_description') ?? error);
  if (params.get('state') !== expectedState) throw new HaError('auth', 'Login state mismatch, please try again');
  const code = params.get('code');
  if (!code) throw new HaError('auth', 'Home Assistant did not return a login code');
  return code;
}

async function tokenRequest(
  http: HttpTransport,
  baseUrl: string,
  form: Record<string, string>,
  now: number,
  previousRefresh: string | null,
): Promise<Tokens> {
  const response = await http({ method: 'POST', url: `${baseUrl}/auth/token`, form, timeoutMs: 15_000 });
  if (response.status === 400 || response.status === 401 || response.status === 403) {
    // Only HA's own OAuth errors mean the login is gone. A proxy or firewall in front of a remote
    // address can answer 4xx too; that is a connection problem, not a sign-out.
    let body: { error?: string; error_description?: string } = {};
    try {
      body = parseJsonBody<{ error?: string; error_description?: string }>(response);
    } catch {
      // Not JSON: not from HA's token endpoint.
    }
    if (body.error === 'invalid_grant' || body.error === 'access_denied' || body.error === 'invalid_client') {
      throw new HaError('auth', body.error_description || 'Your session has ended. Please log in again.', body.error);
    }
    throw new HaError('network', `Home Assistant answered HTTP ${response.status}`);
  }
  if (response.status !== 200) {
    throw new HaError('network', `Home Assistant answered HTTP ${response.status}`);
  }
  const body = parseJsonBody<TokenResponse>(response);
  if (!body.access_token) throw new HaError('protocol', 'Token response had no access token');
  return {
    kind: 'oauth',
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? previousRefresh,
    expiresAt: now + body.expires_in * 1000,
  };
}

export function exchangeCode(
  http: HttpTransport,
  baseUrl: string,
  client: OAuthClient,
  code: string,
  now = Date.now(),
  codeVerifier?: string,
): Promise<Tokens> {
  const form: Record<string, string> = { grant_type: 'authorization_code', code, client_id: client.clientId };
  if (codeVerifier) form.code_verifier = codeVerifier;
  return tokenRequest(http, baseUrl, form, now, null);
}

export function refreshTokens(
  http: HttpTransport,
  baseUrl: string,
  client: OAuthClient,
  refreshToken: string,
  now = Date.now(),
): Promise<Tokens> {
  return tokenRequest(
    http,
    baseUrl,
    { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: client.clientId },
    now,
    refreshToken,
  );
}

/** Revokes the refresh token (and so every access token minted from it). Best effort. */
export async function revokeTokens(http: HttpTransport, baseUrl: string, refreshToken: string): Promise<void> {
  const response = await http({ method: 'POST', url: `${baseUrl}/auth/revoke`, form: { token: refreshToken } });
  if (response.status === 404 || response.status === 405) {
    // Older HA only knows the form on the token endpoint.
    await http({ method: 'POST', url: `${baseUrl}/auth/token`, form: { action: 'revoke', token: refreshToken } });
  }
}

export function longLivedTokens(token: string): Tokens {
  return { kind: 'llat', accessToken: token.trim(), refreshToken: null, expiresAt: null };
}

export interface TokenManagerOptions {
  http: HttpTransport;
  client: OAuthClient;
  tokens: Tokens;
  /** The base URL currently in use; the same token is valid on every URL of an instance. */
  baseUrl: () => string;
  /** Persist refreshed tokens. */
  onTokens?: (tokens: Tokens) => void;
  /** Refresh this long before expiry. */
  refreshMarginMs?: number;
  now?: () => number;
  /**
   * Whether a rejected login at this address means the login is really over. A shared local name
   * (homeassistant.local) or private IP can reach a different Home Assistant away from home; there
   * the answer is "not this server", not "signed out". Defaults to true.
   */
  trustAuthFailure?: (baseUrl: string) => boolean;
  /** A rejected login that was not trusted: the caller should stop using that address. */
  onUntrustedAuthFailure?: (baseUrl: string) => void;
}

/**
 * Hands out a valid access token, refreshing shortly before expiry. Concurrent callers share one
 * refresh. A rejected refresh token marks the manager revoked; every later call fails with `auth`.
 */
export class TokenManager {
  private tokens: Tokens;
  private inflight: Promise<string> | null = null;
  private revokedError: HaError | null = null;
  private readonly options: TokenManagerOptions;

  constructor(options: TokenManagerOptions) {
    this.options = options;
    this.tokens = options.tokens;
  }

  get current(): Tokens {
    return this.tokens;
  }

  get revoked(): boolean {
    return this.revokedError !== null;
  }

  /** Milliseconds until a refresh is due, or null for tokens that never expire. */
  msUntilRefresh(): number | null {
    if (this.tokens.expiresAt === null) return null;
    const now = this.options.now?.() ?? Date.now();
    return Math.max(0, this.tokens.expiresAt - (this.options.refreshMarginMs ?? 60_000) - now);
  }

  async accessToken(force = false): Promise<string> {
    if (this.revokedError) throw this.revokedError;
    if (!force && this.msUntilRefresh() !== 0) return this.tokens.accessToken;
    if (this.tokens.kind === 'llat') return this.tokens.accessToken;
    if (!this.tokens.refreshToken) throw new HaError('auth', 'Your session has ended. Please log in again.');
    if (!this.inflight) {
      const refreshToken = this.tokens.refreshToken;
      const baseUrl = this.options.baseUrl();
      this.inflight = refreshTokens(
        this.options.http,
        baseUrl,
        this.options.client,
        refreshToken,
        this.options.now?.() ?? Date.now(),
      )
        .then((tokens) => {
          this.tokens = tokens;
          this.options.onTokens?.(tokens);
          return tokens.accessToken;
        })
        .catch((error: unknown) => {
          if (error instanceof HaError && error.kind === 'auth') {
            if (this.options.trustAuthFailure?.(baseUrl) === false) {
              this.options.onUntrustedAuthFailure?.(baseUrl);
              throw new HaError('network', 'A different Home Assistant answered at this address');
            }
            this.revokedError = error;
          }
          throw error;
        })
        .finally(() => {
          this.inflight = null;
        });
    }
    return this.inflight;
  }

  /** Called when HA rejects the token on the socket: refresh once, and if that fails it is over. */
  async onRejected(): Promise<string> {
    if (this.tokens.kind === 'llat') {
      this.revokedError = new HaError(
        'auth',
        'The access token was rejected. It may have been deleted in Home Assistant.',
      );
      throw this.revokedError;
    }
    return this.accessToken(true);
  }
}
