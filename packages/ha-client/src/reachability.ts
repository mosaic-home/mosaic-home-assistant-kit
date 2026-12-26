import { HaError } from './errors.ts';
import type { HttpTransport } from './http.ts';
import { isLocalHost, isNabuCasaUrl } from './urls.ts';

export type UrlKind = 'internal' | 'setup' | 'external' | 'cloud';

export interface CandidateUrl {
  url: string;
  kind: UrlKind;
}

export interface ReachableUrl extends CandidateUrl {
  /** Measured round trip in ms. */
  latencyMs: number;
  /** True when the address only works at home. */
  local: boolean;
}

/**
 * Answers whether HA answers at `baseUrl`. Uses the public login-providers endpoint: a request HA
 * rejects (such as `/api/` without a token) counts as a failed login there, raises a "Login attempt
 * failed" notification and can get the phone's address banned.
 */
export async function probe(http: HttpTransport, baseUrl: string, timeoutMs: number): Promise<number> {
  const started = Date.now();
  // The transport's own timeouts do not cover everything (a slow DNS lookup of a .local name away
  // from home); never wait longer than asked.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const response = await Promise.race([
    http({ method: 'GET', url: `${baseUrl}/auth/providers`, timeoutMs }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new HaError('timeout', `No answer from ${baseUrl}`)), timeoutMs + 250);
    }),
  ]).finally(() => clearTimeout(timer));
  if (response.status !== 200 || !isProviders(response.body)) {
    throw new HaError('network', `Unexpected HTTP ${response.status} from ${baseUrl}`);
  }
  return Date.now() - started;
}

function isProviders(body: unknown): boolean {
  let value = body;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return false;
    }
  }
  // Older releases answer with the list itself.
  return Array.isArray(value) || (typeof value === 'object' && value !== null && Array.isArray((value as { providers?: unknown }).providers));
}

const PRIORITY: Record<UrlKind, number> = { internal: 0, setup: 1, external: 2, cloud: 3 };

export function isLocalUrl(url: string): boolean {
  try {
    return isLocalHost(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** Orders and de-duplicates the URLs known for an instance: home addresses first. */
export function candidateUrls(urls: Partial<Record<UrlKind, string | null>>): CandidateUrl[] {
  const seen = new Set<string>();
  const out: CandidateUrl[] = [];
  const entries = (Object.entries(urls) as [UrlKind, string | null | undefined][])
    .filter((entry): entry is [UrlKind, string] => Boolean(entry[1]))
    .map(([kind, url]) => ({ kind, url: url.replace(/\/+$/, '') }));
  entries.sort((a, b) => {
    const localA = isLocalUrl(a.url) ? 0 : 1;
    const localB = isLocalUrl(b.url) ? 0 : 1;
    return localA - localB || PRIORITY[a.kind] - PRIORITY[b.kind];
  });
  for (const entry of entries) {
    if (seen.has(entry.url)) continue;
    seen.add(entry.url);
    out.push(entry);
  }
  return out;
}

export interface ResolveOptions {
  localTimeoutMs?: number;
  remoteTimeoutMs?: number;
}

/**
 * Probes every known URL at once and picks the best that answers: any home address beats a remote
 * one, so a remote answer is only used once every home probe has failed.
 */
export async function resolveReachableUrl(
  http: HttpTransport,
  candidates: CandidateUrl[],
  options: ResolveOptions = {},
): Promise<ReachableUrl> {
  if (!candidates.length) throw new HaError('network', 'No address is known for this Home Assistant');
  const localTimeout = options.localTimeoutMs ?? 1_500;
  const remoteTimeout = options.remoteTimeoutMs ?? 8_000;
  const attempts = candidates.map((candidate) => {
    const local = isLocalUrl(candidate.url) || candidate.kind === 'internal';
    return probe(http, candidate.url, local ? localTimeout : remoteTimeout).then(
      (latencyMs) => ({ ...candidate, latencyMs, local }) as ReachableUrl,
    );
  });

  return new Promise<ReachableUrl>((resolve, reject) => {
    const results: (ReachableUrl | null | undefined)[] = candidates.map(() => undefined);
    const errors: HaError[] = [];
    const settleIfDecided = () => {
      // Walk in priority order: take the first success whose betters have all failed.
      for (const result of results) {
        if (result === undefined) return;
        if (result) {
          resolve(result);
          return;
        }
      }
      reject(
        errors.find((e) => e.kind !== 'network' && e.kind !== 'timeout') ??
          new HaError('network', 'Home Assistant is not reachable from here'),
      );
    };
    attempts.forEach((attempt, index) => {
      attempt
        .then((value) => {
          results[index] = value;
          settleIfDecided();
        })
        .catch((error: unknown) => {
          results[index] = null;
          errors.push(error instanceof HaError ? error : new HaError('network', String(error)));
          settleIfDecided();
        });
    });
  });
}

/** Plain http (and so ws) to an address outside the home network: readable on the way. */
export function isUnencryptedRemote(url: string): boolean {
  return /^(http|ws):\/\//i.test(url) && describeUrl(url) !== 'home';
}

/**
 * The addresses in `urls` that are unencrypted outside the home network (see {@link isUnencryptedRemote}), as
 * given, each once: the one typed at sign-in first, then the external, internal and cloud ones. Text that is no
 * address is left out.
 */
export function unencryptedRemoteUrls(urls: Partial<Record<UrlKind, string | null>>): string[] {
  const out: string[] = [];
  for (const kind of ['setup', 'external', 'internal', 'cloud'] as const) {
    const url = urls[kind];
    if (url && !out.includes(url) && httpsVersion(url) && isUnencryptedRemote(url)) out.push(url);
  }
  return out;
}

/**
 * The same host and port over https, without path, query or user info. A default port stays the default
 * (80 becomes 443). Empty when `url` is not an http, https, ws or wss address.
 */
export function httpsVersion(url: string): string {
  try {
    const parsed = new URL(url);
    return /^(https?|wss?):$/.test(parsed.protocol) && parsed.host ? `https://${parsed.host}` : '';
  } catch {
    return '';
  }
}

export function describeUrl(url: string): 'home' | 'nabu-casa' | 'remote' {
  if (isLocalUrl(url)) return 'home';
  return isNabuCasaUrl(url) ? 'nabu-casa' : 'remote';
}

/**
 * Probes all `urls` at once and returns the first, in the given order, where Home Assistant answers;
 * a later URL wins only once every earlier one has failed.
 */
export async function firstReachable(http: HttpTransport, urls: string[], timeoutMs = 6_000): Promise<string> {
  if (!urls.length) throw new HaError('network', 'No address to try');
  const results: (boolean | undefined)[] = urls.map(() => undefined);
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const decide = () => {
      if (settled) return;
      for (let i = 0; i < urls.length; i++) {
        if (results[i] === undefined) return;
        if (results[i]) {
          settled = true;
          resolve(urls[i]!);
          return;
        }
      }
      settled = true;
      reject(new HaError('network', 'Home Assistant did not answer at that address'));
    };
    urls.forEach((url, i) => {
      probe(http, url, timeoutMs).then(
        () => {
          results[i] = true;
          decide();
        },
        () => {
          results[i] = false;
          decide();
        },
      );
    });
  });
}
