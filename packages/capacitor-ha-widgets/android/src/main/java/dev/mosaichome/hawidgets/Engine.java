package dev.mosaichome.hawidgets;

import android.content.Context;

import androidx.javascriptengine.JavaScriptIsolate;
import androidx.javascriptengine.JavaScriptSandbox;

import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/**
 * Runs the widgets' own logic (the @mosaic-home/ha-widgets engine bundle, the same code the apps use)
 * in Android's JavaScript sandbox, which lives in the system WebView: what each widget needs fetched,
 * and what it shows. One engine serves a whole refresh; close it after.
 */
final class Engine implements AutoCloseable {

    static final class Unavailable extends Exception {
        Unavailable(String message) {
            super(message);
        }
    }

    private static final String BUNDLE = "mosaic-widgets-engine.js";
    private static String bundle;

    private final JavaScriptSandbox sandbox;
    private final JavaScriptIsolate isolate;

    private Engine(JavaScriptSandbox sandbox, JavaScriptIsolate isolate) {
        this.sandbox = sandbox;
        this.isolate = isolate;
    }

    static boolean isSupported() {
        return JavaScriptSandbox.isSupported();
    }

    /** Starts the sandbox and loads the bundle. Call off the main thread. */
    static Engine open(Context context) throws Unavailable {
        if (!JavaScriptSandbox.isSupported()) throw new Unavailable("Update Android System WebView to use widgets");
        JavaScriptSandbox sandbox = null;
        ListenableFuture<JavaScriptSandbox> connecting = null;
        try {
            connecting = JavaScriptSandbox.createConnectedInstanceAsync(context.getApplicationContext());
            sandbox = connecting.get(15, TimeUnit.SECONDS);
            JavaScriptIsolate isolate = sandbox.createIsolate();
            isolate.evaluateJavaScriptAsync(bundle(context)).get(15, TimeUnit.SECONDS);
            return new Engine(sandbox, isolate);
        } catch (Exception e) {
            if (sandbox != null) sandbox.close();
            else if (connecting != null) closeWhenConnected(connecting);
            throw new Unavailable("Couldn't start the widget engine");
        }
    }

    /**
     * Only one sandbox of this kind may exist per process, and a new one fails until the last is closed. A connection
     * that arrives after we stopped waiting would hold that place for good, so it is closed as soon as it arrives.
     */
    private static void closeWhenConnected(ListenableFuture<JavaScriptSandbox> connecting) {
        connecting.cancel(true);
        connecting.addListener(() -> {
            try {
                if (!connecting.isCancelled()) connecting.get().close();
            } catch (Exception ignored) {
                // It never connected: nothing to close.
            }
        }, Runnable::run);
    }

    private static synchronized String bundle(Context context) throws Exception {
        if (bundle != null) return bundle;
        try (InputStream in = context.getAssets().open(BUNDLE)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            int read;
            while ((read = in.read(buffer)) > 0) out.write(buffer, 0, read);
            bundle = out.toString(StandardCharsets.UTF_8.name());
        }
        return bundle;
    }

    private String call(String function, JSONObject input) throws Unavailable {
        try {
            String code = "MosaicWidgets." + function + "(" + JSONObject.quote(input.toString()) + ")";
            return isolate.evaluateJavaScriptAsync(code).get(10, TimeUnit.SECONDS);
        } catch (Exception e) {
            throw new Unavailable("The widget engine stopped");
        }
    }

    /** What a widget needs fetched (the engine's Need[]). */
    JSONArray needs(JSONObject config, JSONObject context) throws Unavailable {
        try {
            return new JSONArray(call("needs", new JSONObject().put("config", config).put("context", context)));
        } catch (Unavailable unavailable) {
            throw unavailable;
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    /** What a widget shows (the engine's View). */
    JSONObject build(JSONObject config, JSONObject data, JSONObject context) throws Unavailable {
        try {
            return new JSONObject(call("build", new JSONObject().put("config", config).put("data", data).put("context", context)));
        } catch (Unavailable unavailable) {
            throw unavailable;
        } catch (Exception e) {
            throw new Unavailable("The widget engine sent something unexpected");
        }
    }

    @Override
    public void close() {
        try {
            isolate.close();
        } catch (Exception ignored) {
            // Closing anyway.
        }
        sandbox.close();
    }
}
