import { Capacitor, CapacitorHttp, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { HaError, fetchTransport, type HttpTransport, type Tokens } from '@mosaic-home/ha-client';

/** A Home Assistant found on the network over mDNS (`_home-assistant._tcp`). */
export interface DiscoveredServer {
  name: string;
  url: string;
  uuid: string | null;
  version: string | null;
}

interface HomeAssistantPlugin {
  login(options: { url: string; redirectUri: string; title: string }): Promise<{ url: string }>;
  secureGet(options: { key: string }): Promise<{ value: string | null }>;
  secureSet(options: { key: string; value: string }): Promise<void>;
  secureRemove(options: { key: string }): Promise<void>;
  startDiscovery(): Promise<void>;
  stopDiscovery(): Promise<void>;
  addListener(event: 'server', listener: (server: DiscoveredServer) => void): Promise<PluginListenerHandle>;
}

const HomeAssistant = registerPlugin<HomeAssistantPlugin>('HomeAssistant');

export const isNative = Capacitor.isNativePlatform();

/* ------------------------------ HTTP ------------------------------ */

/**
 * Home Assistant sends no CORS headers for an app WebView's origin, so REST calls (token endpoint,
 * probes, uploads) go through native HTTP on the phone. The browser preview falls back to fetch.
 */
export const capacitorHttp: HttpTransport = isNative
  ? async (request) => {
      try {
        const multipart = request.multipart;
        const response = await CapacitorHttp.request({
          method: request.method,
          url: request.url,
          headers: {
            ...request.headers,
            ...(request.form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
            ...(request.json !== undefined ? { 'Content-Type': 'application/json' } : {}),
            // The native side adds the boundary.
            ...(multipart ? { 'Content-Type': 'multipart/form-data' } : {}),
          },
          ...(multipart
            ? {
                dataType: 'formData' as const,
                data: [
                  ...Object.entries(multipart.fields).map(([key, value]) => ({ key, value, type: 'string' })),
                  {
                    key: multipart.file.field,
                    value: multipart.file.base64,
                    type: 'base64File',
                    fileName: multipart.file.name,
                    contentType: multipart.file.mime,
                  },
                ],
              }
            : { data: request.form ? new URLSearchParams(request.form).toString() : request.json }),
          connectTimeout: request.timeoutMs ?? 15_000,
          readTimeout: request.timeoutMs ?? 15_000,
          responseType: 'text',
        });
        const body = typeof response.data === 'string' ? response.data : JSON.stringify(response.data ?? null);
        return { status: response.status, body };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new HaError(/timeout/i.test(message) ? 'timeout' : 'network', message);
      }
    }
  : fetchTransport;

/* ------------------------------ Login ------------------------------ */

/**
 * Opens Home Assistant's own login page in a native WebView and returns the redirect URL holding the
 * code. The redirect never loads: the WebView intercepts it, so no web server is involved and login
 * works on a Home Assistant without internet access.
 */
export async function nativeLogin(url: string, redirectUri: string, title: string): Promise<string> {
  if (!isNative) throw new HaError('unsupported', 'Use a long-lived access token in the browser preview');
  try {
    const result = await HomeAssistant.login({ url, redirectUri, title });
    return result.url;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/cancel/i.test(message)) throw new HaError('cancelled', 'Login cancelled');
    throw new HaError('network', message);
  }
}

/* ------------------------------ Secure storage ------------------------------ */

const WEB_PREFIX = 'mosaic.secure.';

/** Android Keystore-backed storage for tokens. The browser preview uses localStorage. */
export const secureStore = {
  async get(key: string): Promise<string | null> {
    if (!isNative) return localStorage.getItem(WEB_PREFIX + key);
    return (await HomeAssistant.secureGet({ key })).value;
  },
  async set(key: string, value: string): Promise<void> {
    if (!isNative) {
      localStorage.setItem(WEB_PREFIX + key, value);
      return;
    }
    await HomeAssistant.secureSet({ key, value });
  },
  async remove(key: string): Promise<void> {
    if (!isNative) {
      localStorage.removeItem(WEB_PREFIX + key);
      return;
    }
    await HomeAssistant.secureRemove({ key });
  },
};

/**
 * Where an account's tokens are kept: native code (widgets, background services) reads them from
 * here to call Home Assistant without the app running, and refreshes them in place.
 */
export function tokensKey(accountId: string): string {
  return `tokens.${accountId}`;
}

export async function storeTokens(accountId: string, tokens: Tokens): Promise<void> {
  await secureStore.set(tokensKey(accountId), JSON.stringify(tokens));
}

export async function loadTokens(accountId: string): Promise<Tokens | null> {
  const raw = await secureStore.get(tokensKey(accountId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Tokens;
  } catch {
    return null;
  }
}

export async function forgetTokens(accountId: string): Promise<void> {
  await secureStore.remove(tokensKey(accountId));
}

/* ------------------------------ Discovery ------------------------------ */

/** Reports each Home Assistant found on the network until the returned function stops the search. */
export async function discoverServers(onServer: (server: DiscoveredServer) => void): Promise<() => void> {
  if (!isNative) return () => undefined;
  const handle = await HomeAssistant.addListener('server', onServer);
  try {
    await HomeAssistant.startDiscovery();
  } catch {
    // mDNS can be unavailable (no Wi-Fi); typing the address still works.
  }
  return () => {
    void handle.remove();
    void HomeAssistant.stopDiscovery().catch(() => undefined);
  };
}
