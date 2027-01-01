import { processPixels } from "./background.js";
import { getState } from "./store.js";
let session;
let pending = new AbortController();
export function clearGeminiSession() {
    pending.abort();
    pending = new AbortController();
    session = undefined;
    try {
        for (const k of ["vcp_gemini_api_key_v1", "vyaj_gemini_api_key"])
            localStorage.removeItem(k);
    }
    catch { }
}
export function getSavedGeminiKey() {
    return session && session.owner === getState().user ? session.key : "";
}
export function promptSetGeminiKey() {
    const user = getState().user;
    if (!user)
        return "";
    const next = window.prompt("Gemini API Key • फक्त या सत्रासाठी. काढण्यासाठी रिकामे ठेवा.");
    if (next === null)
        return getSavedGeminiKey();
    clearGeminiSession();
    session = { owner: user, key: next.trim() };
    return session.key;
}
export function geminiRequest(model, key, opts) {
    if (!key || key !== getSavedGeminiKey())
        throw Error("Session changed");
    return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        ...opts, method: "POST", redirect: "error", cache: "no-store",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        signal: AbortSignal.any([pending.signal, AbortSignal.timeout(30000), ...(opts.signal ? [opts.signal] : [])])
    });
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
            const scale = Math.min(1, 1350 / Math.max(bmp.width, bmp.height));
            const c = document.createElement("canvas");
            c.width = Math.ceil(bmp.width * scale);
            c.height = Math.ceil(bmp.height * scale);
            c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
            out.push(c.toDataURL("image/jpeg", 0.82).split(",")[1]);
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
                const sc = Math.min(1.8, 1350 / Math.max(vp1.width, vp1.height));
                const vp = pg.getViewport({ scale: sc });
                const c = document.createElement("canvas");
                c.width = Math.ceil(vp.width);
                c.height = Math.ceil(vp.height);
                await pg.render({ canvas: c, viewport: vp }).promise;
                out.push(c.toDataURL("image/jpeg", 0.80).split(",")[1]);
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
export async function runAiVisionDeepRead(file, kind, tags, opts) {
    if (!confirm("या फाइलमधील प्रतिमा Google Gemini कडे पाठवायच्या का?"))
        throw Error("AI cancelled");
    let apiKey = getSavedGeminiKey();
    if (!apiKey && !opts?.silent)
        apiKey = promptSetGeminiKey();
    if (!apiKey)
        throw new Error("AI Deep Read साठी Gemini API Key आवश्यक आहे.");
    const reviewPages = tags.map((t, i) => (t === "Review" ? i + 1 : 0)).filter(Boolean);
    const targetPages = [1, ...reviewPages, 2].slice(0, 4);
    const images = await fileOrPdfPageToJpegBase64(file, kind, targetPages);
    if (!images.length)
        throw new Error("AI स्कॅनसाठी पान तयार करता आले नाही.");
    const prompt = `You are an expert Indian (Maharashtra) court document OCR & legal extraction assistant fluent in Marathi (Devanagari), Hindi, and English — including handwritten promissory notes, cheques, return memos, summons, plaints, Form 10, vakalatnamas, challans, and notices.
Extract ONLY clearly visible facts from these document image(s) and return STRICT valid JSON (no markdown fences) with these optional string keys:
{
  "borrowerName": "Defendant / Opponent / Borrower full name",
  "plaintiff": "Plaintiff / Complainant name if visible",
  "mobile": "10-digit mobile number if visible",
  "cnr": "16-character alphanumeric CNR without spaces if visible",
  "caseNo": "Case number e.g. Summary Civil Suit 100346/2026 or SCC 123/2025",
  "courtName": "Court name",
  "claimAmount": "Numeric claim/principal/cheque amount digits only (no commas or Rs)",
  "challan": "Numeric court fee challan amount digits only if visible",
  "challanGrn": "GRN / Challan number if visible",
  "courtInterestPct": "Interest rate number only if stated",
  "claimedRate": "Claimed interest rate number only if stated",
  "loanDate": "YYYY-MM-DD if visible",
  "noticeDate": "YYYY-MM-DD if visible",
  "filingDate": "YYYY-MM-DD if visible",
  "hearing": "YYYY-MM-DD next hearing date if visible",
  "decreeDate": "YYYY-MM-DD decree/judgment date if visible",
  "chequeBounceDate": "YYYY-MM-DD cheque dishonour/return date if visible",
  "advocateName": "Advocate name if visible",
  "advocateMobile": "Advocate 10-digit mobile if visible",
  "oppositeAdvocate": "Opposite advocate name if visible",
  "judgeName": "Judge name if visible",
  "trackingNo": "India Post / RPAD tracking number if visible",
  "defendantResidenceAddr": "Defendant residential address if visible",
  "defendantOfficeAddr": "Defendant office/employer address if visible",
  "garnisheeEmployer": "Employer / Garnishee name if visible",
  "licenseNo": "Money lending licence number if visible",
  "docSlot": "Pick ONE best matching document type from: Plaint, Promissory note, Form 10, Notice, Summons, Challan, Vakalatnama, Cheque, Return memo, Affidavit, Order, Decree, Execution, Licence, Ledger, ID proof, Salary slip, Returned envelope, Payment receipt, Settlement, Reply, Exhibit, Review",
  "extractedText": "Concise clean OCR transcription of the key visible text (max 1500 chars)",
  "summaryNote": "1 short Marathi sentence summarizing what was read from the document"
}
Omit any key not clearly present. Never guess or fabricate.`;
    const parts = [{ text: prompt }];
    for (const b64 of images) {
        parts.push({ inline_data: { mime_type: "image/jpeg", data: b64 } });
    }
    const models = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite"];
    let json = null;
    let lastErr = "";
    for (const model of models) {
        const resp = await geminiRequest(model, apiKey, { signal: opts?.signal,
            body: JSON.stringify({
                contents: [{ parts }],
                generationConfig: { temperature: 0.1, responseMimeType: "application/json" }
            })
        });
        if (resp.ok) {
            json = await resp.json();
            break;
        }
        lastErr = `${model} (${resp.status})`;
        if (resp.status === 400 || resp.status === 401 || resp.status === 403)
            break;
    }
    if (!json) {
        throw new Error(`Gemini AI एरर: ${lastErr || "API Key किंवा कोटा तपासा"}`);
    }
    const raw = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
    const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned || "{}");
    const allowed = [
        "borrowerName", "plaintiff", "mobile", "cnr", "caseNo", "courtName",
        "claimAmount", "challan", "challanGrn", "courtInterestPct", "claimedRate",
        "loanDate", "noticeDate", "filingDate", "hearing", "decreeDate",
        "chequeBounceDate", "advocateName", "advocateMobile", "oppositeAdvocate",
        "judgeName", "trackingNo", "defendantResidenceAddr", "defendantOfficeAddr",
        "garnisheeEmployer", "licenseNo"
    ];
    const fields = {};
    for (const k of allowed) {
        const v = String(parsed?.[k] ?? "").trim();
        if (v && v !== "null" && v !== "undefined")
            fields[k] = v;
    }
    const docSlot = String(parsed?.docSlot || "").trim() || "Review";
    const extractedText = String(parsed?.extractedText || "").trim().slice(0, 4000);
    const summaryNote = String(parsed?.summaryNote || "AI Vision विश्लेषण पूर्ण!");
    return { fields, docSlot, extractedText, summaryNote };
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
        ctx.putImageData(new ImageData(new Uint8ClampedArray(out), srcCanvas.width, srcCanvas.height), 0, 0);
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
