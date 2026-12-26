import { db } from "../core/firebase.js";
import { esc, openModal, closeModal, showToast } from "../ui/dom-utils.js";
import { runBilingualOcrOnSource, extractPoaFieldsFromText, enhanceImageToCanvas, canonicalizeLicenseCode } from "./bilingual-ocr-engine.js";
import { renderProfileLetterheadHtml } from "./master-profile.js";
const CHUNK_CHARS = 550_000;
let _poaUid = "";
let _poaIndex = {};
export function resetPoaSession() { _poaUid = ""; _poaIndex = {}; }
export function canonicalizeLicenseForPoa(raw) { return canonicalizeLicenseCode(raw || ""); }
function safeDocKey(lic) { return canonicalizeLicenseForPoa(lic).replace(/[^A-Z0-9_-]/g, "_"); }
export async function loadPoaIndex(uid, force = false) {
    if (!uid)
        return {};
    if (!force && _poaUid === uid && Object.keys(_poaIndex).length)
        return _poaIndex;
    try {
        const snap = await db.collection("users").doc(uid).collection("meta").doc("poaVaultIndex").get();
        _poaUid = uid;
        _poaIndex = snap.exists && snap.data()?.items ? { ...snap.data().items } : {};
    }
    catch { }
    return _poaIndex;
}
export function getCachedPoaForLicense(rawLic) {
    const key = canonicalizeLicenseForPoa(rawLic);
    return key ? (_poaIndex[key] || null) : null;
}
async function readRawPoaPayload(uid, rec) {
    const key = safeDocKey(rec.licenseNo);
    const metaCol = db.collection("users").doc(uid).collection("meta");
    let out = "";
    for (let i = 0; i < rec.chunks; i++) {
        const snap = await metaCol.doc(`poa_blob_${key}_${i}`).get();
        if (!snap.exists || !snap.data()?.data)
            throw new Error("POA फाईलचा भाग सापडला नाही.");
        out += String(snap.data().data);
    }
    return out;
}
async function readPoaPages(uid, rec) {
    const raw = await readRawPoaPayload(uid, rec);
    if (rec.isMultiPageImages || raw.startsWith("[")) {
        const arr = JSON.parse(raw);
        return Array.isArray(arr) ? arr : [];
    }
    return [raw];
}
async function savePoaPages(uid, rawLic, pages, metaIn) {
    const lic = canonicalizeLicenseForPoa(rawLic);
    if (!lic)
        throw new Error("कृपया परवाना क्रमांक निवडा किंवा लिहा.");
    if (!pages.length)
        throw new Error("किमान एक पान किंवा PDF निवडा.");
    const key = safeDocKey(lic);
    const metaCol = db.collection("users").doc(uid).collection("meta");
    const prev = _poaIndex[lic];
    let allPages = [...pages];
    if (metaIn.append && prev && prev.isMultiPageImages) {
        try {
            allPages = [...(await readPoaPages(uid, prev)), ...pages];
        }
        catch { }
    }
    const payload = JSON.stringify(allPages);
    const chunks = [];
    for (let i = 0; i < payload.length; i += CHUNK_CHARS)
        chunks.push(payload.slice(i, i + CHUNK_CHARS));
    for (let i = 0; i < chunks.length; i++)
        await metaCol.doc(`poa_blob_${key}_${i}`).set({ lic, idx: i, data: chunks[i], updatedAt: new Date().toISOString() });
    if (prev && prev.chunks > chunks.length) {
        for (let j = chunks.length; j < prev.chunks; j++) {
            try {
                await metaCol.doc(`poa_blob_${key}_${j}`).delete();
            }
            catch { }
        }
    }
    const rec = {
        licenseNo: lic, fileName: metaIn.fileName || `POA_${lic}_${allPages.length}p.pdf`, mimeType: "application/json",
        sizeBytes: payload.length, chunks: chunks.length, pageCount: allPages.length, isMultiPageImages: true,
        holderName: (metaIn.holderName || prev?.holderName || "").trim() || undefined,
        principalName: (metaIn.principalName || prev?.principalName || "").trim() || undefined,
        regNo: (metaIn.regNo || prev?.regNo || "").trim() || undefined,
        extractedText: ((prev?.extractedText && metaIn.append ? prev.extractedText + "\n" : "") + (metaIn.extractedText || "")).slice(0, 6000) || undefined,
        uploadedAt: new Date().toISOString()
    };
    Object.keys(rec).forEach((k) => { if (rec[k] === undefined)
        delete rec[k]; });
    const nextIdx = { ...(await loadPoaIndex(uid, true)), [lic]: rec };
    await metaCol.doc("poaVaultIndex").set({ items: nextIdx, updatedAt: new Date().toISOString() });
    _poaIndex = nextIdx;
    return rec;
}
async function deletePoaRecord(uid, lic) {
    const key = safeDocKey(lic);
    const metaCol = db.collection("users").doc(uid).collection("meta");
    const prev = _poaIndex[lic];
    if (prev) {
        for (let i = 0; i < prev.chunks; i++) {
            try {
                await metaCol.doc(`poa_blob_${key}_${i}`).delete();
            }
            catch { }
        }
    }
    const nextIdx = { ...(await loadPoaIndex(uid, true)) };
    delete nextIdx[lic];
    await metaCol.doc("poaVaultIndex").set({ items: nextIdx, updatedAt: new Date().toISOString() });
    _poaIndex = nextIdx;
}
function openPrintBundleWindow(lic, rec, pages) {
    const w = window.open("", "_blank");
    if (!w) {
        showToast("Popup blocked — कृपया ब्राउझरमध्ये popup allow करा.", "err");
        return;
    }
    const imgsHtml = pages.map((src, i) => `<div class="pg">${i === 0 ? renderProfileLetterheadHtml() : ""}<div class="hdr">Power of Attorney — परवाना: ${esc(lic)} • पान ${i + 1} / ${pages.length}${rec.regNo ? ` • Reg: ${esc(rec.regNo)}` : ""}</div><img src="${src}" /></div>`).join("");
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>POA_${esc(lic)}</title><style>body{margin:0;padding:0;font-family:sans-serif;background:#fff;color:#111}.pg{page-break-after:always;padding:12mm 10mm;box-sizing:border-box}.pg:last-child{page-break-after:auto}.hdr{font-size:11px;color:#475569;margin-bottom:6px;border-bottom:1px solid #cbd5e1;padding-bottom:4px}img{width:100%;max-height:255mm;object-fit:contain;display:block}@media print{.pg{padding:6mm}}</style></head><body>${imgsHtml}<script>setTimeout(()=>window.print(),450);</script></body></html>`);
    w.document.close();
}
export async function viewPoaForLicense(uid, rawLic, mode = "view") {
    const idx = await loadPoaIndex(uid);
    const lic = canonicalizeLicenseForPoa(rawLic);
    const rec = idx[lic];
    if (!rec) {
        showToast(`परवाना ${lic || rawLic} साठी अद्याप Power of Attorney जोडलेली नाही.`, "err");
        return;
    }
    showToast("📜 Multi-Page POA लोड होत आहे...", "ok");
    try {
        const pages = await readPoaPages(uid, rec);
        if (!pages.length)
            throw new Error("POA पाने सापडली नाहीत.");
        if (mode === "download") {
            openPrintBundleWindow(lic, rec, pages);
            return;
        }
        const card = openModal("poaViewerModal", `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <div style="font-weight:800;font-size:.95rem;color:#38bdf8">📜 POA — ${esc(lic)} (${pages.length} पाने)</div>
        <button type="button" class="sm" id="pvCloseBtn">✕</button>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap">
        <button type="button" class="primary xs" id="pvPrintAllBtn">🖨️ सर्व ${pages.length} पाने A4 PDF / Print</button>
        ${rec.regNo ? `<span class="badge">Reg: ${esc(rec.regNo)}</span>` : ""}
        ${rec.holderName ? `<span class="badge">धारक: ${esc(rec.holderName)}</span>` : ""}
      </div>
      <div style="max-height:68vh;overflow-y:auto;display:flex;flex-direction:column;gap:10px">
        ${pages.map((p, i) => p.startsWith("data:application/pdf") ? `<iframe src="${p}" style="width:100%;height:65vh;border:none;border-radius:10px;background:#fff"></iframe>` : `<div style="background:rgba(255,255,255,.04);padding:6px;border-radius:10px"><div style="font-size:.72rem;color:#94a3b8;margin-bottom:4px">पान ${i + 1} / ${pages.length}</div><img src="${p}" style="width:100%;border-radius:8px;display:block" /></div>`).join("")}
      </div>
    `);
        card.querySelector("#pvCloseBtn")?.addEventListener("click", () => closeModal("poaViewerModal"));
        card.querySelector("#pvPrintAllBtn")?.addEventListener("click", () => openPrintBundleWindow(lic, rec, pages));
    }
    catch (e) {
        showToast(e?.message || "POA उघडता आली नाही.", "err");
    }
}
export async function openPoaManagerModal(uid, cases, defaultLicenseNo) {
    const idx = await loadPoaIndex(uid, true);
    const licSet = new Set(Object.keys(idx));
    cases.forEach((c) => { const l = canonicalizeLicenseForPoa(c.legalMeta?.licenseNo || ""); if (l)
        licSet.add(l); });
    if (defaultLicenseNo) {
        const d = canonicalizeLicenseForPoa(defaultLicenseNo);
        if (d)
            licSet.add(d);
    }
    const licList = Array.from(licSet).sort();
    const initialLic = canonicalizeLicenseForPoa(defaultLicenseNo) || licList[0] || "";
    let searchQ = "", stagedPages = [], stagedText = "", stagedName = "";
    const render = () => {
        const q = searchQ.trim().toLowerCase();
        const items = Object.values(_poaIndex).filter((it) => !q || `${it.licenseNo} ${it.holderName || ""} ${it.principalName || ""} ${it.regNo || ""} ${it.extractedText || ""}`.toLowerCase().includes(q)).sort((a, b) => a.licenseNo.localeCompare(b.licenseNo));
        const card = openModal("poaManagerModal", `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <div style="font-weight:800;font-size:1rem;color:#38bdf8">📜 Multi-Page POA Smart Vault</div>
        <button type="button" class="sm" id="poaCloseBtn">✕</button>
      </div>
      <div style="font-size:.75rem;color:#93c5fd;padding:8px 10px;border-radius:10px;background:rgba(56,189,248,.1);border:1px solid rgba(56,189,248,.28);margin-bottom:10px">
        ✨ <b>मराठी + English Auto-Fill + Multi-Page:</b> सर्व पानांची PDF किंवा एकाच वेळी अनेक फोटो निवडा — सर्व तपशील आपोआप भरले जातील व परवाना Renew केल्यावरही हाच POA लागू राहील.
      </div>
      <div style="padding:10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);margin-bottom:12px">
        <div class="field-group"><label for="poaFileInp">📄 Multi-Page POA PDF किंवा अनेक फोटो निवडा *</label><input type="file" id="poaFileInp" multiple accept="application/pdf,image/*" /></div>
        <div id="poaStatus" style="font-size:.75rem;color:#fbbf24;min-height:16px;margin-bottom:6px"></div>
        <div class="grid-2">
          <div class="field-group"><label for="poaLicInp">परवाना क्रमांक *</label><input type="text" id="poaLicInp" list="poaLicDatalist" value="${esc(initialLic)}" placeholder="RBE-1897" /><datalist id="poaLicDatalist">${licList.map((l) => `<option value="${esc(l)}"></option>`).join("")}</datalist></div>
          <div class="field-group"><label for="poaRegInp">नोंदणी / नोटरी क्र.</label><input type="text" id="poaRegInp" placeholder="ऑटो-स्कॅन किंवा लिहा" /></div>
        </div>
        <div class="grid-2">
          <div class="field-group"><label for="poaPrincipalInp">मुखत्यार देणार (Principal)</label><input type="text" id="poaPrincipalInp" placeholder="उदा. Radhabai Gadge" /></div>
          <div class="field-group"><label for="poaHolderInp">POA धारक (Attorney)</label><input type="text" id="poaHolderInp" placeholder="उदा. Sandip Gadge" /></div>
        </div>
        <label style="display:flex;align-items:center;gap:6px;font-size:.75rem;color:#cbd5e1;margin-bottom:8px;cursor:pointer"><input type="checkbox" id="poaAppendChk" style="width:auto" /> ➕ आधीच्या POA मध्ये ही नवीन पाने पुढे जोडा (Append Pages)</label>
        <button type="button" class="primary" id="poaUploadBtn" style="width:100%;padding:10px;font-weight:800">☁️ Multi-Page Master POA सेव्ह करा</button>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
        <div id="poaListHdr" style="font-size:.82rem;font-weight:700;color:#cbd5e1">सेव्ह केलेले Master POA (${items.length})</div>
        <input id="poaSearchInp" value="${esc(searchQ)}" placeholder="🔍 POA मजकूर / क्र. शोधा..." style="max-width:170px;padding:5px 8px;font-size:.74rem" />
      </div>
      <div id="poaSavedList">${items.length ? items.map((it) => `
        <div style="padding:10px;border-radius:10px;background:rgba(16,185,129,.08);border:1px solid rgba(16,185,129,.28);margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;align-items:center"><div style="font-weight:800;color:#34d399;font-size:.9rem">🪪 ${esc(it.licenseNo)}</div><span class="badge">${it.pageCount || 1} पाने</span></div>
          <div style="font-size:.73rem;color:#cbd5e1">📄 ${esc(it.fileName)} (${Math.max(1, Math.round(it.sizeBytes / 1024))} KB)</div>
          ${it.principalName || it.holderName || it.regNo ? `<div style="font-size:.72rem;color:#94a3b8">${esc([it.principalName ? `देणार: ${it.principalName}` : "", it.holderName ? `धारक: ${it.holderName}` : "", it.regNo ? `Reg: ${it.regNo}` : ""].filter(Boolean).join(" • "))}</div>` : ""}
          <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">
            <button type="button" class="primary xs" data-poa-view="${esc(it.licenseNo)}">👁️ सर्व पाने पहा</button>
            <button type="button" class="sm xs" data-poa-dl="${esc(it.licenseNo)}">🖨️ A4 Print/PDF</button>
            <button type="button" class="xs" data-poa-del="${esc(it.licenseNo)}" style="color:#f87171;border-color:rgba(248,113,113,.35)">🗑️ काढा</button>
          </div>
        </div>
      `).join("") : `<div style="font-size:.78rem;color:#94a3b8;text-align:center;padding:12px">अद्याप कोणताही Power of Attorney जोडलेला नाही.</div>`}</div>
    `);
        const stEl = card.querySelector("#poaStatus");
        const licInp = card.querySelector("#poaLicInp");
        const regInp = card.querySelector("#poaRegInp");
        const prinInp = card.querySelector("#poaPrincipalInp");
        const holdInp = card.querySelector("#poaHolderInp");
        card.querySelector("#poaCloseBtn")?.addEventListener("click", () => closeModal("poaManagerModal"));
        card.querySelector("#poaSearchInp")?.addEventListener("input", (e) => {
            searchQ = e.target.value;
            const qq = searchQ.trim().toLowerCase();
            const filtered = Object.values(_poaIndex).filter((it) => !qq || `${it.licenseNo} ${it.holderName || ""} ${it.principalName || ""} ${it.regNo || ""} ${it.extractedText || ""}`.toLowerCase().includes(qq)).sort((a, b) => a.licenseNo.localeCompare(b.licenseNo));
            const hdr = card.querySelector("#poaListHdr");
            if (hdr)
                hdr.textContent = `सेव्ह केलेले Master POA (${filtered.length})`;
            const host = card.querySelector("#poaSavedList");
            if (host) {
                host.innerHTML = filtered.length ? filtered.map((it) => `<div style="padding:10px;border-radius:10px;background:rgba(16,185,129,.08);border:1px solid rgba(16,185,129,.28);margin-bottom:8px"><div style="display:flex;justify-content:space-between;align-items:center"><div style="font-weight:800;color:#34d399;font-size:.9rem">🪪 ${esc(it.licenseNo)}</div><span class="badge">${it.pageCount || 1} पाने</span></div><div style="font-size:.73rem;color:#cbd5e1">📄 ${esc(it.fileName)} (${Math.max(1, Math.round(it.sizeBytes / 1024))} KB)</div>${it.principalName || it.holderName || it.regNo ? `<div style="font-size:.72rem;color:#94a3b8">${esc([it.principalName ? `देणार: ${it.principalName}` : "", it.holderName ? `धारक: ${it.holderName}` : "", it.regNo ? `Reg: ${it.regNo}` : ""].filter(Boolean).join(" • "))}</div>` : ""}<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap"><button type="button" class="primary xs" data-poa-view="${esc(it.licenseNo)}">👁️ सर्व पाने पहा</button><button type="button" class="sm xs" data-poa-dl="${esc(it.licenseNo)}">🖨️ A4 Print/PDF</button><button type="button" class="xs" data-poa-del="${esc(it.licenseNo)}" style="color:#f87171;border-color:rgba(248,113,113,.35)">🗑️ काढा</button></div></div>`).join("") : `<div style="font-size:.78rem;color:#94a3b8;text-align:center;padding:12px">कोणताही POA सापडला नाही.</div>`;
                host.querySelectorAll("[data-poa-view]").forEach((b) => b.addEventListener("click", () => void viewPoaForLicense(uid, b.getAttribute("data-poa-view") || "", "view")));
                host.querySelectorAll("[data-poa-dl]").forEach((b) => b.addEventListener("click", () => void viewPoaForLicense(uid, b.getAttribute("data-poa-dl") || "", "download")));
                host.querySelectorAll("[data-poa-del]").forEach((b) => b.addEventListener("click", async () => { const lic = b.getAttribute("data-poa-del") || ""; if (!confirm(`${lic} चा Master Power of Attorney काढायचा का?`))
                    return; await deletePoaRecord(uid, lic); showToast(`🗑️ ${lic} चा POA काढला.`, "ok"); render(); }));
            }
        });
        card.querySelector("#poaFileInp")?.addEventListener("change", async (e) => {
            const files = Array.from(e.target.files || []);
            if (!files.length)
                return;
            stagedPages = [];
            stagedText = "";
            stagedName = files[0].name;
            stEl.textContent = `⏳ ${files.length} फाईल स्कॅन व मराठी+English ऑटो-फिल सुरू...`;
            try {
                for (let i = 0; i < files.length; i++) {
                    const f = files[i];
                    if (/\.pdf$/i.test(f.name) || f.type === "application/pdf") {
                        const { text, pageImages } = await runBilingualOcrOnSource(f, (m) => { stEl.textContent = m; });
                        stagedPages.push(...pageImages);
                        stagedText += "\n" + text;
                    }
                    else if (i < 3) {
                        const { text, pageImages } = await runBilingualOcrOnSource(f, (m) => { stEl.textContent = `पान ${i + 1}/${files.length}: ${m}`; });
                        stagedPages.push(...pageImages);
                        stagedText += "\n" + text;
                    }
                    else {
                        stEl.textContent = `📸 पान ${i + 1}/${files.length} HD कॉम्प्रेस होत आहे...`;
                        stagedPages.push((await enhanceImageToCanvas(f, 1280)).previewDataUrl);
                    }
                }
                const ext = extractPoaFieldsFromText(stagedText);
                if (ext.licenseNo && !licInp.value.trim())
                    licInp.value = ext.licenseNo;
                if (ext.regNo && !regInp.value.trim())
                    regInp.value = ext.regNo;
                if (ext.principalName && !prinInp.value.trim())
                    prinInp.value = ext.principalName;
                if (ext.holderName && !holdInp.value.trim())
                    holdInp.value = ext.holderName;
                stEl.textContent = `✅ ${stagedPages.length} पाने तयार! मराठी+English तपशील ऑटो-फिल झाले — आता सेव्ह करा.`;
            }
            catch (err) {
                stEl.textContent = `⚠️ ${err?.message || "स्कॅन करताना अडचण आली."}`;
            }
        });
        card.querySelector("#poaUploadBtn")?.addEventListener("click", async () => {
            const lic = (licInp?.value || "").trim();
            if (!lic) {
                stEl.textContent = "कृपया परवाना क्रमांक टाका.";
                return;
            }
            if (!stagedPages.length) {
                stEl.textContent = "कृपया आधी POA PDF किंवा फोटो निवडा.";
                return;
            }
            stEl.textContent = `☁️ सर्व ${stagedPages.length} पाने Cloud वर सेव्ह होत आहेत...`;
            try {
                const append = Boolean(card.querySelector("#poaAppendChk")?.checked);
                await savePoaPages(uid, lic, stagedPages, { fileName: stagedName || `POA_${lic}.pdf`, holderName: holdInp?.value, principalName: prinInp?.value, regNo: regInp?.value, extractedText: stagedText, append });
                stagedPages = [];
                stagedText = "";
                showToast(`✅ ${canonicalizeLicenseForPoa(lic)} साठी Multi-Page Master POA सेव्ह झाला!`, "ok");
                render();
            }
            catch (err) {
                stEl.textContent = `❌ ${err?.message || "सेव्ह करता आले नाही."}`;
            }
        });
        card.querySelectorAll("[data-poa-view]").forEach((b) => b.addEventListener("click", () => void viewPoaForLicense(uid, b.getAttribute("data-poa-view") || "", "view")));
        card.querySelectorAll("[data-poa-dl]").forEach((b) => b.addEventListener("click", () => void viewPoaForLicense(uid, b.getAttribute("data-poa-dl") || "", "download")));
        card.querySelectorAll("[data-poa-del]").forEach((b) => b.addEventListener("click", async () => {
            const lic = b.getAttribute("data-poa-del") || "";
            if (!confirm(`${lic} चा Master Power of Attorney काढायचा का?`))
                return;
            await deletePoaRecord(uid, lic);
            showToast(`🗑️ ${lic} चा POA काढला.`, "ok");
            render();
        }));
    };
    render();
}
