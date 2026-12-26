# @mosaic-home/capacitor-ha-widgets

Android home-screen widgets for Home Assistant, as a Capacitor plugin. Every widget type in
[`@mosaic-home/ha-widgets`](../ha-widgets) appears in the launcher's widget list. Each widget runs the same
widget logic as the app, fetches what it needs from Home Assistant's REST API and draws itself with
`RemoteViews`, with the app closed.

Part of the [Mosaic Home Assistant kit](https://github.com/mosaic-home/mosaic-home-assistant-kit).

## Install

```sh
npm install @mosaic-home/capacitor-ha-widgets @mosaic-home/capacitor-home-assistant @mosaic-home/ha-widgets
npx cap sync android
```

The Android library ships inside the npm package; `npx cap sync` adds it to the app's Gradle build. The native
plugin is named `HomeWidgets`. It depends on `@mosaic-home/capacitor-home-assistant`, which holds the tokens the
widgets use.

## Use

```ts
import { homeWidgets, type WidgetTheme } from '@mosaic-home/capacitor-ha-widgets';
import { newConfig } from '@mosaic-home/ha-widgets';

// Once signed in (tokens saved with storeTokens(accountId, …) from capacitor-home-assistant):
await homeWidgets.setAccount({
  accountId: '<the Home Assistant user id>',
  urls: ['http://homeassistant.local:8123'],
  clientId: 'https://example.org/my-app/',
  temperatureUnit: '°C',
  lengthUnit: 'km',
});

const palette = {
  surface: '#16181d', raised: '#1f2228', text: '#eceef2', muted: '#9a9ea8', faint: '#6b6f78',
  accent: '#6b93ff', onAccent: '#0f1013', success: '#2ec4a6', warning: '#ffb547', danger: '#ff7a6b',
  info: '#6bc4ff', heat: '#ff9a5a', cool: '#5ab4ff', lightOn: '#ffd166',
};
const theme: WidgetTheme = { mode: 'dark', light: palette, dark: palette, corners: 'medium', opacity: 1 };

// Ask the launcher to place a widget; false when it can't (the person adds it from the widget list).
const requested = await homeWidgets.pin(newConfig('thermostat', ['climate.hall']), theme);

// Background updates every 15 minutes, the default (0: only when tapped or the app opens).
await homeWidgets.setInterval(15);

// While the app is open, pass on the entities your own live connection saw change: widgets showing them redraw.
await homeWidgets.statesChanged(['light.kitchen']);

// Opt-in "live while the screen is on": a foreground service keeps one WebSocket to Home Assistant while the
// screen is on, with a silent notification (asks for the notification permission on Android 13+).
const live = await homeWidgets.setLive(true);

// Opt-in "ask before acting", off by default: a tap that changes something (a service call or a question to the
// assistant) first shows one question with Cancel. The same for every entity and widget.
await homeWidgets.setConfirm(true);
```

Live mode adds a foreground service of type `specialUse` and the `FOREGROUND_SERVICE`,
`FOREGROUND_SERVICE_SPECIAL_USE`, `POST_NOTIFICATIONS` and `RECEIVE_BOOT_COMPLETED` permissions to the app's
manifest. An app that publishes on Google Play declares the service in Play Console (App content, foreground
service permissions); an app that never offers the mode can drop them with
`tools:node="remove"`. Tapping the notification opens the app; `takeOpenTarget()` or `onOpenLive` tell it to show
the setting.

The live connection tries the account's `https://` addresses first, so its token travels encrypted whenever one
answers; with only a local `http://` address it goes over `ws://` in clear text, like the periodic refresh.

When someone places a widget from the launcher, Android opens the plugin's `ConfigureActivity`, a Capacitor
`BridgeActivity` that loads the app's own pages. The app calls `takeConfigureRequest()` to learn which widget is
being set up, then `finishConfigure(widgetId, { config, theme })` to place it, or `finishConfigure(widgetId)` to
cancel. `list()` returns the placed widgets with their settings and last view. `onOpen` reports a widget tap that
opened the app. Off Android every call does nothing, so an app can call them unconditionally.

## What it needs

- Capacitor 8 (`@capacitor/core` 8 or newer as a peer dependency).
- Android 8.0 (API 26) or newer, Java 21 for the build.
- An up-to-date Android System WebView: the widget logic runs in its JavaScript sandbox through
  `androidx.javascriptengine`. `isSupported()` says whether the phone has it, and whether the launcher can pin.
- A signed-in account: tokens under `tokens.<accountId>` in `@mosaic-home/capacitor-home-assistant`'s storage.

## Generated files

The launcher entries (one provider class, manifest entry, size, preview and icon per widget type), the engine
bundle and the icon paths are written from the catalogue by `tools/generate.ts` when the package is built. They
are not kept in git, but they are in the published package.

## Licence

Apache-2.0. Icons are Material Design Icons from `@mdi/js` (Apache-2.0).
