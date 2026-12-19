package dev.mosaichome.ha;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Values encrypted with an AES-GCM key held by the Android Keystore (refresh tokens). */
public final class SecureStore {

    // These names are stored on phones already: changing them would sign everyone out.
    private static final String KEY_ALIAS = "mosaic_chat_tokens";
    private static final String PREFS = "mosaic_secure";

    private SecureStore() {}

    private static synchronized SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) store.getEntry(KEY_ALIAS, null)).getSecretKey();
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return generator.generateKey();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void set(Context context, String name, String value) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = cipher.getIV();
        byte[] sealed = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        ByteBuffer buffer = ByteBuffer.allocate(1 + iv.length + sealed.length);
        buffer.put((byte) iv.length).put(iv).put(sealed);
        prefs(context).edit().putString(name, Base64.encodeToString(buffer.array(), Base64.NO_WRAP)).apply();
    }

    /** The stored value, or null when missing or no longer decryptable (key lost on restore). */
    public static String get(Context context, String name) {
        String stored = prefs(context).getString(name, null);
        if (stored == null) return null;
        try {
            ByteBuffer buffer = ByteBuffer.wrap(Base64.decode(stored, Base64.NO_WRAP));
            byte[] iv = new byte[buffer.get()];
            buffer.get(iv);
            byte[] sealed = new byte[buffer.remaining()];
            buffer.get(sealed);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
            return new String(cipher.doFinal(sealed), StandardCharsets.UTF_8);
        } catch (javax.crypto.AEADBadTagException
                | android.security.keystore.KeyPermanentlyInvalidatedException
                | java.security.UnrecoverableKeyException e) {
            // The key is gone for good (restore to a new phone, lock screen reset): so is the value.
            prefs(context).edit().remove(name).apply();
            return null;
        } catch (Exception e) {
            // Anything else may be passing (some phones right after boot): keep the value.
            return null;
        }
    }

    public static void remove(Context context, String name) {
        prefs(context).edit().remove(name).apply();
    }
}
