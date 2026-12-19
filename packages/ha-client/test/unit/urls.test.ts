import { describe, expect, it } from 'vitest';
import { candidateBaseUrls, isLocalHost, isWithinBase, normaliseBaseUrl, resolveAgainstBase } from '../../src/urls.ts';

// Documentation addresses (RFC 5737, 3849) are public as far as the classifier is concerned.
describe('isLocalHost', () => {
  it.each([
    'localhost',
    'homeassistant',
    'homeassistant.',
    'homeassistant.local',
    'HomeAssistant.LOCAL',
    'ha.lan',
    'ha.home.arpa',
    'home.arpa',
    '10.0.0.5',
    '10.255.255.255',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.0.20',
    '169.254.10.1',
    '127.0.0.1',
    '127.9.9.9',
    '::1',
    '[::1]',
    'fd00::1',
    'fc00::1',
    'fdab:cd12::5',
    'fe80::1',
    'febf::1',
    '::ffff:10.0.0.5',
  ])('treats %s as local', (host) => {
    expect(isLocalHost(host)).toBe(true);
  });

  it.each([
    'ha.example.com',
    'example.com',
    'ha.example.com.local.evil.example',
    'abc.ui.nabu.casa',
    '192.0.2.10',
    '198.51.100.2',
    '203.0.113.7',
    '8.8.8.8',
    '172.15.0.1',
    '172.32.0.1',
    '192.169.0.1',
    '11.0.0.1',
    '169.253.0.1',
    '128.0.0.1',
    '100.64.0.1',
    '300.1.1.1',
    '2001:db8::1',
    '2a00::1',
    'fe00::1',
    'fec0::1',
    'fb00::1',
    '::ffff:192.0.2.10',
    'ha.home',
    'ha.internal',
  ])('treats %s as public', (host) => {
    expect(isLocalHost(host)).toBe(false);
  });
});

describe('candidateBaseUrls', () => {
  it('tries only https for a public host typed without a scheme', () => {
    expect(candidateBaseUrls('ha.example.com')).toEqual(['https://ha.example.com', 'https://ha.example.com:8123']);
    expect(candidateBaseUrls('192.0.2.10')).toEqual(['https://192.0.2.10', 'https://192.0.2.10:8123']);
    expect(candidateBaseUrls(' ha.example.com:8443/ ')).toEqual(['https://ha.example.com:8443']);
    expect(candidateBaseUrls('[2001:db8::1]')).toEqual(['https://[2001:db8::1]', 'https://[2001:db8::1]:8123']);
  });

  it('uses http only when typed explicitly or when the host is local', () => {
    expect(candidateBaseUrls('http://ha.example.com')).toEqual(['http://ha.example.com', 'http://ha.example.com:8123']);
    expect(candidateBaseUrls('http://192.0.2.10:8123')).toEqual(['http://192.0.2.10:8123']);
    expect(candidateBaseUrls('10.0.0.5')).toEqual([
      'http://10.0.0.5:8123',
      'http://10.0.0.5',
      'https://10.0.0.5:8123',
      'https://10.0.0.5',
    ]);
    expect(candidateBaseUrls('homeassistant.local')[0]).toBe('http://homeassistant.local:8123');
    expect(candidateBaseUrls('homeassistant')[0]).toBe('http://homeassistant:8123');
    expect(candidateBaseUrls('[fd00::1]')[0]).toBe('http://[fd00::1]:8123');
  });

  it('never offers a cleartext candidate for a public host without an http scheme', () => {
    for (const typed of ['ha.example.com', 'https://ha.example.com', '192.0.2.10', 'ha.example.com.local.evil.example']) {
      expect(candidateBaseUrls(typed).filter((u) => u.startsWith('http://'))).toEqual([]);
    }
  });
});

describe('normaliseBaseUrl', () => {
  it('adds https for a public host and http only for a local one', () => {
    expect(normaliseBaseUrl('ha.example.com')).toBe('https://ha.example.com');
    expect(normaliseBaseUrl('192.0.2.10')).toBe('https://192.0.2.10');
    expect(normaliseBaseUrl('http://ha.example.com')).toBe('http://ha.example.com');
    expect(normaliseBaseUrl('10.0.0.5')).toBe('http://10.0.0.5:8123');
    expect(normaliseBaseUrl('homeassistant.local:8124/x')).toBe('http://homeassistant.local:8124');
  });

  it('classifies the host the address really points at', () => {
    // A user-info part must not make a public host look local, or hide a local one.
    expect(normaliseBaseUrl('homeassistant.local@ha.example.com')).toBe('https://ha.example.com');
    // Another notation of a private address is still that address.
    expect(normaliseBaseUrl('0x0a.0.0.5')).toBe('http://10.0.0.5:8123');
  });
});

describe('isWithinBase', () => {
  const base = 'https://ha.example.com';

  it('accepts the same origin', () => {
    expect(isWithinBase(base, 'https://ha.example.com/api/image/serve/1/512x512')).toBe(true);
    expect(isWithinBase(base, 'https://HA.Example.COM/x.png')).toBe(true);
    expect(isWithinBase(base, 'https://ha.example.com:443/x.png')).toBe(true);
    expect(isWithinBase(base, 'https://ha.example.com')).toBe(true);
    expect(isWithinBase('http://homeassistant.local:8123', 'http://homeassistant.local:8123/local/x.png')).toBe(true);
    expect(isWithinBase('http://homeassistant.local', 'http://homeassistant.local:80/x')).toBe(true);
  });

  it.each([
    ['a suffix host', 'https://ha.example.com.evil.example/x.png'],
    ['a longer first label', 'https://ha.example.community/x.png'],
    ['user info naming the host', 'https://ha.example.com@evil.example/x'],
    ['user info on the right host', 'https://user:pw@ha.example.com/x'],
    ['a different port', 'https://ha.example.com:8443/x.png'],
    ['a different scheme', 'http://ha.example.com/x.png'],
    ['a websocket scheme', 'wss://ha.example.com/x'],
    ['a file url', 'file:///etc/passwd'],
    ['a data url', 'data:text/plain,hi'],
    ['a trailing-dot host', 'https://ha.example.com./x.png'],
    ['a subdomain', 'https://evil.ha.example.com/x.png'],
    ['a scheme-relative url to another host', '//evil.example/x.png'],
    ['garbage', 'not a url'],
    ['an empty string', ''],
  ])('rejects %s', (_name, url) => {
    expect(isWithinBase(base, url)).toBe(false);
  });

  it('keeps a path inside the base path', () => {
    const prefixed = 'https://example.org/ha';
    expect(isWithinBase(prefixed, 'https://example.org/ha/api/x')).toBe(true);
    expect(isWithinBase(prefixed, 'https://example.org/ha')).toBe(true);
    expect(isWithinBase(prefixed, 'https://example.org/ha2/x')).toBe(false);
    expect(isWithinBase(prefixed, 'https://example.org/other/x')).toBe(false);
    expect(isWithinBase(prefixed, 'https://example.org/ha/../other/x')).toBe(false);
    expect(isWithinBase(prefixed, 'https://example.org/ha/%2e%2e/other/x')).toBe(false);
    expect(isWithinBase(`${prefixed}/`, 'https://example.org/ha/x')).toBe(true);
  });

  it('refuses a base that is not a plain http(s) address', () => {
    expect(isWithinBase('', 'https://ha.example.com/x')).toBe(false);
    expect(isWithinBase('ftp://ha.example.com', 'ftp://ha.example.com/x')).toBe(false);
  });
});

describe('resolveAgainstBase', () => {
  const base = 'https://ha.example.com';

  it('resolves relative paths against the base', () => {
    expect(resolveAgainstBase(base, '/api/image/serve/1/512x512')).toBe('https://ha.example.com/api/image/serve/1/512x512');
    expect(resolveAgainstBase(base, 'local/x.png')).toBe('https://ha.example.com/local/x.png');
    expect(resolveAgainstBase(`${base}/`, '/a?b=1')).toBe('https://ha.example.com/a?b=1');
  });

  it('keeps absolute urls and resolves scheme-relative ones to their own host', () => {
    expect(resolveAgainstBase(base, 'https://cdn.example.net/x.png')).toBe('https://cdn.example.net/x.png');
    expect(resolveAgainstBase(base, '//evil.example/x.png')).toBe('https://evil.example/x.png');
    expect(isWithinBase(base, resolveAgainstBase(base, '//evil.example/x.png') ?? '')).toBe(false);
  });

  it('gives nothing for input it cannot resolve', () => {
    expect(resolveAgainstBase(base, '')).toBeNull();
    expect(resolveAgainstBase('', '/x')).toBeNull();
  });

  it('follows a redirect only to the same instance', () => {
    const from = 'https://ha.example.com/api/image/serve/1/512x512';
    expect(isWithinBase(base, resolveAgainstBase(from, '/other/x.png') ?? '')).toBe(true);
    expect(isWithinBase(base, resolveAgainstBase(from, 'https://evil.example/x.png') ?? '')).toBe(false);
    expect(isWithinBase(base, resolveAgainstBase(from, 'http://ha.example.com/x.png') ?? '')).toBe(false);
  });
});
