import { loadTesseractOnDemand } from "./ocr-scanner.js";
import { isNativeAndroid, nativeOcrDevanagari, nativeRenderPdfPage } from "../core/native-bridge.js";
const PDFJS_BASE = "https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/build/";
const DEV_DIGITS = { "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9" };
export function toLatinDigits(s) {
    return String(s || "").replace(/[०-९]/g, (ch) => DEV_DIGITS[ch] ?? ch);
}
export function normalizeBilingualText(raw) {
    let t = toLatinDigits(raw).replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/[–—−]/g, "-");
    t = t.replace(/आर\s*\.?\s*बी\s*\.?\s*ई\s*[-–:\s]*/g, "RBE-");
    t = t.replace(/आर\s*\.?\s*बी\s*\.?\s*आय\s*[-–:\s]*/g, "RBE-");
    t = t.replace(/आर\s*\.?\s*ई\s*\.?\s*बी\s*[-–:\s]*/g, "RBE-");
    t = t.replace(/एम\s*\.?\s*एल\s*[-–:\s]*/g, "ML-");
    t = t.replace(/\b(RBI|REB|R8E|R8I)\s*[-–:\s]*(\d{2,6})/gi, "RBE-$2");
    return t;
}
export function canonicalizeLicenseCode(raw) {
    const t = normalizeBilingualText(raw).toUpperCase().replace(/\s+/g, "");
    const m = t.match(/\b(RBE|ML|MML|MH|BOM|MUM)-?(\d{2,8})\b/);
    return m ? `${m[1]}-${m[2]}` : t.replace(/[^A-Z0-9-]/g, "");
}
function toIsoDate(d, m, y) {
    const yy = y.length === 2 ? `20${y}` : y;
    const mm = String(Number(m)).padStart(2, "0");
    const dd = String(Number(d)).padStart(2, "0");
    if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31)
        return "";
    return `${yy}-${mm}-${dd}`;
}
export function extractLicenseFieldsFromText(rawText) {
    const norm = normalizeBilingualText(rawText);
    const compact = norm.replace(/\s+/g, " ");
    let licenseNo = "";
    const mLic = compact.match(/\b(RBE|ML|MML)\s*[-/]\s*(\d{2,8})\b/i) || compact.match(/परवाना\s*क्रमांक[^A-Z0-9]{0,15}([A-Z]{2,5}\s*[-/]\s*\d{2,8})/i);
    if (mLic)
        licenseNo = mLic[2] ? `${mLic[1].toUpperCase()}-${mLic[2]}` : canonicalizeLicenseCode(mLic[1]);
    let validFrom = "", validTo = "";
    const mRange = compact.match(/(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2,4})\s*(?:ते|to|-|–)\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2,4})/i);
    if (mRange) {
        validFrom = toIsoDate(mRange[1], mRange[2], mRange[3]);
        validTo = toIsoDate(mRange[4], mRange[5], mRange[6]);
    }
    else {
        const allDates = [...compact.matchAll(/(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(20\d{2})/g)].map((x) => toIsoDate(x[1], x[2], x[3])).filter(Boolean);
        if (allDates.length >= 2) {
            validFrom = allDates[0];
            validTo = allDates[1];
        }
        else if (allDates.length === 1)
            validTo = allDates[0];
    }
    const mIss = compact.match(/(?:दिनांक|Date)\s*[:\-]*\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2,4})/i);
    const issueDate = mIss ? toIsoDate(mIss[1], mIss[2], mIss[3]) : "";
    const mName = norm.match(/(?:सावकाराचे\s*संपूर्ण\s*ना[ंव]व?\s*व?\s*पत्ता|धंदा\s*करण्यात[^:]*:|Name\s*of\s*Money\s*Lender)\s*[:\-–]*\s*([^\n]{3,80})/i) || norm.match(/[‘'“"]([^‘'“"\n]{4,60})[’'”"]/);
    const holderName = mName ? mName[1].replace(/[.,]+$/, "").trim() : "";
    const mArea = norm.match(/क्षेत्र\s*[:\-–]*\s*([^\n]{3,60})/i);
    return { licenseNo, holderName, validFrom, validTo, issueDate, area: mArea ? mArea[1].trim() : "", rawText, normalizedText: norm };
}
export function extractPoaFieldsFromText(rawText) {
    const norm = normalizeBilingualText(rawText);
    const compact = norm.replace(/\s+/g, " ");
    const mLic = compact.match(/\b(RBE|ML|MML)\s*[-/]\s*(\d{2,8})\b/i);
    const mReg = compact.match(/(?:Notary|Reg(?:istration)?\.?\s*No\.?|Sr\.?\s*No\.?|नोंदणी\s*क्र\.?|नोटरी\s*क्र\.?)\s*[:\-–#]*\s*([A-Z0-9/\-]{3,28})/i);
    const mHolder = norm.match(/(?:Constituted\s*Attorney|Attorney|POA\s*Holder|कुलमुखत्यार|मुखत्यार\s*घेणार)\s*[:\-–]*\s*([^\n,]{3,65})/i);
    const mPrincipal = norm.match(/(?:Principal|Executant|Grantor|मुखत्यार\s*देणार)\s*[:\-–]*\s*([^\n,]{3,65})/i);
    const mDate = compact.match(/(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(20\d{2})/);
    const mStamp = compact.match(/(?:Rs\.?|₹|रुपये)\s*(100|200|500|1000)\b/i);
    return {
        licenseNo: mLic ? `${mLic[1].toUpperCase()}-${mLic[2]}` : "",
        holderName: mHolder ? mHolder[1].trim() : "",
        principalName: mPrincipal ? mPrincipal[1].trim() : "",
        regNo: mReg ? mReg[1].trim() : "",
        poaDate: mDate ? toIsoDate(mDate[1], mDate[2], mDate[3]) : "",
        stampValue: mStamp ? `₹${mStamp[1]}` : "",
        rawText: norm
    };
}
export async function enhanceImageToCanvas(source, maxWidth = 1700) {
    const dataUrl = typeof source === "string" ? source : await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result || ""));
        r.onerror = () => rej(new Error("फोटो वाचता आला नाही"));
        r.readAsDataURL(source);
    });
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onerror = () => reject(new Error("हा फोटो फॉरमॅट ब्राउझरमध्ये उघडला नाही (JPG/PNG/PDF वापरा)."));
        img.onload = () => {
            const sc = Math.min(1, maxWidth / Math.max(img.width, 1));
            const w = Math.max(1, Math.round(img.width * sc)), h = Math.max(1, Math.round(img.height * sc));
            const cleanC = document.createElement("canvas");
            cleanC.width = Math.min(w, 1280);
            cleanC.height = Math.round(h * (cleanC.width / w));
            cleanC.getContext("2d")?.drawImage(img, 0, 0, cleanC.width, cleanC.height);
            const previewDataUrl = cleanC.toDataURL("image/jpeg", 0.8);
            const ocrC = document.createElement("canvas");
            ocrC.width = w;
            ocrC.height = h;
            const ctx = ocrC.getContext("2d");
            if (ctx) {
                ctx.drawImage(img, 0, 0, w, h);
                try {
                    const id = ctx.getImageData(0, 0, w, h), d = id.data;
                    for (let i = 0; i < d.length; i += 4) {
                        const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
                        const c = Math.max(0, Math.min(255, (g - 128) * 1.45 + 132));
                        d[i] = d[i + 1] = d[i + 2] = c;
                    }
                    ctx.putImageData(id, 0, 0);
                }
                catch { }
            }
            resolve({ canvas: ocrC, previewDataUrl });
        };
        img.src = dataUrl;
    });
}
let _cachedPdfWorkerBlobUrl = "";
async function loadPdfJsOnDemand() {
    const g = globalThis;
    if (g.pdfjsLib && typeof g.pdfjsLib.getDocument === "function")
        return g.pdfjsLib;
    const mod = await import(`${PDFJS_BASE}pdf.min.mjs`);
    const lib = mod?.default || mod;
    if (lib?.GlobalWorkerOptions) {
        if (!_cachedPdfWorkerBlobUrl) {
            try {
                const res = await fetch(`${PDFJS_BASE}pdf.worker.min.mjs`, { credentials: "omit" });
                if (res.ok)
                    _cachedPdfWorkerBlobUrl = URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: "text/javascript" }));
            }
            catch { }
        }
        lib.GlobalWorkerOptions.workerSrc = _cachedPdfWorkerBlobUrl || `${PDFJS_BASE}pdf.worker.min.mjs`;
    }
    g.pdfjsLib = lib;
    return lib;
}
async function fileToBase64Raw(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => { const s = String(r.result || ""); resolve(s.includes(",") ? s.split(",")[1] : s); };
        r.onerror = () => reject(new Error("PDF वाचता आला नाही"));
        r.readAsDataURL(file);
    });
}
export async function extractPagesFromPdfFile(file, maxPages = 25) {
    if (isNativeAndroid()) {
        try {
            const b64Pdf = await fileToBase64Raw(file);
            const first = await nativeRenderPdfPage(b64Pdf, 0, 1.8);
            if (first?.base64Png && first.pageCount > 0) {
                const totalPages = first.pageCount;
                const total = Math.min(totalPages, maxPages);
                const pageImages = [`data:image/png;base64,${first.base64Png}`];
                for (let idx = 1; idx < total; idx++) {
                    const pg = await nativeRenderPdfPage(b64Pdf, idx, 1.8);
                    if (pg?.base64Png)
                        pageImages.push(`data:image/png;base64,${pg.base64Png}`);
                }
                return { pageImages, embeddedText: "", totalPages, truncated: totalPages > total };
            }
        }
        catch { }
    }
    const lib = await loadPdfJsOnDemand();
    const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    const pdf = await task.promise;
    const totalPages = Number(pdf.numPages || 1);
    const total = Math.min(totalPages, maxPages);
    const pageImages = [];
    let embeddedText = "";
    try {
        for (let p = 1; p <= total; p++) {
            const page = await pdf.getPage(p);
            const c = document.createElement("canvas");
            try {
                try {
                    const tc = await page.getTextContent();
                    const txt = (tc.items || []).map((it) => it.str || "").join(" ").trim();
                    if (txt)
                        embeddedText += `\n--- Page ${p} ---\n${txt}`;
                }
                catch { }
                const vp = page.getViewport({ scale: 1.5 });
                c.width = Math.round(vp.width);
                c.height = Math.round(vp.height);
                await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
                pageImages.push(c.toDataURL("image/jpeg", 0.78));
            }
            finally {
                c.width = 1;
                c.height = 1;
                try {
                    page.cleanup();
                }
                catch { }
            }
        }
    }
    finally {
        try {
            await pdf.destroy?.();
        }
        catch { }
        try {
            await task.destroy?.();
        }
        catch { }
    }
    return { pageImages, embeddedText, totalPages, truncated: totalPages > total };
}
async function recognizeCanvasText(canvas, worker, T, onProgress) {
    if (isNativeAndroid()) {
        try {
            const native = await nativeOcrDevanagari(canvas.toDataURL("image/jpeg", 0.88));
            if (native?.text && native.text.trim().length >= 8)
                return native.text;
        }
        catch { }
    }
    if (worker) {
        const res = await worker.recognize(canvas);
        return String(res?.data?.text || "");
    }
    const res = await T.recognize(canvas, "mar+eng", onProgress ? { logger: (m) => { if (m?.status === "recognizing text" && typeof m.progress === "number")
            onProgress(`🔍 मराठी + English वाचत आहे: ${Math.round(m.progress * 100)}%`); } } : undefined);
    return String(res?.data?.text || "");
}
export async function runBilingualOcrOnSource(source, onProgress) {
    if (typeof source !== "string" && (/\.pdf$/i.test(source.name) || source.type === "application/pdf")) {
        onProgress?.("📄 PDF पाने तयार होत आहेत...");
        const { pageImages, embeddedText, totalPages, truncated } = await extractPagesFromPdfFile(source, 25);
        if (truncated)
            onProgress?.(`⚠️ PDF मध्ये ${totalPages} पाने आहेत; पहिली ${pageImages.length} पाने वाचली जात आहेत.`);
        if (embeddedText.replace(/\s+/g, "").length > 40)
            return { text: embeddedText, pageImages };
        const T = isNativeAndroid() ? null : await loadTesseractOnDemand();
        let worker = null;
        if (T && typeof T.createWorker === "function") {
            try {
                worker = await T.createWorker("mar+eng");
            }
            catch {
                worker = null;
            }
        }
        let fullText = embeddedText;
        try {
            for (let i = 0; i < pageImages.length; i++) {
                onProgress?.(`🔍 मराठी + English OCR: पान ${i + 1}/${pageImages.length}...`);
                const { canvas } = await enhanceImageToCanvas(pageImages[i], 1500);
                try {
                    const fallbackT = T || await loadTesseractOnDemand();
                    fullText += `\n--- Page ${i + 1} ---\n${await recognizeCanvasText(canvas, worker, fallbackT)}`;
                }
                finally {
                    canvas.width = 1;
                    canvas.height = 1;
                }
            }
        }
        finally {
            try {
                await worker?.terminate?.();
            }
            catch { }
        }
        return { text: fullText, pageImages };
    }
    onProgress?.("✨ फोटो स्पष्ट करून मराठी + English OCR सुरू...");
    const { canvas, previewDataUrl } = await enhanceImageToCanvas(source, 1700);
    try {
        if (isNativeAndroid()) {
            const native = await nativeOcrDevanagari(canvas.toDataURL("image/jpeg", 0.88));
            if (native?.text && native.text.trim().length >= 8)
                return { text: native.text, pageImages: [previewDataUrl] };
        }
        const T = await loadTesseractOnDemand();
        return { text: await recognizeCanvasText(canvas, null, T, onProgress), pageImages: [previewDataUrl] };
    }
    finally {
        canvas.width = 1;
        canvas.height = 1;
    }
}
export function installLicenseModalBilingualEnhancer() { }
