# @mosaic-home/ha-java

Plain Java for Android apps that talk to Home Assistant, with or without Capacitor. It uses only the Java standard library,
no Android classes, so it also runs and is tested on a desktop JVM.

Part of the [Mosaic Home Assistant kit](https://github.com/mosaic-home/mosaic-home-assistant-kit).

| Class (`dev.mosaichome.ha`) | What it does |
|---|---|
| `WebSocketClient` | A small WebSocket client for Home Assistant's WebSocket API |
| `TokenScope` | Which addresses may get the access token, and the WebSocket address of a Home Assistant |
| `ScopedGet` | Fetches a picture Home Assistant named; the token never follows a redirect to another host |
| `AuthRetry` | When a refused call means that the sign-in is gone |
| `TemplateReply` | Reads the answers to `render_template` |

## Use

`@mosaic-home/capacitor-home-assistant` includes these classes by itself: an app that has it needs nothing from here.

Another Android app installs the package and compiles the sources as its own:

```sh
npm install @mosaic-home/ha-java
```

```groovy
android.sourceSets.main.java.srcDir 'node_modules/@mosaic-home/ha-java/src/main/java'
```

Never do both in one app: the classes would be in it twice.

## Licence

Apache-2.0.
