const getCap = () => globalThis?.window?.Capacitor ?? globalThis?.Capacitor ?? null;
export function isNativeAndroid() {
    try {
        const c = getCap();
        return Boolean(c && typeof c.isNativePlatform === "function" && c.isNativePlatform() && c.getPlatform?.() === "android");
    }
    catch {
        return false;
    }
}
const getPlugin = () => (isNativeAndroid() ? (getCap()?.Plugins?.VyajNative ?? null) : null);
export async function nativeOcrDevanagari(base64Image) {
    const p = getPlugin();
    if (!p || !base64Image)
        return null;
    try {
        return await p.ocrDevanagari({ base64Image: base64Image.includes(",") ? base64Image.split(",")[1] : base64Image });
    }
    catch {
        return null;
    }
}
export async function nativeRenderPdfPage(base64Pdf, pageIndex, scale = 2.0) {
    const p = getPlugin();
    if (!p || !base64Pdf)
        return null;
    try {
        return await p.renderPdfPage({ base64Pdf: base64Pdf.includes(",") ? base64Pdf.split(",")[1] : base64Pdf, pageIndex, scale });
    }
    catch {
        return null;
    }
}
export async function nativeSetSecureScreen(enabled) {
    const p = getPlugin();
    if (!p)
        return false;
    try {
        return Boolean((await p.setSecureScreen({ enabled: Boolean(enabled) }))?.ok);
    }
    catch {
        return false;
    }
}
export async function nativeAuthenticateBiometric(title = "Vyaj Cases Pro Vault", subtitle = "फिंगरप्रिंट किंवा फेस लॉकने पडताळणी करा") {
    const p = getPlugin();
    if (!p)
        return { ok: false, error: "Native biometric unavailable" };
    try {
        return await p.authenticateBiometric({ title, subtitle });
    }
    catch (e) {
        return { ok: false, error: String(e?.message || e) };
    }
}
