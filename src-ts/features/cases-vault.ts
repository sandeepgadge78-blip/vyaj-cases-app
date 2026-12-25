// Vyaj Cases Pro v2.1 - AES-256-GCM Encrypted Backup Vault (3 Restore Modes, Fast/Full, Profile) & 30-Day Recycle Bin
import { db, Timestamp, getUserPaths } from "../core/firebase.js";
import { getState } from "../core/store.js";
import { sha256HexFast } from "../core/wasm-engine.js";
import { listCourtCases } from "../data/cases-repo.js";
import { writeAtomicAuditLog } from "../data/account-image.js";
import { esc, fmtDateShort, showToast, openModal, closeModal, openConfirmDialog } from "../ui/dom-utils.js";

function openTitledModal(id: string, title: string, bodyHtml: string, maxWidth = "660px"): HTMLElement {
  const modal = openModal(id, `<div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="sm" data-vcp-close="${esc(id)}">✕</button></div>${bodyHtml}`, { maxWidth });
  modal.querySelector(`[data-vcp-close="${id}"]`)?.addEventListener("click", () => closeModal(id));
  return modal;
}

export type RestoreMode = "skip" | "merge" | "overwrite";

const LAST_BKP_KEY_PREFIX = "vcp_last_backup_ts_";
const PBKDF2_ITER_V17 = 600000;
const PBKDF2_ITER_V16 = 150000;
const TRASH_TTL_MS = 30 * 86400000;

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  }
  return btoa(bin);
}

function base64ToUint8(str: string): Uint8Array {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function buildV17Aad(iter: number, encoding: string, sha256: string): Uint8Array {
  return new TextEncoder().encode(`VyajInfinityX|v17|${iter}|${encoding}|${sha256}`);
}

async function deriveAesKey(passkey: string, saltBytes: Uint8Array, iterations: number): Promise<CryptoKey> {
  const km = await crypto.subtle.importKey("raw", new TextEncoder().encode(passkey), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: saltBytes as BufferSource, iterations, hash: "SHA-256" },
    km,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptCasesBackup(obj: unknown, passkey: string): Promise<{ jsonString: string; sha256: string }> {
  if (!passkey || passkey.trim().length < 6) throw new Error("किमान 6 अक्षरांची Passkey टाका.");
  const plainText = JSON.stringify(obj);
  const rawBytes = new TextEncoder().encode(plainText);
  const sha256 = await sha256HexFast(plainText);
  let packedBytes: Uint8Array = rawBytes;
  let encoding: "gzip" | "raw" = "raw";
  const CS = (globalThis as any).CompressionStream;
  if (typeof CS === "function") {
    try {
      const stream = new Blob([rawBytes as BlobPart]).stream().pipeThrough(new CS("gzip"));
      const gz = new Uint8Array(await new Response(stream).arrayBuffer());
      if (gz.length > 0 && gz.length < rawBytes.length) { packedBytes = gz; encoding = "gzip"; }
    } catch {}
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passkey.trim(), salt, PBKDF2_ITER_V17);
  const aad = buildV17Aad(PBKDF2_ITER_V17, encoding, sha256);
  const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad as BufferSource }, key, packedBytes as BufferSource);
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

export async function decryptVyajBackup(parsed: any, passkey: string): Promise<any> {
  if (!passkey || passkey.trim().length < 6) throw new Error("कृपया योग्य Passkey टाका.");
  const isV17 = Number(parsed.v || 16) >= 17;
  const iter = isV17 ? Number(parsed.iter || PBKDF2_ITER_V17) : PBKDF2_ITER_V16;
  const encoding = isV17 ? String(parsed.encoding || "raw") : "raw";
  const key = await deriveAesKey(passkey.trim(), base64ToUint8(parsed.salt), iter);
  const iv = base64ToUint8(parsed.iv) as BufferSource;
  const params: AesGcmParams = isV17
    ? { name: "AES-GCM", iv, additionalData: buildV17Aad(iter, encoding, String(parsed.sha256 || "")) as BufferSource }
    : { name: "AES-GCM", iv };
  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await crypto.subtle.decrypt(params, key, base64ToUint8(parsed.data) as BufferSource);
  } catch {
    throw new Error("चुकीची Passkey किंवा खराब झालेली बॅकअप फाइल.");
  }
  let outBytes = new Uint8Array(plainBuf);
  if (encoding === "gzip") {
    const DS = (globalThis as any).DecompressionStream;
    if (typeof DS !== "function") throw new Error("ब्राउझरमध्ये gzip समर्थन नाही.");
    const stream = new Blob([outBytes as BlobPart]).stream().pipeThrough(new DS("gzip"));
    outBytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const plainText = new TextDecoder().decode(outBytes);
  if (parsed.sha256) {
    const actual = await sha256HexFast(plainText);
    if (actual !== parsed.sha256) throw new Error("SHA-256 अखंडता तपासणी अयशस्वी!");
  }
  return JSON.parse(plainText);
}

function packTimestamps(value: unknown): any {
  if (Array.isArray(value)) return value.map(packTimestamps);
  if (!value || typeof value !== "object") return value;
  const rec = value as any;
  if (typeof rec.seconds === "number" && typeof rec.nanoseconds === "number" && typeof rec.toDate === "function") {
    return { __vyajTimestamp: [rec.seconds, rec.nanoseconds] };
  }
  return Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, packTimestamps(v)]));
}

function unpackTimestamps(value: unknown): any {
  if (Array.isArray(value)) return value.map(unpackTimestamps);
  if (!value || typeof value !== "object") return value;
  const obj = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(obj, "__vyajTimestamp") && Array.isArray(obj.__vyajTimestamp)) {
    const [s, n] = obj.__vyajTimestamp as [number, number];
    return new Timestamp(s, n);
  }
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, unpackTimestamps(v)]));
}

export function isWeeklyBackupDue(): boolean {
  const uid = getState().user?.uid;
  if (!uid) return false;
  const last = Number(localStorage.getItem(`${LAST_BKP_KEY_PREFIX}${uid}`) || "0");
  return !last || (Date.now() - last > 7 * 86400000);
}

export function getLastBackupIso(): string {
  const uid = getState().user?.uid;
  if (!uid) return "";
  const last = Number(localStorage.getItem(`${LAST_BKP_KEY_PREFIX}${uid}`) || "0");
  return last ? new Date(last).toISOString().slice(0, 10) : "";
}

function triggerFileDownload(blob: Blob, fileName: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function collectFullCasesSnapshot(uid: string, includeDocs = true) {
  const cases = await listCourtCases(uid);
  const paths = getUserPaths(uid);
  const courtDocuments: Array<{ caseId: string; doc: any }> = [];
  if (includeDocs) {
    for (const c of cases) {
      const dSnap = await paths.courtCases.doc(c.id).collection("docs").get();
      dSnap.forEach((d: any) => courtDocuments.push({ caseId: c.id, doc: packTimestamps({ id: d.id, ...d.data() }) }));
    }
  }
  let profile: Record<string, any> | null = null;
  try {
    const pSnap = await paths.root.collection("meta").doc("profile").get();
    if (pSnap.exists) profile = packTimestamps(pSnap.data() || {});
  } catch {}
  return {
    format: 5,
    app: "vyaj-cases-app",
    backupKind: includeDocs ? "full" : "data-only",
    exportedAt: new Date().toISOString(),
    profile,
    courtCases: packTimestamps(cases),
    courtDocuments
  };
}

export async function exportEncryptedCasesBackup(passkey: string, share = false, includeDocs = true): Promise<void> {
  const uid = getState().user?.uid;
  if (!uid) { showToast("आधी लॉगिन करा.", "err"); return; }
  try { await navigator.storage?.persist?.(); } catch {}
  showToast(includeDocs ? "Full Encrypted Backup तयार होत आहे..." : "⚡ Fast Data-Only Backup तयार होत आहे...", "info");
  const snapshot = await collectFullCasesSnapshot(uid, includeDocs);
  const { jsonString } = await encryptCasesBackup(snapshot, passkey);
  const tag = includeDocs ? "full" : "data";
  const fileName = `vyaj-cases-vault-${tag}-${new Date().toISOString().slice(0, 10)}.json`;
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
    } catch {}
  }

  triggerFileDownload(blob, fileName);
  showToast(`✅ ${snapshot.courtCases.length} केसेस${includeDocs ? ` व ${snapshot.courtDocuments.length} PDFs` : " (Data-Only)"} Encrypted Backup सेव्ह झाले!`, "ok");
}

export async function exportPlainJsonBackup(): Promise<void> {
  const uid = getState().user?.uid;
  if (!uid) { showToast("आधी लॉगिन करा.", "err"); return; }
  showToast("Plain JSON (Data-Only) तयार होत आहे...", "info");
  const snapshot = await collectFullCasesSnapshot(uid, false);
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
  triggerFileDownload(blob, `vyaj-cases-plain-${new Date().toISOString().slice(0, 10)}.json`);
  showToast(`✅ ${snapshot.courtCases.length} केसेस Plain JSON मध्ये सेव्ह झाल्या!`, "ok");
}

async function parseBackupFile(file: File, passkey?: string): Promise<{ cases: any[]; docs: Array<{ caseId: string; doc: any }>; profile: Record<string, any> | null }> {
  const text = await file.text();
  let parsed: any;
  try { parsed = JSON.parse(text); } catch { throw new Error("अवैध JSON फाइल आहे."); }
  if (parsed && parsed.salt && parsed.iv && parsed.data) {
    const key = passkey || window.prompt("ही Encrypted Backup फाइल आहे. कृपया Backup Passkey टाका:") || "";
    if (!key.trim()) throw new Error("Passkey रद्द केली.");
    parsed = await decryptVyajBackup(parsed, key.trim());
  }
  const root = unpackTimestamps(parsed?.data && typeof parsed.data === "object" ? parsed.data : parsed);
  const cases: any[] = Array.isArray(root?.courtCases)
    ? root.courtCases
    : (Array.isArray(root?.cases) ? root.cases : (root?.caseData ? [root.caseData] : (Array.isArray(root) ? root : [])));
  const docs: Array<{ caseId: string; doc: any }> = Array.isArray(root?.courtDocuments) ? root.courtDocuments : [];
  const profile: Record<string, any> | null = root?.profile && typeof root.profile === "object" ? root.profile : null;
  return { cases, docs, profile };
}

function smartMergeCaseRecords(existing: Record<string, any>, incoming: Record<string, any>): Record<string, any> {
  const merged: Record<string, any> = { ...existing };
  for (const [k, v] of Object.entries(incoming)) {
    if (["id", "caseRevision", "caseAuditId", "hearings", "ledgerEntries", "caseFiles", "courtDocs"].includes(k)) continue;
    const cur = merged[k];
    if ((cur === undefined || cur === null || cur === "" || cur === 0) && v !== undefined && v !== null && v !== "") {
      merged[k] = v;
    }
  }
  const exH = Array.isArray(existing.hearings) ? existing.hearings : [];
  const inH = Array.isArray(incoming.hearings) ? incoming.hearings : [];
  const hSeen = new Set(exH.map((h: any) => `${h?.date || ""}|${h?.stage || ""}|${h?.orderNote || ""}`));
  merged.hearings = [...exH, ...inH.filter((h: any) => !hSeen.has(`${h?.date || ""}|${h?.stage || ""}|${h?.orderNote || ""}`))];

  const exL = Array.isArray(existing.ledgerEntries) ? existing.ledgerEntries : [];
  const inL = Array.isArray(incoming.ledgerEntries) ? incoming.ledgerEntries : [];
  const lSeen = new Set(exL.map((l: any) => l?.id || `${l?.date || ""}|${l?.kind || ""}|${l?.amount || 0}|${l?.note || ""}`));
  merged.ledgerEntries = [...exL, ...inL.filter((l: any) => !lSeen.has(l?.id || `${l?.date || ""}|${l?.kind || ""}|${l?.amount || 0}|${l?.note || ""}`))];

  if (incoming.nextHearingDate && (!merged.nextHearingDate || String(incoming.nextHearingDate) > String(merged.nextHearingDate))) {
    merged.nextHearingDate = incoming.nextHearingDate;
  }
  return merged;
}

function sanitizeCaseForFirestore(row: Record<string, any>, id: string, nextRev: number, auditId: string): Record<string, any> {
  const clean: Record<string, any> = {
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

export async function importCasesBackupFile(
  file: File,
  passkey?: string,
  onDone?: () => void,
  mode: RestoreMode = "skip"
): Promise<void> {
  const user = getState().user;
  if (!user?.uid) { showToast("आधी लॉगिन करा.", "err"); return; }
  const { cases, docs, profile } = await parseBackupFile(file, passkey);
  if (!cases.length) { showToast("या फाइलमध्ये एकही केस सापडली नाही.", "err"); return; }

  if (mode === "overwrite") {
    const ok = await openConfirmDialog({
      title: "⚠️ Overwrite Restore खात्री?",
      message: `सध्याच्या केसेस बॅकअपमधील ${cases.length} केसेसने बदलल्या जातील. सुरक्षेसाठी आधी सध्याचा डेटा ऑटो-सेव्ह (Download) होईल. पुढे जायचे का?`,
      confirmText: "हो, सेफ्टी बॅकअप घेऊन Overwrite करा",
      danger: true
    });
    if (!ok) return;
    try {
      const safety = await collectFullCasesSnapshot(user.uid, false);
      triggerFileDownload(
        new Blob([JSON.stringify(safety)], { type: "application/json" }),
        `vyaj-cases-pre-overwrite-${new Date().toISOString().slice(0, 10)}.json`
      );
    } catch {}
  }

  showToast(`${cases.length} केसेस (${mode.toUpperCase()}) व ${docs.length} डॉक्युमेंट्स रिस्टोअर सुरू...`, "info");
  const paths = getUserPaths(user.uid);
  const col = paths.courtCases;
  let created = 0; let updated = 0; let skipped = 0; let failed = 0;

  for (const row of cases) {
    const id = String(row?.id || "").trim();
    if (!id || id.includes("/")) continue;
    try {
      const ref = col.doc(id);
      const snap = await ref.get();
      if (snap.exists && mode === "skip") { skipped++; continue; }

      const existing = snap.exists ? (snap.data() || {}) : null;
      const nextRev = existing ? (Number(existing.caseRevision || 0) + 1) : 1;
      const auditId = crypto.randomUUID();
      const baseData = existing && mode === "merge" ? smartMergeCaseRecords(existing, row) : row;
      const clean = sanitizeCaseForFirestore(baseData, id, nextRev, auditId);

      await db.runTransaction(async (tx: any) => {
        tx.set(ref, clean);
        writeAtomicAuditLog(tx, user.uid, "CASE_RESTORED", `${mode.toUpperCase()} case: ${clean.borrowerName || id}`, user.email || "", auditId);
      });
      if (existing) updated++; else created++;
    } catch { failed++; }
  }

  let docImported = 0;
  for (const entry of docs) {
    const cid = String(entry?.caseId || "").trim();
    const did = String(entry?.doc?.id || "").trim();
    if (!cid || !did || cid.includes("/") || did.includes("/")) continue;
    try {
      const dRef = col.doc(cid).collection("docs").doc(did);
      if (mode === "overwrite" || !(await dRef.get()).exists) {
        await dRef.set(entry.doc);
        docImported++;
      }
    } catch {}
  }

  if (profile) {
    try {
      await paths.root.collection("meta").doc("profile").set({ ...profile, restoredAt: new Date().toISOString() }, { merge: true });
    } catch {}
  }

  showToast(`✅ रिस्टोअर पूर्ण: ${created} नवीन, ${updated} अपडेट, ${skipped} स्किप, ${failed} अयशस्वी • ${docImported} PDFs!`, (created + updated) > 0 ? "ok" : "info");
  onDone?.();
}

export function openBackupVaultModal(onRestored?: () => void): void {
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
    </div>
  `;

  openTitledModal("vcpBackupVaultModal", "🗄️ Encrypted Backup Vault Pro", html);
  const root = document.getElementById("vcpBackupVaultModal");
  if (!root) return;
  const statusEl = root.querySelector("#vltStatusMsg") as HTMLElement;
  const p1 = root.querySelector("#vltExpPass") as HTMLInputElement;
  const p2 = root.querySelector("#vltExpPass2") as HTMLInputElement;

  root.querySelector("#vltToggleEye")?.addEventListener("click", () => {
    const nextType = p1.type === "password" ? "text" : "password";
    p1.type = nextType;
    p2.type = nextType;
  });

  const doExport = (share: boolean) => {
    const pass = p1.value.trim();
    const pass2 = p2.value.trim();
    if (pass.length < 6) { showToast("किमान 6 अक्षरांची Passkey टाका.", "err"); return; }
    if (pass !== pass2) { showToast("❌ दोन्ही Passkey जुळत नाहीत! पुन्हा तपासा.", "err"); return; }
    const includeDocs = (root.querySelector('input[name="vltKind"]:checked') as HTMLInputElement | null)?.value !== "data";
    exportEncryptedCasesBackup(pass, share, includeDocs).catch((e: any) => showToast(e?.message || "बॅकअप त्रुटी", "err"));
  };
  root.querySelector("#vltExpDlBtn")?.addEventListener("click", () => doExport(false));
  root.querySelector("#vltExpShareBtn")?.addEventListener("click", () => doExport(true));
  root.querySelector("#vltPlainJsonBtn")?.addEventListener("click", () => {
    exportPlainJsonBackup().catch((e: any) => showToast(e?.message || "JSON त्रुटी", "err"));
  });
  root.querySelector("#vltCsvBtn")?.addEventListener("click", async () => {
    const uid = getState().user?.uid;
    if (!uid) return;
    const [cases, tools] = await Promise.all([listCourtCases(uid), import("./cases-tools.js")]);
    tools.downloadCasesCsv(cases);
  });

  root.querySelector("#vltVerifyBtn")?.addEventListener("click", async () => {
    const file = (root.querySelector("#vltImpFile") as HTMLInputElement).files?.[0];
    const pass = (root.querySelector("#vltImpPass") as HTMLInputElement).value.trim();
    if (!file) { showToast("आधी JSON फाइल निवडा.", "err"); return; }
    statusEl.textContent = "पडताळणी सुरू...";
    try {
      const { cases, docs, profile } = await parseBackupFile(file, pass || undefined);
      statusEl.innerHTML = `<span style="color:#10b981;">✅ फाइल १००% वैध आहे! केसेस: <strong>${cases.length}</strong>, PDF डॉक्युमेंट्स: <strong>${docs.length}</strong>${profile ? ", प्रोफाईल: <strong>होय</strong>" : ""} (कोणताही डेटा बदललेला नाही).</span>`;
    } catch (e: any) {
      statusEl.innerHTML = `<span style="color:#f87171;">❌ ${esc(e?.message || "पडताळणी अयशस्वी")}</span>`;
    }
  });

  root.querySelector("#vltRestoreBtn")?.addEventListener("click", async () => {
    const file = (root.querySelector("#vltImpFile") as HTMLInputElement).files?.[0];
    const pass = (root.querySelector("#vltImpPass") as HTMLInputElement).value.trim();
    const mode = ((root.querySelector("#vltRestoreMode") as HTMLSelectElement)?.value || "skip") as RestoreMode;
    if (!file) { showToast("आधी JSON फाइल निवडा.", "err"); return; }
    try {
      await importCasesBackupFile(file, pass || undefined, () => {
        closeModal("vcpBackupVaultModal");
        onRestored?.();
      }, mode);
    } catch (e: any) {
      statusEl.innerHTML = `<span style="color:#f87171;">❌ ${esc(e?.message || "रिस्टोअर अयशस्वी")}</span>`;
    }
  });
}

// ===== 30-Day Soft Delete Recycle Bin (Stored safely in users/{uid}/meta/trash_*) =====
export async function openRecycleBinModal(onRestored?: () => void): Promise<void> {
  const user = getState().user;
  if (!user?.uid) { showToast("आधी लॉगिन करा.", "err"); return; }
  showToast("🗑️ Recycle Bin लोड होत आहे...", "info");
  const paths = getUserPaths(user.uid);
  const metaCol = paths.root.collection("meta");

  const loadTrash = async () => {
    const snap = await metaCol.where("kind", "==", "trash_case").get();
    const now = Date.now();
    const items: Array<{ trashDocId: string; caseData: any; docs: Array<{ id: string; data: any }>; deletedAt: string; expiresAt: number; docsTruncated?: boolean }> = [];
    for (const d of snap.docs) {
      const data = d.data() || {};
      const exp = Number(data.expiresAt || (now + TRASH_TTL_MS));
      if (exp < now) {
        await d.ref.delete().catch(() => {});
        continue;
      }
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
      const daysLeft = Math.max(1, Math.ceil((it.expiresAt - Date.now()) / 86400000));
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
      <div class="muted" style="font-size:0.76rem;margin-bottom:10px;">हटवलेल्या केसेस ३० दिवस येथे सुरक्षित राहतात; त्यानंतर आपोआप कायमच्या निघून जातात.</div>
      ${items.length ? `<button type="button" id="rbEmptyBtn" class="danger sm" style="width:100%;margin-bottom:10px;">🧹 संपूर्ण Recycle Bin रिकामा करा</button>` : ""}
      <div style="max-height:56vh;overflow:auto;">${listHtml}</div>
    `);

    const root = document.getElementById("vcpRecycleBinModal");
    if (!root) return;

    root.querySelectorAll("[data-rb-res]").forEach((btn) => btn.addEventListener("click", async () => {
      const tid = btn.getAttribute("data-rb-res") || "";
      const found = items.find((x) => x.trashDocId === tid);
      if (!found) return;
      const cid = String(found.caseData?.id || "").trim();
      if (!cid || cid.includes("/")) { showToast("अवैध केस आयडी.", "err"); return; }
      try {
        const ref = paths.courtCases.doc(cid);
        const snap = await ref.get();
        const nextRev = snap.exists ? (Number(snap.data()?.caseRevision || 0) + 1) : 1;
        const auditId = crypto.randomUUID();
        const clean = sanitizeCaseForFirestore(found.caseData, cid, nextRev, auditId);
        await db.runTransaction(async (tx: any) => {
          tx.set(ref, clean);
          tx.delete(metaCol.doc(tid));
          writeAtomicAuditLog(tx, user.uid, "CASE_RESTORED", `Restored from Recycle Bin: ${clean.borrowerName || cid}`, user.email || "", auditId);
        });
        for (const docItem of found.docs) {
          if (docItem?.id && docItem?.data) {
            await ref.collection("docs").doc(docItem.id).set(docItem.data).catch(() => {});
          }
        }
        showToast(`✅ '${clean.borrowerName || cid}' यशस्वीरित्या परत आली!`, "ok");
        onRestored?.();
        await render();
      } catch (e: any) {
        showToast(e?.message || "Restore अयशस्वी", "err");
      }
    }));

    root.querySelectorAll("[data-rb-del]").forEach((btn) => btn.addEventListener("click", async () => {
      const tid = btn.getAttribute("data-rb-del") || "";
      const ok = await openConfirmDialog({ title: "कायमचे हटवायचे का?", message: "ही केस Recycle Bin मधून कायमची हटवली जाईल आणि परत आणता येणार नाही.", confirmText: "हो, कायमचे हटवा", danger: true });
      if (!ok) return;
      await metaCol.doc(tid).delete();
      showToast("🗑️ केस कायमची हटवली.", "ok");
      await render();
    }));

    root.querySelector("#rbEmptyBtn")?.addEventListener("click", async () => {
      const ok = await openConfirmDialog({ title: "Recycle Bin रिकामा करायचा का?", message: `सर्व ${items.length} केसेस कायमच्या हटवल्या जातील.`, confirmText: "हो, रिकामा करा", danger: true });
      if (!ok) return;
      await Promise.all(items.map((it) => metaCol.doc(it.trashDocId).delete().catch(() => {})));
      showToast("🧹 Recycle Bin रिकामा झाला.", "ok");
      await render();
    });
  };

  await render();
}
