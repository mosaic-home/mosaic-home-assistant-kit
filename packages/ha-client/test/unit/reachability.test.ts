import { describe, expect, it } from 'vitest';
import { httpsVersion, unencryptedRemoteUrls } from '../../src/reachability.ts';

describe('unencryptedRemoteUrls', () => {
  it('leaves out home names and home IPs', () => {
    for (const url of [
      'http://homeassistant.local:8123',
      'http://homeassistant:8123',
      'http://ha.lan',
      'http://ha.home.arpa',
      'http://localhost:8123',
      'http://10.0.0.5:8123',
      'http://172.16.4.2:8123',
      'http://192.168.1.20:8123',
      'http://169.254.1.1',
      'http://[::1]:8123',
      'http://[fd00::1]:8123',
      'ws://homeassistant.local:8123',
    ]) {
      expect(unencryptedRemoteUrls({ setup: url }), url).toEqual([]);
    }
  });

  it('names public http and ws addresses, as they were given', () => {
    for (const url of [
      'http://ha.example.com',
      'HTTP://HA.EXAMPLE.COM:8123',
      'ws://ha.example.com',
      'WS://ha.example.com:8123',
      'http://192.0.2.10:8123',
      'http://198.51.100.7',
      'http://203.0.113.200:80',
      'http://[2001:db8::10]:8123',
    ]) {
      expect(unencryptedRemoteUrls({ external: url }), url).toEqual([url]);
    }
  });

  it('leaves out encrypted addresses', () => {
    expect(unencryptedRemoteUrls({ setup: 'https://ha.example.com', external: 'wss://ha.example.com', cloud: 'https://abc.ui.nabu.casa' })).toEqual([]);
  });

  it('orders them setup, external, internal, cloud and names each once', () => {
    expect(
      unencryptedRemoteUrls({ internal: 'http://in.example.com', external: 'http://out.example.com', setup: 'http://typed.example.com' }),
    ).toEqual(['http://typed.example.com', 'http://out.example.com', 'http://in.example.com']);
    expect(unencryptedRemoteUrls({ setup: 'http://ha.example.com', external: 'http://ha.example.com' })).toEqual(['http://ha.example.com']);
  });

  it('ignores missing values and text that is no address', () => {
    expect(unencryptedRemoteUrls({})).toEqual([]);
    expect(unencryptedRemoteUrls({ setup: null, internal: '', external: 'http://', cloud: 'ha.example.com' })).toEqual([]);
    expect(unencryptedRemoteUrls({ external: 'http://ha example' })).toEqual([]);
  });
});

describe('httpsVersion', () => {
  it('keeps the host and port and drops the rest', () => {
    expect(httpsVersion('http://ha.example.com:8123/lovelace/0?x=1#y')).toBe('https://ha.example.com:8123');
    expect(httpsVersion('http://ha.example.com/')).toBe('https://ha.example.com');
    expect(httpsVersion('http://user:pw@ha.example.com')).toBe('https://ha.example.com');
    expect(httpsVersion('ws://192.0.2.10:8123/api/websocket')).toBe('https://192.0.2.10:8123');
    expect(httpsVersion('HTTP://HA.Example.com:80')).toBe('https://ha.example.com');
    expect(httpsVersion('http://[2001:db8::10]:8123')).toBe('https://[2001:db8::10]:8123');
    expect(httpsVersion('https://homeassistant.local:8123')).toBe('https://homeassistant.local:8123');
  });

  it('is empty for anything that is not such an address', () => {
    for (const input of ['', 'http://', 'ha.example.com', 'ftp://ha.example.com', 'not an address', 'homeassistant.local:8123']) {
      expect(httpsVersion(input), input).toBe('');
    }
  });
});
