package dev.mosaichome.ha;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Handler;
import android.os.Looper;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * What a Home Assistant app's web layer cannot do itself: Home Assistant's login page in a native
 * WebView, Keystore-backed token storage, and finding Home Assistant on the network over mDNS.
 */
@CapacitorPlugin(name = "HomeAssistant")
public class HomeAssistantPlugin extends Plugin {

    private static final String SERVICE_TYPE = "_home-assistant._tcp.";

    private NsdManager nsd;
    private NsdManager.DiscoveryListener discoveryListener;
    private final ArrayDeque<NsdServiceInfo> resolveQueue = new ArrayDeque<>();
    private boolean resolving = false;
    private final Set<String> reported = new HashSet<>();
    private final Handler main = new Handler(Looper.getMainLooper());

    /* ------------------------------ Login ------------------------------ */

    @PluginMethod
    public void login(PluginCall call) {
        String url = call.getString("url");
        String redirectUri = call.getString("redirectUri");
        if (url == null || redirectUri == null) {
            call.reject("url and redirectUri are required");
            return;
        }
        Intent intent = new Intent(getContext(), LoginActivity.class);
        intent.putExtra(LoginActivity.EXTRA_URL, url);
        intent.putExtra(LoginActivity.EXTRA_REDIRECT, redirectUri);
        intent.putExtra(LoginActivity.EXTRA_TITLE, call.getString("title", ""));
        startActivityForResult(call, intent, "onLoginResult");
    }

    @ActivityCallback
    private void onLoginResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null && data.getStringExtra(LoginActivity.EXTRA_RESULT) != null) {
            JSObject out = new JSObject();
            out.put("url", data.getStringExtra(LoginActivity.EXTRA_RESULT));
            call.resolve(out);
        } else {
            String error = data != null ? data.getStringExtra(LoginActivity.EXTRA_ERROR) : null;
            call.reject(error != null ? error : "Login cancelled");
        }
    }

    /* ------------------------------ Secure storage ------------------------------ */

    @PluginMethod
    public void secureSet(PluginCall call) {
        String name = call.getString("key");
        String value = call.getString("value");
        if (name == null || value == null) {
            call.reject("key and value are required");
            return;
        }
        try {
            synchronized (HaRest.TOKENS) {
                SecureStore.set(getContext(), name, value);
                // The app saved a sign-in: lift an earlier refusal, even for the same long-lived token typed again.
                if (name.startsWith("tokens.")) SecureStore.remove(getContext(), "signedout." + name.substring("tokens.".length()));
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not store securely: " + e.getMessage());
        }
    }

    @PluginMethod
    public void secureGet(PluginCall call) {
        String name = call.getString("key");
        JSObject out = new JSObject();
        out.put("value", name == null ? null : SecureStore.get(getContext(), name));
        call.resolve(out);
    }

    @PluginMethod
    public void secureRemove(PluginCall call) {
        String name = call.getString("key");
        if (name != null) {
            synchronized (HaRest.TOKENS) {
                SecureStore.remove(getContext(), name);
            }
        }
        call.resolve();
    }

    /* ------------------------------ Discovery ------------------------------ */

    @PluginMethod
    public void startDiscovery(PluginCall call) {
        stopDiscoveryInternal();
        nsd = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
        if (nsd == null) {
            call.reject("Network discovery unavailable");
            return;
        }
        reported.clear();
        discoveryListener = new NsdManager.DiscoveryListener() {
            @Override public void onStartDiscoveryFailed(String serviceType, int errorCode) {}
            @Override public void onStopDiscoveryFailed(String serviceType, int errorCode) {}
            @Override public void onDiscoveryStarted(String serviceType) {}
            @Override public void onDiscoveryStopped(String serviceType) {}
            @Override public void onServiceLost(NsdServiceInfo serviceInfo) {}

            @Override
            public void onServiceFound(NsdServiceInfo serviceInfo) {
                main.post(() -> {
                    resolveQueue.add(serviceInfo);
                    resolveNext();
                });
            }
        };
        try {
            nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discoveryListener);
            call.resolve();
        } catch (Exception e) {
            discoveryListener = null;
            call.reject("Could not search the network: " + e.getMessage());
        }
    }

    @SuppressWarnings("deprecation")
    private void resolveNext() {
        if (resolving || resolveQueue.isEmpty() || nsd == null) return;
        resolving = true;
        NsdServiceInfo info = resolveQueue.poll();
        nsd.resolveService(info, new NsdManager.ResolveListener() {
            @Override
            public void onResolveFailed(NsdServiceInfo serviceInfo, int errorCode) {
                main.post(() -> {
                    resolving = false;
                    resolveNext();
                });
            }

            @Override
            public void onServiceResolved(NsdServiceInfo serviceInfo) {
                main.post(() -> {
                    resolving = false;
                    report(serviceInfo);
                    resolveNext();
                });
            }
        });
    }

    @SuppressWarnings("deprecation")
    private void report(NsdServiceInfo info) {
        Map<String, byte[]> attributes = info.getAttributes();
        String name = text(attributes, "location_name");
        String uuid = text(attributes, "uuid");
        String version = text(attributes, "version");
        String url = text(attributes, "internal_url");
        if (url == null || url.isEmpty()) url = text(attributes, "base_url");
        InetAddress host = info.getHost();
        if ((url == null || url.isEmpty()) && host != null) {
            String address = host instanceof Inet4Address ? host.getHostAddress() : "[" + host.getHostAddress() + "]";
            url = "http://" + address + ":" + info.getPort();
        }
        if (url == null) return;
        url = url.replaceAll("/+$", "");
        String dedupe = uuid != null ? uuid : url;
        if (!reported.add(dedupe)) return;
        JSObject out = new JSObject();
        out.put("name", name != null && !name.isEmpty() ? name : info.getServiceName());
        out.put("url", url);
        out.put("uuid", uuid);
        out.put("version", version);
        notifyListeners("server", out);
    }

    private static String text(Map<String, byte[]> attributes, String key) {
        byte[] value = attributes.get(key);
        return value == null ? null : new String(value, StandardCharsets.UTF_8);
    }

    @PluginMethod
    public void stopDiscovery(PluginCall call) {
        stopDiscoveryInternal();
        call.resolve();
    }

    private void stopDiscoveryInternal() {
        if (nsd != null && discoveryListener != null) {
            try {
                nsd.stopServiceDiscovery(discoveryListener);
            } catch (Exception ignored) {
                // Already stopped.
            }
        }
        discoveryListener = null;
        resolveQueue.clear();
        resolving = false;
    }

    @Override
    protected void handleOnDestroy() {
        stopDiscoveryInternal();
    }
}
