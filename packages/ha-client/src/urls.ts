import { HaError } from './errors.ts';

/**
 * Normalises what a person typed into a base URL: adds a scheme, drops paths and trailing
 * slashes, and adds HA's default port for bare local hosts. A host typed without a scheme gets
 * https, unless it is a local one (see {@link isLocalHost}); http is used only for those and when
 * the person typed it. Throws a `protocol` HaError when the input cannot be a URL.
 */
export function normaliseBaseUrl(input: string): string {
  const text = input.trim();
  if (!text) throw new HaError('protocol', 'Enter an address');
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  const parse = (value: string): URL => {
    try {
      return new URL(value);
    } catch {
      throw new HaError('protocol', 'That does not look like an address');
    }
  };
  let url = parse(hasScheme ? text : `https://${text}`);
  // Judge the host as the URL parser reads it, so user info or odd notations cannot mislead.
  if (!hasScheme && isLocalHost(url.hostname)) url = parse(`http://${text}`);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new HaError('protocol', 'Use an http or https address');
  }
  if (!hasScheme && !url.port && url.protocol === 'http:') {
    url.port = '8123';
  }
  return `${url.protocol}//${url.host}`;
}

/**
 * True for hosts that only make sense on a home network: `localhost` and other single-label names,
 * `.local`, `.lan` and `.home.arpa` names, IPv4 loopback, private (RFC 1918) and link-local
 * addresses, and IPv6 loopback, unique-local (fc00::/7) and link-local (fe80::/10) addresses.
 * Everything else, documentation ranges included, counts as public.
 */
export function isLocalHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return false;
  if (h.includes(':')) return isLocalIpv6(h);
  const v4 = parseIpv4(h);
  if (v4) return isLocalIpv4(v4);
  if (/^[\d.]+$/.test(h)) return false;
  // Single-label names such as "homeassistant" only resolve on a LAN.
  if (!h.includes('.')) return true;
  return h.endsWith('.local') || h.endsWith('.lan') || h === 'home.arpa' || h.endsWith('.home.arpa');
}

function parseIpv4(h: string): [number, number, number, number] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return null;
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] as [number, number, number, number];
  return octets.every((o) => o <= 255) ? octets : null;
}

function isLocalIpv4([a, b]: [number, number, number, number]): boolean {
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

function isLocalIpv6(h: string): boolean {
  if (h === '::1') return true;
  // IPv4-mapped (::ffff:a.b.c.d, or ::ffff:hhhh:hhhh as the URL parser writes it) follows the IPv4 rules.
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(h);
  if (dotted) {
    const v4 = parseIpv4(dotted[1] ?? '');
    return v4 ? isLocalIpv4(v4) : false;
  }
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h);
  if (hex) {
    const hi = parseInt(hex[1] ?? '', 16);
    const lo = parseInt(hex[2] ?? '', 16);
    return isLocalIpv4([hi >> 8, hi & 255, lo >> 8, lo & 255]);
  }
  const first = /^([0-9a-f]{1,4}):/.exec(h);
  if (!first) return false;
  const group = parseInt(first[1] ?? '', 16);
  return (group & 0xfe00) === 0xfc00 || (group & 0xffc0) === 0xfe80;
}

export function isNabuCasaUrl(url: string): boolean {
  try {
    return new URL(url).hostname.endsWith('.ui.nabu.casa');
  } catch {
    return false;
  }
}

export function websocketUrl(baseUrl: string): string {
  const url = new URL(baseUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/api/websocket';
  return url.toString();
}

/** Resolves a path HA returned (e.g. a TTS proxy URL) against the base URL in use. */
export function absoluteUrl(baseUrl: string, pathOrUrl: string): string {
  return new URL(pathOrUrl, `${baseUrl}/`).toString();
}

export function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

/**
 * Resolves a path or URL that Home Assistant handed out (a picture, an audio link, a redirect target)
 * against the address in use, or null when it cannot be resolved. A relative path lands on the base;
 * an absolute or scheme-relative URL keeps its own host.
 */
export function resolveAgainstBase(baseUrl: string, pathOrUrl: string): string | null {
  if (!baseUrl || !pathOrUrl) return null;
  try {
    return new URL(pathOrUrl, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`).toString();
  } catch {
    return null;
  }
}

function effectivePort(url: URL): string {
  return url.port || (url.protocol === 'https:' ? '443' : '80');
}

function trimTrailingSlashes(path: string): string {
  return path.replace(/\/+$/, '');
}

/**
 * True when `url` points into the Home Assistant at `baseUrl`: same scheme, same host (compared
 * case-insensitively, as the whole host, never as a prefix) and the same effective port, no user info,
 * and a path under the base path. The only test to pass before a bearer token is attached to a request
 * for a URL that Home Assistant or an entity attribute supplied.
 */
export function isWithinBase(baseUrl: string, url: string): boolean {
  let base: URL;
  let target: URL;
  try {
    base = new URL(baseUrl);
    target = new URL(url);
  } catch {
    return false;
  }
  if (base.protocol !== 'http:' && base.protocol !== 'https:') return false;
  if (target.protocol !== base.protocol) return false;
  if (target.username || target.password) return false;
  if (target.hostname !== base.hostname) return false;
  if (effectivePort(target) !== effectivePort(base)) return false;
  const basePath = trimTrailingSlashes(base.pathname);
  if (!basePath) return true;
  const path = target.pathname;
  return path === basePath || path.startsWith(`${basePath}/`);
}

/**
 * Every base URL a typed address could mean, most likely first. A scheme or port the person typed
 * is respected; otherwise a local host is tried over http and https, with and without HA's default
 * port 8123, and any other host over https only: http for a public host needs `http://` typed.
 * Paths, query strings, whitespace and a trailing slash are ignored, so a pasted dashboard link works.
 */
export function candidateBaseUrls(input: string): string[] {
  const text = input.trim().replace(/\s+/g, '');
  if (!text) throw new HaError('protocol', 'Enter an address');
  const explicitScheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(text)?.[1]?.toLowerCase();
  if (explicitScheme && explicitScheme !== 'http' && explicitScheme !== 'https') {
    throw new HaError('protocol', 'Use an http or https address');
  }
  let url: URL;
  try {
    url = new URL(explicitScheme ? text : `http://${text}`);
  } catch {
    throw new HaError('protocol', 'That does not look like an address');
  }
  if (!url.hostname) throw new HaError('protocol', 'That does not look like an address');
  const host = url.hostname.includes(':') && !url.hostname.startsWith('[') ? `[${url.hostname}]` : url.hostname;
  const explicitPort = url.port || (/:\d+$/.test(url.host) ? url.port : '');
  const local = isLocalHost(url.hostname);
  const schemes = explicitScheme ? [explicitScheme] : local ? ['http', 'https'] : ['https'];
  const ports = explicitPort ? [explicitPort] : local ? ['8123', ''] : ['', '8123'];
  const out: string[] = [];
  for (const scheme of schemes) {
    for (const port of ports) {
      const candidate = `${scheme}://${host.toLowerCase()}${port ? `:${port}` : ''}`;
      if (!out.includes(candidate)) out.push(candidate);
    }
  }
  return out;
}
