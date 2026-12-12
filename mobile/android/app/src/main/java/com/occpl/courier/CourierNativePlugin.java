package com.occpl.courier;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * What the web app cannot do inside an Android WebView: print (consignment notes, manifests, receipts, statements) and
 * save a downloaded file (Excel, CSV). Called from the web app's src/app/core/services/android-app.ts.
 */
@CapacitorPlugin(name = "CourierNative")
public class CourierNativePlugin extends Plugin {

    /** The page being printed; kept until Android has taken the print job, or the WebView is collected mid-render. */
    private WebView printing;

    /** Prints a whole HTML page (the sheet the web app would have opened in a print window) through Android's print dialog. */
    @PluginMethod
    public void printHtml(PluginCall call) {
        String html = call.getString("html");
        String title = jobName(call.getString("title"));
        if (html == null || html.isEmpty()) {
            call.reject("Nothing to print.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            String base = getBridge().getWebView().getUrl();
            WebView view = new WebView(getActivity());
            view.getSettings().setJavaScriptEnabled(true); // barcodes and QR codes are drawn by the sheet's own scripts
            view.setWebViewClient(new WebViewClient() {
                private boolean done;

                @Override
                public void onPageFinished(WebView v, String url) {
                    if (done) return;
                    done = true;
                    // A moment for the sheet's onload scripts (barcodes) to draw.
                    new Handler(Looper.getMainLooper()).postDelayed(() -> {
                        print(title, v.createPrintDocumentAdapter(title));
                        printing = null;
                    }, 600);
                }
            });
            printing = view;
            view.loadDataWithBaseURL(base, html, "text/html", "UTF-8", null);
            call.resolve();
        });
    }

    /** Prints the page on screen (window.print() in the web app). */
    @PluginMethod
    public void printPage(PluginCall call) {
        String title = jobName(call.getString("title"));
        getActivity().runOnUiThread(() -> {
            print(title, getBridge().getWebView().createPrintDocumentAdapter(title));
            call.resolve();
        });
    }

    /**
     * Saves a file the web app made (base64) to the phone's Downloads folder (Android 10 and later); older phones get
     * the share sheet instead (Drive, WhatsApp, email), which needs no storage permission.
     */
    @PluginMethod
    public void saveFile(PluginCall call) {
        String data = call.getString("data");
        String name = safeName(call.getString("filename"));
        String type = call.getString("mimeType", "application/octet-stream");
        if (data == null) {
            call.reject("No file.");
            return;
        }
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            JSObject out = new JSObject();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, name);
                values.put(MediaStore.Downloads.MIME_TYPE, type);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("Downloads is not available.");
                try (OutputStream os = resolver.openOutputStream(uri)) {
                    if (os == null) throw new IllegalStateException("Downloads is not available.");
                    os.write(bytes);
                }
                toast("Saved to Downloads: " + name);
                out.put("saved", "downloads");
            } else {
                File dir = new File(getContext().getCacheDir(), "exports");
                if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("No space for the file.");
                File file = new File(dir, name);
                try (FileOutputStream os = new FileOutputStream(file)) {
                    os.write(bytes);
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(type);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().startActivity(Intent.createChooser(send, name));
                out.put("saved", "shared");
            }
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Could not save the file: " + e.getMessage());
        }
    }

    private void print(String title, PrintDocumentAdapter adapter) {
        PrintManager manager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
        PrintAttributes attrs = new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build();
        manager.print(title, adapter, attrs);
    }

    private void toast(String text) {
        getActivity().runOnUiThread(() -> Toast.makeText(getContext(), text, Toast.LENGTH_LONG).show());
    }

    private static String jobName(String title) {
        return title == null || title.trim().isEmpty() ? "OCCPL Courier" : title.trim();
    }

    /** A file name without folders or characters Android refuses. */
    static String safeName(String name) {
        String n = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        return n.isEmpty() ? "download" : n;
    }
}
