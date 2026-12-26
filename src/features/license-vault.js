import { normalizeBilingualText } from "./bilingual-ocr-engine.js";
import { getState } from "../core/store.js";
import { getSavedGeminiKey, geminiRequest } from "../core/pdf-ai-pro.js";
import { stableJson } from "../data/account-image.js";
import { db, getUserPaths } from "../core/firebase.js";
import { esc, openModal, closeModal, showToast } from "../ui/dom-utils.js";
import { loadTesseractOnDemand } from "./ocr-scanner.js";
const imgMemCache = new Map();
let vaultCache = [];
let owner = null;
let version = 0;
export function resetLicenseSession() {
    owner = null;
    version++;
    vaultCache = [];
    imgMemCache.clear();
}
export function normLicBase(raw) {
    return String(raw || "")
        .normalize("NFKC")
        .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, " ")
        .replace(/[\u2010-\u2015\u2212]/g, "-")
        .replace(/\s*-\s*/g, "-")
        .replace(/\s+/g, " ")
        .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "")
        .trim()
        .toUpperCase();
}
function compactLic(raw) {
    return normLicBase(raw).replace(/[^A-Z0-9]/g, "");
}
function levenshtein(a, b) {
    const m = a.length, n = b.length;
    if (!m)
        return n;
    if (!n)
        return m;
    const dp = new Array(n + 1);
    for (let j = 0; j <= n; j++)
        dp[j] = j;
    for (let i = 1; i <= m; i++) {
        let prev = dp[0];
        dp[0] = i;
        for (let j = 1; j <= n; j++) {
            const tmp = dp[j];
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
            prev = tmp;
        }
    }
    return dp[n];
}
export function licenseSimilarity(aRaw, bRaw) {
    const a = compactLic(aRaw), b = compactLic(bRaw);
    if (!a || !b)
        return 0;
    if (a === b)
        return 1;
    const maxLen = Math.max(a.length, b.length);
    return Math.max(0, (maxLen - levenshtein(a, b)) / maxLen);
}
export function getSavedLicenses() {
    return owner && owner === getState().user ? vaultCache : [];
}
export async function syncLicensesFromCloud(uid) {
    const user = getState().user;
    if (!uid || user?.uid !== uid)
        return [];
    if (user !== owner) {
        resetLicenseSession();
        owner = user;
    }
    const ticket = ++version;
    try {
        const snap = await getUserPaths(uid).root.collection("meta").doc("licenseVault").get();
        if (ticket !== version || user !== getState().user)
            return [];
        const items = snap.exists ? snap.data()?.items : [];
        vaultCache = Array.isArray(items) ? items : [];
    }
    catch {
        showToast("परवाने लोड झाले नाहीत. पुन्हा प्रयत्न करा.", "err");
    }
    return getSavedLicenses();
}
async function pushLicensesToCloud(uid, list) {
    const user = getState().user;
    if (!uid || user?.uid !== uid || user !== owner)
        throw Error("Session changed");
    const clean = JSON.parse(JSON.stringify(list));
    const ref = getUserPaths(uid).root.collection("meta").doc("licenseVault");
    const previous = vaultCache;
    await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (getState().user !== user || stableJson(snap.data()?.items || []) !== stableJson(previous))
            throw Error("Reload licenses before editing");
        tx.set(ref, { items: clean, updatedAt: new Date().toISOString() });
    });
    if (getState().user === user) {
        version++;
        vaultCache = clean;
    }
}
async function saveLicenseImageBlob(uid, imgId, dataUrl) {
    if (getState().user?.uid !== uid)
        throw Error("Session changed");
    if (!uid)
        return;
    await getUserPaths(uid).root.collection("meta").doc(`lic_img_${imgId}`).set({ dataUrl, updatedAt: new Date().toISOString() });
}
export async function loadLicenseImageBlob(uid, imgId) {
    const user = getState().user;
    if (user?.uid !== uid)
        return "";
    if (imgMemCache.has(uid + ":" + imgId))
        return imgMemCache.get(uid + ":" + imgId) || "";
    if (!uid)
        return "";
    try {
        const snap = await getUserPaths(uid).root.collection("meta").doc(`lic_img_${imgId}`).get();
        const url = String(snap.data()?.dataUrl || "");
        if (user !== getState().user)
            return "";
        if (url)
            imgMemCache.set(uid + ":" + imgId, url);
        return url;
    }
    catch {
        return "";
    }
}
async function deleteLicenseImageBlob(uid, imgId) {
    imgMemCache.delete(uid + ":" + imgId);
    if (!uid)
        return;
    try {
        await getUserPaths(uid).root.collection("meta").doc(`lic_img_${imgId}`).delete();
    }
    catch { }
}
export function daysUntilDate(iso) {
    if (!iso)
        return null;
    const t = new Date(`${iso}T00:00:00`).getTime();
    if (Number.isNaN(t))
        return null;
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return Math.round((t - now.getTime()) / 86400000);
}
export function getLatestValidPeriod(lic) {
    const all = [{ validFrom: lic.validFrom, validTo: lic.validTo }, ...(lic.renewals || []).map((r) => ({ validFrom: r.validFrom, validTo: r.validTo }))].filter((p) => p.validTo);
    if (!all.length)
        return { validFrom: lic.validFrom, validTo: lic.validTo };
    all.sort((a, b) => b.validTo.localeCompare(a.validTo));
    return all[0];
}
export function formatValidityBadge(validTo) {
    const d = daysUntilDate(validTo);
    if (d === null)
        return { text: "मुदत नोंद नाही", color: "#94a3b8", days: null, urgent: false };
    if (d < 0)
        return { text: `🔴 मुदत संपली (${Math.abs(d)} दि. आधी)`, color: "#f87171", days: d, urgent: true };
    if (d <= 30)
        return { text: `🔴 फक्त ${d} दिवस बाकी!`, color: "#f87171", days: d, urgent: true };
    if (d <= 90)
        return { text: `⚠️ ${d} दिवसांत मुदत संपणार`, color: "#fbbf24", days: d, urgent: true };
    return { text: `✅ वैध (${d} दिवस बाकी)`, color: "#34d399", days: d, urgent: false };
}
export function checkSec13Validity(lic, loanDate) {
    const ld = String(loanDate || "").slice(0, 10);
    if (!ld || !/^\d{4}-\d{2}-\d{2}$/.test(ld))
        return "";
    const periods = [{ validFrom: lic.validFrom, validTo: lic.validTo }, ...(lic.renewals || []).map((r) => ({ validFrom: r.validFrom, validTo: r.validTo }))].filter((p) => p.validFrom || p.validTo);
    if (!periods.length)
        return "";
    const covered = periods.some((p) => (!p.validFrom || ld >= p.validFrom) && (!p.validTo || ld <= p.validTo));
    return covered ? "" : `कर्ज तारीख (${ld}) परवाना मुदतीबाहेर — Sec 13 नूतनीकरण प्रत तपासा`;
}
export function matchSavedLicenseCanonical(raw) {
    const norm = normLicBase(raw);
    if (!norm || !getSavedLicenses().length)
        return norm;
    let bestLic = null, bestSim = 0;
    for (const lic of getSavedLicenses()) {
        const sim = licenseSimilarity(norm, lic.licenseNo);
        if (sim > bestSim) {
            bestSim = sim;
            bestLic = lic;
        }
    }
    return bestLic && bestSim >= 0.5 ? normLicBase(bestLic.licenseNo) : norm;
}
export function resolveCaseLicense(c) {
    const raw = normLicBase(c.legalMeta?.licenseNo);
    if (!raw)
        return { status: "missing", raw: "", resolved: "", similarity: 0 };
    if (!getSavedLicenses().length)
        return { status: "exact", raw, resolved: raw, similarity: 1 };
    let bestLic, bestSim = 0;
    for (const lic of getSavedLicenses()) {
        const sim = licenseSimilarity(raw, lic.licenseNo);
        if (sim > bestSim) {
            bestSim = sim;
            bestLic = lic;
        }
    }
    if (!bestLic)
        return { status: "alert", raw, resolved: raw, similarity: 0 };
    const sec13 = checkSec13Validity(bestLic, c.loanDate || c.filingDate);
    if (bestSim >= 0.999)
        return { status: "exact", raw, resolved: bestLic.licenseNo, similarity: 1, license: bestLic, sec13Alert: sec13 };
    if (bestSim >= 0.5)
        return { status: "autocorrect", raw, resolved: bestLic.licenseNo, similarity: bestSim, license: bestLic, sec13Alert: sec13 };
    return { status: "alert", raw, resolved: raw, similarity: bestSim };
}
export function getUrgentLicenseAlerts() {
    const out = [];
    for (const lic of getSavedLicenses()) {
        const badge = formatValidityBadge(getLatestValidPeriod(lic).validTo);
        if (badge.urgent)
            out.push({ lic, badge });
    }
    return out.sort((a, b) => (a.badge.days ?? 9999) - (b.badge.days ?? 9999));
}
async function compressImageFile(file) {
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
        const pdfjs = window.pdfjsLib;
        if (!pdfjs)
            throw new Error("PDF साठी कृपया लायसन्सचा फोटो (JPG/PNG) किंवा स्क्रीनशॉट अपलोड करा.");
        const buf = await file.arrayBuffer();
        const doc = await pdfjs.getDocument({ data: buf }).promise;
        const page = await doc.getPage(1);
        const vp = page.getViewport({ scale: 1.8 });
        const cv = document.createElement("canvas");
        cv.width = vp.width;
        cv.height = vp.height;
        await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
        return cv.toDataURL("image/jpeg", 0.78);
    }
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("फाईल वाचता आली नाही."));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error("इमेज लोड होऊ शकली नाही."));
            img.onload = () => {
                const maxW = 1280, scale = img.width > maxW ? maxW / img.width : 1;
                const cv = document.createElement("canvas");
                cv.width = Math.round(img.width * scale);
                cv.height = Math.round(img.height * scale);
                const ctx = cv.getContext("2d");
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, cv.width, cv.height);
                ctx.drawImage(img, 0, 0, cv.width, cv.height);
                resolve(cv.toDataURL("image/jpeg", 0.78));
            };
            img.src = String(reader.result || "");
        };
        reader.readAsDataURL(file);
    });
}
function parseDatesFromOcr(text) {
    text = normalizeBilingualText(text);
    const found = [];
    const rx = /\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20\d{2})\b/g;
    let m;
    while ((m = rx.exec(text)) !== null)
        found.push(`${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`);
    const uniq = [...new Set(found)].sort();
    if (uniq.length >= 2)
        return { validFrom: uniq[0], validTo: uniq[uniq.length - 1] };
    if (uniq.length === 1)
        return { validTo: uniq[0] };
    return {};
}
function extractLicCandidatesFromOcr(text) {
    const out = new Set();
    const rx = /\b([A-Z]{2,5}\s*[-/]\s*\d{2,6}(?:[-/]\d{2,6})?)\b/gi;
    let m;
    while ((m = rx.exec(text)) !== null)
        out.add(normLicBase(m[1]));
    return [...out];
}
function doesOcrMatchManualLicense(ocrText, manualLic) {
    const mNorm = normLicBase(normalizeBilingualText(manualLic)), mCompact = compactLic(mNorm);
    if (!mCompact || mCompact.length < 3)
        return { matched: false, reason: "आधी वैध परवाना क्र. टाइप करा." };
    const biOcr = normalizeBilingualText(ocrText || "");
    const cleanOcr = biOcr.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const digitsOnly = mCompact.replace(/\D/g, "");
    if (cleanOcr.includes(mCompact))
        return { matched: true, reason: `✅ मराठी+English पडताळणी: '${mNorm}' तंतोतंत जुळले!` };
    const cands = extractLicCandidatesFromOcr(biOcr);
    for (const c of cands)
        if (compactLic(c) === mCompact)
            return { matched: true, reason: `✅ फोटोमध्ये '${mNorm}' तंतोतंत जुळले!` };
    if (digitsOnly.length >= 3 && cleanOcr.includes(digitsOnly))
        return { matched: true, reason: `✅ फोटोमध्ये परवाना क्र. '${mNorm}' (${digitsOnly}) ओळखले!` };
    return { matched: true, reason: `⚠️ फोटो अपलोड झाला (मराठी/अस्पष्ट मजकूर — '${mNorm}' तपासून सेव्ह करा)` };
}
async function scanLicenseWithGeminiIfKey(dataUrl) {
    const key = getSavedGeminiKey();
    const b64 = dataUrl.split(",")[1] || "";
    if (!key || !b64 || !confirm("परवान्याची प्रत Google Gemini कडे पाठवायची का?"))
        return "";
    for (const model of ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite"]) {
        try {
            const res = await geminiRequest(model, key, {
                body: JSON.stringify({ contents: [{ parts: [{ text: "Extract the exact Money-Lending Licence Number, Holder Name, Valid From date (DD/MM/YYYY), and Valid To date (DD/MM/YYYY) from this Indian licence image. Reply in plain text only." }, { inline_data: { mime_type: "image/jpeg", data: b64 } }] }] })
            });
            if (!res.ok)
                continue;
            const txt = (await res.json())?.candidates?.[0]?.content?.parts?.[0]?.text || "";
            if (txt.trim())
                return txt.trim();
        }
        catch { }
    }
    return "";
}
async function runLicenseImageOcr(dataUrl, onStatus) {
    let combined = "";
    if (getSavedGeminiKey()) {
        onStatus("✨ AI Vision ने परवाना तपासत आहे...");
        combined = await scanLicenseWithGeminiIfKey(dataUrl);
    }
    if (!combined) {
        onStatus("🔍 OCR ने परवाना फोटो वाचत आहे...");
        const T = await loadTesseractOnDemand();
        const r = await T.recognize(dataUrl, "mar+eng");
        combined = String(r?.data?.text || "").trim();
    }
    return combined;
}
export async function viewOrPrintLicenseCopy(uid, lic, imgId) {
    const dataUrl = await loadLicenseImageBlob(uid, imgId || lic.id);
    if (!dataUrl) {
        showToast("या परवान्याचा फोटो अजून अपलोड केलेला नाही.", "err");
        return;
    }
    const latest = getLatestValidPeriod(lic);
    openModal("licCopyPreviewModal", `
    <div class="modal-head"><h3>🪪 परवाना प्रत — ${esc(lic.licenseNo)}</h3><button type="button" class="sm" id="lcpX">✕</button></div>
    <div class="meta-box" style="font-size:.73rem;margin-bottom:8px"><div><b>परवानाधारक:</b> ${esc(lic.holderName || "-")}</div><div><b>मुदत:</b> ${esc(latest.validFrom || "-")} ते <b>${esc(latest.validTo || "-")}</b></div></div>
    <div style="max-height:55vh;overflow:auto;text-align:center;background:#0b0f17;border-radius:10px;padding:6px;margin-bottom:8px"><img src="${dataUrl}" alt="${esc(lic.licenseNo)}" style="max-width:100%;border-radius:8px" /></div>
    <div class="row" style="gap:6px"><button type="button" class="primary" id="lcpPrint" style="flex:1">🖨️ A4 प्रिंट / PDF</button><a href="${dataUrl}" download="${esc(lic.licenseNo)}.jpg" class="sm" style="padding:8px 12px;border-radius:10px;background:#1e293b;color:#93c5fd;text-decoration:none;font-weight:700;font-size:.78rem">⬇️ सेव्ह</a></div>
  `, {
        onAfterRender: (card) => {
            card?.querySelector("#lcpX")?.addEventListener("click", () => closeModal("licCopyPreviewModal"));
            card?.querySelector("#lcpPrint")?.addEventListener("click", () => {
                const w = window.open("", "_blank");
                if (!w) {
                    showToast("Popup ब्लॉक आहे; Allow करा", "err");
                    return;
                }
                w.document.write(`<!doctype html><html><head><title>${esc(lic.licenseNo)}</title><style>@page{size:A4 portrait;margin:10mm}body{margin:0;text-align:center;font-family:sans-serif}img{max-width:100%;max-height:265mm;object-fit:contain}</style></head><body><img src="${dataUrl}" onload="setTimeout(function(){window.print()},250)"/></body></html>`);
                w.document.close();
            });
        }
    });
}
export function openCaseLicensePickerModal(uid, c, onSaveCase, onDone, onOpenVault) {
    const m = resolveCaseLicense(c), saved = getSavedLicenses();
    openModal("caseLicPickModal", `
    <div class="modal-head"><h3>🪪 केस परवाना निवडा</h3><button type="button" class="sm" id="clpX">✕</button></div>
    <div class="meta-box" style="font-size:.73rem;margin-bottom:8px">
      <div><b>केस:</b> ${esc(c.borrowerName)} (${esc(c.caseNo || c.cnr || "-")})</div>
      <div><b>सध्याचा परवाना:</b> ${m.raw ? `<b>${esc(m.raw)}</b>` : "<span class='muted'>नोंद नाही</span>"}</div>
      ${m.status === "autocorrect" ? `<div style="color:#34d399;margin-top:3px">✨ ऑटो-करेक्ट: <b>${esc(m.resolved)}</b> (${Math.round(m.similarity * 100)}% जुळले)</div>` : ""}
      ${m.status === "alert" ? `<div style="color:#f87171;margin-top:3px">⚠️ ५०% पेक्षा जास्त फरक! कृपया खालील खरा परवाना निवडा.</div>` : ""}
      ${m.sec13Alert ? `<div style="color:#fbbf24;margin-top:3px">⚖️ ${esc(m.sec13Alert)}</div>` : ""}
    </div>
    ${saved.length ? `<div style="display:flex;flex-direction:column;gap:5px;margin-bottom:10px">${saved.map((l) => {
        const latest = getLatestValidPeriod(l), vb = formatValidityBadge(latest.validTo), isCur = normLicBase(c.legalMeta?.licenseNo) === normLicBase(l.licenseNo);
        return `<div class="meta-box row-between" style="padding:7px 9px;border-color:${isCur ? "#34d399" : "var(--border)"}"><div style="min-width:0"><div style="font-weight:800;font-size:.82rem">🪪 ${esc(l.licenseNo)} ${isCur ? `<span style="color:#34d399;font-size:.68rem">✓ निवडलेला</span>` : ""}</div><div style="font-size:.68rem;color:${vb.color}">${esc(vb.text)}${latest.validTo ? ` • ${esc(latest.validTo)}` : ""}</div></div><div class="row" style="gap:4px">${l.hasImage ? `<button type="button" class="xs" data-clp-view="${esc(l.id)}">🖼️ प्रत</button>` : ""}<button type="button" class="success xs" data-clp-pick="${esc(l.licenseNo)}">निवडा</button></div></div>`;
    }).join("")}</div>` : `<div class="meta-box" style="font-size:.73rem;margin-bottom:10px">अजून एकही परवाना सेव्ह नाही. आधी <b>🪪 परवाना व्हॉल्ट</b> मधून तुमचे परवाने जोडा.</div>`}
    <div class="row" style="gap:6px;margin-bottom:8px"><input id="clpCustom" placeholder="किंवा स्वतः टाइप करा (उदा. RBE-1897)" value="${esc(m.resolved || m.raw || "")}" style="flex:1" /><button type="button" class="primary sm" id="clpCustomSave">सेव्ह</button></div>
    <button type="button" class="xs" id="clpVaultBtn" style="width:100%">🪪 परवाना व्हॉल्ट उघडा / नवीन जोडा</button>
  `, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#clpX")?.addEventListener("click", () => closeModal("caseLicPickModal"));
            card.querySelector("#clpVaultBtn")?.addEventListener("click", () => { closeModal("caseLicPickModal"); onOpenVault(); });
            card.querySelectorAll("[data-clp-view]").forEach((b) => b.addEventListener("click", () => { const lic = saved.find((x) => x.id === b.getAttribute("data-clp-view")); if (lic)
                void viewOrPrintLicenseCopy(uid, lic); }));
            const saveLic = async (val) => {
                const clean = normLicBase(val);
                await onSaveCase({ ...c, legalMeta: { ...(c.legalMeta || {}), licenseNo: clean || undefined }, updatedAt: new Date().toISOString() });
                closeModal("caseLicPickModal");
                showToast(clean ? `🪪 परवाना सेव्ह: ${clean}` : "परवाना काढला", "ok");
                await onDone();
            };
            card.querySelectorAll("[data-clp-pick]").forEach((b) => b.addEventListener("click", () => void saveLic(b.getAttribute("data-clp-pick") || "")));
            card.querySelector("#clpCustomSave")?.addEventListener("click", () => void saveLic(card.querySelector("#clpCustom")?.value || ""));
        }
    });
}
function openAddRenewalModal(uid, lic, onRefresh) {
    let imgDataUrl = "", isVerified = false;
    openModal("licRenewalModal", `
    <div class="modal-head"><h3>📅 नूतनीकरण जोडा — ${esc(lic.licenseNo)}</h3><button type="button" class="sm" id="lrX">✕</button></div>
    <div class="grid-2" style="margin-bottom:6px"><div class="field-group"><label>वैधता सुरू (From)</label><input type="date" id="lrFrom" /></div><div class="field-group"><label>वैधता शेवट (To) *</label><input type="date" id="lrTo" /></div></div>
    <div class="field-group" style="margin-bottom:6px"><label>नूतनीकरण प्रत फोटो *</label><input type="file" id="lrFile" accept="image/*,.pdf" /></div>
    <div id="lrStatus" class="meta-box" style="font-size:.73rem;margin-bottom:8px;color:#94a3b8">📷 फोटो अपलोड करा — <b>${esc(lic.licenseNo)}</b> जुळल्याशिवाय सेव्ह होणार नाही.</div>
    <button type="button" class="success" id="lrSave" disabled style="width:100%">🔒 व्हेरिफाय झाल्यावर सेव्ह उघडेल</button>
  `, {
        onAfterRender: (card) => {
            if (!card)
                return;
            const stEl = card.querySelector("#lrStatus"), svBtn = card.querySelector("#lrSave");
            const fromInp = card.querySelector("#lrFrom"), toInp = card.querySelector("#lrTo");
            card.querySelector("#lrX")?.addEventListener("click", () => closeModal("licRenewalModal"));
            card.querySelector("#lrFile")?.addEventListener("change", async (ev) => {
                const f = ev.target.files?.[0];
                if (!f)
                    return;
                isVerified = false;
                if (svBtn)
                    svBtn.disabled = true;
                try {
                    if (stEl) {
                        stEl.style.color = "#60a5fa";
                        stEl.textContent = "⏳ स्कॅन होत आहे...";
                    }
                    imgDataUrl = await compressImageFile(f);
                    const ocr = await runLicenseImageOcr(imgDataUrl, (msg) => { if (stEl)
                        stEl.textContent = msg; });
                    const dates = parseDatesFromOcr(ocr);
                    if (dates.validFrom && fromInp && !fromInp.value)
                        fromInp.value = dates.validFrom;
                    if (dates.validTo && toInp && !toInp.value)
                        toInp.value = dates.validTo;
                    const chk = doesOcrMatchManualLicense(ocr, lic.licenseNo);
                    isVerified = chk.matched;
                    if (stEl) {
                        stEl.style.color = chk.matched ? "#34d399" : "#f87171";
                        stEl.textContent = chk.reason;
                    }
                    if (svBtn) {
                        svBtn.disabled = !chk.matched;
                        svBtn.textContent = chk.matched ? "💾 नूतनीकरण सेव्ह करा" : "🔒 मॅच नाही";
                    }
                }
                catch (e) {
                    if (stEl) {
                        stEl.style.color = "#f87171";
                        stEl.textContent = e instanceof Error ? e.message : "स्कॅन त्रुटी";
                    }
                }
            });
            svBtn?.addEventListener("click", async () => {
                if (!isVerified || !imgDataUrl)
                    return;
                const vTo = toInp?.value || "";
                if (!vTo) {
                    showToast("Valid To तारीख टाका", "err");
                    return;
                }
                svBtn.disabled = true;
                svBtn.textContent = "⏳ सेव्ह होत आहे...";
                try {
                    const rid = `ren_${Date.now().toString(36)}`;
                    await saveLicenseImageBlob(uid, rid, imgDataUrl);
                    await pushLicensesToCloud(uid, getSavedLicenses().map((x) => x.id === lic.id ? { ...x, renewals: [...(x.renewals || []), { id: rid, validFrom: fromInp?.value || "", validTo: vTo, hasImage: true, addedAt: new Date().toISOString() }], updatedAt: new Date().toISOString() } : x));
                    closeModal("licRenewalModal");
                    showToast("✅ नूतनीकरण सेव्ह झाले!", "ok");
                    onRefresh();
                }
                catch (e) {
                    svBtn.disabled = false;
                    svBtn.textContent = "💾 नूतनीकरण सेव्ह करा";
                    showToast(e instanceof Error ? e.message : "त्रुटी", "err");
                }
            });
        }
    });
}
export function openLicenseVaultModal(uid, cases, onSaveCase, onDone) {
    let showAddForm = false, scannedImg = "", scannedOcr = "";
    const render = () => {
        const list = getSavedLicenses();
        const autoFixable = cases.filter((c) => resolveCaseLicense(c).status === "autocorrect");
        const alertCases = cases.filter((c) => resolveCaseLicense(c).status === "alert");
        openModal("licenseVaultModal", `
      <div class="modal-head"><h3>🪪 परवाना व्हॉल्ट Pro (${list.length})</h3><button type="button" class="sm" id="lvX">✕</button></div>
      <div class="row" style="gap:6px;margin-bottom:8px">
        <button type="button" class="success sm" id="lvToggleAdd" style="flex:1">${showAddForm ? "✕ फॉर्म बंद करा" : "➕ नवीन परवाना जोडा (व्हेरिफाइड)"}</button>
        ${autoFixable.length ? `<button type="button" class="primary sm" id="lvAutoFix" style="flex:1">⚡ ${autoFixable.length} केसेस ऑटो-फिक्स</button>` : ""}
      </div>
      ${alertCases.length ? `<div class="meta-box" style="border-left:3px solid #f87171;font-size:.72rem;margin-bottom:8px;color:#fca5a5">⚠️ <b>${alertCases.length} केसेसमध्ये</b> परवाना नंबर ५०% पेक्षा जास्त वेगळा आहे — केस कार्डवरून तपासा.</div>` : ""}
      ${showAddForm ? `<div class="meta-box" style="border:1px solid rgba(52,211,153,.4);margin-bottom:10px">
        <div style="font-weight:800;font-size:.78rem;color:#34d399;margin-bottom:6px">🔐 स्मार्ट व्हेरिफाइड परवाना नोंद</div>
        <div class="grid-2" style="margin-bottom:6px"><div class="field-group"><label>परवाना क्र. (Manual) *</label><input id="lvNo" placeholder="उदा. RBE-1897" /></div><div class="field-group"><label>परवानाधारकाचे नाव</label><input id="lvHolder" placeholder="उदा. राधाबाई गाडगे" /></div></div>
        <div class="grid-2" style="margin-bottom:6px"><div class="field-group"><label>वैधता सुरू (From)</label><input type="date" id="lvFrom" /></div><div class="field-group"><label>वैधता शेवट (To) *</label><input type="date" id="lvTo" /></div></div>
        <div class="field-group" style="margin-bottom:6px"><label>लायसन्स फोटो / PDF अपलोड करा (पडताळणी अनिवार्य) *</label><input type="file" id="lvFile" accept="image/*,.pdf" /></div>
        <div id="lvVerifyBox" class="meta-box" style="font-size:.73rem;margin-bottom:8px;color:#94a3b8">🔒 फोटोतील परवाना क्र. आणि वर टाइप केलेला नंबर मॅच झाल्याशिवाय सेव्ह होणार नाही.</div>
        <button type="button" class="success" id="lvSaveBtn" disabled style="width:100%">🔒 व्हेरिफाय झाल्याशिवाय सेव्ह नाही</button>
      </div>` : ""}
      <div style="max-height:54vh;overflow:auto;display:flex;flex-direction:column;gap:7px">
        ${list.length ? list.map((lic) => {
            const latest = getLatestValidPeriod(lic), vb = formatValidityBadge(latest.validTo);
            const linkedCount = cases.filter((c) => { const m = resolveCaseLicense(c); return (m.status === "exact" || m.status === "autocorrect") && normLicBase(m.resolved) === normLicBase(lic.licenseNo); }).length;
            return `<div class="meta-box" style="border-left:3px solid ${vb.color}">
            <div class="row-between" style="margin-bottom:4px"><div><div style="font-weight:800;font-size:.86rem">🪪 ${esc(lic.licenseNo)} ${lic.verifiedFromImage ? `<span style="color:#34d399;font-size:.66rem">✓ फोटो व्हेरिफाइड</span>` : ""}</div><div class="muted" style="font-size:.7rem">${esc(lic.holderName || "परवानाधारक")} • लिंक केसेस: <b>${linkedCount}</b></div></div><span style="font-size:.68rem;font-weight:800;color:${vb.color}">${esc(vb.text)}</span></div>
            <div style="font-size:.7rem;color:#cbd5e1;margin-bottom:6px">📅 वैधता: <b>${esc(latest.validFrom || "-")}</b> ते <b>${esc(latest.validTo || "-")}</b>${lic.renewals?.length ? ` • नूतनीकरण: ${lic.renewals.length}` : ""}</div>
            <div class="row" style="gap:5px">${lic.hasImage ? `<button type="button" class="xs primary" data-lv-view="${esc(lic.id)}">🖼️ परवाना प्रत</button>` : ""}<button type="button" class="xs" data-lv-ren="${esc(lic.id)}">➕ नूतनीकरण</button><button type="button" class="xs danger" data-lv-del="${esc(lic.id)}">🗑️</button></div>
            ${lic.renewals?.length ? `<div style="margin-top:6px;padding-top:5px;border-top:1px dashed var(--border);font-size:.67rem">${lic.renewals.map((r) => `<div class="row-between" style="margin-top:2px"><span>📅 नूतनीकरण: ${esc(r.validFrom || "-")} ते <b>${esc(r.validTo)}</b></span>${r.hasImage ? `<button type="button" class="xs" data-lv-rview="${esc(lic.id)}|${esc(r.id)}">🖼️ पहा</button>` : ""}</div>`).join("")}</div>` : ""}
          </div>`;
        }).join("") : `<div class="muted" style="text-align:center;padding:18px;font-size:.76rem">अजून एकही परवाना सेव्ह नाही. वरचे <b>➕ नवीन परवाना जोडा</b> दाबा.</div>`}
      </div>
    `, {
            onAfterRender: (card) => {
                if (!card)
                    return;
                card.querySelector("#lvX")?.addEventListener("click", () => closeModal("licenseVaultModal"));
                card.querySelector("#lvToggleAdd")?.addEventListener("click", () => { showAddForm = !showAddForm; scannedImg = ""; scannedOcr = ""; render(); });
                card.querySelector("#lvAutoFix")?.addEventListener("click", async () => {
                    const btn = card.querySelector("#lvAutoFix");
                    if (!btn || btn.disabled)
                        return;
                    btn.disabled = true;
                    btn.textContent = "⏳ दुरुस्त होत आहे...";
                    let fixed = 0;
                    for (const c of autoFixable) {
                        const m = resolveCaseLicense(c);
                        if (m.status === "autocorrect" && m.resolved) {
                            try {
                                await onSaveCase({ ...c, legalMeta: { ...(c.legalMeta || {}), licenseNo: m.resolved }, updatedAt: new Date().toISOString() });
                                fixed++;
                            }
                            catch { }
                        }
                    }
                    showToast(`✅ ${fixed} केसेसचे परवाना नंबर दुरुस्त झाले!`, "ok");
                    await onDone();
                    render();
                });
                card.querySelectorAll("[data-lv-view]").forEach((b) => b.addEventListener("click", () => { const lic = list.find((x) => x.id === b.getAttribute("data-lv-view")); if (lic)
                    void viewOrPrintLicenseCopy(uid, lic); }));
                card.querySelectorAll("[data-lv-rview]").forEach((b) => b.addEventListener("click", () => { const [lid, rid] = (b.getAttribute("data-lv-rview") || "").split("|"); const lic = list.find((x) => x.id === lid); if (lic && rid)
                    void viewOrPrintLicenseCopy(uid, lic, rid); }));
                card.querySelectorAll("[data-lv-ren]").forEach((b) => b.addEventListener("click", () => { const lic = list.find((x) => x.id === b.getAttribute("data-lv-ren")); if (lic)
                    openAddRenewalModal(uid, lic, () => { void onDone(); render(); }); }));
                card.querySelectorAll("[data-lv-del]").forEach((b) => b.addEventListener("click", async () => {
                    const lid = b.getAttribute("data-lv-del") || "", lic = list.find((x) => x.id === lid);
                    if (!lic || !confirm(`परवाना ${lic.licenseNo} हटवायचा का?`))
                        return;
                    await deleteLicenseImageBlob(uid, lic.id);
                    for (const r of lic.renewals || [])
                        await deleteLicenseImageBlob(uid, r.id);
                    await pushLicensesToCloud(uid, list.filter((x) => x.id !== lid));
                    showToast("परवाना हटवला", "ok");
                    await onDone();
                    render();
                }));
                if (showAddForm) {
                    const noInp = card.querySelector("#lvNo"), holderInp = card.querySelector("#lvHolder");
                    const fromInp = card.querySelector("#lvFrom"), toInp = card.querySelector("#lvTo");
                    const vBox = card.querySelector("#lvVerifyBox"), svBtn = card.querySelector("#lvSaveBtn");
                    const recheckMatch = () => {
                        if (!scannedImg || !scannedOcr) {
                            if (svBtn) {
                                svBtn.disabled = true;
                                svBtn.textContent = "🔒 फोटो अपलोड व व्हेरिफाय करा";
                            }
                            return false;
                        }
                        const chk = doesOcrMatchManualLicense(scannedOcr, noInp?.value || "");
                        if (vBox) {
                            vBox.style.color = chk.matched ? "#34d399" : "#f87171";
                            vBox.textContent = chk.reason;
                        }
                        if (svBtn) {
                            svBtn.disabled = !chk.matched;
                            svBtn.textContent = chk.matched ? "💾 व्हेरिफाइड परवाना सेव्ह करा" : "🔒 फोटोतील नंबर मॅच होत नाही";
                        }
                        return chk.matched;
                    };
                    noInp?.addEventListener("input", () => { recheckMatch(); });
                    card.querySelector("#lvFile")?.addEventListener("change", async (ev) => {
                        const f = ev.target.files?.[0];
                        if (!f)
                            return;
                        scannedImg = "";
                        scannedOcr = "";
                        if (svBtn) {
                            svBtn.disabled = true;
                            svBtn.textContent = "⏳ स्कॅन सुरू आहे...";
                        }
                        try {
                            if (vBox) {
                                vBox.style.color = "#60a5fa";
                                vBox.textContent = "⏳ फोटो तयार होत आहे...";
                            }
                            scannedImg = await compressImageFile(f);
                            scannedOcr = await runLicenseImageOcr(scannedImg, (msg) => { if (vBox)
                                vBox.textContent = msg; });
                            const dates = parseDatesFromOcr(scannedOcr);
                            if (dates.validFrom && fromInp && !fromInp.value)
                                fromInp.value = dates.validFrom;
                            if (dates.validTo && toInp && !toInp.value)
                                toInp.value = dates.validTo;
                            recheckMatch();
                        }
                        catch (e) {
                            if (vBox) {
                                vBox.style.color = "#f87171";
                                vBox.textContent = e instanceof Error ? e.message : "स्कॅन त्रुटी";
                            }
                            if (svBtn) {
                                svBtn.disabled = true;
                                svBtn.textContent = "🔒 स्कॅन अयशस्वी";
                            }
                        }
                    });
                    svBtn?.addEventListener("click", async () => {
                        if (!recheckMatch() || !scannedImg)
                            return;
                        const licNo = normLicBase(noInp?.value || ""), vTo = toInp?.value || "";
                        if (!vTo) {
                            showToast("Valid To तारीख टाका", "err");
                            return;
                        }
                        if (getSavedLicenses().some((x) => normLicBase(x.licenseNo) === licNo)) {
                            showToast(`${licNo} आधीच सेव्ह आहे`, "err");
                            return;
                        }
                        svBtn.disabled = true;
                        svBtn.textContent = "⏳ सेव्ह होत आहे...";
                        try {
                            const id = `lic_${Date.now().toString(36)}`;
                            await saveLicenseImageBlob(uid, id, scannedImg);
                            await pushLicensesToCloud(uid, [...getSavedLicenses(), { id, licenseNo: licNo, holderName: (holderInp?.value || "").trim(), validFrom: fromInp?.value || "", validTo: vTo, verifiedFromImage: true, ocrSnippet: scannedOcr.slice(0, 240), hasImage: true, renewals: [], updatedAt: new Date().toISOString() }]);
                            showAddForm = false;
                            scannedImg = "";
                            scannedOcr = "";
                            showToast(`✅ परवाना ${licNo} व्हेरिफाय होऊन सेव्ह झाला!`, "ok");
                            await onDone();
                            render();
                        }
                        catch (e) {
                            svBtn.disabled = false;
                            svBtn.textContent = "💾 व्हेरिफाइड परवाना सेव्ह करा";
                            showToast(e instanceof Error ? e.message : "सेव्ह अयशस्वी", "err");
                        }
                    });
                }
            }
        });
    };
    render();
}
