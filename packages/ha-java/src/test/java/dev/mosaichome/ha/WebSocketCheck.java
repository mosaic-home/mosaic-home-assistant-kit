package dev.mosaichome.ha;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.BiConsumer;

/**
 * Checks for {@link WsFrames}, {@link WebSocketClient} and {@link TokenScope#webSocketUrl}: frame encoding at
 * every length form, the RFC 6455 accept value, and a real connection to a small server on the loopback
 * address (handshake, fragments, pings, close, refused upgrades). Run with {@code npm run test:java}.
 */
public final class WebSocketCheck {

    private static final List<String> failures = new ArrayList<>();
    private static int checks = 0;

    private static void check(String name, boolean ok) {
        checks++;
        if (!ok) failures.add(name);
    }

    public static void main(String[] args) throws Exception {
        urlCases();
        frameCases();
        connectionCases();
        System.out.println(checks + " checks, " + failures.size() + " failed");
        for (String failure : failures) System.out.println("FAIL " + failure);
        if (!failures.isEmpty()) System.exit(1);
    }

    private static void url(String base, String expected) {
        String got = TokenScope.webSocketUrl(base);
        check("webSocketUrl(" + base + ") == " + expected + " (got " + got + ")", expected == null ? got == null : expected.equals(got));
    }

    private static void order(String[] urls, String[] expected) {
        String[] got = TokenScope.secureFirst(urls);
        check("secureFirst(" + String.join(",", urls) + ") == " + String.join(",", expected) + " (got " + String.join(",", got) + ")",
                java.util.Arrays.equals(got, expected));
    }

    private static void urlCases() {
        url("http://homeassistant.local:8123", "ws://homeassistant.local:8123/api/websocket");
        url("http://homeassistant.local:8123/", "ws://homeassistant.local:8123/api/websocket");
        url("https://example.org", "wss://example.org/api/websocket");
        url("HTTPS://Example.org:443/", "wss://Example.org:443/api/websocket");
        url("https://example.org/ha/", "wss://example.org/ha/api/websocket");
        url("http://192.0.2.10:8123", "ws://192.0.2.10:8123/api/websocket");
        url("http://[2001:db8::1]:8123", "ws://[2001:db8::1]:8123/api/websocket");
        url("http://user:pass@example.org", null);
        url("http://example.org/?next=1", null);
        url("http://example.org/#x", null);
        url("ftp://example.org", null);
        url("ws://example.org", null);
        url("not a url", null);
        url("", null);
        order(new String[] {"http://homeassistant.local:8123", "https://example.org", "http://192.0.2.10:8123", "HTTPS://example.net"},
                new String[] {"https://example.org", "HTTPS://example.net", "http://homeassistant.local:8123", "http://192.0.2.10:8123"});
        order(new String[] {"http://homeassistant.local:8123"}, new String[] {"http://homeassistant.local:8123"});
        order(new String[] {"https://example.org", "http://homeassistant.local:8123"}, new String[] {"https://example.org", "http://homeassistant.local:8123"});
        order(new String[] {"httpsx://example.org", ""}, new String[] {"httpsx://example.org", ""});
        order(new String[0], new String[0]);
        url(null, null);
    }

    private static final byte[] MASK = {0x11, 0x22, 0x33, 0x44};

    private static void roundTrip(int length) throws IOException {
        byte[] payload = new byte[length];
        for (int i = 0; i < length; i++) payload[i] = (byte) (i * 7);
        byte[] frame = WsFrames.encode(WsFrames.TEXT, payload, MASK);
        int header = length <= 125 ? 2 : length <= 0xFFFF ? 4 : 10;
        check("frame of " + length + " bytes has a " + header + "-byte header plus mask", frame.length == header + 4 + length);
        check("frame of " + length + " bytes is final text, masked", (frame[0] & 0xFF) == 0x81 && (frame[1] & 0x80) != 0);
        WsFrames.Frame back = WsFrames.read(new ByteArrayInputStream(frame), 1 << 20, true);
        check("frame of " + length + " bytes reads back", back.fin && back.opcode == WsFrames.TEXT && java.util.Arrays.equals(back.payload, payload));
        boolean refused = false;
        try {
            WsFrames.read(new ByteArrayInputStream(frame), 1 << 20, false);
        } catch (IOException expected) {
            refused = true;
        }
        check("a masked frame is refused from a server (" + length + ")", refused);
    }

    private static byte[] serverFrame(boolean fin, int opcode, byte[] payload) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write((fin ? 0x80 : 0) | opcode);
        if (payload.length <= 125) {
            out.write(payload.length);
        } else if (payload.length <= 0xFFFF) {
            out.write(126);
            out.write(payload.length >>> 8);
            out.write(payload.length & 0xFF);
        } else {
            out.write(127);
            for (int shift = 56; shift >= 0; shift -= 8) out.write((int) (((long) payload.length >>> shift) & 0xFF));
        }
        out.write(payload, 0, payload.length);
        return out.toByteArray();
    }

    private static boolean refusedServerFrame(byte[] bytes, int max) {
        try {
            WsFrames.read(new ByteArrayInputStream(bytes), max, false);
            return false;
        } catch (IOException expected) {
            return true;
        }
    }

    private static void frameCases() throws IOException {
        // RFC 6455 section 1.3's worked example.
        check("accept value of the RFC example", "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=".equals(WsFrames.acceptFor("dGhlIHNhbXBsZSBub25jZQ==")));
        for (int length : new int[] {0, 1, 125, 126, 127, 65535, 65536, 70000}) roundTrip(length);
        WsFrames.Frame server = WsFrames.read(new ByteArrayInputStream(serverFrame(true, WsFrames.TEXT, "hi".getBytes(StandardCharsets.UTF_8))), 100, false);
        check("an unmasked server frame reads", server.fin && "hi".equals(new String(server.payload, StandardCharsets.UTF_8)));
        WsFrames.Frame wide = WsFrames.read(new ByteArrayInputStream(serverFrame(true, WsFrames.BINARY, new byte[300])), 1000, false);
        check("a 16-bit length server frame reads", wide.payload.length == 300);
        check("a frame over the limit is refused", refusedServerFrame(serverFrame(true, WsFrames.TEXT, new byte[200]), 100));
        check("a fragmented ping is refused", refusedServerFrame(serverFrame(false, WsFrames.PING, new byte[0]), 100));
        check("a ping over 125 bytes is refused", refusedServerFrame(serverFrame(true, WsFrames.PING, new byte[126]), 1000));
        byte[] reserved = serverFrame(true, WsFrames.TEXT, new byte[1]);
        reserved[0] |= 0x40;
        check("reserved bits are refused", refusedServerFrame(reserved, 100));
        check("an unknown opcode is refused", refusedServerFrame(serverFrame(true, 0x3, new byte[0]), 100));
        check("a cut frame is refused", refusedServerFrame(new byte[] {(byte) 0x81, 5, 'a'}, 100));
        boolean badMask = false;
        try {
            WsFrames.encode(WsFrames.TEXT, new byte[0], new byte[3]);
        } catch (IllegalArgumentException expected) {
            badMask = true;
        }
        check("a mask must be 4 bytes", badMask);
    }

    /** A one-connection server on the loopback address that runs `script` on the accepted socket. */
    private static final class Server implements AutoCloseable {
        final ServerSocket socket;
        final Thread thread;
        final List<String> log = new CopyOnWriteArrayList<>();

        Server(BiConsumer<Socket, List<String>> script) throws IOException {
            socket = new ServerSocket(0, 1, InetAddress.getLoopbackAddress());
            thread = new Thread(() -> {
                try (Socket client = socket.accept()) {
                    client.setSoTimeout(5000);
                    script.accept(client, log);
                } catch (Exception e) {
                    log.add("server error " + e.getMessage());
                }
            });
            thread.start();
        }

        String url() {
            return "ws://127.0.0.1:" + socket.getLocalPort() + "/api/websocket";
        }

        @Override
        public void close() throws IOException {
            socket.close();
            try {
                thread.join(5000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
    }

    private static String readRequest(InputStream in) throws IOException {
        ByteArrayOutputStream head = new ByteArrayOutputStream();
        while (!head.toString("ISO-8859-1").endsWith("\r\n\r\n")) {
            int b = in.read();
            if (b < 0) throw new IOException("eof");
            head.write(b);
        }
        return head.toString("ISO-8859-1");
    }

    private static String header(String request, String name) {
        for (String line : request.split("\r\n")) {
            int colon = line.indexOf(':');
            if (colon > 0 && line.substring(0, colon).trim().equalsIgnoreCase(name)) return line.substring(colon + 1).trim();
        }
        return null;
    }

    private static void accept(Socket client, String request, String acceptValue) throws IOException {
        String answer = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "
                + acceptValue + "\r\n\r\n";
        client.getOutputStream().write(answer.getBytes(StandardCharsets.US_ASCII));
    }

    private static void connectionCases() throws Exception {
        // A good conversation: handshake, a fragmented message with a ping between its parts, an echo, a close.
        try (Server server = new Server((client, log) -> {
            try {
                InputStream in = client.getInputStream();
                OutputStream out = client.getOutputStream();
                String request = readRequest(in);
                log.add("path " + request.split(" ")[1]);
                log.add("host " + header(request, "Host"));
                log.add("version " + header(request, "Sec-WebSocket-Version"));
                accept(client, request, WsFrames.acceptFor(header(request, "Sec-WebSocket-Key")));
                out.write(serverFrame(false, WsFrames.TEXT, "{\"type\":".getBytes(StandardCharsets.UTF_8)));
                out.write(serverFrame(true, WsFrames.PING, "p1".getBytes(StandardCharsets.UTF_8)));
                out.write(serverFrame(true, WsFrames.CONTINUATION, "\"auth_required\"}".getBytes(StandardCharsets.UTF_8)));
                out.flush();
                WsFrames.Frame pong = WsFrames.read(in, 1000, true);
                log.add("pong " + (pong.opcode == WsFrames.PONG) + " " + new String(pong.payload, StandardCharsets.UTF_8));
                WsFrames.Frame text = WsFrames.read(in, 1000, true);
                log.add("got " + new String(text.payload, StandardCharsets.UTF_8));
                out.write(serverFrame(true, WsFrames.TEXT, ("echo " + new String(text.payload, StandardCharsets.UTF_8)).getBytes(StandardCharsets.UTF_8)));
                byte[] big = new byte[70000];
                java.util.Arrays.fill(big, (byte) 'x');
                out.write(serverFrame(true, WsFrames.TEXT, big));
                out.write(serverFrame(true, WsFrames.CLOSE, new byte[] {0x03, (byte) 0xE8}));
                out.flush();
                WsFrames.Frame close = WsFrames.read(in, 1000, true);
                log.add("close answered " + (close.opcode == WsFrames.CLOSE));
            } catch (IOException e) {
                log.add("server io " + e.getMessage());
            }
        })) {
            WebSocketClient client = WebSocketClient.open(server.url(), 3000, 3000);
            String first = client.receive();
            check("fragments with a ping between them make one message", "{\"type\":\"auth_required\"}".equals(first));
            client.send("{\"type\":\"auth\"}");
            check("the server's answer arrives", "echo {\"type\":\"auth\"}".equals(client.receive()));
            String big = client.receive();
            check("a 70000-byte message arrives whole", big != null && big.length() == 70000);
            check("the server's close ends receive with null", client.receive() == null);
            check("bytes in are counted", client.bytesIn() > 70000);
            check("bytes out are counted", client.bytesOut() > 20);
            client.close();
            server.thread.join(5000);
            check("request path is the address's", server.log.contains("path /api/websocket"));
            check("Host carries the port", server.log.contains("host 127.0.0.1:" + server.socket.getLocalPort()));
            check("version 13 is asked", server.log.contains("version 13"));
            check("the ping got a pong with its payload", server.log.contains("pong true p1"));
            check("the client's text arrived unmasked at the server", server.log.contains("got {\"type\":\"auth\"}"));
            check("the client answered the close", server.log.contains("close answered true"));
        }

        // A redirect is not followed.
        try (Server server = new Server((client, log) -> {
            try {
                readRequest(client.getInputStream());
                client.getOutputStream().write("HTTP/1.1 302 Found\r\nLocation: ws://192.0.2.10/api/websocket\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
            } catch (IOException e) {
                log.add("server io " + e.getMessage());
            }
        })) {
            check("a redirect fails the connection", fails(server.url()));
        }

        // A wrong accept value is refused.
        try (Server server = new Server((client, log) -> {
            try {
                String request = readRequest(client.getInputStream());
                accept(client, request, WsFrames.acceptFor("something else"));
            } catch (IOException e) {
                log.add("server io " + e.getMessage());
            }
        })) {
            check("a wrong accept value fails the connection", fails(server.url()));
        }

        // A server that says nothing after the upgrade: receive gives up after the read timeout.
        try (Server server = new Server((client, log) -> {
            try {
                String request = readRequest(client.getInputStream());
                accept(client, request, WsFrames.acceptFor(header(request, "Sec-WebSocket-Key")));
                Thread.sleep(1500);
            } catch (Exception e) {
                log.add("server " + e.getMessage());
            }
        })) {
            WebSocketClient client = WebSocketClient.open(server.url(), 3000, 300);
            long start = System.nanoTime();
            boolean timedOut = false;
            try {
                client.receive();
            } catch (java.net.SocketTimeoutException expected) {
                timedOut = true;
            }
            long ms = (System.nanoTime() - start) / 1_000_000;
            check("a silent link fails receive after the read timeout (" + ms + " ms)", timedOut && ms < 1200);
            client.close();
            boolean sendRefused = false;
            try {
                client.send("x");
            } catch (IOException expected) {
                sendRefused = true;
            }
            check("send after close is refused", sendRefused);
        }

        check("a non-WebSocket address is refused", fails("http://127.0.0.1:1/api/websocket"));
        check("user info is refused", fails("ws://user@127.0.0.1:1/api/websocket"));
    }

    private static boolean fails(String url) {
        try {
            WebSocketClient.open(url, 2000, 2000).close();
            return false;
        } catch (IOException expected) {
            return true;
        }
    }
}
