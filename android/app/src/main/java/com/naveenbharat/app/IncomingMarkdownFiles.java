package com.naveenbharat.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * "Open with → Naveen Bharat" for Markdown files (.md / .markdown).
 *
 * The file is read the moment the intent arrives, because the sender's read
 * permission on a content:// address does not outlive this activity. The
 * result waits in a small buffer until the web app asks for it through
 * `window.AndroidIncomingFile.take()` (see src/lib/native/incomingMarkdown.ts),
 * so a cold launch cannot lose the file while the WebView is still loading.
 *
 * Markdown only. PDFs and every other type are ignored here and keep their
 * existing paths.
 */
final class IncomingMarkdownFiles {

    /** Mirrors INCOMING_MARKDOWN_MAX_CHARS in incomingMarkdown.ts. */
    private static final int MAX_BYTES = 8 * 1024 * 1024;
    private static final int MAX_PENDING = 4;
    private static final String EVENT_JS =
            "window.dispatchEvent(new Event('nb:incoming-file'))";

    private final ArrayDeque<String> pending = new ArrayDeque<>();
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    /** Called by the web app. Returns one buffered file as JSON, or "". */
    @JavascriptInterface
    public String take() {
        synchronized (pending) {
            String next = pending.poll();
            return next == null ? "" : next;
        }
    }

    /** Inspect a launch / new intent; buffers the file when it is Markdown. */
    void handle(final Activity activity, final WebView webView, final Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        // Reopening the app from Recents replays the original intent; the
        // file must not pop up again.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        final Uri uri = intent.getData();
        if (uri == null) return;
        final String scheme = uri.getScheme();
        final boolean isContent = ContentResolver.SCHEME_CONTENT.equals(scheme);
        if (!isContent && !ContentResolver.SCHEME_FILE.equals(scheme)) return;
        final String intentType = intent.getType();
        final Context app = activity.getApplicationContext();

        io.execute(() -> {
            try {
                // Never serve the app's own private files back to itself on
                // behalf of another app.
                if (pointsIntoApp(app, uri, isContent)) return;
                String name = displayName(app, uri, isContent);
                String mime = intentType;
                if (mime == null && isContent) mime = app.getContentResolver().getType(uri);
                if (!isMarkdown(name, mime)) return;

                JSONObject out = new JSONObject();
                out.put("name", name);
                if (mime != null) out.put("mime", mime);
                try {
                    String text = readText(app, uri);
                    if (text == null) out.put("error", "too_large");
                    else out.put("text", text);
                } catch (Throwable readFailure) {
                    out.put("error", "unreadable");
                }
                synchronized (pending) {
                    pending.add(out.toString());
                    while (pending.size() > MAX_PENDING) pending.poll();
                }
                activity.runOnUiThread(() -> {
                    try { webView.evaluateJavascript(EVENT_JS, null); } catch (Throwable ignored) { }
                });
            } catch (Throwable ignored) {
                // A file we cannot inspect is simply not opened.
            }
        });
    }

    void shutdown() {
        io.shutdown();
    }

    /** .md / .markdown by name; a nameless file only when its type is Markdown. */
    static boolean isMarkdown(String name, String mime) {
        String n = name == null ? "" : name.trim().toLowerCase(Locale.ROOT);
        if (n.endsWith(".md") || n.endsWith(".markdown")) return true;
        int dot = n.lastIndexOf('.');
        if (dot >= 0 && n.length() - dot - 1 >= 1 && n.length() - dot - 1 <= 8) {
            return false; // names another type (notes.pdf, sheet.xlsx)
        }
        if (mime == null) return false;
        String m = mime.toLowerCase(Locale.ROOT);
        int semi = m.indexOf(';');
        if (semi >= 0) m = m.substring(0, semi);
        m = m.trim();
        return "text/markdown".equals(m) || "text/x-markdown".equals(m);
    }

    private static boolean pointsIntoApp(Context app, Uri uri, boolean isContent) {
        try {
            if (isContent) {
                String authority = uri.getAuthority();
                return authority != null && authority.startsWith(app.getPackageName());
            }
            String path = uri.getPath();
            if (path == null) return true;
            String canonical = new File(path).getCanonicalPath();
            String dataDir = new File(app.getApplicationInfo().dataDir).getCanonicalPath();
            return canonical.startsWith(dataDir);
        } catch (Throwable t) {
            return true;
        }
    }

    private static String displayName(Context app, Uri uri, boolean isContent) {
        String name = null;
        if (isContent) {
            Cursor cursor = null;
            try {
                cursor = app.getContentResolver().query(
                        uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null);
                if (cursor != null && cursor.moveToFirst()) {
                    int col = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (col >= 0) name = cursor.getString(col);
                }
            } catch (Throwable ignored) {
                // Fall back to the address below.
            } finally {
                if (cursor != null) cursor.close();
            }
        }
        if (name == null || name.trim().isEmpty()) {
            String last = uri.getLastPathSegment();
            if (last != null) {
                int slash = Math.max(last.lastIndexOf('/'), last.lastIndexOf(':'));
                name = slash >= 0 ? last.substring(slash + 1) : last;
            }
        }
        return name == null ? "" : name.trim();
    }

    /** UTF-8 text of the file, or null when it is larger than MAX_BYTES. */
    private static String readText(Context app, Uri uri) throws Exception {
        InputStream in = app.getContentResolver().openInputStream(uri);
        if (in == null) throw new IllegalStateException("no stream");
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) {
                out.write(buffer, 0, read);
                if (out.size() > MAX_BYTES) return null;
            }
            String text = new String(out.toByteArray(), StandardCharsets.UTF_8);
            if (!text.isEmpty() && text.charAt(0) == '\uFEFF') text = text.substring(1);
            return text;
        } finally {
            try { in.close(); } catch (Throwable ignored) { }
        }
    }
}
