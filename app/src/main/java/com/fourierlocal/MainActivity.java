package com.fourierlocal;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

public final class MainActivity extends Activity {
    private static final int PICK_IMAGE = 7104;
    private WebView webView;
    private ValueCallback<Uri[]> pendingFileCallback;
    private Uri pendingCameraUri;
    private File pendingCameraFile;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        webView.setBackgroundColor(0xFFF7F8FC);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setBlockNetworkLoads(true);

        WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (pendingFileCallback != null) {
                    pendingFileCallback.onReceiveValue(null);
                }
                pendingFileCallback = callback;
                launchImagePicker();
                return true;
            }
        });
        webView.addJavascriptInterface(new LocalMediaBridge(), "LocalMedia");
        setContentView(webView);
        webView.loadUrl("https://appassets.androidplatform.net/assets/index.html");
    }

    private void launchImagePicker() {
        Intent gallery = new Intent(Intent.ACTION_GET_CONTENT);
        gallery.setType("image/*");
        gallery.addCategory(Intent.CATEGORY_OPENABLE);

        List<Intent> cameraOptions = new ArrayList<>();
        Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        if (camera.resolveActivity(getPackageManager()) != null) {
            try {
                pendingCameraFile = File.createTempFile("fourier_capture_", ".jpg",
                        getExternalFilesDir(Environment.DIRECTORY_PICTURES));
                pendingCameraUri = FileProvider.getUriForFile(
                        this, getPackageName() + ".fileprovider", pendingCameraFile);
                camera.putExtra(MediaStore.EXTRA_OUTPUT, pendingCameraUri);
                camera.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                camera.setClipData(ClipData.newRawUri("Captured image", pendingCameraUri));
                cameraOptions.add(camera);
            } catch (IOException error) {
                pendingCameraUri = null;
            }
        }

        Intent chooser = Intent.createChooser(gallery, "Tomar foto o elegir imagen");
        if (!cameraOptions.isEmpty()) {
            chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, cameraOptions.toArray(new Intent[0]));
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                    | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        }
        try {
            startActivityForResult(chooser, PICK_IMAGE);
        } catch (android.content.ActivityNotFoundException error) {
            finishFileChooser(null);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK_IMAGE) {
            return;
        }
        Uri selected = resultCode == RESULT_OK && data != null ? data.getData() : null;
        if (resultCode == RESULT_OK && selected == null) {
            selected = pendingCameraUri;
        }
        if (selected == null || !selected.equals(pendingCameraUri)) {
            deletePendingCameraFile();
        }
        finishFileChooser(selected);
    }

    private void finishFileChooser(Uri selected) {
        if (pendingFileCallback != null) {
            pendingFileCallback.onReceiveValue(selected == null ? null : new Uri[]{selected});
            pendingFileCallback = null;
        }
        pendingCameraUri = null;
    }

    private void deletePendingCameraFile() {
        if (pendingCameraFile != null) {
            pendingCameraFile.delete();
            pendingCameraFile = null;
        }
    }

    private final class LocalMediaBridge {
        @JavascriptInterface
        public void deletePendingCameraFile() {
            MainActivity.this.deletePendingCameraFile();
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
