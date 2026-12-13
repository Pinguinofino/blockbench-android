package io.github.blockbenchandroid;

import android.annotation.SuppressLint;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.Collections;

public class MainActivity extends AppCompatActivity {

    private static final String START_URL =
            "https://" + WebViewAssetLoader.DEFAULT_DOMAIN + "/assets/web/index.html";

    private WebView webView;
    private WebViewAssetLoader assetLoader;
    private String shimSource;

    private ValueCallback<Uri[]> filePathCallback;
    private ActivityResultLauncher<Intent> fileChooserLauncher;

    private byte[] pendingBytes;
    private ActivityResultLauncher<Intent> createDocumentLauncher;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        fileChooserLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    if (filePathCallback == null) {
                        return;
                    }
                    Uri[] uris = null;
                    Intent data = result.getData();
                    if (result.getResultCode() == RESULT_OK && data != null) {
                        if (data.getClipData() != null) {
                            int count = data.getClipData().getItemCount();
                            uris = new Uri[count];
                            for (int i = 0; i < count; i++) {
                                uris[i] = data.getClipData().getItemAt(i).getUri();
                            }
                        } else if (data.getData() != null) {
                            uris = new Uri[]{data.getData()};
                        }
                    }
                    filePathCallback.onReceiveValue(uris);
                    filePathCallback = null;
                });

        createDocumentLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    byte[] bytes = pendingBytes;
                    pendingBytes = null;
                    if (bytes == null) {
                        return;
                    }
                    if (result.getResultCode() == RESULT_OK && result.getData() != null
                            && result.getData().getData() != null) {
                        try (OutputStream os = getContentResolver()
                                .openOutputStream(result.getData().getData())) {
                            if (os != null) {
                                os.write(bytes);
                            }
                            Toast.makeText(this, "Guardado", Toast.LENGTH_SHORT).show();
                        } catch (Exception e) {
                            Log.e("Blockbench", "save failed", e);
                            Toast.makeText(this, "No se pudo guardar: " + e.getMessage(),
                                    Toast.LENGTH_LONG).show();
                        }
                    }
                });

        FrameLayout root = new FrameLayout(this);
        webView = new WebView(this);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
            settings.setOffscreenPreRaster(true);
        }
        settings.setUserAgentString(settings.getUserAgentString() + " BlockbenchAndroid/5.2.4");
        webView.setLayerType(android.view.View.LAYER_TYPE_HARDWARE, null);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");

        shimSource = readAsset("web/bb_android_shim.js");
        if (!shimSource.isEmpty()
                && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(
                    webView, shimSource, Collections.singleton("*"));
        }

        webView.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view,
                                                              WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if ("https".equals(scheme) && WebViewAssetLoader.DEFAULT_DOMAIN.equals(uri.getHost())) {
                    return false;
                }
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {
                    }
                    return true;
                }
                return false;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                Log.e("Blockbench", "WebView renderer crashed, restarting");
                ViewParent parent = view.getParent();
                if (parent instanceof ViewGroup) {
                    ((ViewGroup) parent).removeView(view);
                }
                view.destroy();
                if (webView == view) {
                    webView = null;
                }
                recreate();
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (shimSource != null && !shimSource.isEmpty()) {
                    view.evaluateJavascript(shimSource, null);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;

                Intent intent = params.createIntent();
                if (intent == null) {
                    intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                }
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    fileChooserLauncher.launch(Intent.createChooser(intent, "Seleccionar archivo"));
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage msg) {
                Log.d("BlockbenchWeb", msg.message() + " @" + msg.lineNumber());
                return true;
            }
        });

        webView.loadUrl(START_URL);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            ViewParent parent = webView.getParent();
            if (parent instanceof ViewGroup) {
                ((ViewGroup) parent).removeView(webView);
            }
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private String readAsset(String path) {
        try (InputStream is = getAssets().open(path)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = is.read(buffer)) != -1) {
                out.write(buffer, 0, read);
            }
            return out.toString("UTF-8");
        } catch (Exception e) {
            Log.e("Blockbench", "Could not read " + path, e);
            return "";
        }
    }

    private final class AndroidBridge {
        @JavascriptInterface
        public void saveFile(String name, String base64) {
            if (base64 == null || base64.isEmpty()) {
                return;
            }
            final String fileName = sanitize(
                    (name == null || name.isEmpty()) ? "blockbench-export" : name);
            final byte[] bytes;
            try {
                bytes = Base64.decode(base64, Base64.DEFAULT);
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this,
                        "Datos de archivo no válidos", Toast.LENGTH_LONG).show());
                return;
            }
            runOnUiThread(() -> saveOnUi(fileName, bytes));
        }

        @JavascriptInterface
        public void toast(String message) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, message,
                    Toast.LENGTH_SHORT).show());
        }

        @JavascriptInterface
        public String fsRead(String path) {
            try {
                if (isContentUri(path)) {
                    try (InputStream is = openInputStream(path)) {
                        return Base64.encodeToString(readAll(is), Base64.NO_WRAP);
                    }
                }
                File file = resolveFile(path);
                if (!file.isFile()) {
                    return null;
                }
                try (InputStream is = new FileInputStream(file)) {
                    return Base64.encodeToString(readAll(is), Base64.NO_WRAP);
                }
            } catch (Exception e) {
                Log.e("Blockbench", "fsRead failed: " + path, e);
                return null;
            }
        }

        @JavascriptInterface
        public boolean fsWrite(String path, String base64, boolean append) {
            try {
                byte[] data = Base64.decode(base64 == null ? "" : base64, Base64.DEFAULT);
                if (isContentUri(path)) {
                    try (OutputStream os = getContentResolver().openOutputStream(
                            Uri.parse(path), append ? "wa" : "w")) {
                        if (os == null) {
                            return false;
                        }
                        os.write(data);
                    }
                    return true;
                }
                File file = resolveFile(path);
                File parent = file.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) {
                    return false;
                }
                try (OutputStream os = new FileOutputStream(file, append)) {
                    os.write(data);
                }
                return true;
            } catch (Exception e) {
                Log.e("Blockbench", "fsWrite failed: " + path, e);
                return false;
            }
        }

        @JavascriptInterface
        public boolean fsExists(String path) {
            try {
                if (isContentUri(path)) {
                    try (InputStream is = openInputStream(path)) {
                        return is != null;
                    }
                }
                return resolveFile(path).exists();
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean fsMkdir(String path, boolean recursive) {
            try {
                if (isContentUri(path)) {
                    return false;
                }
                File file = resolveFile(path);
                return recursive ? (file.mkdirs() || file.isDirectory())
                        : (file.mkdir() || file.isDirectory());
            } catch (Exception e) {
                Log.e("Blockbench", "fsMkdir failed: " + path, e);
                return false;
            }
        }

        @JavascriptInterface
        public String fsList(String path) {
            try {
                if (isContentUri(path)) {
                    return "[]";
                }
                File file = resolveFile(path);
                File[] children = file.listFiles();
                if (children == null) {
                    return null;
                }
                Arrays.sort(children, (a, b) -> a.getName().compareToIgnoreCase(b.getName()));
                JSONArray array = new JSONArray();
                for (File child : children) {
                    JSONObject entry = new JSONObject();
                    entry.put("name", child.getName());
                    entry.put("dir", child.isDirectory());
                    array.put(entry);
                }
                return array.toString();
            } catch (Exception e) {
                Log.e("Blockbench", "fsList failed: " + path, e);
                return null;
            }
        }

        @JavascriptInterface
        public String fsStat(String path) {
            try {
                JSONObject entry = new JSONObject();
                if (isContentUri(path)) {
                    long size = 0;
                    try (android.content.res.AssetFileDescriptor descriptor =
                                 getContentResolver().openAssetFileDescriptor(Uri.parse(path), "r")) {
                        if (descriptor != null) {
                            size = descriptor.getLength();
                        }
                    }
                    entry.put("dir", false);
                    entry.put("size", size < 0 ? 0 : size);
                    entry.put("mtime", 0);
                    return entry.toString();
                }
                File file = resolveFile(path);
                if (!file.exists()) {
                    return null;
                }
                entry.put("dir", file.isDirectory());
                entry.put("size", file.isDirectory() ? 0 : file.length());
                entry.put("mtime", file.lastModified());
                return entry.toString();
            } catch (Exception e) {
                Log.e("Blockbench", "fsStat failed: " + path, e);
                return null;
            }
        }

        @JavascriptInterface
        public boolean fsDelete(String path, boolean recursive) {
            try {
                if (isContentUri(path)) {
                    return getContentResolver().delete(Uri.parse(path), null, null) > 0;
                }
                File file = resolveFile(path);
                if (!file.exists()) {
                    return false;
                }
                if (file.isDirectory() && !recursive) {
                    String[] children = file.list();
                    if (children != null && children.length > 0) {
                        return false;
                    }
                }
                return recursive ? deleteRecursively(file) : file.delete();
            } catch (Exception e) {
                Log.e("Blockbench", "fsDelete failed: " + path, e);
                return false;
            }
        }

        @JavascriptInterface
        public boolean fsRename(String from, String to) {
            try {
                if (isContentUri(from) || isContentUri(to)) {
                    return false;
                }
                File source = resolveFile(from);
                File destination = resolveFile(to);
                File parent = destination.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) {
                    return false;
                }
                return source.renameTo(destination);
            } catch (Exception e) {
                Log.e("Blockbench", "fsRename failed: " + from + " -> " + to, e);
                return false;
            }
        }

        @JavascriptInterface
        public boolean fsCopy(String from, String to) {
            try (InputStream is = openInputStream(from);
                 OutputStream os = openOutputStream(to)) {
                if (is == null || os == null) {
                    return false;
                }
                byte[] buffer = new byte[8192];
                int read;
                while ((read = is.read(buffer)) != -1) {
                    os.write(buffer, 0, read);
                }
                return true;
            } catch (Exception e) {
                Log.e("Blockbench", "fsCopy failed: " + from + " -> " + to, e);
                return false;
            }
        }

        @JavascriptInterface
        public String fsRoot() {
            return "/blockbench";
        }

        @JavascriptInterface
        public void openUrl(final String url) {
            final Uri uri = Uri.parse(url == null ? "" : url);
            String scheme = uri.getScheme();
            if (!"http".equals(scheme) && !"https".equals(scheme)) {
                return;
            }
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Ninguna app puede abrir este enlace",
                            Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public boolean openFile(String path) {
            try {
                final Uri uri;
                final String mime;
                if (isContentUri(path)) {
                    uri = Uri.parse(path);
                    String type = getContentResolver().getType(uri);
                    mime = type == null ? "application/octet-stream" : type;
                } else {
                    File file = resolveFile(path);
                    if (!file.exists()) {
                        return false;
                    }
                    uri = FileProvider.getUriForFile(MainActivity.this,
                            getPackageName() + ".fileprovider", file);
                    mime = guessMime(file.getName());
                }
                runOnUiThread(() -> {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW);
                        intent.setDataAndType(uri, mime);
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                                | Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "Ninguna app puede abrir este archivo",
                                Toast.LENGTH_SHORT).show();
                    }
                });
                return true;
            } catch (Exception e) {
                Log.e("Blockbench", "openFile failed: " + path, e);
                return false;
            }
        }
    }

    private boolean isContentUri(String path) {
        return path != null && path.startsWith("content://");
    }

    private File rootDir() {
        File base = getExternalFilesDir(null);
        if (base == null) {
            base = getFilesDir();
        }
        File root = new File(base, "Blockbench");
        if (!root.exists()) {
            root.mkdirs();
        }
        return root;
    }

    private File resolveFile(String path) throws IOException {
        String value = path == null ? "" : path.trim();
        if (value.startsWith("file://")) {
            Uri uri = Uri.parse(value);
            String decoded = uri.getPath();
            if (decoded != null) {
                value = decoded;
            }
        }
        value = value.replace('\\', '/');
        File root = rootDir();
        if (value.equals("/blockbench")) {
            value = "";
        } else if (value.startsWith("/blockbench/")) {
            value = value.substring("/blockbench/".length());
        } else if (value.startsWith("/")) {
            value = value.substring(1);
        }
        File file = new File(root, value);
        String rootPath = root.getCanonicalPath();
        String target = file.getCanonicalPath();
        if (!target.equals(rootPath) && !target.startsWith(rootPath + File.separator)) {
            throw new IOException("Path is outside the Blockbench storage folder");
        }
        return file;
    }

    private InputStream openInputStream(String path) throws IOException {
        if (isContentUri(path)) {
            InputStream is = getContentResolver().openInputStream(Uri.parse(path));
            if (is == null) {
                throw new IOException("Could not open content URI");
            }
            return is;
        }
        return new FileInputStream(resolveFile(path));
    }

    private OutputStream openOutputStream(String path) throws IOException {
        if (isContentUri(path)) {
            OutputStream os = getContentResolver().openOutputStream(Uri.parse(path));
            if (os == null) {
                throw new IOException("Could not open content URI");
            }
            return os;
        }
        File file = resolveFile(path);
        File parent = file.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("Could not create parent folder");
        }
        return new FileOutputStream(file);
    }

    private static byte[] readAll(InputStream is) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int read;
        while ((read = is.read(buffer)) != -1) {
            out.write(buffer, 0, read);
        }
        return out.toByteArray();
    }

    private static boolean deleteRecursively(File file) {
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        return file.delete();
    }

    private static String sanitize(String name) {
        return name.replaceAll("[\\\\/:*?\"<>|]", "_");
    }

    private void saveOnUi(String name, byte[] bytes) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            saveWithMediaStore(name, bytes);
        } else {
            pendingBytes = bytes;
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(guessMime(name));
            intent.putExtra(Intent.EXTRA_TITLE, name);
            createDocumentLauncher.launch(intent);
        }
    }

    private void saveWithMediaStore(String name, byte[] bytes) {
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, name);
            values.put(MediaStore.Downloads.MIME_TYPE, guessMime(name));
            values.put(MediaStore.Downloads.IS_PENDING, 1);

            Uri uri = getContentResolver()
                    .insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) {
                throw new Exception("Could not create file");
            }
            try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                if (os == null) {
                    throw new Exception("Could not open output stream");
                }
                os.write(bytes);
            }
            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            getContentResolver().update(uri, values, null, null);
            Toast.makeText(this, "Guardado en Descargas/" + name, Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            Log.e("Blockbench", "save failed", e);
            Toast.makeText(this, "No se pudo guardar: " + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private static String guessMime(String name) {
        String lower = name.toLowerCase();
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".json") || lower.endsWith(".bbmodel")) return "application/json";
        if (lower.endsWith(".gltf")) return "model/gltf+json";
        if (lower.endsWith(".glb")) return "model/gltf-binary";
        if (lower.endsWith(".obj")) return "text/plain";
        if (lower.endsWith(".stl")) return "model/stl";
        if (lower.endsWith(".dae")) return "model/vnd.collada+xml";
        if (lower.endsWith(".ply")) return "application/octet-stream";
        if (lower.endsWith(".mtl")) return "text/plain";
        if (lower.endsWith(".txt")) return "text/plain";
        if (lower.endsWith(".zip")) return "application/zip";
        return "application/octet-stream";
    }
}
