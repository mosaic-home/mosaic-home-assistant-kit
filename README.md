# Mosaic Home Assistant kit

Shared building blocks for apps that talk to **Home Assistant**: a typed client, a Capacitor plugin for signing
in and storing tokens on Android, Home Assistant widgets written once in TypeScript, and a Capacitor plugin that
puts those widgets on the Android home screen.

Part of [Mosaic Home](https://github.com/mosaic-home), a family of open-source Home Assistant projects. The kit
knows nothing about any one app or any one home: every entity, area and agent comes from the Home Assistant it is
pointed at.

## Packages

| Package | What it is |
|---|---|
| [`@mosaic-home/ha-client`](packages/ha-client) | UI-free Home Assistant client: OAuth, WebSocket, REST, Assist |
| [`@mosaic-home/cards`](packages/cards) | Turns Assist tool results into typed reply cards (forecast, media, timeline, travel, map and more), independent of any UI |
| [`@mosaic-home/ha-java`](packages/ha-java) | Plain Java for Android apps without Capacitor (a watch, say): WebSocket client, token rules |
| [`@mosaic-home/capacitor-home-assistant`](packages/capacitor-home-assistant) | Capacitor plugin: login page, Keystore token storage, mDNS discovery, native HTTP |
| [`@mosaic-home/ha-widgets`](packages/ha-widgets) | Widget logic written once, with a React renderer |
| [`@mosaic-home/capacitor-ha-widgets`](packages/capacitor-ha-widgets) | Capacitor plugin: the same widgets on the Android home screen |

**`@mosaic-home/ha-client`** is a typed TypeScript client with no UI and no dependencies. It covers the OAuth
login (authorisation URL, PKCE, code exchange, refresh, revoke) and a `TokenManager` that refreshes before
expiry. It also has one authenticated WebSocket per account that reconnects by itself, typed wrappers for the
commands apps use (states, `subscribe_entities`, services, history, areas, per-user storage), Assist pipeline
runs for text and audio, and probing of a home's addresses to pick the one that answers. It runs in a browser,
in a WebView and in Node.

**`@mosaic-home/capacitor-home-assistant`** is the Android side of signing in. It opens Home Assistant's own login
page in a native WebView and catches the redirect there, so no web server is involved and login works on a Home
Assistant without internet access. Tokens are kept in storage encrypted with an Android Keystore key, under
`tokens.<accountId>`. It finds Home Assistant on the network over mDNS, sends REST calls through native HTTP
(Home Assistant sends no CORS headers for an app's origin), and gives native code a small REST client (`HaRest`)
that reads the same tokens and refreshes them in place.

**`@mosaic-home/ha-widgets`** describes 26 widget types: light, thermostat, sensor, graph, weather, media player,
camera, to-do list, calendar, people, the assistant and more. Each type says which entities it takes, which
options it has, what it needs fetched (`needs`) and what it shows (`build`). What it shows is a `View`: plain
data with texts, tones, icons, controls, rows, a chart, forecast days or a picture. A React renderer
(`@mosaic-home/ha-widgets/react`) draws a `View` as a card. The same logic is also built into one script
(`@mosaic-home/ha-widgets/engine.js`) for Android's JavaScript engine.

**`@mosaic-home/capacitor-ha-widgets`** puts every widget type on the Android home screen, as a Capacitor plugin
named `HomeWidgets`. The app tells it which account to use and saves each widget's settings and theme. From
then on the widgets refresh on their own, with the app closed: they run the `ha-widgets` engine, fetch from Home
Assistant over REST, and draw the result with `RemoteViews`. It also handles the launcher's set-up step, pinning a
widget from the app, background refresh on a schedule, and taps that call services.

## How they fit together

```
                      @mosaic-home/ha-widgets  (needs → build → View)
                       │                    │
          React renderer (WidgetView)    engine.js, run by androidx.javascriptengine
                       │                    │      in the system WebView's sandbox
              cards in an app            Renderer.java → RemoteViews on the home screen
```

Widget logic is written once, in TypeScript. In an app, `needsFor` and `buildView` run directly and
`WidgetView` draws the result. On the home screen, the native side evaluates the engine bundle with
`androidx.javascriptengine`, which runs JavaScript in the system WebView's sandbox, so no JavaScript engine is
bundled with the app. The native renderer then draws the same `View` with `RemoteViews`. A widget therefore
looks and behaves the same in an app's preview and on the home screen.

The two Capacitor packages are ordinary npm packages with an Android library inside, the way Capacitor plugins
ship: `npx cap sync` includes the library in the app's Gradle build. Nothing is published to Maven.

## Use

```sh
npm install @mosaic-home/ha-client
npm install @mosaic-home/ha-widgets react             # React is only needed for the renderer
npm install @mosaic-home/capacitor-home-assistant @mosaic-home/capacitor-ha-widgets
npx cap sync android
```

Each package's README has a short example. The Capacitor packages need Capacitor 8 and Android 8.0 (API 26) or
newer; home-screen widgets also need an up-to-date Android System WebView.

## Develop

Requirements: Node 22.18 or newer (runs `.ts` directly).

```sh
npm install
npm run build      # build every package in dependency order, and the generated Android files
npm run check      # lint, typecheck, unit tests, and a check that the generated Android files are current
```

The Android side of the widgets is generated from the widget catalogue by
`packages/capacitor-ha-widgets/tools/generate.ts`: one provider class, manifest entry, size, preview and
type icon per widget type, the engine bundle, and the icon paths from `@mdi/js`. `npm run build` writes them.
They are git-ignored and shipped in the npm package.

## Releasing

Packages are published from a maintainer's own machine, never from CI.

1. Bump `version` in each changed `packages/*/package.json`, and the versions the other packages depend on.
2. Put an npm granular access token that may publish the `@mosaic-home` packages in the `MOSAIC_NPM_RELEASE_TOKEN`
   environment variable (the repository's `.npmrc` reads it; without it npm works anonymously), then run
   `npm run release` (or `npm run release -- --dry` to see what would happen). npm revokes publish tokens that
   bypass two-factor authentication in January 2027; after that, publish with a second factor or through npm's
   staged publishing.

The release script builds and checks everything, then publishes in dependency order (`ha-client`, `cards`, `ha-java`,
`capacitor-home-assistant`, `ha-widgets`, `capacitor-ha-widgets`). It skips any version already on npm, so it can
be run again after a failure.

## Licence

Apache-2.0 (see [LICENSE](LICENSE)). Icons are Material Design Icons from the `@mdi/js` package (Apache-2.0),
installed as a dependency. Not affiliated with the Open Home Foundation or Nabu Casa.
