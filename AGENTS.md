# Notes for agents

Read README.md (packages, commands) and docs/architecture.md first. This file holds what they don't: the
project's rules and how the pieces must change together. The workspace rules (clean room, nothing personal, no
ESPHome, permissive dependencies only, no licence paperwork files) apply here in full.

## Rules

- **No coupling to one app or one home.** The kit serves any app that talks to Home Assistant. Never assume entity
  names, areas, agents, languages or anyone's setup; everything comes from the Home Assistant it is pointed at.
  Never assume what a home contains or what an entity means either: no special treatment of some devices over
  others, only options the person sets. Nothing app-specific goes into a package. Examples use generic ids
  (`light.kitchen`, `climate.hall`, `homeassistant.local`, `192.0.2.10`).
- **Public APIs only.** Talk to Home Assistant through its documented WebSocket, REST and authentication APIs.
- **Secrets never leave the device.** Tokens live in `SecureStore` under `tokens.<accountId>`; never log or print
  them, in TypeScript or Java. `WidgetStore` holds settings and views, never secrets.
- **Installed, never vendored.** Dependencies come from npm, Gradle or Maven Central, pinned to an exact version and
  used unmodified. The Android libraries inside the Capacitor packages are our own code.
- **Releases from a local machine only.** `npm run release` publishes; there is no CI publishing and no npm
  token in the repository. Don't add one.

## Checks

- `npm run check` must pass: lint, typecheck, unit tests, and `generate:check`, which fails when the generated
  Android files are out of date with the catalogue (run `npm run build` to rewrite them).
- Tests: `packages/ha-client/test/unit` and `packages/ha-widgets/test`. A new widget type or behaviour gets a
  test in `packages/ha-widgets/test/widgets.test.ts`.
- `packages/ha-java` stays plain Java: no Android or Capacitor imports. `capacitor-home-assistant` compiles its sources in, so
  an app never adds both. Its checks: `npm run test:java` (JDK 17).
- The Java code has no build of its own here; it is compiled by an app that installs the packages (for example the
  widgets app, after `npx cap sync android`). Build one after changing Java.

## Adding or changing a widget type

1. Write the type in `packages/ha-widgets/src/widgets/` (`controls.ts` for things you operate, `values.ts` for
   things you read) and add it to `WIDGET_TYPES` in `packages/ha-widgets/src/catalog.ts`, where its position is
   its place in the gallery.
2. Add tests in `packages/ha-widgets/test/widgets.test.ts`.
3. `npm run build` regenerates the Android side (provider class, manifest entry, launcher size and preview, type
   icon, engine bundle). Never edit generated files by hand; they are listed in `.gitignore`.
4. If the type needs something new from Home Assistant, add the `Need` kind in `src/types.ts` and fetch it in
   both places that answer needs: an app's own code and `Fetcher.java`. Check it as a non-admin user too: REST
   `POST /api/template` answers 401 to non-admins, so templates go over the WebSocket (`render_template`).
5. Size rules shared by both renderers (`sizing.ts`/`Sizing.java`, `personLayout.ts`/`PersonLayout.java`) get
   cases in `packages/ha-widgets/test/sizing-cases.txt`, which both test suites read.
6. Home Assistant counts every API 401 as a failed login and can ban the address. Native code calls it only through
   `HaRest`, whose sign-in rules (`AuthRetry`, the `signedout.<account>` mark) stop all calls once a sign-in is
   turned down: never add a request path around them.

## Adding a card kind (`packages/cards`)

1. Add the kind to the `Card` union and its item limit in `src/model.ts`; write the recogniser in its own file and
   call it in `cardsFromTools` before the looser recognisers its results could be mistaken for. Put the lists it
   takes into `used`, so a timeline or status card is not made from them too.
2. Give it a one-letter code in `src/storage.ts` (encode and decode). Older clients drop codes they don't know.
3. Test positives, negatives (other tools' results that merely share a key, like `minutes`) and the encode/decode
   round trip. Break the recogniser's main rule once and check that the negatives fail.
4. Apps switch on `Card['kind']` exhaustively, so they stop type-checking until they draw the new kind. Before a
   release, apps get the package as an `npm pack` tarball: `npm run build -w @mosaic-home/cards`, then
   `npm pack -w @mosaic-home/cards --pack-destination <app>/.local-packages`, then
   `npm update @mosaic-home/cards` in the app (`npm install` keeps the old copy of a same-version tarball) and check
   that its lockfile `integrity` equals the one `npm pack` printed.

- The size a launcher reports is the size it draws, before Android 12 too: never subtract padding. A gap beside a part
  that can be hidden belongs to that part's margin, or it stays behind when the part goes.
- A tap's broadcast must end within Android's 10 s (`TapBurst.HOLD_MS`); later work goes to `RefreshWorker`.

## The View contract

`packages/ha-widgets/src/view.ts` is the contract between the widget logic and the two renderers: the React
`WidgetView.tsx` (`packages/ha-widgets/src/react/`) and the Java `Renderer.java`
(`packages/capacitor-ha-widgets/android/.../hawidgets/`). A new field, layout, tone or action in `View` is drawn
by both renderers in the same change, so a widget looks and behaves the same in an app's preview and on the home
screen. The sizes of faces and lists of people are worked out in `src/react/personLayout.ts` and `PersonLayout.java`,
which must give the same numbers. The same goes for `Action` kinds: `ActionReceiver.java` handles each one the React side passes to
`onAction`.

The engine bundle is versioned (`version` in `src/engine.ts`). Keep `needs`, `build` and `types` backwards
compatible with what `Engine.java` sends and expects.

## Writing code here

- TypeScript runs directly with Node 22.18 or newer (erasable syntax only).
- Multi-line edits from shell heredocs mangle backslashes; use the file tools.
- In a fresh checkout run `npm run build` before `npm run check`: some Android files are generated, not committed.
- A new version can take several minutes to show on npm after publishing. Wait and install again; don't republish.
- Never commit or push unless the owner himself asks for that one (workspace AGENTS.md, first rule).
