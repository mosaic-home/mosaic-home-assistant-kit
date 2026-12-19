package dev.mosaichome.ha;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Locale;

import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * A small WebSocket client (RFC 6455) for native code that keeps one connection to Home Assistant
 * (a widget's live updates): text messages only, pings answered, no redirects, TLS with host-name
 * checks. One thread reads with {@link #receive()}; any thread may {@link #send(String)}.
 * Pure Java (no Android classes), so it runs on a plain JVM.
 */
public final class WebSocketClient implements Closeable {

    /** Largest message accepted; Home Assistant's first state dump of a big home fits well inside. */
    static final int MAX_MESSAGE = 16 * 1024 * 1024;

    private static final SecureRandom RANDOM = new SecureRandom();

    private final Socket socket;
    private final InputStream in;
    private final OutputStream out;
    private final Counter counter;
    private volatile boolean closed;

    private static final class Counter extends FilterInputStream {
        volatile long bytes;

        Counter(InputStream in) {
            super(in);
        }

        @Override
        public int read() throws IOException {
            int b = super.read();
            if (b >= 0) bytes++;
            return b;
        }

        @Override
        public int read(byte[] buffer, int off, int len) throws IOException {
            int n = super.read(buffer, off, len);
            if (n > 0) bytes += n;
            return n;
        }
    }

    private volatile long sent;

    private WebSocketClient(Socket socket, InputStream in, OutputStream out, Counter counter) {
        this.socket = socket;
        this.in = in;
        this.out = out;
        this.counter = counter;
    }

    /**
     * Connects to a ws:// or wss:// address and completes the opening handshake. `readTimeoutMs` bounds every
     * wait for data afterwards: a connection silent for longer fails {@link #receive()}, so callers that ping
     * regularly notice a dead link.
     */
    public static WebSocketClient open(String url, int connectTimeoutMs, int readTimeoutMs) throws IOException {
        URI uri;
        try {
            uri = new URI(url);
        } catch (URISyntaxException e) {
            throw new IOException("Bad address");
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        boolean secure = scheme.equals("wss");
        if (!secure && !scheme.equals("ws")) throw new IOException("Not a WebSocket address");
        String host = uri.getHost();
        if (host == null || uri.getRawUserInfo() != null) throw new IOException("Bad address");
        String bareHost = host.startsWith("[") && host.endsWith("]") ? host.substring(1, host.length() - 1) : host;
        int port = uri.getPort() >= 0 ? uri.getPort() : secure ? 443 : 80;
        String path = (uri.getRawPath() == null || uri.getRawPath().isEmpty() ? "/" : uri.getRawPath())
                + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery());

        Socket socket = new Socket();
        try {
            socket.connect(new InetSocketAddress(bareHost, port), connectTimeoutMs);
            socket.setSoTimeout(Math.max(connectTimeoutMs, 5_000));
            socket.setTcpNoDelay(true);
            if (secure) {
                SSLSocket tls = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(socket, bareHost, port, true);
                SSLParameters parameters = tls.getSSLParameters();
                // The certificate must name this host, as a browser would check.
                parameters.setEndpointIdentificationAlgorithm("HTTPS");
                tls.setSSLParameters(parameters);
                tls.startHandshake();
                socket = tls;
            }
            Counter counter = new Counter(socket.getInputStream());
            InputStream in = new BufferedInputStream(counter, 16 * 1024);
            OutputStream out = socket.getOutputStream();
            WebSocketClient client = new WebSocketClient(socket, in, out, counter);
            boolean defaultPort = port == (secure ? 443 : 80);
            client.handshake(host + (defaultPort ? "" : ":" + port), path);
            socket.setSoTimeout(readTimeoutMs);
            return client;
        } catch (IOException e) {
            try {
                socket.close();
            } catch (IOException ignored) {
                // Already failing.
            }
            throw e;
        }
    }

    private void handshake(String hostHeader, String path) throws IOException {
        byte[] nonce = new byte[16];
        RANDOM.nextBytes(nonce);
        String key = Base64.getEncoder().encodeToString(nonce);
        String request = "GET " + path + " HTTP/1.1\r\n"
                + "Host: " + hostHeader + "\r\n"
                + "Upgrade: websocket\r\n"
                + "Connection: Upgrade\r\n"
                + "Sec-WebSocket-Key: " + key + "\r\n"
                + "Sec-WebSocket-Version: 13\r\n\r\n";
        write(request.getBytes(StandardCharsets.US_ASCII));
        String head = readHead();
        String[] lines = head.split("\r\n");
        String[] status = lines[0].split(" ", 3);
        // Redirects are refused, not followed: the address came from the account and must answer itself.
        if (status.length < 2 || !status[1].equals("101")) throw new IOException("Upgrade refused (" + (status.length > 1 ? status[1] : "?") + ")");
        String accept = null;
        boolean upgrade = false;
        for (int i = 1; i < lines.length; i++) {
            int colon = lines[i].indexOf(':');
            if (colon <= 0) continue;
            String name = lines[i].substring(0, colon).trim().toLowerCase(Locale.ROOT);
            String value = lines[i].substring(colon + 1).trim();
            if (name.equals("sec-websocket-accept")) accept = value;
            if (name.equals("upgrade") && value.equalsIgnoreCase("websocket")) upgrade = true;
        }
        if (!upgrade || !WsFrames.acceptFor(key).equals(accept)) throw new IOException("Bad upgrade answer");
    }

    private String readHead() throws IOException {
        ByteArrayOutputStream head = new ByteArrayOutputStream();
        int matched = 0;
        while (matched < 4) {
            int b = in.read();
            if (b < 0) throw new IOException("Connection closed during upgrade");
            head.write(b);
            if (head.size() > 16 * 1024) throw new IOException("Upgrade answer too long");
            matched = (b == '\r' && (matched == 0 || matched == 2)) || (b == '\n' && (matched == 1 || matched == 3)) ? matched + 1 : b == '\r' ? 1 : 0;
        }
        return new String(head.toByteArray(), 0, head.size() - 4, StandardCharsets.ISO_8859_1);
    }

    private synchronized void write(byte[] bytes) throws IOException {
        out.write(bytes);
        out.flush();
        sent += bytes.length;
    }

    private void writeFrame(int opcode, byte[] payload) throws IOException {
        byte[] mask = new byte[4];
        RANDOM.nextBytes(mask);
        write(WsFrames.encode(opcode, payload, mask));
    }

    /** Sends one text message. */
    public void send(String text) throws IOException {
        if (closed) throw new IOException("Closed");
        writeFrame(WsFrames.TEXT, text.getBytes(StandardCharsets.UTF_8));
    }

    /**
     * The next text message, put together from its fragments; pings are answered on the way. Null when the
     * server closed the connection. Throws when the link fails or stays silent past the read timeout.
     */
    public String receive() throws IOException {
        ByteArrayOutputStream message = null;
        while (true) {
            WsFrames.Frame frame = WsFrames.read(in, MAX_MESSAGE, false);
            switch (frame.opcode) {
                case WsFrames.PING:
                    writeFrame(WsFrames.PONG, frame.payload);
                    continue;
                case WsFrames.PONG:
                    continue;
                case WsFrames.CLOSE:
                    if (!closed) {
                        closed = true;
                        try {
                            writeFrame(WsFrames.CLOSE, frame.payload.length >= 2 ? new byte[] {frame.payload[0], frame.payload[1]} : new byte[0]);
                        } catch (IOException ignored) {
                            // Closing anyway.
                        }
                    }
                    closeSocket();
                    return null;
                case WsFrames.TEXT:
                case WsFrames.BINARY:
                    if (message != null) throw new IOException("New message inside a fragmented one");
                    message = new ByteArrayOutputStream(frame.payload.length);
                    message.write(frame.payload, 0, frame.payload.length);
                    break;
                case WsFrames.CONTINUATION:
                default:
                    if (message == null) throw new IOException("Continuation without a message");
                    message.write(frame.payload, 0, frame.payload.length);
                    break;
            }
            if (message.size() > MAX_MESSAGE) throw new IOException("Message too large");
            if (frame.fin) return new String(message.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    /** Bytes received and sent on the wire since the connection opened (handshake included; TLS overhead not). */
    public long bytesIn() {
        return counter.bytes;
    }

    public long bytesOut() {
        return sent;
    }

    /**
     * Sends a close frame when it can and ends the connection. Safe to call more than once and from any background
     * thread; it does network I/O, so not from Android's main thread (where the frame is skipped).
     */
    @Override
    public void close() {
        if (!closed) {
            closed = true;
            try {
                writeFrame(WsFrames.CLOSE, new byte[] {(byte) 0x03, (byte) 0xE8});
            } catch (IOException | RuntimeException ignored) {
                // Gone already, or refused on a thread that may not do network I/O: just end the connection.
            }
        }
        closeSocket();
    }

    private void closeSocket() {
        try {
            socket.close();
        } catch (IOException | RuntimeException ignored) {
            // Nothing more to do.
        }
    }
}
