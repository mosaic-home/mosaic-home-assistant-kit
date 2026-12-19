import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { TokenManager, authorizeUrl, createPkce, isRedirect, parseRedirect, type OAuthClient } from '../../src/auth.ts';
import type { HttpTransport } from '../../src/http.ts';
import { isLocalHost, normaliseBaseUrl, websocketUrl, absoluteUrl } from '../../src/urls.ts';
import { atLeast } from '../../src/version.ts';
import { candidateUrls, isUnencryptedRemote, resolveReachableUrl } from '../../src/reachability.ts';
import { HaError } from '../../src/errors.ts';
import { PcmResampler } from '../../src/audio.ts';

/** What HA's public /auth/providers answers (the reachability probe). */
const PROVIDERS = { status: 200, body: '{"providers":[{"name":"Home Assistant Local","id":null,"type":"homeassistant"}]}' };

const client: OAuthClient = {
  clientId: 'https://example.org/app/',
  redirectUri: 'https://example.org/app/auth/callback',
};

describe('urls', () => {
  it('normalises typed addresses', () => {
    // Private (RFC 1918) addresses here on purpose: the code under test classifies home-network addresses.
    expect(normaliseBaseUrl('10.0.0.10')).toBe('http://10.0.0.10:8123');
    expect(normaliseBaseUrl('homeassistant.local')).toBe('http://homeassistant.local:8123');
    expect(normaliseBaseUrl('homeassistant.local:8124/lovelace/0')).toBe('http://homeassistant.local:8124');
    expect(normaliseBaseUrl('abc.ui.nabu.casa')).toBe('https://abc.ui.nabu.casa');
    expect(normaliseBaseUrl('https://ha.example.com/')).toBe('https://ha.example.com');
    expect(normaliseBaseUrl(' http://192.0.2.2:8123 ')).toBe('http://192.0.2.2:8123');
    expect(() => normaliseBaseUrl('')).toThrow(HaError);
    expect(() => normaliseBaseUrl('ftp://x')).toThrow(HaError);
  });

  it('classifies local hosts', () => {
    // Private (RFC 1918) addresses here on purpose: the code under test classifies home-network addresses.
    expect(isLocalHost('10.0.0.5')).toBe(true);
    expect(isLocalHost('172.20.1.1')).toBe(true);
    expect(isLocalHost('172.40.1.1')).toBe(false);
    expect(isLocalHost('203.0.113.7')).toBe(false);
    expect(isLocalHost('homeassistant')).toBe(true);
    expect(isLocalHost('fd00::1')).toBe(true);
    expect(isLocalHost('2a00::1')).toBe(false);
    expect(isLocalHost('ha.example.com')).toBe(false);
  });

  it('builds websocket and absolute urls', () => {
    expect(websocketUrl('https://a.b')).toBe('wss://a.b/api/websocket');
    expect(absoluteUrl('http://h:8123', '/api/tts_proxy/x.mp3')).toBe('http://h:8123/api/tts_proxy/x.mp3');
  });

  it('compares versions', () => {
    expect(atLeast('2025.10.1', '2025.6')).toBe(true);
    expect(atLeast('2024.12.0', '2025.6')).toBe(false);
    expect(atLeast('2025.6.0b1', '2025.6.0')).toBe(true);
    expect(atLeast(null, '2025.6')).toBe(false);
  });
});

describe('oauth', () => {
  it('builds the authorise url and parses the redirect', () => {
    const url = new URL(authorizeUrl('http://h:8123', client, 'abc'));
    expect(url.pathname).toBe('/auth/authorize');
    expect(url.searchParams.get('client_id')).toBe(client.clientId);
    expect(isRedirect('https://example.org/app/auth/callback?code=1&state=abc', client)).toBe(true);
    expect(isRedirect('https://example.org/other', client)).toBe(false);
    expect(parseRedirect('https://example.org/app/auth/callback?code=xyz&state=abc', client, 'abc')).toBe('xyz');
    expect(() => parseRedirect('https://example.org/app/auth/callback?code=xyz&state=zzz', client, 'abc')).toThrow(
      /state/,
    );
  });

  it('creates an S256 PKCE pair and adds it to the authorise url', async () => {
    const { verifier, challenge } = await createPkce();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    const url = new URL(authorizeUrl('http://h:8123', client, 's', challenge));
    expect(url.searchParams.get('code_challenge')).toBe(challenge);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(new URL(authorizeUrl('http://h:8123', client, 's')).searchParams.has('code_challenge')).toBe(false);
  });

  it('refreshes before expiry, shares one refresh and persists it', async () => {
    let now = 1_000_000;
    const http = vi.fn<HttpTransport>(async () => ({
      status: 200,
      body: JSON.stringify({ access_token: 'new', expires_in: 1800, token_type: 'Bearer' }),
    }));
    const onTokens = vi.fn();
    const manager = new TokenManager({
      http,
      client,
      tokens: { kind: 'oauth', accessToken: 'old', refreshToken: 'r', expiresAt: now + 30_000 },
      baseUrl: () => 'http://h:8123',
      onTokens,
      now: () => now,
    });
    const [a, b] = await Promise.all([manager.accessToken(), manager.accessToken()]);
    expect(a).toBe('new');
    expect(b).toBe('new');
    expect(http).toHaveBeenCalledTimes(1);
    expect(onTokens).toHaveBeenCalledWith(expect.objectContaining({ refreshToken: 'r', expiresAt: now + 1_800_000 }));
    now += 60_000;
    expect(await manager.accessToken()).toBe('new');
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('treats a rejected refresh as revoked, but a network failure as temporary', async () => {
    const offline = new TokenManager({
      http: async () => {
        throw new HaError('network', 'offline');
      },
      client,
      tokens: { kind: 'oauth', accessToken: 'old', refreshToken: 'r', expiresAt: 0 },
      baseUrl: () => 'http://h',
    });
    await expect(offline.accessToken()).rejects.toMatchObject({ kind: 'network' });
    expect(offline.revoked).toBe(false);

    const revoked = new TokenManager({
      http: async () => ({ status: 400, body: JSON.stringify({ error: 'invalid_grant' }) }),
      client,
      tokens: { kind: 'oauth', accessToken: 'old', refreshToken: 'r', expiresAt: 0 },
      baseUrl: () => 'http://h',
    });
    await expect(revoked.accessToken()).rejects.toMatchObject({ kind: 'auth' });
    expect(revoked.revoked).toBe(true);
  });

  it('does not sign out when a different Home Assistant rejects the login at a shared local address', async () => {
    const untrusted: string[] = [];
    const manager = new TokenManager({
      http: async () => ({ status: 400, body: JSON.stringify({ error: 'invalid_grant' }) }),
      client,
      tokens: { kind: 'oauth', accessToken: 'old', refreshToken: 'r', expiresAt: 0 },
      baseUrl: () => 'http://homeassistant.local:8123',
      trustAuthFailure: () => false,
      onUntrustedAuthFailure: (url) => untrusted.push(url),
    });
    await expect(manager.accessToken()).rejects.toMatchObject({ kind: 'network' });
    expect(manager.revoked).toBe(false);
    expect(untrusted).toEqual(['http://homeassistant.local:8123']);
  });

  it('does not sign out on a 4xx that is not from HA (proxy, firewall)', async () => {
    const proxied = new TokenManager({
      http: async () => ({ status: 403, body: '<html>Forbidden</html>' }),
      client,
      tokens: { kind: 'oauth', accessToken: 'old', refreshToken: 'r', expiresAt: 0 },
      baseUrl: () => 'http://h',
    });
    await expect(proxied.accessToken()).rejects.toMatchObject({ kind: 'network' });
    expect(proxied.revoked).toBe(false);
  });

  it('never refreshes long-lived tokens', async () => {
    const manager = new TokenManager({
      http: async () => {
        throw new Error('should not be called');
      },
      client,
      tokens: { kind: 'llat', accessToken: 'llat', refreshToken: null, expiresAt: null },
      baseUrl: () => 'http://h',
    });
    expect(await manager.accessToken()).toBe('llat');
    await expect(manager.onRejected()).rejects.toMatchObject({ kind: 'auth' });
  });
});

describe('reachability', () => {
  // Private (RFC 1918) addresses on purpose: candidates are ordered and timed by whether they are home addresses.
  it('orders home addresses first and drops duplicates', () => {
    const list = candidateUrls({
      cloud: 'https://x.ui.nabu.casa',
      external: 'https://ha.example.com/',
      internal: 'http://10.0.0.2:8123',
      setup: 'http://10.0.0.2:8123',
    });
    expect(list.map((c) => c.kind)).toEqual(['internal', 'external', 'cloud']);
  });

  it('prefers a slower home address over a faster remote one', async () => {
    const http: HttpTransport = async (req) => {
      if (req.url.startsWith('http://192')) {
        await new Promise((r) => setTimeout(r, 30));
        return PROVIDERS;
      }
      return PROVIDERS;
    };
    const chosen = await resolveReachableUrl(
      http,
      candidateUrls({ internal: 'http://10.0.0.2:8123', external: 'https://ha.example.com' }),
    );
    expect(chosen.kind).toBe('internal');
    expect(chosen.local).toBe(true);
  });

  it('falls back to the remote address when home is unreachable', async () => {
    const http: HttpTransport = async (req) => {
      if (req.url.startsWith('http://10.')) throw new HaError('timeout', 'no');
      return PROVIDERS;
    };
    const chosen = await resolveReachableUrl(
      http,
      candidateUrls({ internal: 'http://10.0.0.2:8123', cloud: 'https://x.ui.nabu.casa' }),
    );
    expect(chosen.kind).toBe('cloud');
  });

  it('fails when nothing answers', async () => {
    const http: HttpTransport = async () => {
      throw new HaError('network', 'down');
    };
    await expect(resolveReachableUrl(http, candidateUrls({ internal: 'http://192.0.2.1' }))).rejects.toMatchObject({
      kind: 'network',
    });
  });
});

describe('PcmResampler', () => {
  it('downsamples 48 kHz to 16 kHz little-endian int16', () => {
    const resampler = new PcmResampler(48_000);
    const input = new Float32Array(480).fill(0.5);
    const out = resampler.push(input);
    expect(out.length).toBe(160 * 2);
    const view = new DataView(out.buffer);
    expect(view.getInt16(0, true)).toBe(Math.floor(0.5 * 0x7fff));
  });

  it('carries remainders across chunks', () => {
    const resampler = new PcmResampler(44_100);
    let total = 0;
    for (let i = 0; i < 100; i++) total += resampler.push(new Float32Array(441)).length / 2;
    expect(Math.abs(total - 16_000)).toBeLessThanOrEqual(1);
  });
});

describe('candidateBaseUrls', async () => {
  const { candidateBaseUrls } = await import('../../src/urls.ts');
  it('tries https first for remote names, http and 8123 first for local ones', () => {
    // Private (RFC 1918) addresses here on purpose: the code under test classifies home-network addresses.
    expect(candidateBaseUrls('home.example.com')).toEqual([
      'https://home.example.com',
      'https://home.example.com:8123',
      'http://home.example.com',
      'http://home.example.com:8123',
    ]);
    expect(candidateBaseUrls('10.0.0.5')[0]).toBe('http://10.0.0.5:8123');
    expect(candidateBaseUrls('homeassistant.local')[0]).toBe('http://homeassistant.local:8123');
  });

  it('respects what was typed and ignores paths and spaces', () => {
    expect(candidateBaseUrls('https://Home.Example.com/lovelace/0?x=1')).toEqual([
      'https://home.example.com',
      'https://home.example.com:8123',
    ]);
    expect(candidateBaseUrls(' home.example.com:8443/ ')).toEqual(['https://home.example.com:8443', 'http://home.example.com:8443']);
    expect(candidateBaseUrls('http://198.51.100.2:8123')).toEqual(['http://198.51.100.2:8123']);
    expect(() => candidateBaseUrls('ftp://x')).toThrow();
    expect(() => candidateBaseUrls('  ')).toThrow();
  });
});

describe('probe', async () => {
  const { probe } = await import('../../src/reachability.ts');
  it('asks the public providers endpoint, never an authenticated one', async () => {
    const urls: string[] = [];
    const http: HttpTransport = async (req) => {
      urls.push(req.url);
      return PROVIDERS;
    };
    await probe(http, 'http://ha:8123', 1000);
    expect(urls).toEqual(['http://ha:8123/auth/providers']);
  });
  it('rejects something that is not Home Assistant', async () => {
    const http: HttpTransport = async () => ({ status: 200, body: '<html>router</html>' });
    await expect(probe(http, 'http://x', 1000)).rejects.toMatchObject({ kind: 'network' });
  });
  it('accepts the bare list older releases answer with', async () => {
    const http: HttpTransport = async () => ({ status: 200, body: '[]' });
    await expect(probe(http, 'http://x', 1000)).resolves.toBeGreaterThanOrEqual(0);
  });
});

describe('firstReachable', async () => {
  const { firstReachable } = await import('../../src/reachability.ts');
  it('returns the earliest address that answers, waiting for better ones', async () => {
    const http: HttpTransport = async (req) => {
      if (req.url.startsWith('https://a')) {
        await new Promise((r) => setTimeout(r, 20));
        throw new HaError('network', 'no');
      }
      return PROVIDERS;
    };
    await expect(firstReachable(http, ['https://a', 'http://a', 'http://a:8123'])).resolves.toBe('http://a');
  });
  it('rejects when none answer', async () => {
    const http: HttpTransport = async () => ({ status: 404, body: '' });
    await expect(firstReachable(http, ['http://x'])).rejects.toMatchObject({ kind: 'network' });
  });
});

describe('isUnencryptedRemote', () => {
  it('flags plain http only away from the home network', () => {
    // Private (RFC 1918) addresses here on purpose: the code under test classifies home-network addresses.
    expect(isUnencryptedRemote('http://ha.example.com:8123')).toBe(true);
    expect(isUnencryptedRemote('https://ha.example.com')).toBe(false);
    expect(isUnencryptedRemote('http://10.0.0.10:8123')).toBe(false);
    expect(isUnencryptedRemote('http://homeassistant.local:8123')).toBe(false);
  });
});
