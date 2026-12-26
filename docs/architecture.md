# Architecture

Two kinds of package are used here: plain TypeScript (`ha-client`, `ha-widgets`) and Capacitor plugins with an Android library
inside (`capacitor-home-assistant`, `capacitor-ha-widgets`). `ha-java` holds the plain Java that also serves an Android app
without Capacitor; `capacitor-home-assistant` compiles it in. All data travels between the phone and the
person's own Home Assistant.

```
┌───────────────────────────── Android app (Capacitor) ─────────────────────────────┐
│  App UI (WebView)                                                                   │
│    @mosaic-home/ha-client      OAuth, WebSocket, live states                        │
│    @mosaic-home/ha-widgets     needsFor / buildView / WidgetView (previews)         │
│        │ storeTokens            │ setAccount, save, pin, setInterval                │
│        ▼                        ▼                                                   │
│  SecureStore (Keystore)    HomeWidgetsPlugin ──▶ WidgetStore (preferences)          │
│  tokens.<accountId>             │                                                   │
│        ▲                        ▼                                                   │
│        └──── HaRest ◀── Refresher: Engine.needs → Fetcher → Engine.build → Renderer │
│                 │                                                    │              │
└─────────────────┼────────────────────────────────────────────────────┼──────────────┘
                  ▼                                                    ▼
      User's Home Assistant (REST)                       RemoteViews on the home screen
```

## ha-client

A UI-free TypeScript client. `auth.ts` builds the login address, parses the redirect (checking `state`),
exchanges the code (with PKCE when the server takes it), refreshes and revokes. `TokenManager` refreshes shortly
before expiry, with one refresh in flight at a time. `connection.ts` keeps one authenticated WebSocket: commands
wait for it to be ready, subscriptions are sent again after a reconnect, and a ping keeps it honest.
`reachability.ts` probes every known address of a home and prefers a home address over a remote one. `api.ts`
wraps the commands apps use, so UI code never writes a raw message.

## cards

Turns the results of an Assist agent's tool calls into typed reply cards: forecast, media, timeline, links,
status, progress, history, checklist, facts, map, and entity or device cards. It has no UI and one dependency
(`ha-client`, for the JSON type). Cards are worked out from the tool results after the fact, never asked from the
agent: each recogniser looks through a result for the shape it knows, most specific first, and a list one card has
taken is not offered to the next. What the caller knows about the home (which device an entity belongs to, where a
person is) comes in through a small lookup interface. Cards also encode to and decode from compact JSON for
storage. Each app renders the cards its own way.

Most kinds keep the richest result of one call. Travel is the exception: agents often ask once per destination, so
every call's journeys go into one `travel` card, in the order they were asked (a later answer for the same
destination and mode replaces the earlier one in its place). A journey needs a destination, a time in minutes and
something only a journey has: a distance, rides, a usual time, or a route name together with a mode or a start.
Departure boards (entries with a platform or a scheduled or expected time) and short route codes ("12") never
count, so timers, countdowns and departures stay what they are. Home Assistant's travel time sensors, returned as
`{ entity_id, state, attributes }`, read the same way, and their entities get no card of their own. A journey's
`tone` reads its delay against the usual time (`journeyTone`): good up to 4 minutes late and under a fifth of the
usual time; bad from 15 minutes late, or from 5 minutes when that is half the usual time; worth a look in between
(from 2 minutes when that is a fifth); none without a usual time. An alternative is kept only when it goes another
way (other roads, lines or departure) and takes at most 10 minutes or half the main time longer.

## capacitor-home-assistant

- **Login.** `LoginActivity` opens Home Assistant's login page in a WebView. When the WebView is about to load the
  redirect address, it stops and hands the address (with the code) back to JavaScript. The redirect page is never
  loaded.
- **Tokens.** `SecureStore` keeps values encrypted with a key held by the Android Keystore. An account's tokens are
  JSON under `tokens.<accountId>`: `{kind, accessToken, refreshToken, expiresAt}`, written by `storeTokens`.
- **Native REST.** `HaRest` is what native code uses without the WebView: it picks the first address that
  answers, refreshes the access token when it is due and writes it back to `SecureStore`, and reads states,
  history and camera images, calls services (with or without a response) and asks the conversation agent.
- **Shared Java.** The WebSocket client and the rules for tokens and sign-ins are in `ha-java`, in the same Java package. The
  Gradle build looks for it in `node_modules`, from this package upwards.
- **Discovery.** mDNS for `_home-assistant._tcp`, reported to JavaScript as servers are found.

## ha-widgets

Each `WidgetType` in `catalog.ts` has entities, options, sizes, `needs(config, context)` and
`build(config, data, context)`. `needs` lists what to fetch: a state, every entity of a domain, history, a
service's response (forecasts, calendar events, to-do items), or the assistant's last answer. `build` turns what
was fetched into a `View` (`view.ts`): texts, a tone, an icon, controls with their actions, rows, a chart, a gauge,
forecast days or a picture. `View` is the contract every renderer draws.

`engine.ts` is bundled by Vite into `dist/engine.js`, a classic script with no imports. It sets
`globalThis.MosaicWidgets` with `needs`, `build` and `types`, each taking and returning JSON strings.

## capacitor-ha-widgets

### Settings

The app calls `setAccount` (account id, addresses, OAuth client id, temperature and length units) and `save` (a widget's
config and theme) through `HomeWidgetsPlugin`. These go into `WidgetStore`, plain shared preferences with no
secrets. Each refresh also writes the last view drawn there, so a widget can be drawn again at once (after a
resize or a restart) without asking Home Assistant.

### Refresh

`Refresher` brings widgets up to date, one refresh at a time:

1. `Engine` starts a `JavaScriptSandbox` from `androidx.javascriptengine`, which runs in the system WebView's
   process, and evaluates the engine bundle from the package's assets.
2. `Engine.needs` asks what each widget needs.
3. `Fetcher` gets it through `HaRest`: every state in one request when several widgets need them, single states,
   history, and service responses. Each answer is kept for the rest of the refresh. `Pictures` fetches camera
   images, media artwork and people's photos, scales them down and keeps them in the app's cache.
4. `Engine.build` returns the `View`.
5. `Renderer` draws it as `RemoteViews`: one layout per size the launcher may show, built from small pieces
   (header, value, rows, buttons, forecast, chart, picture) and coloured from the widget's `Theme`.

A failure keeps the last view, with a note on it. `MosaicWidgetProvider` (one generated subclass per widget type,
in `Providers.java`) draws the stored view at once when the launcher asks, then starts a refresh. It forgets a
widget's settings when it is removed.

### Background

`RefreshWorker` runs refreshes through WorkManager: a unique periodic job at the interval the app set with
`setInterval` (15 minutes by default and at least, as WorkManager allows; 0 turns it off), one-off jobs when the
home screen or a tap asks, and one just after a running timer on a widget ends (the timer itself counts down in a
`Chronometer`, with no wake-ups). With no widgets placed, the periodic job is cancelled.

### Live updates

Each refresh keeps what every widget needed fetched; `Listeners` turns that into what the widget listens to
(entities, whole domains, or everything for a template that walks all states) and which widgets a set of changed
entities affects. `LiveUpdates` redraws those widgets, gathering changes into one refresh (300 ms after a quiet
spell, then at most every 2 s). Two sources feed it:

- **The app, while it is open.** It already follows every entity over its own WebSocket and passes the changed ids
  to `statesChanged`.
- **"Live while the screen is on"** (`setLive`, off by default). `LiveService` is a foreground service of type
  `specialUse` with a silent notification that opens the app's setting. While the screen is on it keeps one
  `WebSocketClient` to Home Assistant (`HaRest.webSocketUrl`: the session's own base, so the token goes nowhere
  else), subscribes with `subscribe_entities` to the entities placed widgets listen to (to every entity when one
  listens to a domain), and redraws what each event affects; the first event brings every listening widget up to
  date. It pings every 30 s, gives a silent link up after 75 s and reconnects with `Backoff` (1 s doubling to a
  minute, ±20 %, at once when a network comes back). With the screen off it closes the socket and idles: Android
  12+ won't let a background app start a foreground service again, so it stays to hear `ACTION_SCREEN_ON`.
  `LiveMode` decides: off (mode off, signed out or no listening widget: the service stops), idle (screen off) or
  live. `sync` is called whenever one of those inputs changes, at app start, on widget taps (which may start the
  service) and by `BootReceiver` after a restart or an update.

### Taps (bursts)

A service tap refreshes the widgets showing the entity it names at once, then 2 s and 10 s later (`TapBurst`; a new
tap replaces the rest of the previous burst). While the live connection is up only the first refresh runs.
Android reports an app as not responding when a tap's broadcast is held for 10 s, so it is let go after 8 s at the
latest, whatever is still running, and the 10 s refresh is background work (`RefreshWorker.late`).

### Taps

Controls and rows carry an `Action`. `Renderer` turns `open-app` into an intent that opens the app at that
widget's settings (the app reads it with `takeOpenRequest`, or gets the `open` event while running). Every other
action becomes a broadcast to `ActionReceiver`, which:

- `service`: calls the service through `HaRest`, then refreshes in a burst (see Taps above);
- `assist`: sends the widget's text to the conversation agent, stores the answer, and refreshes so the widget
  shows it;
- `refresh`: refreshes.

With **"ask before acting"** (`setConfirm`, off by default), a `service` or `assist` tap opens `ConfirmActivity`
instead: one question with Cancel, and going ahead sends the same broadcast. It is decided as the widget is drawn,
because a broadcast receiver may not open an activity from the background (Android 10+), so changing the setting
redraws every widget. `Confirm.java` and `confirm.ts` (for an app's previews) word the question and are checked
against the same cases (`ha-widgets/test/confirm-cases.txt`). No entity or widget is treated differently.

### Placing a widget

- **From the launcher.** Each provider names `ConfigureActivity` as its configure step. It is a Capacitor
  `BridgeActivity`, so it shows the app's own pages in a window of their own. The app calls
  `takeConfigureRequest()`, lets the person set the widget up, and answers with `finishConfigure`. Backing out
  leaves no widget behind.
- **From the app.** `pin` calls `AppWidgetManager.requestPinAppWidget` with a callback to `PinnedReceiver` and
  keeps the settings as pending. When the launcher has placed the widget, `PinnedReceiver` gives it those settings
  and refreshes it.

### Generated files

`tools/generate.ts` reads `WIDGET_TYPES` and writes the launcher side: `Providers.java`, the manifest receivers,
the `appwidget-provider` XML (sizes, previews, configure activity), preview layouts and type icons, plus the engine
bundle and the `@mdi/js` icon paths (`Icons.java` draws them). `--check` compares instead of writing; it is part of
`npm run check`.
