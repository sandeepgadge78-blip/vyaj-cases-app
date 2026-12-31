package com.vyaj.casespro;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import android.view.WindowManager;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;

@CapacitorPlugin(name = "VyajNative")
public class VyajNativePlugin extends Plugin {
    private TextRecognizer devanagariRecognizer;

    private synchronized TextRecognizer getRecognizer() {
        if (devanagariRecognizer == null) {
            devanagariRecognizer = TextRecognition.getClient(new DevanagariTextRecognizerOptions.Builder().build());
        }
        return devanagariRecognizer;
    }

    @PluginMethod
    public void ocrDevanagari(PluginCall call) {
        String b64 = call.getString("base64Image", "");
        if (b64 == null || b64.isEmpty()) { call.reject("Missing base64Image"); return; }
        try {
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (bmp == null) { call.reject("Invalid image"); return; }
            InputImage image = InputImage.fromBitmap(bmp, 0);
            getRecognizer().process(image)
                .addOnSuccessListener(visionText -> {
                    JSObject res = new JSObject();
                    res.put("text", visionText.getText());
                    res.put("blocks", visionText.getTextBlocks().size());
                    res.put("engine", "mlkit-devanagari-v2");
                    bmp.recycle();
                    call.resolve(res);
                })
                .addOnFailureListener(e -> {
                    bmp.recycle();
                    call.reject("ML Kit OCR failed: " + e.getMessage());
                });
        } catch (Exception e) {
            call.reject("OCR error: " + e.getMessage());
        }
    }

    @PluginMethod
    public void renderPdfPage(PluginCall call) {
        String b64 = call.getString("base64Pdf", "");
        int pageIndex = call.getInt("pageIndex", 0);
        double scale = call.getDouble("scale", 2.0);
        if (b64 == null || b64.isEmpty()) { call.reject("Missing base64Pdf"); return; }
        File tmp = null;
        try {
            byte[] pdfBytes = Base64.decode(b64, Base64.DEFAULT);
            tmp = File.createTempFile("vcp_pdf_", ".pdf", getContext().getCacheDir());
            try (FileOutputStream fos = new FileOutputStream(tmp)) { fos.write(pdfBytes); }
            try (ParcelFileDescriptor pfd = ParcelFileDescriptor.open(tmp, ParcelFileDescriptor.MODE_READ_ONLY);
                 PdfRenderer renderer = new PdfRenderer(pfd)) {
                int count = renderer.getPageCount();
                if (pageIndex < 0 || pageIndex >= count) { call.reject("Invalid pageIndex"); return; }
                try (PdfRenderer.Page page = renderer.openPage(pageIndex)) {
                    int w = Math.max(1, (int) Math.round(page.getWidth() * scale));
                    int h = Math.max(1, (int) Math.round(page.getHeight() * scale));
                    Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                    Canvas canvas = new Canvas(bmp);
                    canvas.drawColor(Color.WHITE);
                    page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT);
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    bmp.compress(Bitmap.CompressFormat.PNG, 95, baos);
                    bmp.recycle();
                    JSObject res = new JSObject();
                    res.put("base64Png", Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP));
                    res.put("pageCount", count);
                    res.put("width", w);
                    res.put("height", h);
                    call.resolve(res);
                }
            }
        } catch (Exception e) {
            call.reject("PdfRenderer error: " + e.getMessage());
        } finally {
            if (tmp != null && tmp.exists()) tmp.delete();
        }
    }

    @PluginMethod
    public void setSecureScreen(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false);
        getActivity().runOnUiThread(() -> {
            if (enabled) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            JSObject res = new JSObject();
            res.put("ok", true);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void authenticateBiometric(PluginCall call) {
        String title = call.getString("title", "Vyaj Cases Pro Vault");
        String subtitle = call.getString("subtitle", "फिंगरप्रिंट किंवा फेस लॉकने पडताळणी करा");
        FragmentActivity activity = getActivity();
        if (activity == null) { call.reject("Activity unavailable"); return; }
        activity.runOnUiThread(() -> {
            BiometricManager bm = BiometricManager.from(activity);
            int authTypes = BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
            if (bm.canAuthenticate(authTypes) != BiometricManager.BIOMETRIC_SUCCESS) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("error", "Biometric not configured");
                call.resolve(res);
                return;
            }
            BiometricPrompt prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(activity),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                        JSObject res = new JSObject(); res.put("ok", true); call.resolve(res);
                    }
                    @Override
                    public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                        JSObject res = new JSObject(); res.put("ok", false); res.put("error", errString.toString()); call.resolve(res);
                    }
                });
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle(subtitle)
                .setAllowedAuthenticators(authTypes)
                .build();
            prompt.authenticate(info);
        });
    }
}
