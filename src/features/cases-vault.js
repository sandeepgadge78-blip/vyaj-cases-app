import { db, Timestamp, getUserPaths } from "../core/firebase.js";
import { getState } from "../core/store.js";
import { sha256HexFast, getWebCrypto } from "../core/wasm-engine.js";
import { restoreFile } from "./case-intake.js";
import { attachmentIds, listCourtCases } from "../data/cases-repo.js";
import { auditCasesIntegrity } from "../data/integrity-engine.js";
import { listRollingBackupsFromIdb, loadRollingBackupFromIdb } from "../data/offline-store.js";
import { getRecentErrors, clearRecentErrors } from "../core/error-monitor.js";
import { getPerfSummary } from "../core/perf-monitor.js";
import { stableJson, writeAtomicAuditLog } from "../data/account-image.js";
import { esc, fmtDateShort, showToast, openModal, closeModal, openConfirmDialog } from "../ui/dom-utils.js";
function openTitledModal(id, title, bodyHtml, maxWidth = "660px") {
    const modal = openModal(id, `<div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="sm" data-vcp-close="${esc(id)}">✕</button></div>${bodyHtml}`, { maxWidth });
    modal.querySelector(`[data-vcp-close="${id}"]`)?.addEventListener("click", () => closeModal(id));
    return modal;
}
const LAST_BKP_KEY_PREFIX = "vcp_last_backup_ts_";
const PBKDF2_ITER_V17 = 600000;
const PBKDF2_ITER_V16 = 150000;
const TRASH_TTL_MS = 30 * 86400000;
function uint8ToBase64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
    }
    return btoa(bin);
}
function base64ToUint8(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++)
        out[i] = bin.charCodeAt(i);
    return out;
}
function buildV17Aad(iter, encoding, sha256) {
    return new TextEncoder().encode(`VyajInfinityX|v17|${iter}|${encoding}|${sha256}`);
}
async function deriveAesKey(passkey, saltBytes, iterations) {
    const wc = await getWebCrypto();
    const km = await wc.subtle.importKey("raw", new TextEncoder().encode(passkey), "PBKDF2", false, ["deriveKey"]);
    return wc.subtle.deriveKey({ name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" }, km, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function encryptCasesBackup(obj, passkey) {
    if (!passkey || passkey.trim().length < 6)
        throw new Error("किमान 6 अक्षरांची Passkey टाका.");
    const plainText = JSON.stringify(obj);
    const rawBytes = new TextEncoder().encode(plainText);
    const sha256 = await sha256HexFast(plainText);
    let packedBytes = rawBytes;
    let encoding = "raw";
    const CS = globalThis.CompressionStream;
    if (typeof CS === "function") {
        try {
            const stream = new Blob([rawBytes]).stream().pipeThrough(new CS("gzip"));
            const gz = new Uint8Array(await new Response(stream).arrayBuffer());
            if (gz.length > 0 && gz.length < rawBytes.length) {
                packedBytes = gz;
                encoding = "gzip";
            }
        }
        catch { }
    }
    const wc = await getWebCrypto();
    const salt = wc.getRandomValues(new Uint8Array(16));
    const iv = wc.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(passkey.trim(), salt, PBKDF2_ITER_V17);
    const aad = buildV17Aad(PBKDF2_ITER_V17, encoding, sha256);
    const cipherBuf = await wc.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, key, packedBytes);
    return {
        sha256,
        jsonString: JSON.stringify({
            v: 17,
            app: "VyajCasesPro",
            kdf: "PBKDF2-SHA256",
            iter: PBKDF2_ITER_V17,
            encoding,
            sha256,
            salt: uint8ToBase64(salt),
            iv: uint8ToBase64(iv),
            data: uint8ToBase64(new Uint8Array(cipherBuf))
        })
    };
}
export async function decryptVyajBackup(parsed, passkey) {
    if (!passkey || passkey.trim().length < 6)
        throw new Error("कृपया योग्य Passkey टाका.");
    const isV17 = Number(parsed.v || 16) >= 17;
    const iter = isV17 ? Number(parsed.iter || PBKDF2_ITER_V17) : PBKDF2_ITER_V16;
    const encoding = isV17 ? String(parsed.encoding || "raw") : "raw";
    const key = await deriveAesKey(passkey.trim(), base64ToUint8(parsed.salt), iter);
    const iv = base64ToUint8(parsed.iv);
    const params = isV17
        ? { name: "AES-GCM", iv, additionalData: buildV17Aad(iter, encoding, String(parsed.sha256 || "")) }
        : { name: "AES-GCM", iv };
    let plainBuf;
    try {
        const wc = await getWebCrypto();
        plainBuf = await wc.subtle.decrypt(params, key, base64ToUint8(parsed.data));
    }
    catch {
        throw new Error("चुकीची Passkey किंवा खराब झालेली बॅकअप फाइल.");
    }
    let outBytes = new Uint8Array(plainBuf);
    if (encoding === "gzip") {
        const DS = globalThis.DecompressionStream;
        if (typeof DS !== "function")
            throw new Error("ब्राउझरमध्ये gzip समर्थन नाही.");
        const stream = new Blob([outBytes]).stream().pipeThrough(new DS("gzip"));
        outBytes = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    const plainText = new TextDecoder().decode(outBytes);
    if (parsed.sha256) {
        const actual = await sha256HexFast(plainText);
        if (actual !== parsed.sha256)
            throw new Error("SHA-256 अखंडता तपासणी अयशस्वी!");
    }
    return JSON.parse(plainText);
}
function packTimestamps(value) {
    if (Array.isArray(value))
        return value.map(packTimestamps);
    if (!value || typeof value !== "object")
        return value;
    const rec = value;
    if (typeof rec.seconds === "number" && typeof rec.nanoseconds === "number" && typeof rec.toDate === "function") {
        return { __vyajTimestamp: [rec.seconds, rec.nanoseconds] };
    }
    return Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, packTimestamps(v)]));
}
function unpackTimestamps(value) {
    if (Array.isArray(value))
        return value.map(unpackTimestamps);
    if (!value || typeof value !== "object")
        return value;
    const obj = value;
    if (Object.prototype.hasOwnProperty.call(obj, "__vyajTimestamp") && Array.isArray(obj.__vyajTimestamp)) {
        const [s, n] = obj.__vyajTimestamp;
        return new Timestamp(s, n);
    }
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, unpackTimestamps(v)]));
}
export function isWeeklyBackupDue() {
    const uid = getState().user?.uid;
    if (!uid)
        return false;
    const last = Number(localStorage.getItem(`${LAST_BKP_KEY_PREFIX}${uid}`) || "0");
    return !last || (Date.now() - last > 7 * 86400000);
}
export function getLastBackupIso() {
    const uid = getState().user?.uid;
    if (!uid)
        return "";
    const last = Number(localStorage.getItem(`${LAST_BKP_KEY_PREFIX}${uid}`) || "0");
    return last ? new Date(last).toISOString().slice(0, 10) : "";
}
function triggerFileDownload(blob, fileName) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function requireOwner(uid) {
    if (!uid || getState().user?.uid !== uid)
        throw Error("Session changed");
}
async function verifyFiles(row, read) {
    for (const key of attachmentIds(row.courtDocs || []))
        if (!await read(key))
            throw Error("Missing document " + key);
    for (const file of row.caseFiles || [])
        await restoreFile(file, read);
}
const allowedMeta = /^(licenseVault|capitalLedger|lic_img_[^/]+)$/;
export async function collectFullCasesSnapshot(uid, includeDocs = true) {
    requireOwner(uid);
    const cases = await listCourtCases(uid);
    const paths = getUserPaths(uid);
    const courtDocuments = [];
    const extra = [], auditHistory = [];
    if (includeDocs) {
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(4, cases.length) }, async () => {
            while (next < cases.length) {
                const c = cases[next++];
                requireOwner(uid);
                const snap = await paths.courtCases.doc(c.id).collection("docs").get({ source: "server" });
                const blobs = new Map();
                for (const d of snap.docs) {
                    const doc = packTimestamps({ ...d.data(), id: d.id });
                    blobs.set(d.id, doc.dataUrl);
                    courtDocuments.push({ caseId: c.id, doc });
                }
                await verifyFiles(c, async (id) => blobs.get(id) || "");
            }
        }));
        const meta = await paths.root.collection("meta").get({ source: "server" });
        for (const d of meta.docs)
            if (allowedMeta.test(d.id))
                extra.push({ id: d.id, data: packTimestamps(d.data()) });
        const history = await paths.auditLogs.get({ source: "server" });
        for (const d of history.docs)
            auditHistory.push({ id: d.id, data: packTimestamps(d.data()) });
        const after = await listCourtCases(uid);
        const revisions = (rows) => rows.map(c => [c.id, c.caseAuditId, c.caseRevision]).sort();
        if (stableJson(revisions(cases)) !== stableJson(revisions(after)))
            throw Error("Cases changed during export. Retry.");
    }
    const pSnap = await paths.root.collection("meta").doc("profile").get({ source: "server" });
    requireOwner(uid);
    return { format: 6, app: "vyaj-cases-app", backupKind: includeDocs ? "full" : "data-only",
        exportedAt: new Date().toISOString(), profile: pSnap.exists ? packTimestamps(pSnap.data()) : null,
        courtCases: packTimestamps(cases), courtDocuments, extra, auditHistory };
}
export async function exportEncryptedCasesBackup(passkey, share = false, includeDocs = true) {
    const uid = getState().user?.uid;
    if (!uid) {
        showToast("आधी लॉगिन करा.", "err");
        return;
    }
    try {
        await navigator.storage?.persist?.();
    }
    catch { }
    showToast(includeDocs ? "Full Encrypted Backup तयार होत आहे..." : "⚡ Fast Data-Only Backup तयार होत आहे...", "info");
    const snapshot = await collectFullCasesSnapshot(uid, includeDocs);
    const { jsonString } = await encryptCasesBackup(snapshot, passkey);
    const tag = includeDocs ? "full" : "data";
    const fileName = `vyaj-cases-vault-${tag}-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = new Blob([jsonString], { type: "application/json" });
    requireOwner(uid);
    const mark = () => { if (includeDocs && getState().user?.uid === uid)
        localStorage.setItem(LAST_BKP_KEY_PREFIX + uid, String(Date.now())); };
    if (share && typeof navigator.share === "function") {
        try {
            const f = new File([blob], fileName, { type: "application/json" });
            if (!navigator.canShare || navigator.canShare({ files: [f] })) {
                await navigator.share({ title: "Vyaj Cases Encrypted Backup", files: [f] });
                mark();
                showToast("Encrypted Backup शेअर झाले!", "ok");
                return;
            }
        }
        catch (e) {
            if (e?.name === "AbortError")
                return;
        }
    }
    requireOwner(uid);
    triggerFileDownload(blob, fileName);
    if (includeDocs && confirm("फाइल डाउनलोड पूर्ण झाल्याची खात्री आहे का?"))
        mark();
    showToast(`✅ ${snapshot.courtCases.length} केसेस${includeDocs ? ` व ${snapshot.courtDocuments.length} PDFs` : " (Data-Only)"} Encrypted Backup डाउनलोड सुरू केले.`, "ok");
}
export async function exportPlainJsonBackup() {
    const uid = getState().user?.uid;
    if (!uid) {
        showToast("आधी लॉगिन करा.", "err");
        return;
    }
    showToast("Plain JSON (Data-Only) तयार होत आहे...", "info");
    const snapshot = await collectFullCasesSnapshot(uid, false);
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
    triggerFileDownload(blob, `vyaj-cases-plain-${new Date().toISOString().slice(0, 10)}.json`);
    showToast(`✅ ${snapshot.courtCases.length} केसेस Plain JSON मध्ये सेव्ह झाल्या!`, "ok");
}
export async function parseBackupFile(file, passkey) {
    const text = await file.text();
    let parsed;
    try {
        parsed = JSON.parse(text);
    }
    catch {
        throw new Error("अवैध JSON फाइल आहे.");
    }
    if (parsed && parsed.salt && parsed.iv && parsed.data) {
        const key = passkey || window.prompt("ही Encrypted Backup फाइल आहे. कृपया Backup Passkey टाका:") || "";
        if (!key.trim())
            throw new Error("Passkey रद्द केली.");
        parsed = await decryptVyajBackup(parsed, key.trim());
    }
    const root = unpackTimestamps(parsed?.data && typeof parsed.data === "object" ? parsed.data : parsed);
    const cases = Array.isArray(root?.courtCases)
        ? root.courtCases
        : (Array.isArray(root?.cases) ? root.cases : (root?.caseData ? [root.caseData] : (Array.isArray(root) ? root : [])));
    const docs = Array.isArray(root?.courtDocuments) ? root.courtDocuments : [];
    const profile = root?.profile && typeof root.profile === "object" ? root.profile : null;
    const extra = Array.isArray(root?.extra) ? root.extra : [];
    if (!cases.length && !extra.length && !profile)
        throw Error("Empty or invalid backup");
    const ids = new Set(), byId = new Map();
    for (const row of cases) {
        if (typeof row?.id !== "string" || !row.id.trim() || row.id.includes("/") || ids.has(row.id))
            throw Error("Invalid or duplicate case ID");
        ids.add(row.id);
        byId.set(row.id, new Map());
    }
    for (const { caseId, doc } of docs) {
        const group = byId.get(caseId);
        if (!group || !doc?.id || typeof doc.id !== "string" || doc.id.includes("/") || group.has(doc.id) || !doc.dataUrl)
            throw Error("Invalid backup document");
        group.set(doc.id, doc);
    }
    if (root?.backupKind === "full")
        for (const row of cases)
            await verifyFiles(row, async (key) => byId.get(row.id)?.get(key)?.dataUrl || "");
    if (extra.some(x => !allowedMeta.test(x.id) || !x.data))
        throw Error("Invalid metadata");
    return { cases, docs, profile, extra, byId };
}
function smartMergeCaseRecords(existing, incoming) {
    const merged = { ...existing };
    for (const [k, v] of Object.entries(incoming)) {
        if (["id", "caseRevision", "caseAuditId", "hearings", "ledgerEntries", "caseFiles", "courtDocs"].includes(k))
            continue;
        const cur = merged[k];
        if ((cur === undefined || cur === null || cur === "" || cur === 0) && v !== undefined && v !== null && v !== "") {
            merged[k] = v;
        }
    }
    const exH = Array.isArray(existing.hearings) ? existing.hearings : [];
    const inH = Array.isArray(incoming.hearings) ? incoming.hearings : [];
    const hSeen = new Set(exH.map((h) => `${h?.date || ""}|${h?.stage || ""}|${h?.orderNote || ""}`));
    merged.hearings = [...exH, ...inH.filter((h) => !hSeen.has(`${h?.date || ""}|${h?.stage || ""}|${h?.orderNote || ""}`))];
    const exL = Array.isArray(existing.ledgerEntries) ? existing.ledgerEntries : [];
    const inL = Array.isArray(incoming.ledgerEntries) ? incoming.ledgerEntries : [];
    const lSeen = new Set(exL.map((l) => l?.id || `${l?.date || ""}|${l?.kind || ""}|${l?.amount || 0}|${l?.note || ""}`));
    merged.ledgerEntries = [...exL, ...inL.filter((l) => !lSeen.has(l?.id || `${l?.date || ""}|${l?.kind || ""}|${l?.amount || 0}|${l?.note || ""}`))];
    if (incoming.nextHearingDate && (!merged.nextHearingDate || String(incoming.nextHearingDate) > String(merged.nextHearingDate))) {
        merged.nextHearingDate = incoming.nextHearingDate;
    }
    return merged;
}
function sanitizeCaseForFirestore(row, id, nextRev, auditId) {
    const clean = {
        ...row,
        id,
        status: row.status === "closed" ? "closed" : "active",
        ledgerEntries: Array.isArray(row.ledgerEntries) ? row.ledgerEntries : [],
        claimAmount: Math.max(0, Number(row.claimAmount || 0) || 0),
        expensesTotal: Math.max(0, Number(row.expensesTotal || 0) || 0),
        recoveredTotal: Math.max(0, Number(row.recoveredTotal || 0) || 0),
        caseRevision: nextRev,
        caseAuditId: auditId,
        updatedAt: new Date().toISOString()
    };
    delete clean.legacyBase;
    return clean;
}
export async function importCasesBackupFile(file, passkey, onDone, mode = "skip") {
    const user = getState().user;
    if (!user?.uid) {
        showToast("आधी लॉगिन करा.", "err");
        return;
    }
    const { cases, docs, profile, extra, byId } = await parseBackupFile(file, passkey);
    requireOwner(user.uid);
    if (!confirm(`केसेस ${cases.length} · भाग ${docs.length} · इतर नोंदी ${extra.length} · ${mode}. पुढे जायचे?`))
        return;
    if (mode === "overwrite") {
        const ok = await openConfirmDialog({
            title: "⚠️ Overwrite Restore खात्री?",
            message: `सध्याच्या केसेस बॅकअपमधील ${cases.length} केसेसने बदलल्या जातील. सुरक्षेसाठी आधी सध्याचा डेटा ऑटो-सेव्ह (Download) होईल. पुढे जायचे का?`,
            confirmText: "हो, सेफ्टी बॅकअप घेऊन Overwrite करा",
            danger: true
        });
        if (!ok)
            return;
        const safety = await collectFullCasesSnapshot(user.uid, true);
        const password = passkey || prompt("सुरक्षा बॅकअपसाठी पासकी") || "";
        const { jsonString } = await encryptCasesBackup(safety, password);
        requireOwner(user.uid);
        triggerFileDownload(new Blob([jsonString], { type: "application/json" }), "vyaj-pre-restore.json");
        if (!confirm("सुरक्षा बॅकअप डाउनलोड झाला आहे का?"))
            return;
    }
    showToast(`${cases.length} केसेस (${mode.toUpperCase()}) व ${docs.length} डॉक्युमेंट्स रिस्टोअर सुरू...`, "info");
    const paths = getUserPaths(user.uid);
    const col = paths.courtCases;
    let created = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;
    let docImported = 0;
    const errors = [];
    for (const row of cases) {
        const id = String(row?.id || "").trim();
        if (!id || id.includes("/"))
            continue;
        try {
            const ref = col.doc(id);
            requireOwner(user.uid);
            const snap = await ref.get({ source: "server" });
            if (snap.exists && mode === "skip") {
                skipped++;
                continue;
            }
            const existing = snap.exists ? (snap.data() || {}) : null;
            const nextRev = existing ? (Number(existing.caseRevision || 0) + 1) : 1;
            const auditId = crypto.randomUUID();
            const baseData = existing && mode === "merge" ? smartMergeCaseRecords(existing, row) : row;
            const clean = sanitizeCaseForFirestore(baseData, id, nextRev, auditId);
            const group = byId.get(id);
            if (existing && mode === "merge") {
                for (const k of ["caseFiles", "courtDocs"]) {
                    const keys = new Set((existing[k] || []).map((v) => v.sha256 || v.id || stableJson(v)));
                    clean[k] = [...(existing[k] || []), ...(row[k] || []).filter((v) => !keys.has(v.sha256 || v.id || stableJson(v)))];
                }
            }
            if ((await paths.root.collection("meta").doc("trash_" + id).get({ source: "server" })).exists)
                throw Error("Restore Recycle Bin first");
            for (const [key, doc] of group) {
                requireOwner(user.uid);
                const dref = ref.collection("docs").doc(key);
                await db.runTransaction(async (tx) => {
                    const old = await tx.get(dref);
                    if (!old.exists)
                        tx.set(dref, doc);
                    else if (old.data().dataUrl !== doc.dataUrl)
                        throw Error("Document conflict");
                });
                if ((await dref.get({ source: "server" })).data()?.dataUrl !== doc.dataUrl)
                    throw Error("Document verification failed");
                docImported++;
            }
            await verifyFiles(clean, async (key) => (await ref.collection("docs").doc(key).get({ source: "server" })).data()?.dataUrl || "");
            await db.runTransaction(async (tx) => {
                const current = await tx.get(ref);
                if (stableJson(current.data() || null) !== stableJson(existing))
                    throw Error("Case changed");
                if ((await tx.get(paths.root.collection("meta").doc("trash_" + id))).exists)
                    throw Error("Recycle Bin conflict");
                requireOwner(user.uid);
                tx.set(ref, clean);
                writeAtomicAuditLog(tx, user.uid, "CASE_RESTORED", `${mode.toUpperCase()} case: ${clean.borrowerName || id}`, user.email || "", auditId);
            });
            if (existing)
                updated++;
            else
                created++;
        }
        catch (e) {
            failed++;
            errors.push(id + " · " + e.message);
        }
    }
    if (!failed)
        for (const { id, data } of [...extra, ...(profile ? [{ id: "profile", data: profile }] : [])]) {
            try {
                const ref = paths.root.collection("meta").doc(id);
                await db.runTransaction(async (tx) => {
                    const old = await tx.get(ref);
                    requireOwner(user.uid);
                    if (!old.exists || mode === "overwrite")
                        tx.set(ref, data);
                    else if (mode === "merge" && id === "profile")
                        tx.set(ref, { ...data, ...old.data() });
                });
            }
            catch (e) {
                errors.push(id + " · " + e.message);
                failed++;
            }
        }
    if (failed)
        throw Error(`Restore incomplete · ${failed} failed · ${errors.slice(0, 3).join(", ")}`);
    showToast(`रिस्टोअर पूर्ण · ${created} नवीन, ${updated} अपडेट, ${skipped} स्किप · ${docImported} भाग`, "ok");
    onDone?.();
}
export function openBackupVaultModal(onRestored) {
    const lastIso = getLastBackupIso();
    const due = isWeeklyBackupDue();
    const html = `
    <div style="display:flex;flex-direction:column;gap:12px;">
      <div class="card-box" style="padding:12px;border-left:3px solid ${due ? "#f59e0b" : "#10b981"};">
        <div style="font-size:0.85rem;">शेवटचा Encrypted Backup: <strong>${lastIso ? esc(fmtDateShort(lastIso)) : "अजून घेतलेला नाही"}</strong></div>
        <div class="muted" style="font-size:0.75rem;margin-top:3px;">PBKDF2 + AES-256-GCM + SHA-256 • केसेस + PDFs + प्रोफाईल सुरक्षित</div>
      </div>

      <div class="card-box" style="padding:12px;">
        <h4 style="margin:0 0 8px;">🔐 नवीन Encrypted Backup घ्या</h4>
        <div style="display:flex;gap:10px;font-size:0.78rem;margin-bottom:8px;flex-wrap:wrap;">
          <label style="display:flex;align-items:center;gap:4px;"><input type="radio" name="vltKind" value="full" checked /> 📦 Full (PDFs सह)</label>
          <label style="display:flex;align-items:center;gap:4px;"><input type="radio" name="vltKind" value="data" /> ⚡ Fast Data-Only (PDFs नाहीत)</label>
        </div>
        <div style="display:flex;gap:6px;margin-bottom:6px;">
          <input type="password" id="vltExpPass" placeholder="Passkey (किमान 6 अक्षरे)" style="flex:1;" />
          <button type="button" id="vltToggleEye" class="sm" title="Passkey पहा/लपवा">👁️</button>
        </div>
        <input type="password" id="vltExpPass2" placeholder="Confirm Passkey (पुन्हा टाका — चूक टाळण्यासाठी)" style="width:100%;margin-bottom:8px;" />
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <button type="button" id="vltExpDlBtn" class="primary" style="flex:1;">⬇️ Download Vault</button>
          <button type="button" id="vltExpShareBtn" class="success" style="flex:1;">📤 WhatsApp / Drive Share</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--border);">
          <button type="button" id="vltPlainJsonBtn" class="sm" style="flex:1;">📄 Plain JSON (Data)</button>
          <button type="button" id="vltCsvBtn" class="sm" style="flex:1;">📊 Excel / CSV Export</button>
        </div>
      </div>

      <div class="card-box" style="padding:12px;">
        <h4 style="margin:0 0 8px;">📥 Backup Restore / Verify Drill (3 Modes)</h4>
        <input type="file" id="vltImpFile" accept="application/json" style="width:100%;margin-bottom:8px;" />
        <input type="password" id="vltImpPass" placeholder="Backup Passkey (Encrypted असल्यास)" style="width:100%;margin-bottom:8px;" />
        <div style="margin-bottom:8px;">
          <label class="muted" style="font-size:0.74rem;display:block;margin-bottom:4px;">Restore पद्धत निवडा:</label>
          <select id="vltRestoreMode" style="width:100%;">
            <option value="skip">🛡️ सुरक्षित (Skip Existing — फक्त नवीन केसेस जोडा)</option>
            <option value="merge">🔗 स्मार्ट मर्ज (Smart Merge — रिकामे फील्ड्स व नवीन तारखा जोडा)</option>
            <option value="overwrite">⚠️ संपूर्ण रिप्लेस (Overwrite — आधी ऑटो सेफ्टी बॅकअप)</option>
          </select>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="vltVerifyBtn" class="sm" style="flex:1;">🧪 Verify Only (Zero-Write)</button>
          <button type="button" id="vltRestoreBtn" class="primary" style="flex:1;">♻️ Restore Cases</button>
        </div>
        <div id="vltStatusMsg" class="muted" style="font-size:0.8rem;margin-top:8px;"></div>
      </div>

      <div class="card-box" style="padding:12px;">
        <h4 style="margin:0 0 8px;">🩺 System Health, Data Integrity व 7-Day Auto-Backup</h4>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <button type="button" id="vltHealthBtn" class="sm" style="flex:1;">🩺 Integrity व Errors तपासा</button>
          <button type="button" id="vltClearErrBtn" class="sm">🧹 Error Log साफ करा</button>
        </div>
        <div id="vltHealthOut" class="muted" style="font-size:0.78rem;margin-bottom:8px;"></div>
        <div id="vltRollingList" class="muted" style="font-size:0.78rem;">⏳ 7-दिवसीय ऑटो-बॅकअप तपासत आहे...</div>
      </div>
    </div>
  `;
    openTitledModal("vcpBackupVaultModal", "🗄️ Encrypted Backup Vault Pro", html);
    const root = document.getElementById("vcpBackupVaultModal");
    if (!root)
        return;
    const statusEl = root.querySelector("#vltStatusMsg");
    const p1 = root.querySelector("#vltExpPass");
    const p2 = root.querySelector("#vltExpPass2");
    root.querySelector("#vltToggleEye")?.addEventListener("click", () => {
        const nextType = p1.type === "password" ? "text" : "password";
        p1.type = nextType;
        p2.type = nextType;
    });
    const doExport = (share) => {
        const pass = p1.value.trim();
        const pass2 = p2.value.trim();
        if (pass.length < 6) {
            showToast("किमान 6 अक्षरांची Passkey टाका.", "err");
            return;
        }
        if (pass !== pass2) {
            showToast("❌ दोन्ही Passkey जुळत नाहीत! पुन्हा तपासा.", "err");
            return;
        }
        const includeDocs = root.querySelector('input[name="vltKind"]:checked')?.value !== "data";
        exportEncryptedCasesBackup(pass, share, includeDocs).catch((e) => showToast(e?.message || "बॅकअप त्रुटी", "err"));
    };
    root.querySelector("#vltExpDlBtn")?.addEventListener("click", () => doExport(false));
    root.querySelector("#vltExpShareBtn")?.addEventListener("click", () => doExport(true));
    root.querySelector("#vltPlainJsonBtn")?.addEventListener("click", () => {
        exportPlainJsonBackup().catch((e) => showToast(e?.message || "JSON त्रुटी", "err"));
    });
    root.querySelector("#vltCsvBtn")?.addEventListener("click", async () => {
        const uid = getState().user?.uid;
        if (!uid)
            return;
        const [cases, tools] = await Promise.all([listCourtCases(uid), import("./cases-tools.js")]);
        tools.downloadCasesCsv(cases);
    });
    root.querySelector("#vltVerifyBtn")?.addEventListener("click", async () => {
        const file = root.querySelector("#vltImpFile").files?.[0];
        const pass = root.querySelector("#vltImpPass").value.trim();
        if (!file) {
            showToast("आधी JSON फाइल निवडा.", "err");
            return;
        }
        statusEl.textContent = "पडताळणी सुरू...";
        try {
            const { cases, docs, profile } = await parseBackupFile(file, pass || undefined);
            statusEl.innerHTML = `<span style="color:#10b981;">✅ बॅकअप तपासला. डेटा-ओन्ली बॅकअपमध्ये मूळ फाइल नसतात. केसेस: <strong>${cases.length}</strong>, PDF डॉक्युमेंट्स: <strong>${docs.length}</strong>${profile ? ", प्रोफाईल: <strong>होय</strong>" : ""} (कोणताही डेटा बदललेला नाही).</span>`;
        }
        catch (e) {
            statusEl.innerHTML = `<span style="color:#f87171;">❌ ${esc(e?.message || "पडताळणी अयशस्वी")}</span>`;
        }
    });
    root.querySelector("#vltRestoreBtn")?.addEventListener("click", async () => {
        const file = root.querySelector("#vltImpFile").files?.[0];
        const pass = root.querySelector("#vltImpPass").value.trim();
        const mode = (root.querySelector("#vltRestoreMode")?.value || "skip");
        if (!file) {
            showToast("आधी JSON फाइल निवडा.", "err");
            return;
        }
        try {
            await importCasesBackupFile(file, pass || undefined, () => {
                closeModal("vcpBackupVaultModal");
                onRestored?.();
            }, mode);
        }
        catch (e) {
            statusEl.innerHTML = `<span style="color:#f87171;">❌ ${esc(e?.message || "रिस्टोअर अयशस्वी")}</span>`;
        }
    });
    const healthOut = root.querySelector("#vltHealthOut");
    const rollingEl = root.querySelector("#vltRollingList");
    root.querySelector("#vltHealthBtn")?.addEventListener("click", async () => {
        const uid = getState().user?.uid;
        if (!uid || !healthOut)
            return;
        healthOut.textContent = "तपासणी सुरू...";
        try {
            const rows = await listCourtCases(uid);
            const rep = auditCasesIntegrity(rows);
            const errs = getRecentErrors().slice(-5);
            const perf = getPerfSummary().slice(0, 4);
            const findingsHtml = rep.findings.slice(0, 8).map((f) => `<div style="margin-top:3px;color:${f.severity === "error" ? "#f87171" : "#fbbf24"};">• [${esc(f.code)}] ${esc(f.borrowerName)}: ${esc(f.detail)}</div>`).join("");
            const errHtml = errs.length ? `<div style="margin-top:6px;"><strong>शेवटचे ${errs.length} Errors:</strong>${errs.map((e) => `<div style="font-size:0.72rem;color:#fca5a5;">${esc(e.at.slice(11, 19))} [${esc(e.source)}] ${esc(e.message)}</div>`).join("")}</div>` : `<div style="margin-top:4px;color:#10b981;">✅ कोणताही crash/error नोंदवलेला नाही.</div>`;
            const perfHtml = perf.length ? `<div style="margin-top:6px;font-size:0.72rem;">⚡ Perf: ${perf.map((p) => `${esc(p.name)} p50=${p.p50Ms}ms`).join(" • ")}</div>` : "";
            healthOut.innerHTML = `<div>केसेस तपासल्या: <strong>${rep.checkedCount}</strong> | त्रुटी: <strong style="color:${rep.errorCount ? "#f87171" : "#10b981"}">${rep.errorCount}</strong> | सूचना: <strong>${rep.warnCount}</strong></div>${findingsHtml}${errHtml}${perfHtml}`;
        }
        catch (e) {
            healthOut.textContent = e?.message || "तपासणी अयशस्वी";
        }
    });
    root.querySelector("#vltClearErrBtn")?.addEventListener("click", () => {
        clearRecentErrors();
        showToast("🧹 Error Log साफ केला.", "ok");
        if (healthOut)
            healthOut.textContent = "✅ Error Log साफ केला.";
    });
    (async () => {
        const uid = getState().user?.uid;
        if (!uid || !rollingEl)
            return;
        const list = await listRollingBackupsFromIdb(uid);
        if (!list.length) {
            rollingEl.textContent = "अजून 7-दिवसीय स्थानिक ऑटो-बॅकअप तयार झालेला नाही (केसेस उघडल्यावर आपोआप तयार होईल).";
            return;
        }
        rollingEl.innerHTML = `<div style="font-weight:700;margin-bottom:4px;">📅 स्थानिक 7-दिवसीय ऑटो-बॅकअप (${list.length}):</div>` + list.map((b) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 0;border-top:1px solid var(--border);"><span>${esc(b.dateIso)} • <strong>${b.caseCount}</strong> केसेस</span><button type="button" class="xs" data-roll-dl="${esc(b.dateIso)}">⬇️ JSON</button></div>`).join("");
        rollingEl.querySelectorAll("[data-roll-dl]").forEach((btn) => btn.addEventListener("click", async () => {
            const dt = btn.getAttribute("data-roll-dl") || "";
            const snapCases = await loadRollingBackupFromIdb(uid, dt);
            if (!snapCases?.length) {
                showToast("स्नॅपशॉट सापडला नाही.", "err");
                return;
            }
            const payload = JSON.stringify({ exportedAt: new Date().toISOString(), source: "rolling_idb_backup", dateIso: dt, cases: snapCases }, null, 2);
            triggerFileDownload(new Blob([payload], { type: "application/json" }), `vyaj-cases-rolling-${dt}.json`);
            showToast(`✅ ${dt} चा ऑटो-बॅकअप डाउनलोड झाला.`, "ok");
        }));
    })().catch(() => { });
}
export async function restoreDeletedCase(tid, deletedAt) {
    const user = getState().user;
    if (!user || !tid.startsWith("trash_") || tid.includes("/"))
        throw Error("Invalid session or archive");
    const paths = getUserPaths(user.uid);
    const metaCol = paths.root.collection("meta");
    const found = (await metaCol.doc(tid).get({ source: "server" })).data();
    const cid = found?.caseData?.id;
    if (!cid || "trash_" + cid !== tid || found.deletedAt !== deletedAt || found.purging)
        throw Error("Archive changed");
    const ref = paths.courtCases.doc(cid);
    const trash = metaCol.doc(tid);
    if (found.docsTruncated)
        throw Error("Legacy backup incomplete. Recover the original files first.");
    if ((await ref.get({ source: "server" })).exists)
        throw Error("A case already exists with this ID");
    for (const doc of found.docs || []) {
        const part = ref.collection("docs").doc(doc.id);
        await db.runTransaction(async (tx) => {
            const old = await tx.get(part);
            if (old.exists && old.data().dataUrl !== doc.data.dataUrl)
                throw Error("Document conflict");
            if (!old.exists)
                tx.set(part, doc.data);
        });
    }
    await verifyFiles(found.caseData, async (key) => (await ref.collection("docs").doc(key).get({ source: "server" })).data()?.dataUrl || "");
    const auditId = crypto.randomUUID();
    const clean = sanitizeCaseForFirestore(found.caseData, cid, 1, auditId);
    await db.runTransaction(async (tx) => {
        const archived = await tx.get(trash);
        if (archived.data()?.deletedAt !== found.deletedAt || archived.data()?.purging || (await tx.get(ref)).exists)
            throw Error("Recycle Bin changed");
        requireOwner(user.uid);
        tx.set(ref, clean);
        tx.delete(trash);
        writeAtomicAuditLog(tx, user.uid, "CASE_RESTORED", cid, user.email || "", auditId);
    });
    return clean;
}
export async function openRecycleBinModal(onRestored) {
    const user = getState().user;
    if (!user?.uid) {
        showToast("आधी लॉगिन करा.", "err");
        return;
    }
    showToast("🗑️ Recycle Bin लोड होत आहे...", "info");
    const paths = getUserPaths(user.uid);
    const metaCol = paths.root.collection("meta");
    const purge = async (tid) => {
        const trash = metaCol.doc(tid);
        const ref = await db.runTransaction(async (tx) => {
            const snap = await tx.get(trash);
            const id = snap.data()?.caseData?.id;
            if (!id || tid !== "trash_" + id)
                throw Error("Invalid archive");
            const target = paths.courtCases.doc(id);
            if ((await tx.get(target)).exists)
                throw Error("Active case exists");
            requireOwner(user.uid);
            tx.update(trash, { purging: true });
            return target;
        });
        for (;;) {
            requireOwner(user.uid);
            const page = await ref.collection("docs").limit(6).get({ source: "server" });
            if (page.empty)
                break;
            const batch = db.batch();
            for (const d of page.docs)
                batch.delete(d.ref);
            await batch.commit();
        }
        await trash.delete();
    };
    const loadTrash = async () => {
        const snap = await metaCol.where("kind", "==", "trash_case").get();
        const now = Date.now();
        const items = [];
        for (const d of snap.docs) {
            const data = d.data() || {};
            const exp = Number(data.expiresAt || (now + TRASH_TTL_MS));
            items.push({
                trashDocId: d.id,
                caseData: data.caseData || {},
                docs: Array.isArray(data.docs) ? data.docs : [],
                deletedAt: String(data.deletedAt || ""),
                expiresAt: exp,
                docsTruncated: Boolean(data.docsTruncated)
            });
        }
        items.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
        return items;
    };
    const render = async () => {
        const items = await loadTrash();
        const listHtml = items.length ? items.map((it) => {
            const c = it.caseData || {};
            const daysLeft = Math.max(0, Math.ceil((it.expiresAt - Date.now()) / 86400000));
            return `
        <div class="card-box" style="padding:10px;margin-bottom:8px;border-left:3px solid #f59e0b;">
          <div class="row-between">
            <strong>${esc(c.borrowerName || c.id || "अज्ञात केस")}</strong>
            <span class="badge pending">${daysLeft} दिवस शिल्लक</span>
          </div>
          <div class="muted" style="font-size:0.76rem;margin:4px 0;">
            ${esc(c.caseNo || c.cnr || "केस क्र. नाही")} • हटवले: ${esc(fmtDateShort(it.deletedAt.slice(0, 10)))}
            ${it.docs.length ? ` • 📎 ${it.docs.length} PDF` : ""}${it.docsTruncated ? " • ⚠️ मोठे PDF वगळले" : ""}
          </div>
          <div style="display:flex;gap:6px;margin-top:6px;">
            <button type="button" class="success sm" style="flex:1;" data-rb-res="${esc(it.trashDocId)}">♻️ परत आणा (Restore)</button>
            <button type="button" class="danger sm" data-rb-del="${esc(it.trashDocId)}">🗑️ कायमचे हटवा</button>
          </div>
        </div>`;
        }).join("") : `<div class="muted" style="padding:20px;text-align:center;">✅ Recycle Bin रिकामा आहे! कोणतीही हटवलेली केस नाही.</div>`;
        openTitledModal("vcpRecycleBinModal", `🗑️ Recycle Bin (${items.length})`, `
      <div class="muted" style="font-size:0.76rem;margin-bottom:10px;">हटवलेल्या केसेस किमान ३० दिवस जतन होतात. कायमचे हटवण्यासाठी पुष्टी आवश्यक आहे.</div>
      ${items.length ? `<button type="button" id="rbEmptyBtn" class="danger sm" style="width:100%;margin-bottom:10px;">🧹 संपूर्ण Recycle Bin रिकामा करा</button>` : ""}
      <div style="max-height:56vh;overflow:auto;">${listHtml}</div>
    `);
        const root = document.getElementById("vcpRecycleBinModal");
        if (!root)
            return;
        root.querySelectorAll("[data-rb-res]").forEach((btn) => btn.addEventListener("click", async () => {
            const tid = btn.getAttribute("data-rb-res") || "";
            const found = items.find((x) => x.trashDocId === tid);
            if (!found)
                return;
            const cid = String(found.caseData?.id || "").trim();
            if (!cid || cid.includes("/")) {
                showToast("अवैध केस आयडी.", "err");
                return;
            }
            try {
                const clean = await restoreDeletedCase(tid, found.deletedAt);
                showToast(`✅ '${clean.borrowerName || cid}' यशस्वीरित्या परत आली!`, "ok");
                onRestored?.();
                await render();
            }
            catch (e) {
                showToast(e?.message || "Restore अयशस्वी", "err");
            }
        }));
        root.querySelectorAll("[data-rb-del]").forEach((btn) => btn.addEventListener("click", async () => {
            const tid = btn.getAttribute("data-rb-del") || "";
            const ok = await openConfirmDialog({ title: "कायमचे हटवायचे का?", message: "ही केस Recycle Bin मधून कायमची हटवली जाईल आणि परत आणता येणार नाही.", confirmText: "हो, कायमचे हटवा", danger: true });
            if (!ok)
                return;
            try {
                await purge(tid);
            }
            catch {
                showToast("Delete incomplete. Retry.", "err");
                return;
            }
            showToast("🗑️ केस कायमची हटवली.", "ok");
            await render();
        }));
        root.querySelector("#rbEmptyBtn")?.addEventListener("click", async () => {
            const ok = await openConfirmDialog({ title: "Recycle Bin रिकामा करायचा का?", message: `सर्व ${items.length} केसेस कायमच्या हटवल्या जातील.`, confirmText: "हो, रिकामा करा", danger: true });
            if (!ok)
                return;
            try {
                for (const it of items)
                    await purge(it.trashDocId);
            }
            catch {
                showToast("Delete incomplete. Retry.", "err");
                await render();
                return;
            }
            showToast("🧹 Recycle Bin रिकामा झाला.", "ok");
            await render();
        });
    };
    await render();
}
