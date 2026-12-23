import { auth, db, initOfflinePersistence, getUserPaths } from "./core/firebase.js";
import { getState, setState } from "./core/store.js";
import { openCourtCasesModal } from "./features/cases.js";
import { listCourtCases } from "./data/cases-repo.js";
import { writeAtomicAuditLog } from "./data/account-image.js";
import { showToast } from "./ui/dom-utils.js";
const $ = (id) => document.getElementById(id);
function setAuthMsg(msg) {
    const el = $("authMsg");
    if (el)
        el.textContent = msg;
}
function updateNetBadge() {
    const badge = $("netBadge");
    if (!badge)
        return;
    const online = navigator.onLine;
    badge.textContent = online ? "Online" : "Offline";
    badge.className = online ? "badge paid" : "badge pending";
}
async function importCasesFromBackupJson(file) {
    const user = getState().user;
    if (!user?.uid) {
        showToast("आधी लॉगिन करा.", "err");
        return;
    }
    const text = await file.text();
    const parsed = JSON.parse(text);
    const root = parsed?.data && typeof parsed.data === "object" ? parsed.data : parsed;
    const cases = Array.isArray(root?.courtCases) ? root.courtCases : [];
    const docs = Array.isArray(root?.courtDocuments) ? root.courtDocuments : [];
    if (!cases.length) {
        showToast("या Backup फाइलमध्ये courtCases सापडले नाहीत.", "err");
        return;
    }
    showToast(`${cases.length} केसेस व ${docs.length} डॉक्युमेंट्स इम्पोर्ट सुरू...`, "info");
    const col = getUserPaths(user.uid).courtCases;
    let imported = 0;
    let skipped = 0;
    for (const row of cases) {
        const id = String(row?.id || "").trim();
        if (!id || id.includes("/"))
            continue;
        const ref = col.doc(id);
        const snap = await ref.get();
        if (snap.exists) {
            skipped++;
            continue;
        }
        const auditId = crypto.randomUUID();
        const clean = { ...row, id, caseRevision: 1, caseAuditId: auditId };
        await db.runTransaction(async (tx) => {
            tx.set(ref, clean);
            writeAtomicAuditLog(tx, user.uid, "CASE_RESTORED", `Imported case: ${clean.borrowerName || id}`, user.email || "", auditId);
        });
        imported++;
    }
    let docImported = 0;
    for (const entry of docs) {
        const cid = String(entry?.caseId || "").trim();
        const did = String(entry?.doc?.id || "").trim();
        if (!cid || !did || cid.includes("/") || did.includes("/"))
            continue;
        const dRef = col.doc(cid).collection("docs").doc(did);
        const dSnap = await dRef.get();
        if (!dSnap.exists) {
            await dRef.set(entry.doc);
            docImported++;
        }
    }
    showToast(`इम्पोर्ट पूर्ण: ${imported} केसेस (${skipped} आधीच होत्या), ${docImported} डॉक्युमेंट्स!`, "ok");
    await openCourtCasesModal();
}
async function exportCasesBackupJson() {
    const user = getState().user;
    if (!user?.uid)
        return;
    showToast("Cases बॅकअप तयार होत आहे...", "info");
    const cases = await listCourtCases(user.uid);
    const col = getUserPaths(user.uid).courtCases;
    const courtDocuments = [];
    for (const c of cases) {
        const dSnap = await col.doc(c.id).collection("docs").get();
        dSnap.forEach((d) => courtDocuments.push({ caseId: c.id, doc: { id: d.id, ...d.data() } }));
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
        const email = $("loginEmail")?.value.trim();
        const pass = $("loginPassword")?.value || "";
        if (!email || !pass) {
            setAuthMsg("ईमेल व पासवर्ड टाका.");
            return;
        }
        setAuthMsg("लॉगिन सुरू आहे...");
        try {
            await auth.signInWithEmailAndPassword(email, pass);
        }
        catch (err) {
            setAuthMsg(err?.message || "लॉगिन अयशस्वी.");
        }
    });
    $("googleLoginBtn")?.addEventListener("click", async () => {
        setAuthMsg("Google Sign-In सुरू आहे...");
        try {
            const provider = new window.firebase.auth.GoogleAuthProvider();
            await auth.signInWithPopup(provider);
        }
        catch (err) {
            setAuthMsg(err?.message || "Google Sign-In अयशस्वी.");
        }
    });
    $("openCasesBtn")?.addEventListener("click", () => { void openCourtCasesModal(); });
    $("exportCasesBtn")?.addEventListener("click", () => {
        exportCasesBackupJson().catch((e) => showToast(e?.message || "बॅकअप त्रुटी", "err"));
    });
    $("importCasesBtn")?.addEventListener("click", () => $("importCasesFile")?.click());
    $("importCasesFile")?.addEventListener("change", (ev) => {
        const f = ev.target.files?.[0];
        if (f)
            importCasesFromBackupJson(f).catch((e) => showToast(e?.message || "इम्पोर्ट त्रुटी", "err"));
        ev.target.value = "";
    });
    $("logoutBtn")?.addEventListener("click", () => { void auth.signOut(); });
}
async function boot() {
    await initOfflinePersistence();
    wireEvents();
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("./sw.js").catch(() => { });
    }
    auth.onAuthStateChanged(async (u) => {
        $("splashScreen")?.classList.add("hidden");
        if (!u) {
            setState({ user: null });
            $("appShell")?.classList.add("hidden");
            $("authScreen")?.classList.remove("hidden");
            return;
        }
        setState({ user: { uid: u.uid, email: u.email, displayName: u.displayName } });
        const emailEl = $("userEmailLabel");
        if (emailEl)
            emailEl.textContent = u.email || u.uid;
        $("authScreen")?.classList.add("hidden");
        $("appShell")?.classList.remove("hidden");
        await openCourtCasesModal();
    });
}
void boot();
