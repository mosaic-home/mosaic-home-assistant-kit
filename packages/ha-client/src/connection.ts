import { HaError, commandError } from './errors.ts';
import { websocketUrl } from './urls.ts';

/** The subset of the WHATWG WebSocket the connection needs, so tests can supply a fake. */
export interface SocketLike {
  readonly readyState: number;
  binaryType: string;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string | ArrayBuffer | Uint8Array): void;
  close(code?: number, reason?: string): void;
}

export type SocketFactory = (url: string) => SocketLike;

export const defaultSocketFactory: SocketFactory = (url) => new WebSocket(url) as unknown as SocketLike;

export type ConnectionState =
  | { status: 'idle' }
  | { status: 'connecting'; baseUrl: string | null; attempt: number }
  | { status: 'ready'; baseUrl: string; haVersion: string }
  | { status: 'waiting'; retryAt: number; attempt: number; error: HaError }
  | { status: 'auth-failed'; error: HaError }
  | { status: 'stopped' };

export interface ConnectionOptions {
  /** Picks the base URL to use for the next attempt (the connection manager's probe). */
  resolveUrl: () => Promise<string>;
  /** Returns a valid access token, refreshing when needed. `force` asks for a fresh one. */
  accessToken: (force: boolean) => Promise<string>;
  socketFactory?: SocketFactory;
  commandTimeoutMs?: number;
  connectTimeoutMs?: number;
  pingIntervalMs?: number;
  pongTimeoutMs?: number;
  backoffInitialMs?: number;
  backoffMaxMs?: number;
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

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: HaError) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

interface Subscription {
  message: Record<string, unknown>;
  onEvent: (event: unknown) => void;
  /** Re-sent after a reconnect. False for one-shot streams such as assist runs. */
  persistent: boolean;
  /** The id the subscription has on the current socket. */
  socketId: number | null;
  onEnd?: (error: HaError) => void;
}

type IncomingMessage =
  | { type: 'auth_required'; ha_version: string }
  | { type: 'auth_ok'; ha_version: string }
  | { type: 'auth_invalid'; message: string }
  | { type: 'result'; id: number; success: boolean; result?: unknown; error?: { code: string; message: string } }
  | { type: 'event'; id: number; event: unknown }
  | { type: 'pong'; id: number };

const OPEN = 1;

/**
 * One authenticated WebSocket to one HA account, kept alive across network changes. Commands wait
 * for the socket to be ready; persistent subscriptions are re-established after every reconnect.
 */
export class HaConnection {
  private readonly options: Required<Omit<ConnectionOptions, 'socketFactory' | 'now'>> & {
    socketFactory: SocketFactory;
    now: () => number;
  };
  private socket: SocketLike | null = null;
  private stateValue: ConnectionState = { status: 'idle' };
  private readonly stateListeners = new Set<(state: ConnectionState) => void>();
  private readonly pending = new Map<number, Pending>();
  private readonly subscriptions = new Set<Subscription>();
  private readonly bySocketId = new Map<number, Subscription>();
  private nextId = 1;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private readyWaiters: { resolve: () => void; reject: (error: HaError) => void }[] = [];

  constructor(options: ConnectionOptions) {
    this.options = {
      socketFactory: defaultSocketFactory,
      commandTimeoutMs: 20_000,
      connectTimeoutMs: 10_000,
      pingIntervalMs: 30_000,
      pongTimeoutMs: 10_000,
      backoffInitialMs: 1_000,
      backoffMaxMs: 30_000,
      now: () => Date.now(),
      trustAuthFailure: () => true,
      onUntrustedAuthFailure: () => undefined,
      ...options,
    };
  }

  get state(): ConnectionState {
    return this.stateValue;
  }

  get haVersion(): string | null {
    return this.stateValue.status === 'ready' ? this.stateValue.haVersion : null;
  }

  get baseUrl(): string | null {
    return this.stateValue.status === 'ready' ? this.stateValue.baseUrl : null;
  }

  onState(listener: (state: ConnectionState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  start(): void {
    if (this.stateValue.status === 'connecting' || this.stateValue.status === 'ready') return;
    this.attempt = 0;
    void this.connect();
  }

  /** Drops the current socket and connects again at once (for example after a network change). */
  reconnectNow(): void {
    if (this.stateValue.status === 'stopped' || this.stateValue.status === 'auth-failed') return;
    this.attempt = 0;
    this.teardownSocket(new HaError('network', 'Reconnecting'));
    void this.connect();
  }

  stop(): void {
    this.generation++;
    this.clearRetry();
    this.teardownSocket(new HaError('cancelled', 'Connection closed'));
    this.subscriptions.clear();
    this.setState({ status: 'stopped' });
    this.rejectReadyWaiters(new HaError('cancelled', 'Connection closed'));
  }

  /** Resolves when the socket is authenticated, or rejects after `timeoutMs`. */
  whenReady(timeoutMs = this.options.commandTimeoutMs): Promise<void> {
    if (this.stateValue.status === 'ready') return Promise.resolve();
    if (this.stateValue.status === 'auth-failed') return Promise.reject(this.stateValue.error);
    if (this.stateValue.status === 'stopped') return Promise.reject(new HaError('cancelled', 'Connection closed'));
    return new Promise((resolve, reject) => {
      const waiter = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (error: HaError) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      const timer = setTimeout(() => {
        this.readyWaiters = this.readyWaiters.filter((w) => w !== waiter);
        const state = this.stateValue;
        reject(state.status === 'waiting' ? state.error : new HaError('timeout', 'Home Assistant is not reachable'));
      }, timeoutMs);
      this.readyWaiters.push(waiter);
    });
  }

  /** Sends a command and resolves with its result. */
  async command<T>(message: Record<string, unknown>, timeoutMs = this.options.commandTimeoutMs): Promise<T> {
    await this.whenReady(timeoutMs);
    return this.sendCommand<T>(message, timeoutMs);
  }

  /**
   * Subscribes to a stream of events. Persistent subscriptions survive reconnects (the subscribe
   * message is re-sent). Resolves with an unsubscribe function once HA has accepted it; for a
   * one-off subscription (a pipeline run) `{ cancel: true }` also tells HA to stop it.
   */
  async subscribe<E>(
    message: Record<string, unknown>,
    onEvent: (event: E) => void,
    options: { persistent?: boolean; onEnd?: (error: HaError) => void } = {},
  ): Promise<(options?: { cancel?: boolean }) => Promise<void>> {
    const subscription: Subscription = {
      message,
      onEvent: onEvent as (event: unknown) => void,
      persistent: options.persistent ?? true,
      socketId: null,
      onEnd: options.onEnd,
    };
    await this.whenReady();
    this.subscriptions.add(subscription);
    try {
      await this.sendSubscription(subscription);
    } catch (error) {
      this.subscriptions.delete(subscription);
      throw error;
    }
    return async (unsubscribeOptions) => {
      this.subscriptions.delete(subscription);
      const id = subscription.socketId;
      if (id === null) return;
      this.bySocketId.delete(id);
      subscription.socketId = null;
      if (this.stateValue.status === 'ready' && (subscription.persistent || unsubscribeOptions?.cancel)) {
        try {
          await this.sendCommand({ type: 'unsubscribe_events', subscription: id }, this.options.commandTimeoutMs);
        } catch {
          // The socket may already be gone; nothing to clean up then.
        }
      }
    };
  }

  /**
   * Checks the socket answers within `timeoutMs` and reconnects if not. After the app was frozen
   * in the background the socket can look open while it is long dead.
   */
  async checkAlive(timeoutMs = 3_000): Promise<void> {
    if (this.stateValue.status !== 'ready') return;
    try {
      await this.sendCommand({ type: 'ping' }, timeoutMs);
    } catch {
      if (this.stateValue.status === 'ready') this.reconnectNow();
    }
  }

  /** Sends a binary frame (assist audio). */
  sendBinary(data: Uint8Array): void {
    if (!this.socket || this.socket.readyState !== OPEN) throw new HaError('network', 'Not connected');
    this.socket.send(data);
  }

  /* ---------------------------------------------------------------- */

  private setState(state: ConnectionState): void {
    this.stateValue = state;
    for (const listener of [...this.stateListeners]) listener(state);
  }

  private async connect(): Promise<void> {
    const generation = ++this.generation;
    this.clearRetry();
    this.attempt++;
    this.setState({ status: 'connecting', baseUrl: null, attempt: this.attempt });
    let baseUrl: string;
    let token: string;
    try {
      baseUrl = await this.options.resolveUrl();
      if (generation !== this.generation) return;
      this.setState({ status: 'connecting', baseUrl, attempt: this.attempt });
      token = await this.options.accessToken(false);
    } catch (error) {
      if (generation !== this.generation) return;
      this.handleFailure(toHaError(error));
      return;
    }
    if (generation !== this.generation) return;
    this.openSocket(generation, baseUrl, token, false);
  }

  private openSocket(generation: number, baseUrl: string, token: string, retriedAuth: boolean): void {
    let socket: SocketLike;
    try {
      socket = this.options.socketFactory(websocketUrl(baseUrl));
    } catch (error) {
      this.handleFailure(toHaError(error));
      return;
    }
    this.socket = socket;
    socket.binaryType = 'arraybuffer';
    let authenticated = false;
    const connectTimer = setTimeout(() => {
      if (!authenticated && generation === this.generation) {
        this.teardownSocket(new HaError('timeout', 'Timed out connecting'));
        this.handleFailure(new HaError('timeout', `No answer from ${new URL(baseUrl).host}`));
      }
    }, this.options.connectTimeoutMs);

    socket.onmessage = (event) => {
      if (generation !== this.generation || typeof event.data !== 'string') return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        return;
      }
      const messages = (Array.isArray(parsed) ? parsed : [parsed]) as IncomingMessage[];
      for (const message of messages) {
        if (message.type === 'auth_required') {
          socket.send(JSON.stringify({ type: 'auth', access_token: token }));
        } else if (message.type === 'auth_ok') {
          authenticated = true;
          clearTimeout(connectTimer);
          this.attempt = 0;
          this.nextId = 1;
          this.setState({ status: 'ready', baseUrl, haVersion: message.ha_version });
          this.startPing(generation);
          this.resubscribe();
          const waiters = this.readyWaiters;
          this.readyWaiters = [];
          for (const waiter of waiters) waiter.resolve();
        } else if (message.type === 'auth_invalid') {
          clearTimeout(connectTimer);
          this.teardownSocket(new HaError('auth', message.message));
          if (retriedAuth) {
            if (!this.options.trustAuthFailure(baseUrl)) {
              // Probably someone else's Home Assistant at a shared local address: try elsewhere.
              this.options.onUntrustedAuthFailure(baseUrl);
              this.handleFailure(new HaError('network', 'A different Home Assistant answered at this address'));
              return;
            }
            this.failAuth(new HaError('auth', 'Home Assistant rejected the login. Please log in again.'));
            return;
          }
          this.options
            .accessToken(true)
            .then((fresh) => {
              if (generation === this.generation) this.openSocket(generation, baseUrl, fresh, true);
            })
            .catch((error: unknown) => {
              if (generation !== this.generation) return;
              const haError = toHaError(error);
              if (haError.kind === 'auth') this.failAuth(haError);
              else this.handleFailure(haError);
            });
          return;
        } else {
          this.dispatch(message);
        }
      }
    };
    socket.onclose = () => {
      clearTimeout(connectTimer);
      if (generation !== this.generation || this.socket !== socket) return;
      this.teardownSocket(new HaError('network', 'Connection lost'));
      this.handleFailure(new HaError('network', authenticated ? 'Connection lost' : `Could not connect to ${new URL(baseUrl).host}`));
    };
    socket.onerror = () => {
      // onclose follows and carries the handling.
    };
  }

  private dispatch(message: IncomingMessage): void {
    if (message.type === 'result') {
      const pending = this.pending.get(message.id);
      if (pending) {
        this.pending.delete(message.id);
        if (pending.timer) clearTimeout(pending.timer);
        if (message.success) pending.resolve(message.result ?? null);
        else pending.reject(commandError(message.error?.code ?? 'unknown_error', message.error?.message ?? 'Request failed'));
      }
    } else if (message.type === 'event') {
      this.bySocketId.get(message.id)?.onEvent(message.event);
    } else if (message.type === 'pong') {
      if (this.pongTimer) clearTimeout(this.pongTimer);
      this.pongTimer = null;
      const pending = this.pending.get(message.id);
      if (pending) {
        this.pending.delete(message.id);
        // Its timer could otherwise remove a later command that reuses the id after a reconnect.
        if (pending.timer) clearTimeout(pending.timer);
        pending.resolve(null);
      }
    }
  }

  private sendCommand<T>(message: Record<string, unknown>, timeoutMs: number): Promise<T> {
    const socket = this.socket;
    if (!socket || socket.readyState !== OPEN || this.stateValue.status !== 'ready') {
      return Promise.reject(new HaError('network', 'Not connected'));
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              this.pending.delete(id);
              reject(new HaError('timeout', 'Home Assistant took too long to answer'));
            }, timeoutMs)
          : null;
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      socket.send(JSON.stringify({ ...message, id }));
    });
  }

  private async sendSubscription(subscription: Subscription): Promise<void> {
    const socket = this.socket;
    if (!socket || this.stateValue.status !== 'ready') throw new HaError('network', 'Not connected');
    const id = this.nextId;
    subscription.socketId = id;
    this.bySocketId.set(id, subscription);
    try {
      await this.sendCommand(subscription.message, this.options.commandTimeoutMs);
    } catch (error) {
      this.bySocketId.delete(id);
      subscription.socketId = null;
      throw error;
    }
  }

  private resubscribe(): void {
    for (const subscription of this.subscriptions) {
      if (subscription.persistent) this.restore(subscription, 0);
    }
  }

  /**
   * Re-sends a persistent subscription after a reconnect. A slow or dropped answer is retried (live
   * cards would otherwise go quiet without telling anyone); a refusal from HA ends it.
   */
  private restore(subscription: Subscription, attempt: number): void {
    const generation = this.generation;
    this.sendSubscription(subscription).catch((error: unknown) => {
      const haError = toHaError(error);
      const transient = haError.kind === 'timeout' || haError.kind === 'network';
      if (transient && attempt < 3) {
        setTimeout(() => {
          // A newer connection resubscribes everything itself.
          if (generation !== this.generation || this.stateValue.status !== 'ready') return;
          if (!this.subscriptions.has(subscription) || subscription.socketId !== null) return;
          this.restore(subscription, attempt + 1);
        }, 2_000 * (attempt + 1));
        return;
      }
      // It stays registered: the next reconnect tries again.
      subscription.onEnd?.(haError);
    });
  }

  private startPing(generation: number): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (generation !== this.generation || !this.socket || this.socket.readyState !== OPEN) return;
      const id = this.nextId++;
      this.socket.send(JSON.stringify({ id, type: 'ping' }));
      if (this.pongTimer) return;
      this.pongTimer = setTimeout(() => {
        this.pongTimer = null;
        if (generation !== this.generation) return;
        this.teardownSocket(new HaError('network', 'Connection stopped responding'));
        this.handleFailure(new HaError('network', 'Connection stopped responding'));
      }, this.options.pongTimeoutMs);
    }, this.options.pingIntervalMs);
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.pongTimer) clearTimeout(this.pongTimer);
    this.pingTimer = null;
    this.pongTimer = null;
  }

  private teardownSocket(reason: HaError): void {
    this.stopPing();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
      try {
        socket.close();
      } catch {
        // Already closed.
      }
    }
    for (const [id, pending] of this.pending) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(reason);
      this.pending.delete(id);
    }
    this.bySocketId.clear();
    for (const subscription of [...this.subscriptions]) {
      subscription.socketId = null;
      if (!subscription.persistent) {
        this.subscriptions.delete(subscription);
        subscription.onEnd?.(reason);
      }
    }
  }

  private handleFailure(error: HaError): void {
    if (error.kind === 'auth') {
      this.failAuth(error);
      return;
    }
    const delay = Math.min(
      this.options.backoffMaxMs,
      this.options.backoffInitialMs * 2 ** Math.max(0, this.attempt - 1),
    );
    const jittered = Math.round(delay * (0.8 + Math.random() * 0.4));
    const retryAt = this.options.now() + jittered;
    this.setState({ status: 'waiting', retryAt, attempt: this.attempt, error });
    this.clearRetry();
    const generation = this.generation;
    this.retryTimer = setTimeout(() => {
      if (generation === this.generation) void this.connect();
    }, jittered);
  }

  private failAuth(error: HaError): void {
    this.generation++;
    this.clearRetry();
    this.teardownSocket(error);
    this.setState({ status: 'auth-failed', error });
    this.rejectReadyWaiters(error);
  }

  private rejectReadyWaiters(error: HaError): void {
    const waiters = this.readyWaiters;
    this.readyWaiters = [];
    for (const waiter of waiters) waiter.reject(error);
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }
}

function toHaError(error: unknown): HaError {
  if (error instanceof HaError) return error;
  return new HaError('network', error instanceof Error ? error.message : String(error));
}
