import { processPixels } from "./background.js";
const GEMINI_KEY_STORAGE = "vcp_gemini_api_key_v1";
export function getSavedGeminiKey() {
    try {
        return (localStorage.getItem(GEMINI_KEY_STORAGE) || "").trim();
    }
    catch {
        return "";
    }
}
export function promptSetGeminiKey() {
    const cur = getSavedGeminiKey();
    const next = window.prompt("तुमची मोफत Google AI Studio (Gemini) API Key टाका.\n(aistudio.google.com वरून मोफत मिळते. ही Key फक्त तुमच्या फोनमध्ये सुरक्षित राहील. काढून टाकण्यासाठी रिकामे ठेवा):", cur);
    if (next === null)
        return cur;
    const trimmed = next.trim();
    try {
        if (trimmed)
            localStorage.setItem(GEMINI_KEY_STORAGE, trimmed);
        else
            localStorage.removeItem(GEMINI_KEY_STORAGE);
    }
    catch { }
    return trimmed;
}
export function computeMissingDocRadar(caseType, tags, pagesText) {
    const hay = `${tags.join(" ")} ${pagesText.join(" ")}`.toLowerCase();
    const checksByType = {
        summary37: [
            { label: "दावा (Plaint)", rx: /plaint|summary\s*suit|वादपत्र/i },
            { label: "वचनचिठ्ठी / करार", rx: /promissory|वचनचिठ्ठी|agreement|bond|करार/i },
            { label: "कायदेशीर नोटीस", rx: /notice|नोटीस/i },
            { label: "RPAD / पोस्ट पावती", rx: /rpad|indiapost|postal|tracking|पोस्ट/i },
            { label: "कोर्ट फी चलन / GRN", rx: /challan|grn|court\s*fee|चलन/i },
            { label: "वकालातनामा", rx: /vakalat|वकालातनामा/i }
        ],
        ni138: [
            { label: "चेक व रिटर्न मेमो", rx: /cheque|bounce|return\s*memo|dishonour|चेक/i },
            { label: "डिमांड नोटीस (138)", rx: /notice|138|नोटीस/i },
            { label: "RPAD / पोस्ट पोच", rx: /rpad|indiapost|postal|tracking|पोस्ट/i },
            { label: "तक्रार / Complaint", rx: /complaint|plaint|affidavit|तक्रार/i },
            { label: "वकालातनामा", rx: /vakalat|वकालातनामा/i }
        ],
        execution: [
            { label: "दरखास्त अर्ज (Execution)", rx: /execution|darkhast|दरखास्त/i },
            { label: "डिक्री प्रत (Decree)", rx: /decree|judgment|डिक्री|हुकूमनामा/i },
            { label: "कोर्ट फी / चलन", rx: /challan|grn|चलन/i }
        ],
        civil: [
            { label: "दावा (Plaint)", rx: /plaint|civil\s*suit|वादपत्र/i },
            { label: "नोटीस", rx: /notice|नोटीस/i },
            { label: "चलन / कोर्ट फी", rx: /challan|grn|court\s*fee|चलन/i },
            { label: "वकालातनामा", rx: /vakalat|वकालातनामा/i }
        ]
    };
    const list = checksByType[caseType] || checksByType.civil;
    const found = [];
    const missing = [];
    for (const item of list) {
        if (item.rx.test(hay))
            found.push(item.label);
        else
            missing.push(item.label);
    }
    return { found, missing };
}
async function fileOrPdfPageToJpegBase64(file, kind, pageNums) {
    const out = [];
    if (kind !== "application/pdf") {
        const bmp = await createImageBitmap(file);
        try {
            const scale = Math.min(1, 1500 / Math.max(bmp.width, bmp.height));
            const c = document.createElement("canvas");
            c.width = Math.ceil(bmp.width * scale);
            c.height = Math.ceil(bmp.height * scale);
            c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
            out.push(c.toDataURL("image/jpeg", 0.84).split(",")[1]);
            c.width = 1;
            c.height = 1;
        }
        finally {
            bmp.close();
        }
        return out;
    }
    const lib = globalThis.pdfjsLib;
    if (!lib)
        throw new Error("PDF इंजन लोड नाही. आधी सामान्य स्कॅन पूर्ण होऊ द्या.");
    const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, useWasm: false });
    const pdf = await task.promise;
    try {
        const unique = Array.from(new Set(pageNums.filter((n) => n >= 1 && n <= pdf.numPages))).slice(0, 4);
        for (const n of unique) {
            const pg = await pdf.getPage(n);
            try {
                const vp1 = pg.getViewport({ scale: 1 });
                const sc = Math.min(2.0, 1500 / Math.max(vp1.width, vp1.height));
                const vp = pg.getViewport({ scale: sc });
                const c = document.createElement("canvas");
                c.width = Math.ceil(vp.width);
                c.height = Math.ceil(vp.height);
                await pg.render({ canvas: c, viewport: vp }).promise;
                out.push(c.toDataURL("image/jpeg", 0.82).split(",")[1]);
                c.width = 1;
                c.height = 1;
            }
            finally {
                pg.cleanup();
            }
        }
    }
    finally {
        try {
            await task.destroy();
        }
        catch { }
    }
    return out;
}
export async function runAiVisionDeepRead(file, kind, tags) {
    let apiKey = getSavedGeminiKey();
    if (!apiKey)
        apiKey = promptSetGeminiKey();
    if (!apiKey)
        throw new Error("AI Deep Read साठी Gemini API Key आवश्यक आहे.");
    const reviewPages = tags.map((t, i) => (t === "Review" ? i + 1 : 0)).filter(Boolean);
    const targetPages = [1, ...reviewPages, 2].slice(0, 4);
    const images = await fileOrPdfPageToJpegBase64(file, kind, targetPages);
    if (!images.length)
        throw new Error("AI स्कॅनसाठी पान तयार करता आले नाही.");
    const prompt = `You are a legal document OCR & extraction expert for Indian (Maharashtra) court cases in Marathi and English (including handwritten promissory notes, faded stamps, summons, plaints, NI 138 notices, challans).
Extract ONLY clearly visible facts from these document page images and return STRICT valid JSON (no markdown fences) with these optional string keys:
{
  "borrowerName": "Defendant / Opponent / Borrower full name",
  "mobile": "10-digit mobile if visible",
  "cnr": "16-character alphanumeric CNR without spaces if visible",
  "caseNo": "Case number e.g. Summary Suit 100925/2025 or SCC 123/2025",
  "courtName": "Court name",
  "claimAmount": "Numeric claim/principal/cheque amount digits only",
  "courtInterestPct": "Interest rate number only if stated",
  "loanDate": "YYYY-MM-DD if visible",
  "noticeDate": "YYYY-MM-DD if visible",
  "filingDate": "YYYY-MM-DD if visible",
  "hearing": "YYYY-MM-DD next hearing date if visible",
  "advocateName": "Advocate name if visible",
  "challanGrn": "GRN / Challan number if visible",
  "summaryNote": "1 short Marathi sentence summarizing what was read from unclear/handwritten pages"
}
Omit any field that is not clearly present. Never guess or fabricate.`;
    const parts = [{ text: prompt }];
    for (const b64 of images) {
        parts.push({ inline_data: { mime_type: "image/jpeg", data: b64 } });
    }
    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { temperature: 0.1, responseMimeType: "application/json" }
        })
    });
    if (!resp.ok) {
        const errText = await resp.text().catch(() => "");
        throw new Error(`Gemini AI एरर (${resp.status}): API Key तपासा. ${errText.slice(0, 80)}`);
    }
    const json = await resp.json();
    const raw = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
    const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned || "{}");
    const allowed = [
        "borrowerName", "mobile", "cnr", "caseNo", "courtName", "claimAmount",
        "courtInterestPct", "loanDate", "noticeDate", "filingDate", "hearing",
        "advocateName", "challanGrn"
    ];
    const fields = {};
    for (const k of allowed) {
        const v = String(parsed?.[k] ?? "").trim();
        if (v && v !== "null" && v !== "undefined")
            fields[k] = v;
    }
    return { fields, summaryNote: String(parsed?.summaryNote || "AI Vision विश्लेषण पूर्ण!") };
}
export async function downloadCleanEnhancedPage(file, kind, pageNum = 1) {
    const srcCanvas = document.createElement("canvas");
    try {
        if (kind !== "application/pdf") {
            const bmp = await createImageBitmap(file);
            try {
                const sc = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
                srcCanvas.width = Math.ceil(bmp.width * sc);
                srcCanvas.height = Math.ceil(bmp.height * sc);
                srcCanvas.getContext("2d").drawImage(bmp, 0, 0, srcCanvas.width, srcCanvas.height);
            }
            finally {
                bmp.close();
            }
        }
        else {
            const lib = globalThis.pdfjsLib;
            if (!lib)
                throw new Error("PDF इंजन उपलब्ध नाही.");
            const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, useWasm: false });
            const pdf = await task.promise;
            try {
                const pg = await pdf.getPage(Math.max(1, Math.min(pageNum, pdf.numPages)));
                try {
                    const vp1 = pg.getViewport({ scale: 1 });
                    const sc = Math.min(2.4, 2100 / Math.max(vp1.width, vp1.height));
                    const vp = pg.getViewport({ scale: sc });
                    srcCanvas.width = Math.ceil(vp.width);
                    srcCanvas.height = Math.ceil(vp.height);
                    await pg.render({ canvas: srcCanvas, viewport: vp }).promise;
                }
                finally {
                    pg.cleanup();
                }
            }
            finally {
                try {
                    await task.destroy();
                }
                catch { }
            }
        }
        const ctx = srcCanvas.getContext("2d");
        const img = ctx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
        const out = await processPixels(img.data, { width: srcCanvas.width, height: srcCanvas.height, deep: true });
        img.data.set(out);
        ctx.putImageData(img, 0, 0);
        const url = srcCanvas.toDataURL("image/png");
        const a = document.createElement("a");
        a.href = url;
        a.download = `clean-p${pageNum}-${file.name.replace(/\.[^.]+$/, "")}.png`;
        a.click();
    }
    finally {
        srcCanvas.width = 1;
        srcCanvas.height = 1;
    }
}
