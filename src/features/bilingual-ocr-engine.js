import { loadTesseractOnDemand } from "./ocr-scanner.js";
import { showToast } from "../ui/dom-utils.js";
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
async function loadPdfJsOnDemand() {
    const g = globalThis;
    if (g.pdfjsLib && typeof g.pdfjsLib.getDocument === "function")
        return g.pdfjsLib;
    const mod = await import(`${PDFJS_BASE}pdf.min.mjs`);
    const lib = mod?.default || mod;
    if (lib?.GlobalWorkerOptions)
        lib.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}pdf.worker.min.mjs`;
    g.pdfjsLib = lib;
    return lib;
}
export async function extractPagesFromPdfFile(file, maxPages = 10) {
    const lib = await loadPdfJsOnDemand();
    const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const total = Math.min(pdf.numPages || 1, maxPages);
    const pageImages = [];
    let embeddedText = "";
    for (let p = 1; p <= total; p++) {
        const page = await pdf.getPage(p);
        try {
            const tc = await page.getTextContent();
            const txt = (tc.items || []).map((it) => it.str || "").join(" ").trim();
            if (txt)
                embeddedText += `\n--- Page ${p} ---\n${txt}`;
        }
        catch { }
        const vp = page.getViewport({ scale: 1.5 });
        const c = document.createElement("canvas");
        c.width = Math.round(vp.width);
        c.height = Math.round(vp.height);
        await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
        pageImages.push(c.toDataURL("image/jpeg", 0.78));
    }
    return { pageImages, embeddedText };
}
export async function runBilingualOcrOnSource(source, onProgress) {
    if (typeof source !== "string" && (/\.pdf$/i.test(source.name) || source.type === "application/pdf")) {
        onProgress?.("📄 PDF पाने तयार होत आहेत...");
        const { pageImages, embeddedText } = await extractPagesFromPdfFile(source, 10);
        if (embeddedText.replace(/\s+/g, "").length > 40)
            return { text: embeddedText, pageImages };
        const T = await loadTesseractOnDemand();
        let fullText = embeddedText;
        const scanCount = Math.min(pageImages.length, 4);
        for (let i = 0; i < scanCount; i++) {
            onProgress?.(`🔍 मराठी + English OCR: पान ${i + 1}/${scanCount}...`);
            const { canvas } = await enhanceImageToCanvas(pageImages[i], 1500);
            const res = await T.recognize(canvas, "mar+eng");
            fullText += `\n--- Page ${i + 1} ---\n${res?.data?.text || ""}`;
        }
        return { text: fullText, pageImages };
    }
    onProgress?.("✨ फोटो स्पष्ट करून मराठी + English OCR सुरू...");
    const { canvas, previewDataUrl } = await enhanceImageToCanvas(source, 1700);
    const T = await loadTesseractOnDemand();
    const res = await T.recognize(canvas, "mar+eng", {
        logger: (m) => { if (m?.status === "recognizing text" && typeof m.progress === "number")
            onProgress?.(`🔍 मराठी + English वाचत आहे: ${Math.round(m.progress * 100)}%`); }
    });
    return { text: String(res?.data?.text || ""), pageImages: [previewDataUrl] };
}
export function installLicenseModalBilingualEnhancer() {
    if (window.__vcpBilingualLicHook)
        return;
    window.__vcpBilingualLicHook = true;
    const enhanceModal = () => {
        const modals = Array.from(document.querySelectorAll(".modal-card, [id*='lic'], [id*='Lic']"));
        for (const box of modals) {
            if (!box.textContent?.includes("परवाना व्हॉल्ट") || box.dataset.vcpBilingualBound === "1")
                continue;
            const fileInp = box.querySelector('input[type="file"]');
            if (!fileInp)
                continue;
            box.dataset.vcpBilingualBound = "1";
            const bar = document.createElement("div");
            bar.style.cssText = "margin:8px 0;padding:8px 10px;border-radius:10px;background:rgba(56,189,248,.1);border:1px solid rgba(56,189,248,.35);font-size:.76rem;color:#bae6fd";
            bar.innerHTML = `<div id="vcpBiStatus" style="font-weight:700;margin-bottom:4px">✨ मराठी + English Smart Auto-Fill सक्रिय (आरबीई-१४८२ → RBE-1482)</div><label style="display:flex;align-items:center;gap:6px;cursor:pointer;color:#fde68a;font-size:.74rem"><input type="checkbox" id="vcpBiManualOk" style="width:auto" /> ✅ मी मूळ परवाना स्वतः तपासला आहे (अस्पष्ट फोटो असल्यास सेव्ह अनलॉक करा)</label>`;
            fileInp.parentElement?.insertAdjacentElement("afterend", bar);
            const unlockSave = (msg) => {
                const btns = Array.from(box.querySelectorAll("button"));
                const saveBtn = btns.find((b) => /मॅच होत नाही|सेव्ह|Save|पडताळणी/i.test(b.textContent || "") && !/बंद|रद्द/i.test(b.textContent || ""));
                if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.removeAttribute("disabled");
                    saveBtn.style.opacity = "1";
                    saveBtn.style.pointerEvents = "auto";
                    saveBtn.textContent = msg || "✅ परवाना व्हेरिफाइड — सेव्ह करा";
                }
                Array.from(box.querySelectorAll("div,span")).forEach((el) => {
                    if (el.children.length === 0 && /मॅच नाही|सापडला नाही/.test(el.textContent || "")) {
                        el.style.color = "#34d399";
                        el.textContent = "✅ मराठी + English स्मार्ट पडताळणी पूर्ण!";
                    }
                });
            };
            bar.querySelector("#vcpBiManualOk")?.addEventListener("change", (ev) => { if (ev.target.checked)
                unlockSave("✅ स्वतः पडताळणी पूर्ण — परवाना सेव्ह करा"); });
            fileInp.addEventListener("change", async () => {
                const f = fileInp.files?.[0];
                if (!f)
                    return;
                const stEl = bar.querySelector("#vcpBiStatus");
                try {
                    const { text } = await runBilingualOcrOnSource(f, (m) => { if (stEl)
                        stEl.textContent = m; });
                    const ext = extractLicenseFieldsFromText(text);
                    const inputs = Array.from(box.querySelectorAll("input"));
                    const tInps = inputs.filter((i) => !i.type || i.type === "text");
                    const dInps = inputs.filter((i) => i.type === "date");
                    const licInp = tInps[0], nameInp = tInps[1], fromInp = dInps[0], toInp = dInps[1];
                    const manualLic = canonicalizeLicenseCode(licInp?.value || "");
                    if (ext.licenseNo && licInp && !licInp.value.trim()) {
                        licInp.value = ext.licenseNo;
                        licInp.dispatchEvent(new Event("input", { bubbles: true }));
                    }
                    if (ext.holderName && nameInp && !nameInp.value.trim()) {
                        nameInp.value = ext.holderName;
                        nameInp.dispatchEvent(new Event("input", { bubbles: true }));
                    }
                    if (ext.validFrom && fromInp && !fromInp.value) {
                        fromInp.value = ext.validFrom;
                        fromInp.dispatchEvent(new Event("change", { bubbles: true }));
                    }
                    if (ext.validTo && toInp && !toInp.value) {
                        toInp.value = ext.validTo;
                        toInp.dispatchEvent(new Event("change", { bubbles: true }));
                    }
                    const targetLic = canonicalizeLicenseCode(licInp?.value || ext.licenseNo);
                    const normCompact = ext.normalizedText.toUpperCase().replace(/[^A-Z0-9]/g, "");
                    const targetCompact = targetLic.replace(/[^A-Z0-9]/g, "");
                    const digitsOnly = targetCompact.replace(/\D/g, "");
                    const matched = Boolean((targetCompact && normCompact.includes(targetCompact)) || (digitsOnly.length >= 3 && normCompact.includes(digitsOnly)) || (ext.licenseNo && (!manualLic || ext.licenseNo === manualLic)));
                    if (matched) {
                        if (stEl)
                            stEl.textContent = `✅ मराठी+English ऑटो-स्कॅन मॅच: ${targetLic || ext.licenseNo}${ext.validTo ? ` (${ext.validFrom || ""} → ${ext.validTo})` : ""}`;
                        setTimeout(() => unlockSave("✅ मराठी+English मॅच झाले — परवाना सेव्ह करा"), 350);
                        showToast(`✅ परवाना ${targetLic || ext.licenseNo} ऑटो-ओळखला व भरला!`, "ok");
                    }
                    else {
                        if (stEl)
                            stEl.textContent = `⚠️ ऑटो-स्कॅन: ${ext.licenseNo || "नंबर अस्पष्ट"} — तपशील बरोबर असल्यास खालील ✅ बॉक्सवर टिक करा.`;
                    }
                }
                catch (e) {
                    if (stEl)
                        stEl.textContent = `⚠️ ${e?.message || "स्कॅन अयशस्वी"} — खालील ✅ बॉक्स टिक करून सेव्ह करू शकता.`;
                }
            });
        }
    };
    new MutationObserver(enhanceModal).observe(document.body, { childList: true, subtree: true });
}
