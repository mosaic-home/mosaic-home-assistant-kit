# @mosaic-home/ha-client

A typed Home Assistant client with no UI and no dependencies: OAuth login and token refresh, one WebSocket that
reconnects by itself, REST helpers, Assist pipeline runs, per-user storage, and picking the address of a home that
answers. Runs in browsers, WebViews and Node 22 or newer.

Part of the [Mosaic Home Assistant kit](https://github.com/mosaic-home/mosaic-home-assistant-kit).

## Install

```sh
npm install @mosaic-home/ha-client
```

## Use

```ts
import { HaConnection, TokenManager, callService, fetchTransport, getStates, longLivedTokens } from '@mosaic-home/ha-client';

const baseUrl = 'http://homeassistant.local:8123';
const tokens = new TokenManager({
  http: fetchTransport,
  client: { clientId: 'https://example.org/my-app/', redirectUri: 'https://example.org/my-app/auth/callback' },
  tokens: longLivedTokens('<a long-lived access token>'),
  baseUrl: () => baseUrl,
});

const connection = new HaConnection({
  resolveUrl: async () => baseUrl,
  accessToken: (force) => tokens.accessToken(force),
});
connection.start();
await connection.whenReady();

const states = await getStates(connection);
console.log(states.find((s) => s.entity_id === 'light.kitchen')?.state);
await callService(connection, 'light', 'turn_on', { entity_id: 'light.kitchen' }, { brightness_pct: 60 });

connection.stop();
```

For an OAuth login, build the login page address with `authorizeUrl` (and `createPkce` when `supportsPkce` says
the server takes it), read the code from the redirect with `parseRedirect`, and trade it for tokens with
`exchangeCode`. Pass `onTokens` to `TokenManager` to save refreshed tokens.

`candidateBaseUrls` turns a typed address into the base URLs to try: a host typed without a scheme gets https only,
unless `isLocalHost` says it is on a home network (single-label, `.local`, `.lan`, `.home.arpa`, private,
link-local and loopback addresses); http is used for other hosts only when the person typed `http://`. Before
sending the access token with a request for a URL that an entity attribute or a reply supplied (a picture, audio),
resolve it with `resolveAgainstBase` and send the token only if `isWithinBase` is true.

## What it needs

- A Home Assistant address and either a long-lived access token or an OAuth client id (a web address that
  identifies your app, as Home Assistant's authentication docs describe).
- A WebSocket implementation: the global `WebSocket` by default, or your own through `socketFactory`.
- An `HttpTransport` for REST calls: `fetchTransport` in a browser or Node, or native HTTP in an app (Home Assistant
  sends no CORS headers for an app's origin; see `@mosaic-home/capacitor-home-assistant`).

## Licence

Apache-2.0.
