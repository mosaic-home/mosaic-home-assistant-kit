package dev.mosaichome.hawidgets;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/**
 * Checks for {@link Confirm} against the cases the TypeScript tests share (the file named by the first argument).
 * Plain program, run by {@code npm run test:java}.
 */
public final class ConfirmCheck {

    public static void main(String[] args) throws IOException {
        List<String> failures = new ArrayList<>();
        int checks = 0;
        for (String line : Files.readAllLines(Path.of(args[0]), StandardCharsets.UTF_8)) {
            if (line.isEmpty() || line.startsWith("#")) continue;
            String[] f = line.split("\\|", -1);
            checks++;
            String[] got = Confirm.needs(f[0]) ? Confirm.question(f[0], f[1], f[2], f[3], f[4], f[5]) : new String[] {"-", "-"};
            if (!got[0].equals(f[6]) || !got[1].equals(f[7])) failures.add(line + " gave " + got[0] + " | " + got[1]);
        }
        System.out.println("Confirm: " + checks + " checks, " + failures.size() + " failed");
        for (String failure : failures) System.out.println("FAIL " + failure);
        if (checks == 0 || !failures.isEmpty()) System.exit(1);
    }
}
