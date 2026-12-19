import type { SocketFactory, SocketLike } from '../../src/connection.ts';

type Handler = (message: Record<string, unknown>, socket: FakeSocket) => void;

/** An in-memory HA WebSocket endpoint for unit tests. */
export class FakeSocket implements SocketLike {
  readyState = 0;
  binaryType = 'blob';
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  readonly sent: Record<string, unknown>[] = [];
  readonly binary: Uint8Array[] = [];
  closed = false;

  constructor(
    readonly url: string,
    private readonly server: FakeServer,
  ) {}

  open(): void {
    this.readyState = 1;
    this.onopen?.({});
    this.push({ type: 'auth_required', ha_version: this.server.version });
  }

  push(message: unknown): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  send(data: string | ArrayBuffer | Uint8Array): void {
    if (typeof data !== 'string') {
      this.binary.push(data instanceof Uint8Array ? data : new Uint8Array(data));
      return;
    }
    const message = JSON.parse(data) as Record<string, unknown>;
    this.sent.push(message);
    if (message.type === 'auth') {
      if (this.server.validTokens.has(String(message.access_token))) {
        this.push({ type: 'auth_ok', ha_version: this.server.version });
      } else {
        this.push({ type: 'auth_invalid', message: 'Invalid access token or password' });
      }
      return;
    }
    if (message.type === 'ping') {
      if (this.server.answerPings) this.push({ id: message.id, type: 'pong' });
      return;
    }
    const handler = this.server.handlers.get(String(message.type));
    if (handler) handler(message, this);
    else this.push({ id: message.id, type: 'result', success: false, error: { code: 'unknown_command', message: 'Unknown command.' } });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 3;
  }

  /** Simulates the server or network dropping the connection. */
  drop(): void {
    this.readyState = 3;
    this.closed = true;
    this.onclose?.({ code: 1006, reason: '' });
  }

  result(id: unknown, result: unknown): void {
    this.push({ id, type: 'result', success: true, result });
  }

  event(id: unknown, event: unknown): void {
    this.push({ id, type: 'event', event });
  }
}

export class FakeServer {
  version = '2025.10.1';
  validTokens = new Set<string>(['good']);
  handlers = new Map<string, Handler>();
  sockets: FakeSocket[] = [];
  answerPings = true;
  /** When false, sockets never open (unreachable). */
  reachable = true;

  factory: SocketFactory = (url) => {
    const socket = new FakeSocket(url, this);
    this.sockets.push(socket);
    queueMicrotask(() => {
      if (this.reachable) socket.open();
      else socket.drop();
    });
    return socket;
  };

  on(type: string, handler: Handler): void {
    this.handlers.set(type, handler);
  }

  get last(): FakeSocket {
    const socket = this.sockets.at(-1);
    if (!socket) throw new Error('No socket yet');
    return socket;
  }
}

export function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
