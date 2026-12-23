import { db, Timestamp, getUserPaths } from "../core/firebase.js";
import { getState } from "../core/store.js";
import { sha256HexFast } from "../core/wasm-engine.js";
import { listCourtCases } from "../data/cases-repo.js";
import { writeAtomicAuditLog } from "../data/account-image.js";
import { esc, fmtDateShort, showToast, openModal, closeModal } from "../ui/dom-utils.js";
function openTitledModal(id, title, bodyHtml, maxWidth = "660px") {
    const modal = openModal(id, `<div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="sm" data-vcp-close="${esc(id)}">✕</button></div>${bodyHtml}`, { maxWidth });
    modal.querySelector(`[data-vcp-close="${id}"]`)?.addEventListener("click", () => closeModal(id));
    return modal;
}
const LAST_BKP_KEY_PREFIX = "vcp_last_backup_ts_";
const PBKDF2_ITER_V17 = 600000;
const PBKDF2_ITER_V16 = 150000;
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
    const km = await crypto.subtle.importKey("raw", new TextEncoder().encode(passkey), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" }, km, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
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
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(passkey.trim(), salt, PBKDF2_ITER_V17);
    const aad = buildV17Aad(PBKDF2_ITER_V17, encoding, sha256);
    const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, key, packedBytes);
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
        plainBuf = await crypto.subtle.decrypt(params, key, base64ToUint8(parsed.data));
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
async function collectFullCasesSnapshot(uid) {
    const cases = await listCourtCases(uid);
    const col = getUserPaths(uid).courtCases;
    const courtDocuments = [];
    for (const c of cases) {
        const dSnap = await col.doc(c.id).collection("docs").get();
        dSnap.forEach((d) => courtDocuments.push({ caseId: c.id, doc: packTimestamps({ id: d.id, ...d.data() }) }));
    }
    return {
        format: 4,
        app: "vyaj-cases-app",
        exportedAt: new Date().toISOString(),
        courtCases: packTimestamps(cases),
        courtDocuments
    };
}
export async function exportEncryptedCasesBackup(passkey, share = false) {
    const uid = getState().user?.uid;
    if (!uid) {
        showToast("आधी लॉगिन करा.", "err");
        return;
    }
    showToast("Encrypted Backup तयार होत आहे...", "info");
    const snapshot = await collectFullCasesSnapshot(uid);
    const { jsonString } = await encryptCasesBackup(snapshot, passkey);
    const fileName = `vyaj-cases-vault-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = new Blob([jsonString], { type: "application/json" });
    localStorage.setItem(`${LAST_BKP_KEY_PREFIX}${uid}`, String(Date.now()));
    if (share && typeof navigator.share === "function") {
        try {
            const f = new File([blob], fileName, { type: "application/json" });
            if (!navigator.canShare || navigator.canShare({ files: [f] })) {
                await navigator.share({ title: "Vyaj Cases Encrypted Backup", files: [f] });
                showToast("Encrypted Backup शेअर झाले!", "ok");
                return;
            }
        }
        catch { }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    showToast(`✅ ${snapshot.courtCases.length} केसेस व ${snapshot.courtDocuments.length} PDFs Encrypted Backup सेव्ह झाले!`, "ok");
}
async function parseBackupFile(file, passkey) {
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
    return { cases, docs };
}
export async function importCasesBackupFile(file, passkey, onDone) {
    const user = getState().user;
    if (!user?.uid) {
        showToast("आधी लॉगिन करा.", "err");
        return;
    }
    const { cases, docs } = await parseBackupFile(file, passkey);
    if (!cases.length) {
        showToast("या फाइलमध्ये एकही केस सापडली नाही.", "err");
        return;
    }
    showToast(`${cases.length} केसेस व ${docs.length} डॉक्युमेंट्स इम्पोर्ट सुरू...`, "info");
    const col = getUserPaths(user.uid).courtCases;
    let imported = 0;
    let skipped = 0;
    let failed = 0;
    for (const row of cases) {
        const id = String(row?.id || "").trim();
        if (!id || id.includes("/"))
            continue;
        try {
            const ref = col.doc(id);
            if ((await ref.get()).exists) {
                skipped++;
                continue;
            }
            const auditId = crypto.randomUUID();
            const clean = {
                ...row, id,
                status: row.status === "closed" ? "closed" : "active",
                ledgerEntries: Array.isArray(row.ledgerEntries) ? row.ledgerEntries : [],
                claimAmount: Math.max(0, Number(row.claimAmount || 0) || 0),
                expensesTotal: Math.max(0, Number(row.expensesTotal || 0) || 0),
                recoveredTotal: Math.max(0, Number(row.recoveredTotal || 0) || 0),
                caseRevision: 1, caseAuditId: auditId
            };
            await db.runTransaction(async (tx) => {
                tx.set(ref, clean);
                writeAtomicAuditLog(tx, user.uid, "CASE_RESTORED", `Imported case: ${clean.borrowerName || id}`, user.email || "", auditId);
            });
            imported++;
        }
        catch {
            failed++;
        }
    }
    let docImported = 0;
    for (const entry of docs) {
        const cid = String(entry?.caseId || "").trim();
        const did = String(entry?.doc?.id || "").trim();
        if (!cid || !did || cid.includes("/") || did.includes("/"))
            continue;
        try {
            const dRef = col.doc(cid).collection("docs").doc(did);
            if (!(await dRef.get()).exists) {
                await dRef.set(entry.doc);
                docImported++;
            }
        }
        catch { }
    }
    showToast(`इम्पोर्ट पूर्ण: ${imported} नवीन केसेस (${skipped} आधीच, ${failed} अयशस्वी), ${docImported} डॉक्युमेंट्स!`, imported > 0 ? "ok" : "info");
    onDone?.();
}
export function openBackupVaultModal(onRestored) {
    const lastIso = getLastBackupIso();
    const due = isWeeklyBackupDue();
    const html = `
    <div style="display:flex;flex-direction:column;gap:12px;">
      <div class="card-box" style="padding:12px;border-left:3px solid ${due ? "#f59e0b" : "#10b981"};">
        <div style="font-size:0.85rem;">शेवटचा Encrypted Backup: <strong>${lastIso ? esc(fmtDateShort(lastIso)) : "अजून घेतलेला नाही"}</strong></div>
        <div class="muted" style="font-size:0.76rem;margin-top:3px;">PBKDF2 + AES-256-GCM + SHA-256 Zero-Knowledge सुरक्षा</div>
      </div>

      <div class="card-box" style="padding:12px;">
        <h4 style="margin:0 0 8px;">🔐 नवीन Encrypted Backup घ्या</h4>
        <input type="password" id="vltExpPass" placeholder="किमान 6 अक्षरांची Passkey टाका" style="width:100%;margin-bottom:8px;" />
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="vltExpDlBtn" class="primary" style="flex:1;">⬇️ Download Vault</button>
          <button type="button" id="vltExpShareBtn" class="success" style="flex:1;">📤 WhatsApp / Drive Share</button>
        </div>
      </div>

      <div class="card-box" style="padding:12px;">
        <h4 style="margin:0 0 8px;">📥 Backup Restore / Verify Drill</h4>
        <input type="file" id="vltImpFile" accept="application/json" style="width:100%;margin-bottom:8px;" />
        <input type="password" id="vltImpPass" placeholder="Backup Passkey (Encrypted असल्यास)" style="width:100%;margin-bottom:8px;" />
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="vltVerifyBtn" class="sm" style="flex:1;">🧪 Verify Only (Zero-Write)</button>
          <button type="button" id="vltRestoreBtn" class="primary" style="flex:1;">♻️ Restore Cases</button>
        </div>
        <div id="vltStatusMsg" class="muted" style="font-size:0.8rem;margin-top:8px;"></div>
      </div>
    </div>
  `;
    openTitledModal("vcpBackupVaultModal", "🗄️ Encrypted Backup Vault", html);
    const root = document.getElementById("vcpBackupVaultModal");
    if (!root)
        return;
    const statusEl = root.querySelector("#vltStatusMsg");
    const doExport = (share) => {
        const pass = root.querySelector("#vltExpPass").value.trim();
        exportEncryptedCasesBackup(pass, share).catch((e) => showToast(e?.message || "बॅकअप त्रुटी", "err"));
    };
    root.querySelector("#vltExpDlBtn")?.addEventListener("click", () => doExport(false));
    root.querySelector("#vltExpShareBtn")?.addEventListener("click", () => doExport(true));
    root.querySelector("#vltVerifyBtn")?.addEventListener("click", async () => {
        const file = root.querySelector("#vltImpFile").files?.[0];
        const pass = root.querySelector("#vltImpPass").value.trim();
        if (!file) {
            showToast("आधी JSON फाइल निवडा.", "err");
            return;
        }
        statusEl.textContent = "पडताळणी सुरू...";
        try {
            const { cases, docs } = await parseBackupFile(file, pass || undefined);
            statusEl.innerHTML = `<span style="color:#10b981;">✅ फाइल १००% वैध आहे! केसेस: <strong>${cases.length}</strong>, PDF डॉक्युमेंट्स: <strong>${docs.length}</strong> (कोणताही डेटा बदललेला नाही).</span>`;
        }
        catch (e) {
            statusEl.innerHTML = `<span style="color:#f87171;">❌ ${esc(e?.message || "पडताळणी अयशस्वी")}</span>`;
        }
    });
    root.querySelector("#vltRestoreBtn")?.addEventListener("click", async () => {
        const file = root.querySelector("#vltImpFile").files?.[0];
        const pass = root.querySelector("#vltImpPass").value.trim();
        if (!file) {
            showToast("आधी JSON फाइल निवडा.", "err");
            return;
        }
        try {
            await importCasesBackupFile(file, pass || undefined, () => {
                closeModal("vcpBackupVaultModal");
                onRestored?.();
            });
        }
        catch (e) {
            statusEl.innerHTML = `<span style="color:#f87171;">❌ ${esc(e?.message || "रिस्टोअर अयशस्वी")}</span>`;
        }
    });
}
