// Vyaj Cases Pro — Capacitor Native Android Bridge (ML Kit Devanagari v2 OCR, PdfRenderer, BiometricPrompt, FLAG_SECURE)
export interface NativeOcrResult { text: string; blocks: number; engine: string; }
export interface NativePdfPageResult { base64Png: string; pageCount: number; width: number; height: number; }
interface VyajNativePlugin {
  ocrDevanagari(opts: { base64Image: string }): Promise<NativeOcrResult>;
  renderPdfPage(opts: { base64Pdf: string; pageIndex: number; scale?: number }): Promise<NativePdfPageResult>;
  setSecureScreen(opts: { enabled: boolean }): Promise<{ ok: boolean }>;
  authenticateBiometric(opts: { title?: string; subtitle?: string }): Promise<{ ok: boolean; error?: string }>;
}

const getCap = (): any => (globalThis as any)?.window?.Capacitor ?? (globalThis as any)?.Capacitor ?? null;
export function isNativeAndroid(): boolean {
  try {
    const c = getCap();
    return Boolean(c && typeof c.isNativePlatform === "function" && c.isNativePlatform() && c.getPlatform?.() === "android");
  } catch { return false; }
}
const getPlugin = (): VyajNativePlugin | null => (isNativeAndroid() ? (getCap()?.Plugins?.VyajNative ?? null) : null);

export async function nativeOcrDevanagari(base64Image: string): Promise<NativeOcrResult | null> {
  const p = getPlugin(); if (!p || !base64Image) return null;
  try { return await p.ocrDevanagari({ base64Image: base64Image.includes(",") ? base64Image.split(",")[1] : base64Image }); } catch { return null; }
}
export async function nativeRenderPdfPage(base64Pdf: string, pageIndex: number, scale = 2.0): Promise<NativePdfPageResult | null> {
  const p = getPlugin(); if (!p || !base64Pdf) return null;
  try { return await p.renderPdfPage({ base64Pdf: base64Pdf.includes(",") ? base64Pdf.split(",")[1] : base64Pdf, pageIndex, scale }); } catch { return null; }
}
export async function nativeSetSecureScreen(enabled: boolean): Promise<boolean> {
  const p = getPlugin(); if (!p) return false;
  try { return Boolean((await p.setSecureScreen({ enabled: Boolean(enabled) }))?.ok); } catch { return false; }
}
export async function nativeAuthenticateBiometric(title = "Vyaj Cases Pro Vault", subtitle = "फिंगरप्रिंट किंवा फेस लॉकने पडताळणी करा"): Promise<{ ok: boolean; error?: string }> {
  const p = getPlugin(); if (!p) return { ok: false, error: "Native biometric unavailable" };
  try { return await p.authenticateBiometric({ title, subtitle }); } catch (e: any) { return { ok: false, error: String(e?.message || e) }; }
}
