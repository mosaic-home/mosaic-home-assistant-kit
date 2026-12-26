package dev.mosaichome.hawidgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.SizeF;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

/**
 * Draws a widget's view (from the engine) as home-screen views: one layout per size the launcher may
 * show it at, built from small pieces (header, value, rows, buttons, forecast, chart, picture) and
 * coloured from the widget's theme. Taps go to {@link ActionReceiver} (by way of
 * {@link ConfirmActivity} when "ask before acting" is on), or open the app.
 */
final class Renderer {

    static final String EXTRA_WIDGET = "dev.mosaichome.hawidgets.WIDGET_ID";
    static final String EXTRA_ACTION = "dev.mosaichome.hawidgets.ACTION_JSON";
    static final String ACTION_TAP = "dev.mosaichome.hawidgets.TAP";


    private final Context context;
    private final int widgetId;
    private final JSONObject view;
    /** The colours being drawn with: the light theme's, then the dark one's, for widgets that follow the phone. */
    private Theme theme;
    private final Theme day;
    /** The dark theme, or null when the widget has one fixed theme (one tree). */
    private final Theme night;
    private final String notice;
    /** Whether the notice is a problem (warning colour) or only says how old the content is (muted). */
    private final boolean noticeWarns;
    /** The tree being filled: the light one's views, or the dark one's (mhw_root's two trees). */
    private int contentId = R.id.mhw_content;
    private int bgId = R.id.mhw_bg;
    private int pictureId = R.id.mhw_picture;
    private int scrimId = R.id.mhw_scrim;
    /** A picture made for one size, shared by both trees so it is sent once. */
    private final Map<String, Bitmap> shared = new HashMap<>();
    private final float density;
    /** The size being built, in dp (one build at a time). */
    private float buildW;
    private float buildH;

    private Renderer(Context context, int widgetId, JSONObject view, Theme day, Theme night, String notice, boolean noticeWarns) {
        this.context = context;
        this.widgetId = widgetId;
        this.view = view;
        this.theme = day;
        this.day = day;
        this.night = night;
        this.notice = notice;
        this.noticeWarns = noticeWarns;
        this.density = context.getResources().getDisplayMetrics().density;
    }

    /** The notice's colour: the warning colour for a problem, muted for "Updated 14:46". */
    private int noticeColor() {
        return notice != null && noticeWarns ? theme.warning : theme.muted;
    }

    /**
     * The widget's views for every size the launcher reports. `notice` replaces the detail line when
     * set (a problem to fix, in the warning colour).
     */
    static RemoteViews render(Context context, int widgetId, JSONObject widget, JSONObject view, String notice) {
        return render(context, widgetId, widget, view, notice, true);
    }

    /** As above; `warns` false draws the notice muted (how old the content is, after a refresh that failed). */
    static RemoteViews render(Context context, int widgetId, JSONObject widget, JSONObject view, String notice, boolean warns) {
        JSONObject saved = widget == null ? null : widget.optJSONObject("theme");
        // A widget that follows the phone is drawn in both modes, and the launcher shows the one that matches.
        Renderer renderer = Theme.followsPhone(saved)
                ? new Renderer(context, widgetId, view, Theme.of(context, saved, false), Theme.of(context, saved, true), notice, warns)
                : new Renderer(context, widgetId, view, Theme.of(context, saved), null, notice, warns);
        Bundle options = AppWidgetManager.getInstance(context).getAppWidgetOptions(widgetId);
        if (Build.VERSION.SDK_INT >= 31 && options != null) {
            ArrayList<SizeF> sizes = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty()) {
                Map<SizeF, RemoteViews> byClass = new HashMap<>();
                Map<String, RemoteViews> built = new HashMap<>();
                for (SizeF size : sizes) {
                    // Sizes of the same shape share one layout, which keeps the pictures in memory once.
                    String key = classOf(size.getWidth(), size.getHeight()) + ":" + bucket(size.getWidth()) + "x" + bucket(size.getHeight());
                    RemoteViews views = built.get(key);
                    if (views == null) {
                        views = renderer.build(size.getWidth(), size.getHeight());
                        built.put(key, views);
                    }
                    byClass.put(size, views);
                }
                if (built.size() == 1) return built.values().iterator().next();
                return new RemoteViews(byClass);
            }
        }
        // Before Android 12 the launcher reports a range: portrait is the narrowest width and the tallest
        // height, landscape the widest and the shortest. One layout for each, when they differ in class.
        float minWidth = options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        float maxHeight = options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        float maxWidth = options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0);
        float minHeight = options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0);
        if (minWidth <= 0 || maxHeight <= 0) {
            minWidth = 146;
            maxHeight = 146;
        }
        RemoteViews portrait = renderer.build(minWidth, maxHeight);
        if (maxWidth <= 0 || minHeight <= 0 || classOf(maxWidth, minHeight) == classOf(minWidth, maxHeight)) return portrait;
        return new RemoteViews(renderer.build(maxWidth, minHeight), portrait);
    }

    private static int bucket(float dp) {
        return Math.round(dp / 40f);
    }

    private static Sizing.SizeClass classOf(float widthDp, float heightDp) {
        return Sizing.classOf(widthDp, heightDp);
    }

    private int px(float dp) {
        return Math.max(1, Math.round(dp * density));
    }

    /* ------------------------------ Building ------------------------------ */

    private RemoteViews build(float widthDp, float heightDp) {
        buildW = widthDp;
        buildH = heightDp;
        RemoteViews root = new RemoteViews(context.getPackageName(), night == null ? R.layout.mhw_root_one : R.layout.mhw_root);
        JSONObject tap = view.optJSONObject("tap");
        if (tap != null) root.setOnClickPendingIntent(R.id.mhw_root, intent("tap", tap, text("title"), ""));
        tree(root, day, R.id.mhw_content, R.id.mhw_bg, R.id.mhw_picture, R.id.mhw_scrim, widthDp, heightDp);
        if (night != null) tree(root, night, R.id.mhw_content_n, R.id.mhw_bg_n, R.id.mhw_picture_n, R.id.mhw_scrim_n, widthDp, heightDp);
        return root;
    }

    /** Fills one of the root's trees in `colours`. */
    private void tree(RemoteViews root, Theme colours, int content, int bg, int picture, int scrim, float widthDp, float heightDp) {
        theme = colours;
        contentId = content;
        bgId = bg;
        pictureId = picture;
        scrimId = scrim;
        background(root);
        root.removeAllViews(contentId);
        fill(root, widthDp, heightDp);
    }

    /** The background: a flat shape in the theme's surface colour, with the widget's corners and opacity. */
    private void background(RemoteViews root) {
        int shape;
        switch (theme.corners == null ? "" : theme.corners) {
            case "sharp":
                shape = R.drawable.mhw_bg_sharp;
                break;
            case "small":
                shape = R.drawable.mhw_bg_small;
                break;
            case "medium":
                shape = R.drawable.mhw_bg_medium;
                break;
            case "round":
                shape = R.drawable.mhw_bg_round;
                break;
            default:
                shape = R.drawable.mhw_bg_system;
                break;
        }
        root.setImageViewResource(bgId, shape);
        root.setInt(bgId, "setColorFilter", theme.surface);
        root.setInt(bgId, "setImageAlpha", Math.round(255 * theme.opacity));
    }

    private void fill(RemoteViews root, float widthDp, float heightDp) {
        Sizing.SizeClass size = classOf(widthDp, heightDp);
        String layout = view.optString("layout", "tile");

        if ("text".equals(layout)) {
            richText(root, widthDp, heightDp, size);
        } else if ("picture".equals(layout) && size != Sizing.SizeClass.SMALL) {
            picture(root, widthDp, heightDp);
        } else if (size == Sizing.SizeClass.SMALL || size == Sizing.SizeClass.TALL) {
            if (view.has("avatar") || people() != null) smallFaces(root, size == Sizing.SizeClass.TALL ? Math.min(56, widthDp - 20) : 36);
            else if (size == Sizing.SizeClass.TALL) tall(root, "button".equals(layout), widthDp, heightDp);
            else small(root, "button".equals(layout), widthDp, heightDp);
        } else if ("media".equals(layout)) {
            media(root, size, widthDp, heightDp);
        } else if (size == Sizing.SizeClass.WIDE && (people() == null || !hasChips(people()))) {
            wide(root, layout, widthDp, heightDp);
        } else if (people() != null) {
            people(root, people(), widthDp, heightDp);
        } else if (view.has("avatar")) {
            person(root, widthDp, heightDp);
        } else if (size == Sizing.SizeClass.SHORT) {
            shortRow(root, layout, widthDp, heightDp);
        } else {
            switch (layout) {
                case "button":
                    buttonFace(root, widthDp, heightDp);
                    break;
                case "list":
                    list(root, widthDp, heightDp);
                    break;
                case "forecast":
                    forecast(root, size, widthDp, heightDp);
                    break;
                case "chart":
                    chart(root, size, widthDp, heightDp);
                    break;
                case "answer":
                    answer(root, heightDp);
                    break;
                default:
                    card(root, widthDp, heightDp, size);
                    break;
            }
        }
    }

    private int toneColor() {
        // The widget's own colour ("#rrggbb", a Template widget's colour rule) wins over its tone.
        String own = view.optString("color", "");
        if (own.matches("#[0-9a-fA-F]{6}")) return 0xFF000000 | Integer.parseInt(own.substring(1), 16);
        return theme.tone(view.optString("tone", "neutral"));
    }

    private boolean ok() {
        return "ok".equals(view.optString("status", "ok"));
    }

    /** The badge is solid in the tone while on (and for buttons), so the state reads from across the room. */
    private boolean solid() {
        if (!ok()) return false;
        JSONObject toggle = view.optJSONObject("toggle");
        return "button".equals(view.optString("layout")) || (toggle != null && toggle.optBoolean("on"));
    }

    /** An entity that cannot be reached: "Offline", drawn in the warning colour (not faint, so it is not mistaken for off). */
    private boolean offline() {
        return "unavailable".equals(view.optString("status", "ok"));
    }

    /** The name's colour: readable while offline, faint only for something missing. */
    private int nameColor() {
        return ok() || offline() ? theme.text : theme.faint;
    }

    /** The big text's colour: the theme's text, the warning colour while offline, faint for something missing. */
    private int valueColor() {
        return ok() ? theme.text : offline() ? theme.warning : theme.faint;
    }

    private String text(String key) {
        String value = view.optString(key, "");
        return value == null ? "" : value;
    }

    /**
     * When the content was last updated ("14:46"), for the one-cell widget, which has no detail line: the muted
     * "Updated 14:46" notice without its first word. Empty when the content is current or the notice is a problem.
     */
    private String ageText() {
        if (notice == null || noticeWarns || notice.isEmpty()) return "";
        return notice.startsWith("Updated ") ? notice.substring("Updated ".length()) : notice;
    }

    private String detailText() {
        if (notice != null && !notice.isEmpty()) return notice;
        String message = text("message");
        String detail = text("detail");
        if (!detail.isEmpty()) return detail;
        return message;
    }

    /** The big text: the value, or (unavailable or missing, without one) the reason. */
    private String bigText() {
        String value = text("value");
        if (!value.isEmpty() || ok()) return value;
        String layout = view.optString("layout", "tile");
        return "tile".equals(layout) || "control".equals(layout) || "value".equals(layout) ? text("message") : "";
    }

    private int controlCount() {
        JSONArray controls = view.optJSONArray("controls");
        return controls == null ? 0 : controls.length();
    }

    /** What the card shows, for the shared size rules. */
    private Sizing.Tile plan(float widthDp, float heightDp) {
        Sizing.Parts parts = new Sizing.Parts();
        parts.title = text("title");
        parts.subtitle = !text("subtitle").isEmpty();
        parts.value = bigText();
        parts.unit = text("unit");
        String detail = detailText();
        parts.detail = !detail.isEmpty() && !"list".equals(view.optString("layout"));
        JSONArray lines = view.optJSONArray("lines");
        parts.extra = lines == null ? 0 : Math.max(0, lines.length() - 1);
        parts.progress = view.has("progress");
        parts.controls = controlCount();
        parts.toggle = view.has("toggle");
        return Sizing.tile(widthDp, heightDp, parts);
    }

    /** The badge: the icon tinted with the tone on a rounded tile `tileDp` square (solid while on). */
    private void badge(RemoteViews views, float tileDp, boolean solid) {
        int tone = toneColor();
        views.setImageViewBitmap(R.id.mhw_badge_icon, Icons.bitmap(context, text("icon"), px(Math.round(tileDp * 0.54f))));
        views.setInt(R.id.mhw_badge_icon, "setColorFilter", solid ? theme.onAccent : tone);
        views.setImageViewBitmap(R.id.mhw_badge_bg, tileBitmap(tileDp, tone, solid, offline() && !solid));
    }

    private RemoteViews head(boolean withSubtitle) {
        return head(withSubtitle ? text("subtitle") : "", (float) Sizing.HEADER, true);
    }

    /** The header beside the badge (or the face, `leadDp` square), with `line` under the name and the switch at its end when asked. */
    private RemoteViews head(String line, float leadDp, boolean withToggle) {
        return head(line, leadDp, withToggle, null);
    }

    /** Sets the name as `fit` says: its size, and the lines it wraps to between words (never inside one). */
    private void nameSet(RemoteViews views, Sizing.NameFit fit) {
        // A text view breaks a word too wide for its line in the middle; the name is cut before that happens.
        android.text.TextPaint paint = new android.text.TextPaint(Paint.ANTI_ALIAS_FLAG);
        paint.setTypeface(android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL));
        paint.setTextSize(fit.size * context.getResources().getDisplayMetrics().scaledDensity);
        views.setTextViewText(R.id.mhw_title, Sizing.wholeWords(text("title"), fit.room * density - 1, paint::measureText));
        views.setTextViewTextSize(R.id.mhw_title, TypedValue.COMPLEX_UNIT_SP, fit.size);
        views.setInt(R.id.mhw_title, "setMaxLines", fit.lines);
    }

    /** As above; `fit` is the name's setting, or null in a card of two rows (worked out from the room beside the badge). */
    private RemoteViews head(String line, float leadDp, boolean withToggle, Sizing.NameFit fit) {
        return head(line, leadDp, withToggle, fit, true);
    }

    /** As above; without the badge (`badge` false) the name has the badge's room too. */
    private RemoteViews head(String line, float leadDp, boolean withToggle, Sizing.NameFit fit, boolean badge) {
        RemoteViews head = new RemoteViews(context.getPackageName(), R.layout.mhw_head);
        boolean switched = withToggle && view.has("toggle");
        if (fit == null) {
            // Worked out from the room beside the badge; a name that does not fit there drops the badge (a face stays).
            Sizing.NameFit beside = Sizing.nameFit(text("title"), Sizing.besideRoom(buildW, buildH, switched, leadDp), Sizing.besideLines(buildW, buildH, text("title"), switched), 14, 12);
            fit = beside;
            if (!beside.fits && !view.has("avatar")) {
                double innerW = buildW - 2 * Sizing.padding(classOf(buildW, buildH));
                fit = Sizing.nameFit(text("title"), innerW - (switched ? Sizing.TOGGLE + 8 : 0), leadDp >= 38 ? 2 : 1, 14, 12);
                badge = false;
            }
        }
        if (badge) {
            lead(head, leadDp);
        } else {
            head.setViewVisibility(R.id.mhw_badge, View.GONE);
            head.setViewVisibility(R.id.mhw_face, View.GONE);
        }
        head.setTextViewText(R.id.mhw_title, text("title"));
        head.setTextColor(R.id.mhw_title, nameColor());
        nameSet(head, fit);
        subtitle(head, line);
        if (withToggle) toggle(head);
        return head;
    }

    /** A narrow card's header: the badge and the switch on top, the name under them on up to `lines` lines. */
    private RemoteViews stackedHead(Sizing.NameFit fit, String line, boolean withToggle) {
        RemoteViews head = new RemoteViews(context.getPackageName(), R.layout.mhw_head_stacked);
        lead(head, (float) Sizing.HEADER);
        head.setTextViewText(R.id.mhw_title, text("title"));
        head.setTextColor(R.id.mhw_title, nameColor());
        nameSet(head, fit);
        subtitle(head, line);
        if (withToggle) toggle(head);
        return head;
    }

    /**
     * The header of a card with a body of its own: beside the badge while the name fits there at 12 dp, else stacked
     * under it, else (the body of `minBody` dp would not fit) the name alone at the full width.
     */
    private RemoteViews sideHead(String line, boolean withToggle, double minBody) {
        Sizing.SideHeader h = Sizing.sideHeader(buildW, buildH, text("title"), !line.isEmpty(), withToggle && view.has("toggle"), minBody);
        boolean switched = withToggle && view.has("toggle");
        double innerW = buildW - 2 * Sizing.padding(classOf(buildW, buildH));
        double room = h.stacked ? innerW : h.badge ? Sizing.besideRoom(buildW, buildH, switched, Sizing.HEADER) : innerW - (switched ? Sizing.TOGGLE + 8 : 0);
        Sizing.NameFit fit = new Sizing.NameFit(h.size, h.lines, true, room);
        if (h.stacked) return stackedHead(fit, line, withToggle);
        return head(line, (float) Sizing.HEADER, withToggle, fit, h.badge);
    }

    private void lead(RemoteViews head, float leadDp) {
        if (view.has("avatar")) {
            head.setViewVisibility(R.id.mhw_badge, View.GONE);
            head.setViewVisibility(R.id.mhw_face, View.VISIBLE);
            head.setImageViewBitmap(R.id.mhw_face, avatarBitmap(leadDp));
        } else {
            badge(head, leadDp, solid());
        }
    }

    private void subtitle(RemoteViews head, String line) {
        if (line.isEmpty()) return;
        head.setViewVisibility(R.id.mhw_subtitle, View.VISIBLE);
        head.setTextViewText(R.id.mhw_subtitle, line);
        head.setTextColor(R.id.mhw_subtitle, theme.muted);
    }

    /** The main switch, in whichever layout has the `mhw_toggle` slot. */
    private void toggle(RemoteViews views) {
        JSONObject toggle = view.optJSONObject("toggle");
        if (toggle == null) return;
        views.setViewVisibility(R.id.mhw_toggle, View.VISIBLE);
        views.setImageViewBitmap(R.id.mhw_toggle, switchBitmap(toggle.optBoolean("on"), 52, 32));
        JSONObject action = toggle.optJSONObject("action");
        if (action != null) views.setOnClickPendingIntent(R.id.mhw_toggle, intent("toggle", action, text("title"), ""));
    }

    private RemoteViews valueRow(float sizeDp) {
        return valueRow(sizeDp, 1, text("value"));
    }

    /** The big text at `sizeDp` on up to `lines` lines, its unit, and (one-row widgets) slots for what sits beside it. */
    private RemoteViews valueRow(float sizeDp, int lines, String value) {
        RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.mhw_value);
        long countdown = view.optLong("countdown", 0);
        if (countdown > System.currentTimeMillis()) {
            row.setViewVisibility(R.id.mhw_value, View.GONE);
            row.setViewVisibility(R.id.mhw_countdown, View.VISIBLE);
            countdown(row, countdown);
            row.setTextColor(R.id.mhw_countdown, theme.text);
            row.setTextViewTextSize(R.id.mhw_countdown, TypedValue.COMPLEX_UNIT_DIP, sizeDp);
        } else {
            row.setTextViewText(R.id.mhw_value, value);
            row.setTextColor(R.id.mhw_value, valueColor());
            row.setTextViewTextSize(R.id.mhw_value, TypedValue.COMPLEX_UNIT_DIP, sizeDp);
            if (lines > 1) row.setInt(R.id.mhw_value, "setMaxLines", lines);
        }
        String unit = text("unit");
        if (!unit.isEmpty() && !value.isEmpty()) {
            row.setViewVisibility(R.id.mhw_unit, View.VISIBLE);
            row.setTextViewText(R.id.mhw_unit, unit);
            row.setTextColor(R.id.mhw_unit, ok() ? theme.muted : offline() ? theme.warning : theme.faint);
        }
        return row;
    }

    private void countdown(RemoteViews views, long until) {
        long base = SystemClock.elapsedRealtime() + (until - System.currentTimeMillis());
        views.setChronometer(R.id.mhw_countdown, base, null, true);
        views.setChronometerCountDown(R.id.mhw_countdown, true);
    }

    private RemoteViews line(String value, int color, int layout) {
        RemoteViews line = new RemoteViews(context.getPackageName(), layout);
        line.setTextViewText(R.id.mhw_text, value);
        line.setTextColor(R.id.mhw_text, color);
        return line;
    }

    private void addDetail(RemoteViews into, int containerId) {
        String detail = detailText();
        if (!detail.isEmpty()) into.addView(containerId, line(detail, noticeColor(), R.layout.mhw_text));
    }

    private RemoteViews spacer() {
        return new RemoteViews(context.getPackageName(), R.layout.mhw_spacer);
    }

    private void addProgress(RemoteViews into, int containerId, float widthDp) {
        addProgress(into, containerId, widthDp, false);
    }

    /** The progress bar (`thin`: the 4 dp one under a row of the state and its buttons). */
    private void addProgress(RemoteViews into, int containerId, float widthDp, boolean thin) {
        if (!view.has("progress")) return;
        RemoteViews bar = new RemoteViews(context.getPackageName(), thin ? R.layout.mhw_bar_thin : R.layout.mhw_bar);
        bar.setImageViewBitmap(R.id.mhw_image, progressBitmap((float) view.optDouble("progress", 0), widthDp - 24, thin ? 4 : 6));
        into.addView(containerId, bar);
    }

    /** A row of buttons sharing the width (`fixed`: fixed-width ones, for one-row widgets). */
    private void addControls(RemoteViews into, int containerId, int max, boolean fixed) {
        JSONArray controls = view.optJSONArray("controls");
        if (controls == null || controls.length() == 0 || max <= 0) return;
        RemoteViews row = fixed ? null : new RemoteViews(context.getPackageName(), R.layout.mhw_row_container);
        int tone = toneColor();
        for (int i = 0; i < Math.min(max, controls.length()); i++) {
            JSONObject control = controls.optJSONObject(i);
            if (control == null) continue;
            RemoteViews button = new RemoteViews(context.getPackageName(), fixed ? R.layout.mhw_control_fixed : R.layout.mhw_control);
            boolean active = control.optBoolean("active");
            button.setInt(R.id.mhw_control_bg, "setColorFilter", active ? tone : theme.raised);
            button.setImageViewBitmap(R.id.mhw_control_icon, Icons.bitmap(context, control.optString("icon"), px(24)));
            button.setInt(R.id.mhw_control_icon, "setColorFilter", active ? theme.onAccent : theme.text);
            button.setContentDescription(R.id.mhw_control, control.optString("label"));
            JSONObject action = control.optJSONObject("action");
            if (action != null) button.setOnClickPendingIntent(R.id.mhw_control, intent("c:" + control.optString("id", String.valueOf(i)), action, text("title"), control.optString("label")));
            if (fixed) into.addView(containerId, button);
            else row.addView(R.id.mhw_container, button);
        }
        if (!fixed) into.addView(containerId, row);
    }

    /* ------------------------------ Layouts ------------------------------ */

    /** One cell: the icon (solid while on), the state as large as fits, and the name on up to two lines. */
    private void small(RemoteViews root, boolean button, float widthDp, float heightDp) {
        RemoteViews small = new RemoteViews(context.getPackageName(), R.layout.mhw_small);
        // A short cell drops the name's second line, then shrinks the icon, then drops the name.
        String age = ageText();
        Sizing.Small plan = Sizing.small(widthDp, heightDp, bigText(), text("unit"), text("title"), button, !age.isEmpty());
        badge(small, plan.badge, solid());
        if (plan.age) {
            small.setViewVisibility(R.id.mhw_age, View.VISIBLE);
            small.setTextViewText(R.id.mhw_age, age);
            small.setTextColor(R.id.mhw_age, theme.muted);
        }
        long countdown = view.optLong("countdown", 0);
        String value = bigText();
        if (countdown > System.currentTimeMillis()) {
            small.setViewVisibility(R.id.mhw_value, View.GONE);
            small.setViewVisibility(R.id.mhw_countdown, View.VISIBLE);
            countdown(small, countdown);
            small.setTextColor(R.id.mhw_countdown, theme.text);
        } else if (button || value.isEmpty()) {
            small.setViewVisibility(R.id.mhw_value, View.GONE);
        } else {
            small.setTextViewText(R.id.mhw_value, value + (text("unit").isEmpty() ? "" : " " + text("unit")));
            small.setTextColor(R.id.mhw_value, valueColor());
            small.setTextViewTextSize(R.id.mhw_value, TypedValue.COMPLEX_UNIT_DIP, plan.value);
            small.setInt(R.id.mhw_value, "setMaxLines", plan.lines);
        }
        if (plan.name == 0) {
            small.setViewVisibility(R.id.mhw_title, View.GONE);
        } else {
            small.setTextViewText(R.id.mhw_title, text("title"));
            small.setTextColor(R.id.mhw_title, ok() || offline() ? theme.muted : theme.faint);
            nameSet(small, Sizing.nameFit(text("title"), widthDp - 2 * Sizing.padding(Sizing.SizeClass.SMALL), plan.name, 10, 9));
        }
        int pad = px((float) Sizing.padding(Sizing.SizeClass.SMALL));
        root.setViewPadding(contentId, pad, pad, pad, pad);
        root.addView(contentId, small);
    }

    /**
     * One narrow column taller than wide (a tablet's cell): the icon on top; the state, the name on two
     * lines and (with room) the switch at the foot. The whole cell is the tap target.
     */
    private void tall(RemoteViews root, boolean button, float widthDp, float heightDp) {
        RemoteViews tall = new RemoteViews(context.getPackageName(), R.layout.mhw_tall);
        badge(tall, button ? 48 : (float) Sizing.TALL_ICON, solid());
        Sizing.Tile plan = plan(widthDp, heightDp);
        long countdown = view.optLong("countdown", 0);
        String value = bigText();
        if (countdown > System.currentTimeMillis()) {
            tall.setViewVisibility(R.id.mhw_value, View.GONE);
            tall.setViewVisibility(R.id.mhw_countdown, View.VISIBLE);
            countdown(tall, countdown);
            tall.setTextColor(R.id.mhw_countdown, theme.text);
        } else if (button || value.isEmpty()) {
            tall.setViewVisibility(R.id.mhw_value, View.GONE);
        } else {
            tall.setTextViewText(R.id.mhw_value, value + (text("unit").isEmpty() ? "" : " " + text("unit")));
            tall.setTextColor(R.id.mhw_value, valueColor());
            tall.setTextViewTextSize(R.id.mhw_value, TypedValue.COMPLEX_UNIT_DIP, plan.value);
            tall.setInt(R.id.mhw_value, "setMaxLines", plan.lines);
        }
        tall.setTextViewText(R.id.mhw_title, text("title"));
        tall.setTextColor(R.id.mhw_title, nameColor());
        nameSet(tall, Sizing.nameFit(text("title"), widthDp - 2 * Sizing.padding(Sizing.SizeClass.TALL), 2, 13, 12));
        if (plan.toggle) toggle(tall);
        int pad = px((float) Sizing.padding(Sizing.SizeClass.TALL));
        root.setViewPadding(contentId, pad, pad, pad, pad);
        root.setContentDescription(R.id.mhw_root, text("title") + (value.isEmpty() ? "" : ": " + value));
        root.addView(contentId, tall);
    }

    /** One line: the value under the name, the buttons that fit and the switch at the end. */
    private void wide(RemoteViews root, String layout, float widthDp, float heightDp) {
        float leadDp = Math.max(24, Math.min(38, heightDp - 16));
        boolean endToggle = (!"list".equals(layout) || people() != null) && view.has("toggle");
        int shownControls = "list".equals(layout) ? 0 : plan(widthDp, heightDp).controls;
        double wideRoom = widthDp - 24 - leadDp - 10 - shownControls * (Sizing.BUTTON + Sizing.GAP) - (endToggle ? Sizing.TOGGLE + 8 : 0);
        boolean hasLine = !"button".equals(layout) ? !(text("value").isEmpty() && detailText().isEmpty() && text("subtitle").isEmpty()) : !text("subtitle").isEmpty();
        double wideInnerH = heightDp - 24;
        boolean wideTwo = hasLine ? wideInnerH >= 2 * 17 + 16 + 4 : wideInnerH >= 2 * 17 + 4;
        Sizing.NameFit wideName = Sizing.rowName(text("title"), wideRoom, wideTwo, 14);
        boolean wideBare = !wideName.fits && !view.has("avatar");
        if (wideBare) wideName = Sizing.rowName(text("title"), wideRoom + leadDp + 10, wideTwo, 14);
        RemoteViews head = head("", leadDp, !"list".equals(layout) || people() != null, wideName, !wideBare);
        JSONArray people = people();
        if (people != null && widthDp >= 200) {
            head.setViewVisibility(R.id.mhw_pile, View.VISIBLE);
            head.setImageViewBitmap(R.id.mhw_pile, pileBitmap(people, 0, 32, widthDp >= 280 ? 5 : 3));
        }
        String value = text("value");
        String unit = text("unit");
        String line = "button".equals(layout) ? text("subtitle") : value + (unit.isEmpty() ? "" : " " + unit);
        String detail = detailText();
        if ("list".equals(layout) && !detail.isEmpty() && value.isEmpty()) line = detail;
        if (!"button".equals(layout) && !"list".equals(layout) && value.isEmpty()) line = !detail.isEmpty() ? detail : text("subtitle");
        if (!line.isEmpty()) {
            head.setViewVisibility(R.id.mhw_subtitle, View.VISIBLE);
            head.setTextViewText(R.id.mhw_subtitle, line);
            head.setTextColor(R.id.mhw_subtitle, theme.muted);
            head.setTextViewTextSize(R.id.mhw_subtitle, TypedValue.COMPLEX_UNIT_SP, 13);
        }
        if (view.has("avatar") && !value.isEmpty() && !detail.isEmpty() && widthDp >= 200 && heightDp >= 66) {
            head.setViewVisibility(R.id.mhw_head_detail, View.VISIBLE);
            head.setTextViewText(R.id.mhw_head_detail, detail);
            head.setTextColor(R.id.mhw_head_detail, noticeColor());
            head.setTextColor(R.id.mhw_subtitle, theme.text);
        }
        long countdown = view.optLong("countdown", 0);
        if (countdown > System.currentTimeMillis()) {
            head.setViewVisibility(R.id.mhw_subtitle, View.GONE);
        }
        if (!"list".equals(layout)) addControls(head, R.id.mhw_head_controls, plan(widthDp, heightDp).controls, true);
        root.setViewPadding(contentId, px(12), px(8), px(10), px(8));
        root.addView(contentId, spacer());
        root.addView(contentId, head);
        if (countdown > System.currentTimeMillis()) root.addView(contentId, valueRow(16));
        root.addView(contentId, spacer());
    }

    /** One row on a phone held upright: the name on top, the state as large as fits below it, with its buttons and switch. */
    private void shortRow(RemoteViews root, String layout, float widthDp, float heightDp) {
        float innerW = widthDp - 24;
        float innerH = heightDp - 24;
        if ("button".equals(layout)) {
            RemoteViews head = head(ok() ? text("subtitle") : text("message"), 40, false, Sizing.nameFit(text("title"), innerW - 40 - 10, 2, 15, 12));
            root.addView(contentId, spacer());
            root.addView(contentId, head);
            root.addView(contentId, spacer());
            return;
        }
        if ("answer".equals(layout)) {
            root.addView(contentId, head("", 30, false));
            String value = text("value");
            if (value.isEmpty()) value = text("message");
            if (value.isEmpty()) value = "Tap to ask";
            RemoteViews answer = line(value, theme.text, R.layout.mhw_answer);
            answer.setInt(R.id.mhw_text, "setMaxLines", 2);
            answer.setTextViewTextSize(R.id.mhw_text, TypedValue.COMPLEX_UNIT_SP, 12);
            root.addView(contentId, answer);
            return;
        }
        boolean list = "list".equals(layout);
        String detail = text("detail");
        String subtitle = text("subtitle");
        String line = list ? (!detail.isEmpty() ? detail : subtitle) : (!subtitle.isEmpty() ? subtitle : detail);
        Sizing.Tile plan = plan(widthDp, heightDp);
        int shown = list ? 0 : plan.controls;
        float room = (float) (innerW - (view.has("toggle") ? Sizing.TOGGLE + Sizing.GAP : 0) - shown * (Sizing.BUTTON + Sizing.GAP));
        RemoteViews value;
        String big = list ? (!text("value").isEmpty() ? text("value") : text("message")) : bigText();
        RemoteViews extra = null;
        JSONArray days = view.optJSONArray("days");
        JSONObject series = view.optJSONObject("series");
        if ("forecast".equals(layout) && days != null && days.length() > 0 && innerW >= 160) {
            int count = Math.min(4, Math.min(days.length(), (int) Math.floor((innerW - 70) / 40)));
            room -= count * 40;
            extra = new RemoteViews(context.getPackageName(), R.layout.mhw_row_container);
            extra.setViewPadding(R.id.mhw_container, 0, 0, 0, 0);
            for (int i = 0; i < count; i++) {
                JSONObject day = days.optJSONObject(i);
                if (day == null) continue;
                RemoteViews cell = new RemoteViews(context.getPackageName(), R.layout.mhw_day_inline);
                cell.setImageViewBitmap(R.id.mhw_day_icon, Icons.bitmap(context, day.optString("icon"), px(18)));
                cell.setInt(R.id.mhw_day_icon, "setColorFilter", toneColor());
                cell.setTextViewText(R.id.mhw_day_high, day.optString("high"));
                cell.setTextColor(R.id.mhw_day_high, toneColor());
                extra.addView(R.id.mhw_container, cell);
            }
        } else if ("chart".equals(layout) && series != null && innerW >= 160) {
            float chartW = Math.min(room, innerW * 0.45f);
            room = Math.min(room, innerW * 0.45f);
            extra = new RemoteViews(context.getPackageName(), R.layout.mhw_chart);
            extra.setImageViewBitmap(R.id.mhw_image, chartBitmap(series, chartW, 34));
        }
        int size = Sizing.valueSize(big, list ? "" : text("unit"), room, innerH - 34 - 4, list ? 20 : 28);
        value = valueRow(size, 1, big);
        if (list) value.setViewVisibility(R.id.mhw_unit, View.GONE);
        if (extra != null) value.addView(R.id.mhw_value_end, extra);
        addControls(value, R.id.mhw_value_end, shown, true);
        toggle(value);
        root.addView(contentId, head(line, 34, false, Sizing.rowName(text("title"), innerW - 34 - 10, line.isEmpty(), 14)));
        root.addView(contentId, spacer());
        root.addView(contentId, value);
        if (!list && plan.bar) addProgress(root, contentId, widthDp, true);
    }

    /** Two rows or more: the header (stacked when narrow), the big text fitted to the room, the detail, the bar and the buttons that fit. */
    private void card(RemoteViews root, float widthDp, float heightDp, Sizing.SizeClass size) {
        JSONObject gauge = view.optJSONObject("gauge");
        Sizing.Tile plan = plan(widthDp, heightDp);
        // A dial only where it has room beside the buttons; a card too low for both is a plain tile.
        if (gauge != null && view.optLong("countdown", 0) == 0 && ok() && Sizing.gaugeSide(widthDp, heightDp, text("title"), !text("subtitle").isEmpty(), plan.controls) > 0) {
            gaugeCard(root, gauge, widthDp, heightDp);
            return;
        }
        Sizing.Header header = Sizing.header(widthDp, heightDp, text("title"), !text("subtitle").isEmpty(), view.has("toggle"));
        Sizing.NameFit headFit = Sizing.headName(widthDp, heightDp, text("title"), view.has("toggle"),
            new Sizing.Header(header.stacked, plan.head, header.height, header.badge));
        RemoteViews top = header.stacked ? stackedHead(headFit, text("subtitle"), true) : head(text("subtitle"), (float) Sizing.HEADER, true, headFit, header.badge);
        root.addView(contentId, top);
        String big = bigText();
        root.addView(contentId, spacer());
        if (plan.inline) {
            // Too low for buttons under the state: the state with the buttons at its end, the thin bar under them.
            String detail = detailText();
            if (!detail.isEmpty() && !detail.equals(big)) addDetail(root, contentId);
            RemoteViews row = valueRow(plan.value, plan.lines, big);
            addControls(row, R.id.mhw_value_end, plan.controls, true);
            root.addView(contentId, row);
            addProgress(root, contentId, widthDp, true);
            return;
        }
        if (!big.isEmpty() || view.optLong("countdown", 0) > 0) root.addView(contentId, valueRow(plan.value, plan.lines, big));
        String detail = detailText();
        if (!detail.isEmpty() && !detail.equals(big)) addDetail(root, contentId);
        JSONArray lines = view.optJSONArray("lines");
        for (int i = 1; lines != null && i <= plan.extra && i < lines.length(); i++) {
            root.addView(contentId, line(lines.optString(i), noticeColor(), R.layout.mhw_text));
        }
        addProgress(root, contentId, widthDp);
        if (plan.controls > 0) {
            root.addView(contentId, spacer());
            addControls(root, contentId, plan.controls, false);
        }
    }

    /** Header, the dial with the value (and the detail) in its middle, then the buttons that fit. */
    private void gaugeCard(RemoteViews root, JSONObject gauge, float widthDp, float heightDp) {
        root.addView(contentId, sideHead(text("subtitle"), false, Sizing.GAUGE_MIN + (plan(widthDp, heightDp).controls > 0 ? Sizing.BUTTON + Sizing.GAP + 4 : 0)));
        RemoteViews dial = new RemoteViews(context.getPackageName(), R.layout.mhw_gauge);
        int shown = plan(widthDp, heightDp).controls;
        float innerW = widthDp - 24;
        float innerH = heightDp - 24;
        float side = Sizing.gaugeSide(widthDp, heightDp, text("title"), !text("subtitle").isEmpty(), shown);
        dial.setImageViewBitmap(R.id.mhw_image, dialBitmap(gauge, side));
        String value = text("value") + (text("unit").isEmpty() ? "" : " " + text("unit"));
        dial.setTextViewText(R.id.mhw_value, value);
        dial.setTextColor(R.id.mhw_value, theme.text);
        dial.setTextViewTextSize(R.id.mhw_value, TypedValue.COMPLEX_UNIT_DIP, Sizing.valueSize(text("value"), text("unit"), side * 0.66f, side * 0.3f, 40, 16));
        String detail = detailText();
        if (!detail.isEmpty()) {
            dial.setTextViewText(R.id.mhw_text, detail);
            dial.setTextColor(R.id.mhw_text, noticeColor());
        } else {
            dial.setViewVisibility(R.id.mhw_text, View.GONE);
        }
        root.addView(contentId, dial);
        addControls(root, contentId, shown, false);
    }

    /** A Button of two rows: one big tile to press, the name under it. */
    private void buttonFace(RemoteViews root, float widthDp, float heightDp) {
        float innerW = widthDp - 24;
        float innerH = heightDp - 24;
        RemoteViews face = new RemoteViews(context.getPackageName(), R.layout.mhw_button_face);
        badge(face, Math.round(Math.max(44, Math.min(76, Math.min(innerH * 0.42f, innerW * 0.5f)))), solid());
        face.setTextViewText(R.id.mhw_title, text("title"));
        face.setTextColor(R.id.mhw_title, nameColor());
        nameSet(face, Sizing.nameFit(text("title"), innerW, 2, 16, 12));
        String line = ok() ? text("subtitle") : text("message");
        if (notice != null) line = notice;
        if (!line.isEmpty()) {
            face.setViewVisibility(R.id.mhw_subtitle, View.VISIBLE);
            face.setTextViewText(R.id.mhw_subtitle, line);
            face.setTextColor(R.id.mhw_subtitle, noticeColor());
        }
        root.addView(contentId, face);
    }

    /** The header, the rows that fit (a "+n more" line for the rest) and the buttons. */
    private void list(RemoteViews root, float widthDp, float heightDp) {
        float innerW = widthDp - 24;
        String reading = text("value") + (text("unit").isEmpty() ? "" : " " + text("unit"));
        root.addView(contentId, sideHead(!text("value").isEmpty() ? reading : text("subtitle"), innerW >= 150, Sizing.ROW));
        JSONArray rows = view.optJSONArray("rows");
        Sizing.Tile plan = plan(widthDp, heightDp);
        RemoteViews column = new RemoteViews(context.getPackageName(), R.layout.mhw_column_container);
        if (rows != null && rows.length() > 0) {
            int[] fit = Sizing.list(heightDp, rows.length(), controlCount() > 0);
            for (int i = 0; i < fit[0]; i++) {
                JSONObject row = rows.optJSONObject(i);
                if (row != null) column.addView(R.id.mhw_container, row(row, i, innerW >= 150));
            }
            if (fit[1] > 0) column.addView(R.id.mhw_container, line("+" + fit[1] + " more", theme.muted, R.layout.mhw_text));
        } else {
            String message = notice != null ? notice : text("message");
            if (message.isEmpty()) message = text("value");
            RemoteViews empty = new RemoteViews(context.getPackageName(), R.layout.mhw_empty);
            empty.setImageViewBitmap(R.id.mhw_image, Icons.bitmap(context, text("icon"), px(34)));
            empty.setInt(R.id.mhw_image, "setColorFilter", Theme.alpha(theme.muted, 0.45f));
            empty.setTextViewText(R.id.mhw_text, message);
            empty.setTextColor(R.id.mhw_text, noticeColor());
            column.addView(R.id.mhw_container, empty);
        }
        root.addView(contentId, column);
        addControls(root, contentId, plan.controls, false);
    }

    /** A list row; `icon` off in narrow cards, where the names need the room. */
    private RemoteViews row(JSONObject row, int index, boolean icon) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.mhw_row);
        int tone = theme.tone(row.optString("tone", "neutral"));
        JSONObject picture = row.optJSONObject("picture");
        Bitmap photo = picture != null ? Pictures.load(context, widgetId, "row-" + row.optString("id"), px(24)) : null;
        if (photo != null) {
            views.setImageViewBitmap(R.id.mhw_row_icon, circle(photo, px(20)));
        } else if (icon) {
            views.setImageViewBitmap(R.id.mhw_row_icon, Icons.bitmap(context, row.optString("icon", "circle-small"), px(20)));
            views.setInt(R.id.mhw_row_icon, "setColorFilter", tone);
        } else {
            views.setViewVisibility(R.id.mhw_row_icon, View.GONE);
        }
        views.setTextViewText(R.id.mhw_row_title, row.optString("title"));
        views.setTextColor(R.id.mhw_row_title, theme.text);
        String detail = row.optString("detail", "");
        if (!detail.isEmpty()) {
            views.setViewVisibility(R.id.mhw_row_detail, View.VISIBLE);
            views.setTextViewText(R.id.mhw_row_detail, detail);
            views.setTextColor(R.id.mhw_row_detail, theme.muted);
        }
        if (row.has("on")) {
            views.setViewVisibility(R.id.mhw_row_switch, View.VISIBLE);
            boolean on = row.optBoolean("on");
            views.setImageViewBitmap(R.id.mhw_row_switch, switchBitmap(on, 44, 28, on ? tone : theme.raised));
        } else if (!row.optString("value", "").isEmpty()) {
            views.setViewVisibility(R.id.mhw_row_value, View.VISIBLE);
            views.setTextViewText(R.id.mhw_row_value, row.optString("value"));
            views.setTextColor(R.id.mhw_row_value, "unavailable".equals(row.optString("tone")) ? theme.warning : theme.muted);
        }
        JSONObject action = row.optJSONObject("action");
        if (action != null) views.setOnClickPendingIntent(R.id.mhw_row, intent("r:" + index, action, row.optString("title"), ""));
        return views;
    }

    /** The rows when they are people (rows with initials), else null. */
    private JSONArray people() {
        JSONArray rows = "list".equals(view.optString("layout")) ? view.optJSONArray("rows") : null;
        if (rows == null) return null;
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row != null && row.has("initials")) return rows;
        }
        return null;
    }

    /** One cell: the face says who, so the place gets the line the name would take. */
    private void smallFaces(RemoteViews root, float faceDp) {
        RemoteViews small = new RemoteViews(context.getPackageName(), R.layout.mhw_small);
        small.setViewVisibility(R.id.mhw_badge, View.GONE);
        small.setViewVisibility(R.id.mhw_face, View.VISIBLE);
        small.setImageViewBitmap(R.id.mhw_face, view.has("avatar") ? avatarBitmap(faceDp) : pileBitmap(people(), 0, 26, 3));
        String reading = text("value") + (text("unit").isEmpty() ? "" : " " + text("unit"));
        small.setTextViewText(R.id.mhw_value, reading);
        small.setTextColor(R.id.mhw_value, theme.text);
        small.setTextViewTextSize(R.id.mhw_value, TypedValue.COMPLEX_UNIT_SP, PersonLayout.smallText(reading));
        small.setViewVisibility(R.id.mhw_title, View.GONE);
        root.setContentDescription(R.id.mhw_root, text("title") + ": " + reading);
        root.setViewPadding(contentId, px(4), px(4), px(4), px(4));
        root.addView(contentId, small);
    }

    /** One person: their face first, as large as the size allows, then the name, the place and since when. */
    private void person(RemoteViews root, float widthDp, float heightDp) {
        String value = text("value");
        String unit = text("unit");
        String detail = detailText();
        PersonLayout layout = PersonLayout.of(widthDp, heightDp, value, unit);
        if (layout.kind == PersonLayout.Kind.HEADER) {
            root.addView(contentId, head(text("subtitle"), layout.face, true));
            root.addView(contentId, spacer());
            RemoteViews reading = valueRow(layout.value);
            reading.setTextViewTextSize(R.id.mhw_value, TypedValue.COMPLEX_UNIT_DIP, layout.value);
            root.addView(contentId, reading);
            if (!detail.isEmpty()) {
                RemoteViews line = line(detail, noticeColor(), R.layout.mhw_text);
                line.setInt(R.id.mhw_text, "setMaxLines", 2);
                root.addView(contentId, line);
            }
            return;
        }
        RemoteViews person = new RemoteViews(context.getPackageName(),
                layout.kind == PersonLayout.Kind.SIDE ? R.layout.mhw_person_side : R.layout.mhw_person_stack);
        person.setImageViewBitmap(R.id.mhw_face, avatarBitmap(layout.face));
        person.setTextViewText(R.id.mhw_title, text("title"));
        person.setTextColor(R.id.mhw_title, theme.text);
        person.setTextViewText(R.id.mhw_value, value);
        person.setTextColor(R.id.mhw_value, theme.text);
        person.setTextViewTextSize(R.id.mhw_value, TypedValue.COMPLEX_UNIT_DIP, layout.value);
        if (!unit.isEmpty()) {
            person.setViewVisibility(R.id.mhw_unit, View.VISIBLE);
            person.setTextViewText(R.id.mhw_unit, unit);
            person.setTextColor(R.id.mhw_unit, theme.muted);
        }
        if (!detail.isEmpty()) {
            person.setViewVisibility(R.id.mhw_text, View.VISIBLE);
            person.setTextViewText(R.id.mhw_text, detail);
            person.setTextColor(R.id.mhw_text, noticeColor());
        }
        root.addView(contentId, person);
    }

    /** Several people: a line each, in two columns when that shows everyone; the header goes when the lines need its room. */
    private void people(RemoteViews root, JSONArray rows, float widthDp, float heightDp) {
        boolean chips = hasChips(rows);
        PersonLayout.Grid grid = PersonLayout.grid(rows.length(), widthDp, heightDp, chips);
        float columnDp = (widthDp - 24 - (grid.columns - 1) * 12) / grid.columns;
        int[] spacing = PersonLayout.spacing(grid, rows.length(), heightDp, chips);
        if (grid.header) {
            RemoteViews head = head(true);
            if (notice != null) {
                head.setViewVisibility(R.id.mhw_subtitle, View.VISIBLE);
                head.setTextViewText(R.id.mhw_subtitle, notice);
                head.setTextColor(R.id.mhw_subtitle, noticeColor());
            }
            root.addView(contentId, head);
        }
        RemoteViews column = new RemoteViews(context.getPackageName(), R.layout.mhw_people);
        int cells = grid.columns * grid.lines;
        int named = rows.length() > cells ? cells - 1 : rows.length();
        int used = Math.min(cells, rows.length());
        for (int start = 0; start < used; start += grid.columns) {
            boolean stack = grid.level == PersonLayout.STACK;
            RemoteViews line = new RemoteViews(context.getPackageName(), stack ? R.layout.mhw_people_line_stack : lineLayout(spacing[0]));
            for (int i = start; i < start + grid.columns; i++) {
                RemoteViews cell = new RemoteViews(context.getPackageName(), stack ? R.layout.mhw_people_stack : R.layout.mhw_people_row);
                if (i < named && chips) chipRow(cell, rows.optJSONObject(i), grid.level, columnDp, spacing[0], spacing[1]);
                else if (i < named) personRow(cell, rows.optJSONObject(i), grid.brief);
                else if (i < used) cell.setImageViewBitmap(R.id.mhw_face, pileBitmap(rows, named, 30, stack ? 2 : grid.brief ? 4 : 6));
                if (i > start) cell.setViewPadding(R.id.mhw_row, px(12), 0, 0, 0);
                line.addView(R.id.mhw_container, cell);
            }
            column.addView(R.id.mhw_container, line);
        }
        root.addView(contentId, column);
    }

    /** The line layout for a line `line` dp tall (one of PersonLayout's spacing steps). */
    private static int lineLayout(int line) {
        if (line >= 56) return R.layout.mhw_people_line_56;
        if (line >= 48) return R.layout.mhw_people_line_48;
        if (line >= 42) return R.layout.mhw_people_line_42;
        return R.layout.mhw_people_line;
    }

    private static boolean hasChips(JSONArray rows) {
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row != null && !row.optString("chip", "").isEmpty()) return true;
        }
        return false;
    }

    /**
     * A person with a chip: FULL shows the name, the detail under it and the chip at the end; NAMED the name
     * with the chip under it and the detail beside the chip (or under it, on a tall line); BRIEF the face and the
     * chip only. The detail is shown whole or not at all (PersonLayout.rowDetail).
     */
    private void chipRow(RemoteViews views, JSONObject row, int level, float columnDp, int line, int face) {
        if (row == null) return;
        String chip = row.optString("chip", "");
        String tone = row.optString("tone", "neutral");
        String detail = row.optString("detail", "");
        String since = row.optString("since", "");
        views.setContentDescription(R.id.mhw_row, row.optString("title") + ", " + chip + (detail.isEmpty() ? "" : ", " + detail)
                + (since.isEmpty() ? "" : ", " + since));
        if (level == PersonLayout.STACK) {
            views.setImageViewBitmap(R.id.mhw_face, rowFace(row, 30));
            if (!chip.isEmpty()) {
                views.setViewVisibility(R.id.mhw_row_chip, View.VISIBLE);
                views.setImageViewBitmap(R.id.mhw_row_chip, chipBitmap(chip, tone, columnDp));
            }
            return;
        }
        views.setImageViewBitmap(R.id.mhw_face, rowFace(row, face));
        if (level == PersonLayout.BRIEF) {
            views.setViewVisibility(R.id.mhw_row_title, View.GONE);
            if (!chip.isEmpty()) {
                views.setViewVisibility(R.id.mhw_row_chip_inline, View.VISIBLE);
                views.setImageViewBitmap(R.id.mhw_row_chip_inline, chipBitmap(chip, tone, columnDp - face - 9));
            }
            return;
        }
        views.setTextViewText(R.id.mhw_row_title, row.optString("title"));
        views.setTextColor(R.id.mhw_row_title, theme.text);
        String shown = PersonLayout.rowDetail(detail, since, PersonLayout.detailRoom(level, columnDp, face, chip, line));
        if (!shown.isEmpty()) {
            int id = PersonLayout.detailUnder(level, line) ? R.id.mhw_row_detail_under : R.id.mhw_row_detail;
            views.setViewVisibility(id, View.VISIBLE);
            views.setTextViewText(id, shown);
            views.setTextColor(id, theme.muted);
        }
        if (chip.isEmpty()) return;
        if (level == PersonLayout.NAMED) {
            views.setViewVisibility(R.id.mhw_row_chip_inline, View.VISIBLE);
            views.setImageViewBitmap(R.id.mhw_row_chip_inline, chipBitmap(chip, tone, columnDp - face - 9));
        } else {
            views.setViewVisibility(R.id.mhw_row_chip, View.VISIBLE);
            views.setImageViewBitmap(R.id.mhw_row_chip, chipBitmap(chip, tone, Math.max(40, (columnDp - face - 9 - 8) * 0.5f)));
        }
    }

    /**
     * A small pill with the text in the tone on a faint wash of it, at most `maxDp` wide (the text is cut with
     * an ellipsis). Unknown states get an outline only; "off" uses the muted text colour so it still reads.
     */
    /** How much of the tone a chip label keeps; the rest is the text colour (as in the React chip). */
    private static final float CHIP_TEXT_TONE = 0.55f;

    private Bitmap chipBitmap(String label, String tone, float maxDp) {
        boolean unknown = "unavailable".equals(tone);
        int color = "off".equals(tone) ? theme.muted : theme.tone(tone);
        android.text.TextPaint paint = new android.text.TextPaint(Paint.ANTI_ALIAS_FLAG);
        paint.setTypeface(android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL));
        paint.setTextSize(11 * context.getResources().getDisplayMetrics().scaledDensity);
        float pad = 7 * density;
        float height = Math.max(18 * density, paint.getFontSpacing() + 4 * density);
        String text = android.text.TextUtils.ellipsize(label, paint, Math.max(8 * density, maxDp * density - pad * 2), android.text.TextUtils.TruncateAt.END).toString();
        int width = Math.max(1, Math.round(paint.measureText(text) + pad * 2));
        Bitmap bitmap = Bitmap.createBitmap(width, Math.round(height), Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        RectF box = new RectF(0, 0, width, height);
        float radius = height / 2;
        if (unknown) {
            float line = Math.max(1, density);
            fill.setStyle(Paint.Style.STROKE);
            fill.setStrokeWidth(line);
            fill.setColor(Theme.alpha(color, 0.7f));
            box.inset(line / 2, line / 2);
            canvas.drawRoundRect(box, radius, radius, fill);
        } else {
            fill.setColor(Theme.alpha(color, 0.2f));
            canvas.drawRoundRect(box, radius, radius, fill);
        }
        // The label: the tone mixed toward the text colour, so it keeps its contrast on the wash.
        paint.setColor(Theme.mix(color, theme.text, CHIP_TEXT_TONE));
        Paint.FontMetrics metrics = paint.getFontMetrics();
        canvas.drawText(text, pad, height / 2 - (metrics.ascent + metrics.descent) / 2, paint);
        return bitmap;
    }

    private void personRow(RemoteViews views, JSONObject row, boolean brief) {
        if (row == null) return;
        views.setImageViewBitmap(R.id.mhw_face, rowFace(row, 30));
        views.setTextViewText(R.id.mhw_row_title, row.optString("title"));
        views.setTextColor(R.id.mhw_row_title, theme.text);
        String value = row.optString("value", "");
        String detail = brief ? row.optString("brief", value) : row.optString("detail", "");
        if (!detail.isEmpty()) {
            views.setViewVisibility(R.id.mhw_row_detail, View.VISIBLE);
            views.setTextViewText(R.id.mhw_row_detail, detail);
            views.setTextColor(R.id.mhw_row_detail, theme.muted);
        }
        if (!brief && !value.isEmpty()) {
            views.setViewVisibility(R.id.mhw_row_value, View.VISIBLE);
            views.setTextViewText(R.id.mhw_row_value, value);
            views.setTextColor(R.id.mhw_row_value, theme.text);
        }
    }

    /** The header, the temperature as large as the room left by the days allows, the detail and the days that fit. */
    private void forecast(RemoteViews root, Sizing.SizeClass size, float widthDp, float heightDp) {
        float innerW = widthDp - 24;
        float innerH = heightDp - 24;
        JSONArray days = view.optJSONArray("days");
        boolean hasDays = days != null && days.length() > 0;
        String detail = detailText();
        double headDp = Sizing.sideHeader(widthDp, heightDp, text("title"), !text("subtitle").isEmpty(), false, 80).height;
        Sizing.Forecast coming = Sizing.forecast(widthDp, heightDp, text("value"), text("unit"), !detail.isEmpty(), hasDays ? days.length() : 0, headDp);
        root.addView(contentId, sideHead(text("subtitle"), false, 80));
        root.addView(contentId, valueRow(coming.value));
        addDetail(root, contentId);
        root.addView(contentId, spacer());
        if (!hasDays) return;
        int count = Math.min(days.length(), coming.count);
        if (coming.rows) {
            // A tall card: the days one under another, each with its icon, its chance of rain and its low and high.
            for (int i = 0; i < count; i++) {
                JSONObject day = days.optJSONObject(i);
                if (day == null) continue;
                RemoteViews line = new RemoteViews(context.getPackageName(), R.layout.mhw_day_row);
                line.setTextViewText(R.id.mhw_day_label, day.optString("label"));
                line.setTextColor(R.id.mhw_day_label, theme.muted);
                line.setImageViewBitmap(R.id.mhw_day_icon, Icons.bitmap(context, day.optString("icon"), px(22)));
                line.setInt(R.id.mhw_day_icon, "setColorFilter", theme.accent);
                line.setTextViewText(R.id.mhw_day_rain, day.optString("precipitation", ""));
                line.setTextColor(R.id.mhw_day_rain, theme.muted);
                line.setTextViewText(R.id.mhw_day_low, day.optString("low", ""));
                line.setTextColor(R.id.mhw_day_low, theme.muted);
                line.setTextViewText(R.id.mhw_day_high, day.optString("high"));
                line.setTextColor(R.id.mhw_day_high, theme.text);
                root.addView(contentId, line);
            }
            return;
        }
        RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.mhw_row_container);
        for (int i = 0; i < count; i++) {
            JSONObject day = days.optJSONObject(i);
            if (day == null) continue;
            RemoteViews cell = new RemoteViews(context.getPackageName(), R.layout.mhw_day);
            cell.setTextViewText(R.id.mhw_day_label, day.optString("label"));
            cell.setTextColor(R.id.mhw_day_label, theme.muted);
            cell.setImageViewBitmap(R.id.mhw_day_icon, Icons.bitmap(context, day.optString("icon"), px(22)));
            cell.setInt(R.id.mhw_day_icon, "setColorFilter", theme.accent);
            cell.setTextViewText(R.id.mhw_day_high, day.optString("high"));
            cell.setTextColor(R.id.mhw_day_high, theme.text);
            String low = day.optString("low", "");
            String rain = day.optString("precipitation", "");
            cell.setTextViewText(R.id.mhw_day_low, rain.isEmpty() ? low : low.isEmpty() ? rain : low + " · " + rain);
            cell.setTextColor(R.id.mhw_day_low, theme.muted);
            row.addView(R.id.mhw_container, cell);
        }
        root.addView(contentId, row);
    }

    private void chart(RemoteViews root, Sizing.SizeClass size, float widthDp, float heightDp) {
        root.addView(contentId, sideHead("", false, 70));
        root.addView(contentId, valueRow(Sizing.valueSize(text("value"), text("unit"), widthDp - 24, 44, size == Sizing.SizeClass.LARGE ? 44 : 36)));
        addDetail(root, contentId);
        JSONObject series = view.optJSONObject("series");
        if (series == null) return;
        RemoteViews chart = new RemoteViews(context.getPackageName(), R.layout.mhw_chart);
        float chartHeight = Math.max(28, heightDp - 24 - 36 - 40 - 18 - 6);
        chart.setImageViewBitmap(R.id.mhw_image, chartBitmap(series, widthDp - 24, chartHeight));
        root.addView(contentId, chart);
    }

    /** The Template widget: a header only when named, then the styled text at its size (or as large as fits). */
    private void richText(RemoteViews root, float widthDp, float heightDp, Sizing.SizeClass size) {
        float room = heightDp - 24;
        if (!text("title").isEmpty() && size != Sizing.SizeClass.SMALL && size != Sizing.SizeClass.WIDE) {
            root.addView(contentId, head("", size == Sizing.SizeClass.SHORT ? 30 : 38, false));
            room -= 40;
        }
        JSONObject rich = view.optJSONObject("text");
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.mhw_richtext);
        if (rich == null) {
            String message = notice != null ? notice : text("message");
            views.setTextViewText(R.id.mhw_text, message);
            views.setTextColor(R.id.mhw_text, theme.muted);
            views.setTextViewTextSize(R.id.mhw_text, TypedValue.COMPLEX_UNIT_DIP, 13);
            root.addView(contentId, views);
            return;
        }
        JSONArray blocks = rich.optJSONArray("blocks");
        android.text.SpannableStringBuilder spans = RichText.spans(blocks == null ? new JSONArray() : blocks, theme.muted, density);
        String align = rich.optString("align", "start");
        String valign = rich.optString("valign", "top");
        int horizontal = "center".equals(align) ? android.view.Gravity.CENTER_HORIZONTAL : "end".equals(align) ? android.view.Gravity.END : android.view.Gravity.START;
        int vertical = "middle".equals(valign) ? android.view.Gravity.CENTER_VERTICAL : "bottom".equals(valign) ? android.view.Gravity.BOTTOM : android.view.Gravity.TOP;
        android.text.Layout.Alignment alignment = "center".equals(align) ? android.text.Layout.Alignment.ALIGN_CENTER
                : "end".equals(align) ? android.text.Layout.Alignment.ALIGN_OPPOSITE : android.text.Layout.Alignment.ALIGN_NORMAL;
        float sizeDp = RichText.fixedSize(rich.optString("size", "auto"));
        if (sizeDp < 0) sizeDp = RichText.fit(spans, px(widthDp - 24), px(Math.max(16, room)), density, alignment);
        views.setTextViewText(R.id.mhw_text, spans);
        views.setTextViewTextSize(R.id.mhw_text, TypedValue.COMPLEX_UNIT_DIP, sizeDp);
        views.setTextColor(R.id.mhw_text, RichText.color(theme, rich.optString("color", "")));
        views.setInt(R.id.mhw_text, "setGravity", horizontal | vertical);
        root.addView(contentId, views);
        if (notice != null) root.addView(contentId, line(notice, noticeColor(), R.layout.mhw_text));
    }

    /** The question, the answer in the lines that fit, and when it was asked. */
    private void answer(RemoteViews root, float heightDp) {
        double headDp = Sizing.sideHeader(buildW, buildH, text("title"), false, false, 60).height;
        root.addView(contentId, sideHead("", false, 60));
        String value = text("value");
        if (value.isEmpty()) value = text("message");
        String detail = notice != null ? notice : text("detail");
        RemoteViews text = line(value, theme.text, R.layout.mhw_answer);
        text.setInt(R.id.mhw_text, "setMaxLines", Math.max(2, (int) Math.floor((heightDp - 24 - headDp - 6 - (detail.isEmpty() ? 0 : 18)) / 19)));
        root.addView(contentId, text);
        if (!detail.isEmpty()) root.addView(contentId, line(detail, noticeColor(), R.layout.mhw_text));
    }

    private void picture(RemoteViews root, float widthDp, float heightDp) {
        Bitmap image = Pictures.load(context, widgetId, "main", px(Math.max(widthDp, heightDp)));
        root.setViewVisibility(pictureId, View.VISIBLE);
        if (image != null) {
            String key = "picture:" + widthDp + "x" + heightDp;
            Bitmap made = shared.get(key);
            if (made == null) {
                made = rounded(image, widthDp, heightDp);
                shared.put(key, made);
            }
            root.setImageViewBitmap(pictureId, made);
        }
        String title = text("title");
        if (!title.isEmpty() || notice != null) {
            root.setViewVisibility(scrimId, View.VISIBLE);
            RemoteViews overlay = new RemoteViews(context.getPackageName(), R.layout.mhw_overlay);
            overlay.setTextViewText(R.id.mhw_title, title);
            overlay.setTextViewText(R.id.mhw_text, notice != null ? notice : text("detail"));
            root.addView(contentId, overlay);
        }
    }

    /** Media: the artwork (and its colours behind everything), what is playing and the buttons that fit. */
    private void media(RemoteViews root, Sizing.SizeClass size, float widthDp, float heightDp) {
        float innerW = widthDp - 24;
        float innerH = heightDp - 24;
        Bitmap art = view.has("picture") ? Pictures.load(context, widgetId, "main", px(heightDp)) : null;
        if (art != null) {
            root.setViewVisibility(pictureId, View.VISIBLE);
            root.setImageViewBitmap(pictureId, backdrop(art, widthDp, heightDp));
        }
        int text = art != null ? 0xFFFFFFFF : theme.text;
        int muted = art != null ? 0xCCFFFFFF : theme.muted;
        String title = text("value").isEmpty() ? text("title") : text("value");
        int buttons = controlCount();
        boolean row = size == Sizing.SizeClass.WIDE || size == Sizing.SizeClass.SHORT;
        boolean narrow = !row && innerW < 180;
        RemoteViews media = new RemoteViews(context.getPackageName(), narrow ? R.layout.mhw_media_stack : R.layout.mhw_media);
        float side;
        int shown;
        if (row) {
            // One row: the text with the buttons under it (or, in one line, at its end) beside the artwork.
            side = art != null && size == Sizing.SizeClass.SHORT && innerW >= 180 ? innerH : 0;
            shown = size == Sizing.SizeClass.WIDE ? plan(widthDp, heightDp).controls
                    : Math.min(buttons, Math.max(1, (int) Math.floor((innerW - side - (side > 0 ? 12 : 0) + Sizing.GAP) / (Sizing.BUTTON + Sizing.GAP))));
        } else {
            side = art == null ? 0 : narrow ? Math.min(innerW, innerH - 96) : Math.min(innerH, Math.round(innerW * 0.42f));
            if (side < 48) side = 0;
            shown = Math.min(buttons, (int) Math.floor((innerW - (narrow ? 0 : side + 12) + Sizing.GAP) / (Sizing.BUTTON + Sizing.GAP)));
        }
        if (side > 0) {
            media.setViewVisibility(R.id.mhw_art, View.VISIBLE);
            media.setImageViewBitmap(R.id.mhw_art, rounded(square(art), side, side));
        }
        if (row) media.addView(R.id.mhw_media_text, spacer());
        String subtitle = text("subtitle");
        if (!subtitle.isEmpty()) media.addView(R.id.mhw_media_text, line(subtitle, muted, R.layout.mhw_text));
        RemoteViews name = line(title, text, R.layout.mhw_text);
        name.setTextViewTextSize(R.id.mhw_text, TypedValue.COMPLEX_UNIT_SP, 15);
        if (narrow && side == 0) name.setInt(R.id.mhw_text, "setMaxLines", 2);
        media.addView(R.id.mhw_media_text, name);
        String detail = detailText();
        boolean showDetail = !detail.isEmpty() && size != Sizing.SizeClass.SHORT;
        if (showDetail) media.addView(R.id.mhw_media_text, line(detail, (notice != null && noticeWarns ? theme.warning : muted), R.layout.mhw_text));
        if (!row && !narrow) addProgress(media, R.id.mhw_media_text, widthDp - side - 12);
        if (size == Sizing.SizeClass.WIDE) {
            media.addView(R.id.mhw_media_text, spacer());
            addControls(media, R.id.mhw_media_end, shown, true);
        } else if (size == Sizing.SizeClass.SHORT) {
            RemoteViews buttonsRow = new RemoteViews(context.getPackageName(), R.layout.mhw_row_container);
            buttonsRow.setViewPadding(R.id.mhw_container, 0, px(2), 0, 0);
            addControls(buttonsRow, R.id.mhw_container, shown, true);
            media.addView(R.id.mhw_media_text, buttonsRow);
            media.addView(R.id.mhw_media_text, spacer());
        } else {
            media.addView(R.id.mhw_media_text, spacer());
            addControls(media, R.id.mhw_media_text, shown, false);
        }
        root.addView(contentId, media);
    }

    /* ------------------------------ Drawing ------------------------------ */

    private float radiusPx(float scale) {
        return radiusDp() * density * scale;
    }

    /** A rounded tile behind an icon: the tone, faint (or solid for buttons), with a slight top light. */
    private Bitmap tileBitmap(float sizeDp, int tone, boolean solid, boolean outlined) {
        int size = px(sizeDp);
        Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        float radius = "round".equals(theme.corners) ? size * 0.5f
                : "sharp".equals(theme.corners) ? size * 0.12f
                : Theme.isFixedCorners(theme.corners) ? size * 0.32f
                : Math.min(size * 0.5f, Theme.systemInnerRadiusDp(context) * density);
        RectF bounds = new RectF(0, 0, size, size);
        int top = solid ? tone : Theme.alpha(tone, theme.dark ? 0.26f : 0.18f);
        int bottom = solid ? tone : Theme.alpha(tone, theme.dark ? 0.14f : 0.10f);
        if (outlined) {
            // Offline: an outline around the icon instead of the filled tile.
            float line = Math.max(1.5f * density, 1);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(line);
            paint.setColor(tone);
            bounds.inset(line / 2, line / 2);
            canvas.drawRoundRect(bounds, radius, radius, paint);
            return bitmap;
        }
        paint.setShader(new android.graphics.LinearGradient(0, 0, 0, size, top, bottom, Shader.TileMode.CLAMP));
        canvas.drawRoundRect(bounds, radius, radius, paint);
        return bitmap;
    }

    /**
     * A 270° dial: the track, the arc up to the value in the tone, a knob at
     * the value and, when given, a small mark for the second value (the room temperature).
     */
    private Bitmap dialBitmap(JSONObject gauge, float sideDp) {
        int side = px(sideDp);
        Bitmap bitmap = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        double min = gauge.optDouble("min", 0);
        double max = gauge.optDouble("max", 100);
        float sweep = (float) Sizing.dialSweep(gauge.optDouble("value", min), min, max);
        float stroke = Math.max(px(6), side * 0.075f);
        float pad = stroke / 2 + px(3);
        RectF arc = new RectF(pad, pad, side - pad, side - pad);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(stroke);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setColor(theme.dark ? Theme.alpha(0xFFFFFFFF, 0.09f) : Theme.alpha(0xFF000000, 0.08f));
        canvas.drawArc(arc, 135, 270, false, paint);
        int tone = toneColor();
        if (sweep > 0) {
            paint.setColor(Theme.alpha(tone, Sizing.DIAL_FILL));
            canvas.drawArc(arc, 135, sweep, false, paint);
        }
        float r = arc.width() / 2;
        float c = side / 2f;
        if (gauge.has("marker")) {
            double angle = Math.toRadians(135 + Sizing.dialSweep(gauge.optDouble("marker", min), min, max));
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(theme.text);
            canvas.drawCircle(c + (float) (Math.cos(angle) * r), c + (float) (Math.sin(angle) * r), stroke * 0.22f, paint);
        }
        double angle = Math.toRadians(135 + sweep);
        float kx = c + (float) (Math.cos(angle) * r);
        float ky = c + (float) (Math.sin(angle) * r);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(theme.surface);
        canvas.drawCircle(kx, ky, stroke * 0.62f, paint);
        paint.setColor(tone);
        canvas.drawCircle(kx, ky, stroke * 0.42f, paint);
        return bitmap;
    }

    /** The artwork as a soft, darkened backdrop for the whole widget, in its shape. */
    private Bitmap backdrop(Bitmap art, float widthDp, float heightDp) {
        Bitmap tiny = Bitmap.createScaledBitmap(square(art), 10, 10, true);
        int w = Math.max(8, Math.round(widthDp * density * 0.25f));
        int h = Math.max(8, Math.round(heightDp * density * 0.25f));
        Bitmap blurred = Bitmap.createScaledBitmap(tiny, w, h, true);
        Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setShader(new BitmapShader(blurred, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        float radius = radiusPx(0.25f);
        canvas.drawRoundRect(new RectF(0, 0, w, h), radius, radius, paint);
        paint.setShader(null);
        paint.setColor(0x8C000000);
        canvas.drawRoundRect(new RectF(0, 0, w, h), radius, radius, paint);
        return out;
    }

    private Bitmap switchBitmap(boolean on, float widthDp, float heightDp) {
        return switchBitmap(on, widthDp, heightDp, on ? toneColor() : theme.raised);
    }

    private Bitmap switchBitmap(boolean on, float widthDp, float heightDp, int track) {
        int w = px(widthDp);
        int h = px(heightDp);
        Bitmap bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(track);
        canvas.drawRoundRect(new RectF(0, 0, w, h), h / 2f, h / 2f, paint);
        paint.setColor(on ? theme.onAccent : theme.muted);
        float inset = h * 0.13f;
        float radius = h / 2f - inset;
        float cx = on ? w - inset - radius : inset + radius;
        canvas.drawCircle(cx, h / 2f, radius, paint);
        return bitmap;
    }

    private Bitmap progressBitmap(float fraction, float widthDp, float heightDp) {
        int w = px(Math.max(20, widthDp));
        int h = px(heightDp);
        Bitmap bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        int tone = toneColor();
        paint.setColor(Theme.alpha(tone, 0.2f));
        canvas.drawRoundRect(new RectF(0, 0, w, h), h / 2f, h / 2f, paint);
        float clamped = Math.max(0, Math.min(1, fraction));
        if (clamped > 0) {
            paint.setColor(tone);
            canvas.drawRoundRect(new RectF(0, 0, Math.max(h, w * clamped), h), h / 2f, h / 2f, paint);
        }
        return bitmap;
    }

    private Bitmap chartBitmap(JSONObject series, float widthDp, float heightDp) {
        int w = px(Math.max(40, widthDp));
        int h = px(heightDp);
        Bitmap bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        JSONArray points = series.optJSONArray("points");
        if (points == null || points.length() < 2) return bitmap;
        double min = series.optDouble("min", 0);
        double max = series.optDouble("max", 1);
        double span = max - min == 0 ? 1 : max - min;
        float stroke = px(2);
        Path line = new Path();
        Path fill = new Path();
        for (int i = 0; i < points.length(); i++) {
            float x = w * i / (float) (points.length() - 1);
            float y = (float) (h - stroke - (points.optDouble(i, min) - min) / span * (h - 2 * stroke));
            if (i == 0) {
                line.moveTo(x, y);
                fill.moveTo(x, h);
                fill.lineTo(x, y);
            } else {
                line.lineTo(x, y);
                fill.lineTo(x, y);
            }
        }
        fill.lineTo(w, h);
        fill.close();
        Canvas canvas = new Canvas(bitmap);
        int tone = toneColor();
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setShader(new android.graphics.LinearGradient(0, 0, 0, h, Theme.alpha(tone, 0.32f), Theme.alpha(tone, 0f), Shader.TileMode.CLAMP));
        canvas.drawPath(fill, paint);
        paint.setShader(null);
        paint.setColor(tone);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(stroke);
        paint.setStrokeJoin(Paint.Join.ROUND);
        paint.setStrokeCap(Paint.Cap.ROUND);
        canvas.drawPath(line, paint);
        return bitmap;
    }

    /** The widget's person: their face ringed in the tone, with the place's mark on its corner. */
    private Bitmap avatarBitmap(float sizeDp) {
        JSONObject avatar = view.optJSONObject("avatar");
        if (avatar == null) avatar = new JSONObject();
        JSONObject picture = avatar.optJSONObject("picture");
        Bitmap photo = picture == null ? null : Pictures.load(context, widgetId, Pictures.avatarSlot(picture), px(sizeDp));
        int size = px(sizeDp);
        Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        int tone = toneColor();
        drawFace(canvas, 0, sizeDp, photo, avatar.optString("initials", "?"), tone);
        String badge = avatar.optString("badge", "");
        if (!badge.isEmpty()) {
            float diameter = PersonLayout.face(sizeDp)[3] * density;
            float center = size - diameter / 2;
            clearCircle(canvas, center, center, diameter / 2 + 2 * density);
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            paint.setColor(tone);
            canvas.drawCircle(center, center, diameter / 2, paint);
            float half = diameter * 0.35f;
            paint.setColorFilter(new android.graphics.PorterDuffColorFilter(theme.onAccent, android.graphics.PorterDuff.Mode.SRC_IN));
            canvas.drawBitmap(Icons.bitmap(context, badge, Math.max(1, Math.round(half * 2))), null,
                    new RectF(center - half, center - half, center + half, center + half), paint);
        }
        return bitmap;
    }

    private Bitmap rowFace(JSONObject row, float sizeDp) {
        Bitmap bitmap = Bitmap.createBitmap(px(sizeDp), px(sizeDp), Bitmap.Config.ARGB_8888);
        drawRowFace(new Canvas(bitmap), 0, sizeDp, row);
        return bitmap;
    }

    private void drawRowFace(Canvas canvas, float left, float sizeDp, JSONObject row) {
        Bitmap photo = row.has("picture") ? Pictures.load(context, widgetId, "row-" + row.optString("id"), px(sizeDp)) : null;
        drawFace(canvas, left, sizeDp, photo, row.optString("initials", "?"), theme.tone(row.optString("tone", "neutral")));
    }

    /** The people from `from` on as overlapping faces, at most `max`: a last "+3" stands for the rest. */
    private Bitmap pileBitmap(JSONArray rows, int from, float sizeDp, int max) {
        int count = rows.length() - from;
        int shown = PersonLayout.pileShown(count, max);
        int faces = Math.max(1, Math.min(count, max));
        float size = px(sizeDp);
        float step = size * 0.74f;
        Bitmap bitmap = Bitmap.createBitmap(Math.round(size + step * (faces - 1)), px(sizeDp), Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        for (int i = 0; i < faces; i++) {
            float left = step * i;
            // Cut the one before back where this one overlaps it, so any background shows through between them.
            if (i > 0) clearCircle(canvas, left + size / 2, size / 2, size / 2 + 2 * density);
            JSONObject row = i < shown ? rows.optJSONObject(from + i) : null;
            if (row != null) drawRowFace(canvas, left, sizeDp, row);
            else drawFace(canvas, left, sizeDp, null, "+" + (count - shown), theme.faint);
        }
        return bitmap;
    }

    private static void clearCircle(Canvas canvas, float x, float y, float radius) {
        Paint clear = new Paint(Paint.ANTI_ALIAS_FLAG);
        clear.setXfermode(new android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.CLEAR));
        canvas.drawCircle(x, y, radius, clear);
    }

    /** A round photo, or the initials on the tone, in a ring of the tone. */
    private void drawFace(Canvas canvas, float left, float sizeDp, Bitmap photo, String initials, int tone) {
        float size = px(sizeDp);
        float[] parts = PersonLayout.face(sizeDp);
        float ring = parts[0] * density;
        float center = left + size / 2;
        float radius = size / 2 - ring - parts[1] * density;
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(ring);
        paint.setColor(tone);
        canvas.drawCircle(center, size / 2, (size - ring) / 2, paint);
        paint.setStyle(Paint.Style.FILL);
        if (photo != null) {
            Bitmap face = circle(photo, Math.max(1, Math.round(radius * 2)));
            paint.setColor(0xFFFFFFFF);
            canvas.drawBitmap(face, null, new RectF(center - radius, size / 2 - radius, center + radius, size / 2 + radius), paint);
            return;
        }
        paint.setShader(new android.graphics.LinearGradient(0, size / 2 - radius, 0, size / 2 + radius,
                Theme.alpha(tone, 0.30f), Theme.alpha(tone, 0.16f), Shader.TileMode.CLAMP));
        canvas.drawCircle(center, size / 2, radius, paint);
        paint.setShader(null);
        paint.setTypeface(android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL));
        paint.setTextAlign(Paint.Align.CENTER);
        paint.setTextSize(parts[2] * density);
        Paint.FontMetrics metrics = paint.getFontMetrics();
        canvas.drawText(initials, center, size / 2 - (metrics.ascent + metrics.descent) / 2, paint);
    }

    private static Bitmap square(Bitmap source) {
        int side = Math.min(source.getWidth(), source.getHeight());
        return Bitmap.createBitmap(source, (source.getWidth() - side) / 2, (source.getHeight() - side) / 2, side, side);
    }

    /** The picture cropped to the widget's shape with the theme's corners. */
    private Bitmap rounded(Bitmap source, float widthDp, float heightDp) {
        float targetRatio = widthDp / Math.max(1, heightDp);
        int sw = source.getWidth();
        int sh = source.getHeight();
        int cw = sw;
        int ch = Math.round(sw / targetRatio);
        if (ch > sh) {
            ch = sh;
            cw = Math.round(sh * targetRatio);
        }
        Bitmap out = Bitmap.createBitmap(cw, ch, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        BitmapShader shader = new BitmapShader(source, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        android.graphics.Matrix shift = new android.graphics.Matrix();
        shift.setTranslate(-(sw - cw) / 2f, -(sh - ch) / 2f);
        shader.setLocalMatrix(shift);
        paint.setShader(shader);
        float radius = radiusDp() * (cw / Math.max(1f, widthDp));
        canvas.drawRoundRect(new RectF(0, 0, cw, ch), radius, radius, paint);
        return out;
    }

    /** The widget's corner radius in dp: the launcher's own ("system", the default) or a fixed one. */
    private float radiusDp() {
        switch (theme.corners == null ? "" : theme.corners) {
            case "sharp":
                return 0;
            case "small":
                return 8;
            case "medium":
                return 20;
            case "round":
                return 32;
            default:
                return Theme.systemRadiusDp(context);
        }
    }

    private static Bitmap circle(Bitmap source, int size) {
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Bitmap scaled = Bitmap.createScaledBitmap(square(source), size, size, true);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setShader(new BitmapShader(scaled, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        new Canvas(out).drawCircle(size / 2f, size / 2f, size / 2f, paint);
        return out;
    }

    /* ------------------------------ Taps ------------------------------ */

    /** The broadcast a tap sends to {@link ActionReceiver}; `data` tells one tap's pending intent from another's. */
    static Intent tapIntent(Context context, Uri data, int widgetId, String action) {
        return new Intent(context, ActionReceiver.class)
                .setAction(ACTION_TAP)
                .setData(data)
                .putExtra(EXTRA_WIDGET, widgetId)
                .putExtra(EXTRA_ACTION, action);
    }

    /** What a tap does. `name` and `label` (a button's own word) are what "ask before acting" asks about. */
    private PendingIntent intent(String key, JSONObject action, String name, String label) {
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        Uri data = Uri.parse("mosaicwidget://" + widgetId + "/" + Uri.encode(key));
        if ("open-app".equals(action.optString("kind"))) {
            Intent open = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
            if (open == null) open = new Intent();
            open.setData(data).putExtra(EXTRA_WIDGET, widgetId).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            return PendingIntent.getActivity(context, widgetId, open, flags);
        }
        String kind = action.optString("kind");
        // Decided as the widget is drawn: a broadcast receiver may not open the question from the background.
        if (WidgetStore.confirm(context) && Confirm.needs(kind)) {
            String[] asked = Confirm.question(kind, action.optString("domain"), action.optString("service"), action.optString("text"), name, label);
            Intent ask = new Intent(context, ConfirmActivity.class)
                    .setData(data)
                    .putExtra(EXTRA_WIDGET, widgetId)
                    .putExtra(EXTRA_ACTION, action.toString())
                    .putExtra(ConfirmActivity.EXTRA_QUESTION, asked[0])
                    .putExtra(ConfirmActivity.EXTRA_BUTTON, asked[1])
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            return PendingIntent.getActivity(context, widgetId, ask, flags);
        }
        return PendingIntent.getBroadcast(context, widgetId, tapIntent(context, data, widgetId, action.toString()), flags);
    }
}
