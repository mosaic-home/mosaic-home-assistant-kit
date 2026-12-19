import { HaError } from './errors.ts';

export interface HttpRequest {
  method: 'GET' | 'POST';
  url: string;
  headers?: Record<string, string>;
  /** Sent as application/x-www-form-urlencoded. */
  form?: Record<string, string>;
  /** Sent as application/json. */
  json?: unknown;
  /** Sent as multipart/form-data: text fields and one file (base64). */
  multipart?: { fields: Record<string, string>; file: { field: string; name: string; mime: string; base64: string } };
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  body: string;
}

/**
 * Plain HTTP for the few REST calls ha-client makes (token endpoint, reachability). Injected so the
 * Android app can use native HTTP (HA sends no CORS headers for the app's origin) while tests and
 * Node use fetch.
 */
export type HttpTransport = (request: HttpRequest) => Promise<HttpResponse>;

export const fetchTransport: HttpTransport = async (request) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), request.timeoutMs ?? 15_000);
  try {
    const headers: Record<string, string> = { ...request.headers };
    let body: string | undefined;
    if (request.form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(request.form).toString();
    } else if (request.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(request.json);
    }
    let formData: FormData | undefined;
    if (request.multipart) {
      // fetch sets the multipart Content-Type with its boundary.
      formData = new FormData();
      for (const [key, value] of Object.entries(request.multipart.fields)) formData.append(key, value);
      const { field, name, mime, base64 } = request.multipart.file;
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      formData.append(field, new Blob([bytes], { type: mime }), name);
    }
    const response = await fetch(request.url, { method: request.method, headers, body: formData ?? body, signal: controller.signal });
    return { status: response.status, body: await response.text() };
  } catch (error) {
    if (controller.signal.aborted) throw new HaError('timeout', `No answer from ${new URL(request.url).host}`);
    throw new HaError('network', error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timer);
  }
};

export function parseJsonBody<T>(response: HttpResponse): T {
  try {
    return JSON.parse(response.body) as T;
  } catch {
    throw new HaError('protocol', `Unexpected response (HTTP ${response.status})`);
  }
}
