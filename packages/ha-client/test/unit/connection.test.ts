import { afterEach, describe, expect, it, vi } from 'vitest';
import { HaConnection, type ConnectionState } from '../../src/connection.ts';
import { getConfig, subscribeUserData } from '../../src/api.ts';
import { HaError } from '../../src/errors.ts';
import { FakeServer, flush } from './fake-socket.ts';

function connect(server: FakeServer, token = 'good', refreshed = 'good') {
  const accessToken = vi.fn(async (force: boolean) => (force ? refreshed : token));
  const conn = new HaConnection({
    resolveUrl: async () => 'http://ha.local:8123',
    accessToken,
    socketFactory: server.factory,
    backoffInitialMs: 10,
    backoffMaxMs: 40,
    pingIntervalMs: 50,
    pongTimeoutMs: 30,
  });
  return { conn, accessToken };
}

describe('HaConnection', () => {
  let conn: HaConnection | null = null;
  afterEach(() => conn?.stop());

  it('authenticates and runs commands', async () => {
    const server = new FakeServer();
    server.on('get_config', (msg, socket) => socket.result(msg.id, { location_name: 'Home', version: '2025.10.1' }));
    ({ conn } = connect(server));
    conn.start();
    const config = await getConfig(conn);
    expect(config.location_name).toBe('Home');
    expect(conn.haVersion).toBe('2025.10.1');
    expect(server.last.url).toBe('ws://ha.local:8123/api/websocket');
  });

  it('maps command errors onto kinds', async () => {
    const server = new FakeServer();
    server.on('cloud/status', (msg, socket) =>
      socket.push({ id: msg.id, type: 'result', success: false, error: { code: 'unauthorized', message: 'Unauthorized' } }),
    );
    ({ conn } = connect(server));
    conn.start();
    await expect(conn.command({ type: 'cloud/status' })).rejects.toMatchObject({ kind: 'forbidden' });
    await expect(conn.command({ type: 'nope' })).rejects.toMatchObject({ kind: 'unsupported' });
  });

  it('refreshes the token once when HA rejects it', async () => {
    const server = new FakeServer();
    const made = connect(server, 'stale', 'good');
    conn = made.conn;
    conn.start();
    await conn.whenReady(1000);
    expect(made.accessToken).toHaveBeenCalledWith(true);
  });

  it('gives up with auth-failed when even a fresh token is rejected', async () => {
    const server = new FakeServer();
    const made = connect(server, 'stale', 'also-stale');
    conn = made.conn;
    const states: ConnectionState['status'][] = [];
    conn.onState((s) => states.push(s.status));
    conn.start();
    await expect(conn.whenReady(1000)).rejects.toMatchObject({ kind: 'auth' });
    expect(conn.state.status).toBe('auth-failed');
    expect(states).not.toContain('waiting');
  });

  it('tries elsewhere instead of signing out when a different Home Assistant rejects the login', async () => {
    const server = new FakeServer();
    const untrusted: string[] = [];
    conn = new HaConnection({
      resolveUrl: async () => 'http://ha.local:8123',
      accessToken: async (force) => (force ? 'also-stale' : 'stale'),
      socketFactory: server.factory,
      backoffInitialMs: 10,
      backoffMaxMs: 40,
      trustAuthFailure: () => false,
      onUntrustedAuthFailure: (url) => untrusted.push(url),
    });
    const states: ConnectionState['status'][] = [];
    conn.onState((s) => states.push(s.status));
    conn.start();
    await vi.waitFor(() => expect(untrusted.length).toBeGreaterThan(0));
    expect(untrusted[0]).toBe('http://ha.local:8123');
    expect(states).toContain('waiting');
    expect(states).not.toContain('auth-failed');
  });

  it('goes to auth-failed when the refresh token is revoked', async () => {
    const server = new FakeServer();
    conn = new HaConnection({
      resolveUrl: async () => 'http://ha.local:8123',
      accessToken: async () => {
        throw new HaError('auth', 'revoked');
      },
      socketFactory: server.factory,
    });
    conn.start();
    await flush();
    expect(conn.state.status).toBe('auth-failed');
  });

  it('reconnects with back-off and re-establishes subscriptions', async () => {
    const server = new FakeServer();
    let value = 1;
    server.on('frontend/subscribe_user_data', (msg, socket) => {
      socket.result(msg.id, null);
      socket.event(msg.id, { value });
    });
    ({ conn } = connect(server));
    conn.start();
    const seen: unknown[] = [];
    await subscribeUserData(conn, 'k', (v) => seen.push(v));
    await flush();
    expect(seen).toEqual([1]);

    value = 2;
    server.last.drop();
    expect(conn.state.status).toBe('waiting');
    await vi.waitFor(() => expect(seen).toEqual([1, 2]), { timeout: 1000 });
    expect(server.sockets).toHaveLength(2);
  });

  it('rejects in-flight commands when the socket drops', async () => {
    const server = new FakeServer();
    server.on('slow', () => undefined);
    ({ conn } = connect(server));
    conn.start();
    await conn.whenReady();
    const pending = conn.command({ type: 'slow' });
    server.last.drop();
    await expect(pending).rejects.toMatchObject({ kind: 'network' });
  });

  it('reconnects when pongs stop arriving', async () => {
    const server = new FakeServer();
    server.answerPings = false;
    ({ conn } = connect(server));
    conn.start();
    await conn.whenReady();
    server.answerPings = true;
    await vi.waitFor(() => expect(server.sockets.length).toBeGreaterThanOrEqual(2), { timeout: 1000 });
  });

  it('reconnects on resume when the socket no longer answers', async () => {
    const server = new FakeServer();
    ({ conn } = connect(server));
    conn.start();
    await conn.whenReady();
    server.answerPings = false;
    await conn.checkAlive(30);
    server.answerPings = true;
    await vi.waitFor(() => expect(server.sockets.length).toBe(2), { timeout: 1000 });
  });

  it('waits for the connection before sending a command', async () => {
    const server = new FakeServer();
    server.reachable = false;
    server.on('get_config', (msg, socket) => socket.result(msg.id, { location_name: 'Later' }));
    ({ conn } = connect(server));
    conn.start();
    await flush();
    const pending = getConfig(conn);
    server.reachable = true;
    await expect(pending).resolves.toMatchObject({ location_name: 'Later' });
  });
});
