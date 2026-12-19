import { HaError } from './errors.ts';

/**
 * Normalises what a person typed into a base URL: adds a scheme, drops paths and trailing
 * slashes, and adds HA's default port for bare local hosts. Throws a `protocol` HaError when the
 * input cannot be a URL.
 */
export function normaliseBaseUrl(input: string): string {
  let text = input.trim();
  if (!text) throw new HaError('protocol', 'Enter an address');
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  if (!hasScheme) {
    const hostPart = text.split('/')[0] ?? text;
    const local = isLocalHost(hostPart.replace(/:\d+$/, ''));
    text = `${local ? 'http' : 'https'}://${text}`;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new HaError('protocol', 'That does not look like an address');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new HaError('protocol', 'Use an http or https address');
  }
  if (!hasScheme && !url.port && url.protocol === 'http:' && isLocalHost(url.hostname)) {
    url.port = '8123';
  }
  return `${url.protocol}//${url.host}`;
}

/** True for addresses that only make sense on a home network. */
export function isLocalHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.home') || h.endsWith('.internal')) {
    return true;
  }
  if (h.includes(':')) return h === '::1' || h.startsWith('fd') || h.startsWith('fc') || h.startsWith('fe80');
  // Single-label names such as "homeassistant" only resolve on a LAN.
  if (!h.includes('.')) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!v4) return false;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  );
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
 * Every base URL a typed address could mean, most likely first. A scheme or port the person typed
 * is respected; otherwise https and http, with and without HA's default port 8123, are all tried.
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
  const schemes = explicitScheme ? [explicitScheme] : isLocalHost(url.hostname) ? ['http', 'https'] : ['https', 'http'];
  const ports = explicitPort ? [explicitPort] : isLocalHost(url.hostname) ? ['8123', ''] : ['', '8123'];
  const out: string[] = [];
  for (const scheme of schemes) {
    for (const port of ports) {
      const candidate = `${scheme}://${host.toLowerCase()}${port ? `:${port}` : ''}`;
      if (!out.includes(candidate)) out.push(candidate);
    }
  }
  return out;
}
