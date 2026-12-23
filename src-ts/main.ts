import { auth, db, Timestamp, initOfflinePersistence, getUserPaths } from "./core/firebase.js";
import { getState, setState } from "./core/store.js";
import { sha256HexFast } from "./core/wasm-engine.js";
import { openCourtCasesModal } from "./features/cases.js";
import { listCourtCases } from "./data/cases-repo.js";
import { writeAtomicAuditLog } from "./data/account-image.js";
import { showToast } from "./ui/dom-utils.js";

const $ = (id: string) => document.getElementById(id);

function setAuthMsg(msg: string) {
  const el = $("authMsg");
  if (el) el.textContent = msg;
}

function updateNetBadge() {
  const badge = $("netBadge");
  if (!badge) return;
  const online = navigator.onLine;
  badge.textContent = online ? "Online" : "Offline";
  badge.className = online ? "badge paid" : "badge pending";
}

function base64ToUint8(str: string): Uint8Array {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function decryptVyajBackup(parsed: any, passkey: string): Promise<any> {
  const isV17 = Number(parsed.v || 16) >= 17;
  const iter = isV17 ? Number(parsed.iter || 600000) : 150000;
  const encoding = isV17 ? String(parsed.encoding || "raw") : "raw";
  const km = await crypto.subtle.importKey("raw", new TextEncoder().encode(passkey), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: base64ToUint8(parsed.salt) as BufferSource, iterations: iter, hash: "SHA-256" },
    km,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
  const iv = base64ToUint8(parsed.iv) as BufferSource;
  const aad = new TextEncoder().encode(`VyajInfinityX|v17|${iter}|${encoding}|${String(parsed.sha256 || "")}`);
  const params: AesGcmParams = isV17 ? { name: "AES-GCM", iv, additionalData: aad as BufferSource } : { name: "AES-GCM", iv };
  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await crypto.subtle.decrypt(params, key, base64ToUint8(parsed.data) as BufferSource);
  } catch {
    throw new Error("चुकीची Passkey किंवा खराब बॅकअप फाइल.");
  }
  let outBytes = new Uint8Array(plainBuf);
  if (encoding === "gzip") {
    const DS = (globalThis as any).DecompressionStream;
    if (typeof DS !== "function") throw new Error("या ब्राउझरमध्ये gzip समर्थन नाही.");
    const stream = new Blob([outBytes as BlobPart]).stream().pipeThrough(new DS("gzip"));
    outBytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const plainText = new TextDecoder().decode(outBytes);
  if (parsed.sha256) {
    const hash = await sha256HexFast(plainText);
    if (hash !== parsed.sha256) throw new Error("SHA-256 तपासणी अयशस्वी.");
  }
  return JSON.parse(plainText);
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

async function importCasesFromBackupJson(file: File): Promise<void> {
  const user = getState().user;
  if (!user?.uid) { showToast("आधी लॉगिन करा.", "err"); return; }
  const text = await file.text();
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    showToast("अवैध JSON फाइल आहे.", "err");
    return;
  }

  // Encrypted Backup Vault (vyaj-aap) असल्यास Passkey मागून Decrypt करा
  if (parsed && parsed.salt && parsed.iv && parsed.data) {
    const passkey = window.prompt("ही Encrypted Backup फाईल आहे. कृपया तुमची vyaj-aap Backup Passkey टाका:");
    if (!passkey || !passkey.trim()) { showToast("Passkey रद्द केली.", "info"); return; }
    showToast("Backup Decrypt होत आहे...", "info");
    parsed = await decryptVyajBackup(parsed, passkey.trim());
  }

  const root = unpackTimestamps(parsed?.data && typeof parsed.data === "object" ? parsed.data : parsed);
  const cases: any[] = Array.isArray(root?.courtCases)
    ? root.courtCases
    : (Array.isArray(root?.cases)
      ? root.cases
      : (root?.caseData && typeof root.caseData === "object"
        ? [root.caseData]
        : (Array.isArray(root) ? root : [])));
  const docs: Array<{ caseId: string; doc: any }> = Array.isArray(root?.courtDocuments) ? root.courtDocuments : [];

  if (!cases.length) {
    const keys = root && typeof root === "object" ? Object.keys(root).slice(0, 6).join(", ") : typeof root;
    showToast(`या फाइलमध्ये केसेस नाहीत (Keys: ${keys}). कृपया vyaj-aap मधून पूर्ण Encrypted Backup Vault डाउनलोड करा.`, "err");
    return;
  }

  showToast(`${cases.length} केसेस व ${docs.length} डॉक्युमेंट्स इम्पोर्ट सुरू...`, "info");
  const col = getUserPaths(user.uid).courtCases;
  let imported = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of cases) {
    const id = String(row?.id || "").trim();
    if (!id || id.includes("/")) continue;
    try {
      const ref = col.doc(id);
      const snap = await ref.get();
      if (snap.exists) { skipped++; continue; }
      const auditId = crypto.randomUUID();
      const clean: Record<string, any> = {
        ...row,
        id,
        status: row.status === "closed" ? "closed" : "active",
        ledgerEntries: Array.isArray(row.ledgerEntries) ? row.ledgerEntries : [],
        claimAmount: Math.max(0, Number(row.claimAmount || 0) || 0),
        expensesTotal: Math.max(0, Number(row.expensesTotal || 0) || 0),
        recoveredTotal: Math.max(0, Number(row.recoveredTotal || 0) || 0),
        caseRevision: 1,
        caseAuditId: auditId
      };
      await db.runTransaction(async (tx: any) => {
        tx.set(ref, clean);
        writeAtomicAuditLog(tx, user.uid, "CASE_RESTORED", `Imported case: ${clean.borrowerName || id}`, user.email || "", auditId);
      });
      imported++;
    } catch (e: any) {
      console.error("Case import failed:", id, e);
      failed++;
    }
  }

  let docImported = 0;
  for (const entry of docs) {
    const cid = String(entry?.caseId || "").trim();
    const did = String(entry?.doc?.id || "").trim();
    if (!cid || !did || cid.includes("/") || did.includes("/")) continue;
    try {
      const dRef = col.doc(cid).collection("docs").doc(did);
      const dSnap = await dRef.get();
      if (!dSnap.exists) {
        await dRef.set(entry.doc);
        docImported++;
      }
    } catch (e: any) {
      console.error("Doc import failed:", cid, did, e);
    }
  }

  const msg = `इम्पोर्ट पूर्ण: ${imported} केसेस (${skipped} आधीच, ${failed} अयशस्वी), ${docImported} डॉक्युमेंट्स!`;
  showToast(msg, failed > 0 && imported === 0 ? "err" : "ok");
  await openCourtCasesModal();
}

async function exportCasesBackupJson(): Promise<void> {
  const user = getState().user;
  if (!user?.uid) return;
  showToast("Cases बॅकअप तयार होत आहे...", "info");
  const cases = await listCourtCases(user.uid);
  const col = getUserPaths(user.uid).courtCases;
  const courtDocuments: Array<{ caseId: string; doc: any }> = [];
  for (const c of cases) {
    const dSnap = await col.doc(c.id).collection("docs").get();
    dSnap.forEach((d: any) => courtDocuments.push({ caseId: c.id, doc: { id: d.id, ...d.data() } }));
  }
  const payload = {
    format: 4,
    app: "vyaj-cases-app",
    exportedAt: new Date().toISOString(),
    courtCases: cases,
    courtDocuments
  };
  const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `vyaj-cases-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  showToast(`${cases.length} केसेस व ${courtDocuments.length} डॉक्युमेंट्स बॅकअप सेव्ह झाले!`, "ok");
}

function wireEvents() {
  window.addEventListener("online", updateNetBadge);
  window.addEventListener("offline", updateNetBadge);
  updateNetBadge();

  $("emailLoginForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = ($("loginEmail") as HTMLInputElement)?.value.trim();
    const pass = ($("loginPassword") as HTMLInputElement)?.value || "";
    if (!email || !pass) { setAuthMsg("ईमेल व पासवर्ड टाका."); return; }
    setAuthMsg("लॉगिन सुरू आहे...");
    try {
      await auth.signInWithEmailAndPassword(email, pass);
    } catch (err: any) {
      setAuthMsg(err?.message || "लॉगिन अयशस्वी.");
    }
  });

  $("googleLoginBtn")?.addEventListener("click", async () => {
    setAuthMsg("Google Sign-In सुरू आहे...");
    try {
      const provider = new (window as any).firebase.auth.GoogleAuthProvider();
      await auth.signInWithPopup(provider);
    } catch (err: any) {
      setAuthMsg(err?.message || "Google Sign-In अयशस्वी.");
    }
  });

  $("openCasesBtn")?.addEventListener("click", () => { void openCourtCasesModal(); });
  $("exportCasesBtn")?.addEventListener("click", () => {
    exportCasesBackupJson().catch((e: any) => showToast(e?.message || "बॅकअप त्रुटी", "err"));
  });
  $("importCasesBtn")?.addEventListener("click", () => ($("importCasesFile") as HTMLInputElement)?.click());
  $("importCasesFile")?.addEventListener("change", (ev) => {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (f) importCasesFromBackupJson(f).catch((e: any) => showToast(e?.message || "इम्पोर्ट त्रुटी", "err"));
    (ev.target as HTMLInputElement).value = "";
  });
  $("logoutBtn")?.addEventListener("click", () => { void auth.signOut(); });
}

async function boot() {
  await initOfflinePersistence();
  wireEvents();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  auth.onAuthStateChanged(async (u: any) => {
    $("splashScreen")?.classList.add("hidden");
    if (!u) {
      setState({ user: null });
      $("appShell")?.classList.add("hidden");
      $("authScreen")?.classList.remove("hidden");
      return;
    }
    setState({ user: { uid: u.uid, email: u.email, displayName: u.displayName } });
    const emailEl = $("userEmailLabel");
    if (emailEl) emailEl.textContent = u.email || u.uid;
    $("authScreen")?.classList.add("hidden");
    $("appShell")?.classList.remove("hidden");
    await openCourtCasesModal();
  });
}

void boot();
