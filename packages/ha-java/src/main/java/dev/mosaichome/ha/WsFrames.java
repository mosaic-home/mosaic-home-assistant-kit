package dev.mosaichome.ha;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;

/**
 * WebSocket frames as RFC 6455 defines them: writing a client's (always masked) frame, reading one frame,
 * and the handshake's accept value. Pure Java (no Android classes), so it runs on a plain JVM.
 */
final class WsFrames {

    static final int CONTINUATION = 0x0;
    static final int TEXT = 0x1;
    static final int BINARY = 0x2;
    static final int CLOSE = 0x8;
    static final int PING = 0x9;
    static final int PONG = 0xA;

    private static final String ACCEPT_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

    static final class Frame {
        final boolean fin;
        final int opcode;
        final byte[] payload;

        Frame(boolean fin, int opcode, byte[] payload) {
            this.fin = fin;
            this.opcode = opcode;
            this.payload = payload;
        }

        boolean isControl() {
            return (opcode & 0x8) != 0;
        }
    }

    private WsFrames() {}

    /** The Sec-WebSocket-Accept value a server must answer for this Sec-WebSocket-Key. */
    static String acceptFor(String key) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-1").digest((key + ACCEPT_GUID).getBytes(StandardCharsets.US_ASCII));
            return Base64.getEncoder().encodeToString(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** One final frame with the payload masked by the 4-byte `mask`, as a client must send it. */
    static byte[] encode(int opcode, byte[] payload, byte[] mask) {
        if (mask == null || mask.length != 4) throw new IllegalArgumentException("mask must be 4 bytes");
        ByteArrayOutputStream out = new ByteArrayOutputStream(payload.length + 14);
        out.write(0x80 | (opcode & 0x0F));
        int length = payload.length;
        if (length <= 125) {
            out.write(0x80 | length);
        } else if (length <= 0xFFFF) {
            out.write(0x80 | 126);
            out.write((length >>> 8) & 0xFF);
            out.write(length & 0xFF);
        } else {
            out.write(0x80 | 127);
            long l = length;
            for (int shift = 56; shift >= 0; shift -= 8) out.write((int) ((l >>> shift) & 0xFF));
        }
        out.write(mask, 0, 4);
        for (int i = 0; i < length; i++) out.write(payload[i] ^ mask[i & 3]);
        return out.toByteArray();
    }

    /**
     * Reads one frame. A server's frames must not be masked (`fromClient` false); a client's must be. Frames
     * larger than `maxPayload`, control frames over 125 bytes or fragmented, and reserved bits are refused.
     */
    static Frame read(InputStream in, int maxPayload, boolean fromClient) throws IOException {
        int b0 = readByte(in);
        int b1 = readByte(in);
        if ((b0 & 0x70) != 0) throw new IOException("Reserved bits set");
        boolean fin = (b0 & 0x80) != 0;
        int opcode = b0 & 0x0F;
        boolean masked = (b1 & 0x80) != 0;
        if (masked != fromClient) throw new IOException(fromClient ? "Unmasked client frame" : "Masked server frame");
        long length = b1 & 0x7F;
        if (length == 126) {
            length = ((long) readByte(in) << 8) | readByte(in);
        } else if (length == 127) {
            length = 0;
            for (int i = 0; i < 8; i++) length = (length << 8) | readByte(in);
            if (length < 0) throw new IOException("Frame too large");
        }
        boolean control = (opcode & 0x8) != 0;
        if (control && (length > 125 || !fin)) throw new IOException("Bad control frame");
        if (opcode > 0xA || (opcode > 0x2 && opcode < 0x8)) throw new IOException("Unknown opcode " + opcode);
        if (length > maxPayload) throw new IOException("Frame too large");
        byte[] mask = null;
        if (masked) {
            mask = new byte[4];
            readFully(in, mask);
        }
        byte[] payload = new byte[(int) length];
        readFully(in, payload);
        if (mask != null) {
            for (int i = 0; i < payload.length; i++) payload[i] = (byte) (payload[i] ^ mask[i & 3]);
        }
        return new Frame(fin, opcode, payload);
    }

    private static int readByte(InputStream in) throws IOException {
        int b = in.read();
        if (b < 0) throw new EOFException("Connection closed");
        return b;
    }

    private static void readFully(InputStream in, byte[] into) throws IOException {
        int off = 0;
        while (off < into.length) {
            int read = in.read(into, off, into.length - off);
            if (read < 0) throw new EOFException("Connection closed");
            off += read;
        }
    }
}
