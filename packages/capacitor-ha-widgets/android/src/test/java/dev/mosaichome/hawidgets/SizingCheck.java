package dev.mosaichome.hawidgets;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.List;

/**
 * Runs the shared sizing cases (`ha-widgets/test/sizing-cases.txt`, also run by the TypeScript tests)
 * against Sizing.java, so the home screen lays widgets out exactly as the app's previews do.
 * Usage: java dev.mosaichome.hawidgets.SizingCheck <cases file>
 */
public final class SizingCheck {

    private SizingCheck() {}

    public static void main(String[] args) throws IOException {
        List<String> lines = Files.readAllLines(Paths.get(args[0]), StandardCharsets.UTF_8);
        int checked = 0;
        int failed = 0;
        for (String line : lines) {
            if (line.isEmpty() || line.startsWith("#")) continue;
            String[] f = line.split("\\|", -1);
            String got;
            String want;
            switch (f[0]) {
                case "class":
                    got = Sizing.classOf(d(f[1]), d(f[2])).name().toLowerCase(java.util.Locale.ROOT);
                    want = f[3];
                    break;
                case "value":
                    got = String.valueOf(Sizing.valueSize(f[1], f[2], d(f[3]), d(f[4]), d(f[5]), d(f[6])));
                    want = f[7];
                    break;
                case "buttons":
                    got = String.valueOf(Sizing.buttonsFit(i(f[1]), d(f[2])));
                    want = f[3];
                    break;
                case "header": {
                    Sizing.Header h = Sizing.header(d(f[1]), d(f[2]), f[3], b(f[4]), b(f[5]));
                    got = h.stacked + "|" + h.lines + "|" + n(h.height);
                    want = f[6] + "|" + f[7] + "|" + f[8];
                    break;
                }
                case "tile": {
                    Sizing.Parts p = new Sizing.Parts();
                    p.title = f[3];
                    p.subtitle = b(f[4]);
                    p.value = f[5];
                    p.unit = f[6];
                    p.detail = b(f[7]);
                    p.progress = b(f[8]);
                    p.controls = i(f[9]);
                    p.toggle = b(f[10]);
                    Sizing.Tile t = Sizing.tile(d(f[1]), d(f[2]), p);
                    got = t.value + "|" + t.controls + "|" + t.lines + "|" + t.toggle + "|" + t.inline + "|" + t.head + "|" + t.bar;
                    want = f[11] + "|" + f[12] + "|" + f[13] + "|" + f[14] + "|" + f[15] + "|" + f[16] + "|" + f[17];
                    break;
                }
                case "list": {
                    int[] l = Sizing.list(d(f[1]), i(f[2]), b(f[3]));
                    got = l[0] + "|" + l[1];
                    want = f[4] + "|" + f[5];
                    break;
                }
                case "extra": {
                    Sizing.Parts p = new Sizing.Parts();
                    p.title = "Energy";
                    p.value = f[3];
                    p.unit = f[4];
                    p.detail = true;
                    p.progress = b(f[5]);
                    p.extra = i(f[6]);
                    Sizing.Tile t = Sizing.tile(d(f[1]), d(f[2]), p);
                    got = t.value + "|" + t.extra;
                    want = f[7] + "|" + f[8];
                    break;
                }
                case "name": {
                    Sizing.NameFit n = Sizing.nameFit(f[1], d(f[2]), i(f[3]), i(f[4]), i(f[5]));
                    got = n.size + "|" + n.lines + "|" + n.fits;
                    want = f[6] + "|" + f[7] + "|" + f[8];
                    break;
                }
                case "rowname": {
                    Sizing.NameFit n = Sizing.rowName(f[1], d(f[2]), b(f[3]), i(f[4]));
                    got = n.size + "|" + n.lines + "|" + n.fits;
                    want = f[5] + "|" + f[6] + "|" + f[7];
                    break;
                }
                case "small": {
                    Sizing.Small s = Sizing.small(d(f[1]), d(f[2]), f[3], f[4], f[5], b(f[6]));
                    got = s.value + "|" + s.lines + "|" + s.name + "|" + s.badge;
                    want = f[7] + "|" + f[8] + "|" + f[9] + "|" + f[10];
                    break;
                }
                case "smallage": {
                    Sizing.Small s = Sizing.small(d(f[1]), d(f[2]), f[3], f[4], f[5], b(f[6]), true);
                    got = s.value + "|" + s.lines + "|" + s.name + "|" + s.badge + "|" + s.age;
                    want = f[7] + "|" + f[8] + "|" + f[9] + "|" + f[10] + "|" + f[11];
                    break;
                }
                case "side": {
                    Sizing.SideHeader h = Sizing.sideHeader(d(f[1]), d(f[2]), f[3], b(f[4]), b(f[5]), d(f[6]));
                    got = h.stacked + "|" + h.badge + "|" + h.lines + "|" + h.size + "|" + (int) Math.round(h.height);
                    want = f[7] + "|" + f[8] + "|" + f[9] + "|" + f[10] + "|" + f[11];
                    break;
                }
                case "listhead": {
                    int[] l = Sizing.list(d(f[1]), i(f[2]), b(f[3]), d(f[4]));
                    got = l[0] + "|" + l[1];
                    want = f[5] + "|" + f[6];
                    break;
                }
                case "forecasthead": {
                    Sizing.Forecast c = Sizing.forecast(d(f[1]), d(f[2]), f[3], f[4], b(f[5]), i(f[6]), d(f[7]));
                    got = c.value + "|" + (c.rows ? "rows" : "columns") + "|" + c.count;
                    want = f[8] + "|" + f[9] + "|" + f[10];
                    break;
                }
                case "dial":
                    got = n(Sizing.dialSweep(d(f[1]), d(f[2]), d(f[3]))) + "|" + Sizing.DIAL_FILL;
                    want = f[4] + "|" + f[5];
                    break;
                case "gauge":
                    got = String.valueOf(Sizing.gaugeSide(d(f[1]), d(f[2]), f[3], b(f[4]), i(f[5])));
                    want = f[6];
                    break;
                case "forecast": {
                    Sizing.Forecast c = Sizing.forecast(d(f[1]), d(f[2]), f[3], f[4], b(f[5]), i(f[6]));
                    got = c.value + "|" + (c.rows ? "rows" : "columns") + "|" + c.count;
                    want = f[7] + "|" + f[8] + "|" + f[9];
                    break;
                }
                case "people": {
                    PersonLayout.Grid g = PersonLayout.grid(i(f[1]), (float) d(f[2]), (float) d(f[3]), b(f[4]));
                    String[] levels = {"stack", "brief", "named", "full"};
                    got = g.columns + "|" + g.lines + "|" + g.header + "|" + levels[g.level];
                    want = f[5] + "|" + f[6] + "|" + f[7] + "|" + f[8];
                    break;
                }
                case "spacing": {
                    PersonLayout.Grid g = PersonLayout.grid(i(f[1]), (float) d(f[2]), (float) d(f[3]), true);
                    int[] s = PersonLayout.spacing(g, i(f[1]), (float) d(f[3]), true);
                    got = s[0] + "|" + s[1];
                    want = f[4] + "|" + f[5];
                    break;
                }
                case "detail": {
                    java.util.List<String> levels = java.util.Arrays.asList("stack", "brief", "named", "full");
                    double room = PersonLayout.detailRoom(levels.indexOf(f[1]), d(f[2]), d(f[3]), f[4], i(f[5]));
                    got = PersonLayout.rowDetail(f[6], f[7], room);
                    want = f.length > 8 ? f[8] : "";
                    break;
                }
                default:
                    throw new IllegalArgumentException("Unknown case: " + line);
            }
            checked++;
            if (!got.equals(want)) {
                failed++;
                System.out.println("FAIL " + line + " -> " + got);
            }
        }
        System.out.println("Sizing.java: " + (checked - failed) + " of " + checked + " shared cases pass");
        int broken = names();
        if (failed > 0 || broken > 0 || checked == 0) System.exit(1);
    }

    /** Names cut before a text view would break a word: {title, room in letters, expected}. One letter is one wide. */
    private static int names() {
        String[][] cases = {
            {"Outside Temperature", "8", "Outside Tempera…"},
            {"Outside Temperature", "11", "Outside Temperature"},
            {"Temperature", "5", "Temp…"},
            {"Kitchen Light", "7", "Kitchen Light"},
            {"Extraordinary Lamp", "6", "Extra…"},
            {"  Two   gaps ", "9", "Two gaps"},
            {"Lamp", "0", "…"},
            {"\uD83D\uDCA1\uD83D\uDCA1", "3", "\uD83D\uDCA1…"},
            {"", "9", ""},
        };
        int failed = 0;
        for (String[] c : cases) {
            String got = Sizing.wholeWords(c[0], d(c[1]), String::length);
            if (!got.equals(c[2])) {
                failed++;
                System.out.println("FAIL whole words \"" + c[0] + "\" in " + c[1] + " -> \"" + got + "\"");
            }
        }
        System.out.println("Whole words: " + cases.length + " checks, " + failed + " failed");
        return failed;
    }

    private static double d(String s) {
        return Double.parseDouble(s);
    }

    private static int i(String s) {
        return Integer.parseInt(s);
    }

    private static boolean b(String s) {
        return Boolean.parseBoolean(s);
    }

    /** A dp height as the TypeScript side prints it (no ".0" for whole numbers). */
    private static String n(double value) {
        return value == Math.rint(value) ? String.valueOf((long) value) : String.valueOf(value);
    }
}
