import { clearGeminiSession } from "../core/pdf-ai-pro.js";
import { auth, getUserPaths } from "../core/firebase.js";
import { getState, setState } from "../core/store.js";
import { esc, fmtDateShort, showToast, openModal, closeModal, openConfirmDialog } from "../ui/dom-utils.js";
function openTitledModal(id, title, bodyHtml, maxWidth = "660px") {
    const modal = openModal(id, `<div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="sm" data-vcp-close="${esc(id)}">✕</button></div>${bodyHtml}`, { maxWidth });
    modal.querySelector(`[data-vcp-close="${id}"]`)?.addEventListener("click", () => closeModal(id));
    return modal;
}
const PIN_KEY_PREFIX = "vcp_pin_v2_";
const BIO_KEY_PREFIX = "vcp_bio_v2_";
const LOCK_MIN_PREFIX = "vcp_lock_min_v2_";
const PROFILE_KEY_PREFIX = "vcp_profile_v2_";
const CRASH_KEY = "vcp_crash_logs_v2";
const SESSION_UNLOCK_KEY = "vcp_session_unlocked";
const LOCKOUT_KEY = "vcp_pin_lockout";
let autoLockTimer = null;
let lastActivityTs = Date.now();
let watcherInstalled = false;
function uidKey(prefix) {
    const uid = getState().user?.uid || "anon";
    return `${prefix}${uid}`;
}
async function hashPin(pin, saltHex) {
    const km = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
    const saltBytes = new Uint8Array(saltHex.match(/.{1,2}/g).map((h) => parseInt(h, 16)));
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: saltBytes, iterations: 150000, hash: "SHA-256" }, km, 256);
    return Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomSaltHex() {
    const arr = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(arr).map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function isPinEnabled() {
    try {
        return Boolean(localStorage.getItem(uidKey(PIN_KEY_PREFIX)));
    }
    catch {
        return false;
    }
}
export function isBiometricEnabled() {
    try {
        return Boolean(localStorage.getItem(uidKey(BIO_KEY_PREFIX)));
    }
    catch {
        return false;
    }
}
export async function isBiometricSupported() {
    try {
        return Boolean(typeof window !== "undefined" &&
            window.PublicKeyCredential &&
            typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === "function" &&
            await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
    }
    catch {
        return false;
    }
}
export function getAutoLockMinutes() {
    try {
        const v = Number(localStorage.getItem(uidKey(LOCK_MIN_PREFIX)) || "3");
        return [1, 3, 5, 10, 0].includes(v) ? v : 3;
    }
    catch {
        return 3;
    }
}
export function isUnlockedInSession() {
    try {
        return sessionStorage.getItem(SESSION_UNLOCK_KEY) === (getState().user?.uid || "");
    }
    catch {
        return false;
    }
}
export function markSessionUnlocked() {
    try {
        const uid = getState().user?.uid || "";
        if (uid)
            sessionStorage.setItem(SESSION_UNLOCK_KEY, uid);
    }
    catch { }
    resetAutoLockTimer();
}
export function lockSessionNow() {
    clearGeminiSession();
    document.querySelectorAll("dialog[open]").forEach(d => d.close());
    try {
        sessionStorage.removeItem(SESSION_UNLOCK_KEY);
    }
    catch { }
    if (isPinEnabled())
        showPinOverlay({ mode: "unlock" });
}
export function resetAutoLockTimer() {
    lastActivityTs = Date.now();
    if (autoLockTimer)
        clearTimeout(autoLockTimer);
    const mins = getAutoLockMinutes();
    if (!isPinEnabled() || mins <= 0 || !getState().user)
        return;
    autoLockTimer = setTimeout(() => {
        if (isPinEnabled() && getState().user)
            lockSessionNow();
    }, mins * 60 * 1000);
}
async function verifyBiometric() {
    try {
        const rawIdB64 = localStorage.getItem(uidKey(BIO_KEY_PREFIX));
        if (!rawIdB64)
            return false;
        const bin = atob(rawIdB64);
        const credId = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++)
            credId[i] = bin.charCodeAt(i);
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const assertion = await navigator.credentials.get({
            publicKey: {
                challenge,
                allowCredentials: [{ id: credId, type: "public-key" }],
                userVerification: "required",
                timeout: 45000
            }
        });
        return Boolean(assertion);
    }
    catch {
        return false;
    }
}
async function registerBiometric() {
    try {
        const user = getState().user;
        if (!user?.uid)
            return false;
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const cred = (await navigator.credentials.create({
            publicKey: {
                challenge,
                rp: { name: "Vyaj Cases Pro" },
                user: {
                    id: new TextEncoder().encode(user.uid.slice(0, 32)),
                    name: user.email || user.uid,
                    displayName: user.displayName || "Vyaj Cases User"
                },
                pubKeyCredParams: [{ alg: -7, type: "public-key" }, { alg: -257, type: "public-key" }],
                authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" },
                timeout: 45000
            }
        }));
        if (!cred?.rawId)
            return false;
        const bytes = new Uint8Array(cred.rawId);
        let bin = "";
        bytes.forEach((b) => { bin += String.fromCharCode(b); });
        localStorage.setItem(uidKey(BIO_KEY_PREFIX), btoa(bin));
        return true;
    }
    catch {
        return false;
    }
}
export function showPinOverlay(opts = {}) {
    if (!isPinEnabled()) {
        opts.onVerified?.();
        return;
    }
    const id = "vcpPinOverlay";
    document.getElementById(id)?.remove();
    const bioOn = isBiometricEnabled();
    const overlay = document.createElement("div");
    overlay.id = id;
    overlay.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(9,10,13,0.97);display:flex;align-items:center;justify-content:center;padding:20px;";
    overlay.innerHTML = `
    <div class="card-box" style="width:100%;max-width:340px;padding:20px;text-align:center;">
      <h3 style="margin:0 0 6px;">🔒 ${esc(opts.title || "Vyaj Cases Pro लॉक")}</h3>
      <p class="muted" style="margin:0 0 14px;font-size:0.82rem;">प्रवेशासाठी तुमचा PIN टाका</p>
      <input type="password" inputmode="numeric" maxlength="6" id="vcpPinInput" placeholder="4-6 अंकी PIN" style="text-align:center;font-size:1.2rem;letter-spacing:6px;margin-bottom:10px;width:100%;" autocomplete="off" />
      <div id="vcpPinErr" class="muted" style="color:#f87171;min-height:18px;font-size:0.78rem;margin-bottom:10px;"></div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        <button type="button" id="vcpPinUnlockBtn" class="primary">अनलॉक करा</button>
        ${bioOn ? `<button type="button" id="vcpBioBtn" class="success">👆 Fingerprint / Face Unlock</button>` : ""}
        ${opts.mode === "confirm" ? `<button type="button" id="vcpPinCancelBtn" class="sm">रद्द करा</button>` : `<button type="button" id="vcpPinLogoutBtn" class="sm">वेगळे खाते लॉगिन करा</button>`}
      </div>
    </div>
  `;
    document.body.appendChild(overlay);
    const inp = overlay.querySelector("#vcpPinInput");
    const errEl = overlay.querySelector("#vcpPinErr");
    setTimeout(() => inp?.focus(), 60);
    const succeed = () => {
        try {
            localStorage.removeItem(LOCKOUT_KEY);
        }
        catch { }
        markSessionUnlocked();
        overlay.remove();
        opts.onVerified?.();
    };
    const tryPin = async () => {
        const lockRaw = JSON.parse(localStorage.getItem(LOCKOUT_KEY) || '{"tries":0,"until":0}');
        if (lockRaw.until && Date.now() < lockRaw.until) {
            const sec = Math.ceil((lockRaw.until - Date.now()) / 1000);
            errEl.textContent = `खूप चुकीचे प्रयत्न! ${sec} सेकंद थांबा.`;
            return;
        }
        const raw = (inp.value || "").trim();
        if (raw.length < 4) {
            errEl.textContent = "किमान 4 अंकी PIN टाका.";
            return;
        }
        const saved = JSON.parse(localStorage.getItem(uidKey(PIN_KEY_PREFIX)) || "null");
        if (!saved?.salt || !saved?.hash) {
            succeed();
            return;
        }
        const digest = await hashPin(raw, saved.salt);
        if (digest === saved.hash) {
            succeed();
        }
        else {
            const tries = Number(lockRaw.tries || 0) + 1;
            const until = tries >= 5 ? Date.now() + 60000 : 0;
            localStorage.setItem(LOCKOUT_KEY, JSON.stringify({ tries: tries >= 5 ? 0 : tries, until }));
            errEl.textContent = until ? "5 चुकीचे प्रयत्न! 60 सेकंद लॉक." : `चुकीचा PIN (${tries}/5)`;
            inp.value = "";
            inp.focus();
        }
    };
    overlay.querySelector("#vcpPinUnlockBtn")?.addEventListener("click", () => { void tryPin(); });
    inp?.addEventListener("keydown", (e) => { if (e.key === "Enter")
        void tryPin(); });
    overlay.querySelector("#vcpBioBtn")?.addEventListener("click", async () => {
        const ok = await verifyBiometric();
        if (ok)
            succeed();
        else
            errEl.textContent = "Biometric पडताळणी रद्द किंवा अयशस्वी.";
    });
    overlay.querySelector("#vcpPinCancelBtn")?.addEventListener("click", () => overlay.remove());
    overlay.querySelector("#vcpPinLogoutBtn")?.addEventListener("click", () => { overlay.remove(); void secureSignOut(); });
}
export function initSecurityWatcher() {
    if (watcherInstalled)
        return;
    watcherInstalled = true;
    let scrollThrottle = 0;
    const bump = () => {
        const now = Date.now();
        if (now - scrollThrottle < 2000)
            return;
        scrollThrottle = now;
        resetAutoLockTimer();
    };
    ["click", "keydown", "touchstart", "scroll"].forEach((ev) => window.addEventListener(ev, bump, { passive: true }));
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && isPinEnabled() && getState().user) {
            const mins = getAutoLockMinutes();
            if (mins > 0 && Date.now() - lastActivityTs >= mins * 60 * 1000) {
                lockSessionNow();
            }
        }
    });
    window.addEventListener("error", (ev) => {
        recordCrash("JS_ERROR", `${ev.message || "Error"} (${ev.filename || ""}:${ev.lineno || 0})`);
    });
    window.addEventListener("unhandledrejection", (ev) => {
        const reason = (ev.reason && (ev.reason.message || String(ev.reason))) || "Unhandled rejection";
        recordCrash("PROMISE_ERR", String(reason));
    });
}
export function recordCrash(kind, msg) {
    try {
        const list = JSON.parse(localStorage.getItem(CRASH_KEY) || "[]");
        list.unshift({ ts: new Date().toISOString(), kind, msg: msg.slice(0, 320) });
        localStorage.setItem(CRASH_KEY, JSON.stringify(list.slice(0, 40)));
    }
    catch { }
}
export async function secureSignOut() {
    try {
        sessionStorage.removeItem(SESSION_UNLOCK_KEY);
    }
    catch { }
    if (autoLockTimer)
        clearTimeout(autoLockTimer);
    await auth.signOut();
    showToast("सुरक्षित लॉगआउट झाले.", "ok");
}
export function loadLocalProfile() {
    try {
        const raw = JSON.parse(localStorage.getItem(uidKey(PROFILE_KEY_PREFIX)) || "{}");
        return {
            bizName: String(raw.bizName || "Vyaj Cases Pro"),
            ownerName: String(raw.ownerName || ""),
            licenseNo: String(raw.licenseNo || ""),
            defaultCourt: String(raw.defaultCourt || ""),
            defaultAdvocate: String(raw.defaultAdvocate || "")
        };
    }
    catch {
        return { bizName: "Vyaj Cases Pro", ownerName: "", licenseNo: "", defaultCourt: "", defaultAdvocate: "" };
    }
}
export async function syncProfileFromCloud() {
    const local = loadLocalProfile();
    const owner = getState().user;
    const uid = owner?.uid;
    if (!uid)
        return local;
    try {
        const snap = await getUserPaths(uid).root.collection("meta").doc("profile").get();
        if (owner !== getState().user)
            return local;
        if (snap.exists) {
            const d = snap.data() || {};
            const merged = {
                bizName: String(d.bizName || local.bizName || "Vyaj Cases Pro"),
                ownerName: String(d.ownerName || local.ownerName || ""),
                licenseNo: String(d.licenseNo || local.licenseNo || ""),
                defaultCourt: String(d.defaultCourt || local.defaultCourt || ""),
                defaultAdvocate: String(d.defaultAdvocate || local.defaultAdvocate || "")
            };
            localStorage.setItem(uidKey(PROFILE_KEY_PREFIX), JSON.stringify(merged));
            setState({ profile: { bizName: merged.bizName, name: merged.ownerName } });
            return merged;
        }
    }
    catch { }
    if (owner !== getState().user)
        return local;
    setState({ profile: { bizName: local.bizName, name: local.ownerName } });
    return local;
}
export function openProfileAndSecurityModal() {
    const p = loadLocalProfile();
    const pinOn = isPinEnabled();
    const bioOn = isBiometricEnabled();
    const mins = getAutoLockMinutes();
    const html = `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <div class="card-box" style="padding:12px;">
        <h4 style="margin:0 0 8px;">👤 व्यवसाय / वकील प्रोफाईल</h4>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <input id="pfBizName" placeholder="फर्म / व्यवसायाचे नाव" value="${esc(p.bizName)}" />
          <input id="pfOwnerName" placeholder="तुमचे पूर्ण नाव" value="${esc(p.ownerName)}" />
          <input id="pfLicense" placeholder="परवाना क्र. (उदा. RBI-1897)" value="${esc(p.licenseNo)}" />
          <input id="pfCourt" placeholder="डिफॉल्ट कोर्टाचे नाव" value="${esc(p.defaultCourt)}" />
          <input id="pfAdv" placeholder="डिफॉल्ट वकिलाचे नाव" value="${esc(p.defaultAdvocate)}" />
          <button type="button" id="pfSaveBtn" class="primary">प्रोफाईल सेव्ह करा</button>
        </div>
      </div>

      <div class="card-box" style="padding:12px;">
        <h4 style="margin:0 0 8px;">🔐 App Lock (PIN + Biometric + Auto-Lock)</h4>
        <div class="muted" style="font-size:0.8rem;margin-bottom:8px;">सध्याची स्थिती: <strong>${pinOn ? "PIN चालू आहे" : "PIN बंद आहे"}</strong>${bioOn ? " • Biometric चालू" : ""}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
          <input type="password" inputmode="numeric" maxlength="6" id="secNewPin" placeholder="नवीन 4-6 अंकी PIN" style="flex:1;min-width:140px;" />
          <button type="button" id="secSetPinBtn" class="success">${pinOn ? "PIN बदला" : "PIN सेट करा"}</button>
          ${pinOn ? `<button type="button" id="secDelPinBtn" class="sm" style="background:#991b1b;color:#fff;">PIN काढून टाका</button>` : ""}
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px;">
          <label class="muted" style="font-size:0.8rem;">Auto-Lock वेळ:</label>
          <select id="secLockMin">
            <option value="1" ${mins === 1 ? "selected" : ""}>1 मिनिट</option>
            <option value="3" ${mins === 3 ? "selected" : ""}>3 मिनिटे</option>
            <option value="5" ${mins === 5 ? "selected" : ""}>5 मिनिटे</option>
            <option value="10" ${mins === 10 ? "selected" : ""}>10 मिनिटे</option>
            <option value="0" ${mins === 0 ? "selected" : ""}>बंद (Manual)</option>
          </select>
          <button type="button" id="secBioToggleBtn" class="sm">${bioOn ? "Biometric बंद करा" : "👆 Fingerprint/Face जोडा"}</button>
        </div>
      </div>
    </div>
  `;
    openTitledModal("vcpProfileSecModal", "प्रोफाईल आणि सुरक्षा लॉक", html);
    const root = document.getElementById("vcpProfileSecModal");
    if (!root)
        return;
    root.querySelector("#pfSaveBtn")?.addEventListener("click", async () => {
        const next = {
            bizName: root.querySelector("#pfBizName").value.trim() || "Vyaj Cases Pro",
            ownerName: root.querySelector("#pfOwnerName").value.trim(),
            licenseNo: root.querySelector("#pfLicense").value.trim(),
            defaultCourt: root.querySelector("#pfCourt").value.trim(),
            defaultAdvocate: root.querySelector("#pfAdv").value.trim()
        };
        localStorage.setItem(uidKey(PROFILE_KEY_PREFIX), JSON.stringify(next));
        setState({ profile: { bizName: next.bizName, name: next.ownerName } });
        const uid = getState().user?.uid;
        if (uid) {
            await getUserPaths(uid).root.collection("meta").doc("profile").set({ ...next, updatedAt: new Date().toISOString() }, { merge: true }).catch(() => { });
        }
        showToast("प्रोफाईल सेव्ह झाले!", "ok");
        closeModal("vcpProfileSecModal");
    });
    root.querySelector("#secSetPinBtn")?.addEventListener("click", async () => {
        const pin = root.querySelector("#secNewPin").value.trim();
        if (!/^\d{4,6}$/.test(pin)) {
            showToast("फक्त 4 ते 6 अंकी PIN टाका.", "err");
            return;
        }
        const salt = randomSaltHex();
        const hash = await hashPin(pin, salt);
        localStorage.setItem(uidKey(PIN_KEY_PREFIX), JSON.stringify({ salt, hash, updatedAt: new Date().toISOString() }));
        markSessionUnlocked();
        showToast("App PIN सुरक्षितपणे सेट झाला!", "ok");
        closeModal("vcpProfileSecModal");
    });
    root.querySelector("#secDelPinBtn")?.addEventListener("click", async () => {
        const ok = await openConfirmDialog({ title: "PIN काढून टाका?", message: "App Lock बंद करायचा का?", confirmText: "हो, बंद करा" });
        if (!ok)
            return;
        localStorage.removeItem(uidKey(PIN_KEY_PREFIX));
        localStorage.removeItem(uidKey(BIO_KEY_PREFIX));
        showToast("PIN लॉक बंद केला.", "ok");
        closeModal("vcpProfileSecModal");
    });
    root.querySelector("#secLockMin")?.addEventListener("change", (ev) => {
        localStorage.setItem(uidKey(LOCK_MIN_PREFIX), ev.target.value);
        resetAutoLockTimer();
        showToast("Auto-Lock वेळ अपडेट झाली.", "ok");
    });
    root.querySelector("#secBioToggleBtn")?.addEventListener("click", async () => {
        if (isBiometricEnabled()) {
            localStorage.removeItem(uidKey(BIO_KEY_PREFIX));
            showToast("Biometric अनलॉक बंद केला.", "ok");
            closeModal("vcpProfileSecModal");
            return;
        }
        if (!isPinEnabled()) {
            showToast("आधी 4-6 अंकी PIN सेट करा.", "err");
            return;
        }
        if (!(await isBiometricSupported())) {
            showToast("या डिव्हाइसवर Biometric उपलब्ध नाही.", "err");
            return;
        }
        const ok = await registerBiometric();
        showToast(ok ? "Fingerprint / Face Unlock जोडले!" : "Biometric सेटअप रद्द झाले.", ok ? "ok" : "err");
        if (ok)
            closeModal("vcpProfileSecModal");
    });
}
export async function openAuditLogModal() {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    showToast("Audit नोंदी लोड होत आहेत...", "info");
    let rows = [];
    try {
        const snap = await getUserPaths(uid).auditLogs.orderBy("ts", "desc").limit(120).get();
        snap.forEach((d) => rows.push({ id: d.id, ...d.data() }));
    }
    catch {
        const snap = await getUserPaths(uid).auditLogs.limit(120).get();
        snap.forEach((d) => rows.push({ id: d.id, ...d.data() }));
        rows.sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")));
    }
    const renderRows = (q = "") => {
        const needle = q.trim().toLowerCase();
        const list = rows.filter((r) => !needle || `${r.action || ""} ${r.detail || r.details || ""} ${r.ts || ""}`.toLowerCase().includes(needle));
        if (!list.length)
            return `<div class="muted" style="padding:16px;text-align:center;">कोणतीही नोंद सापडली नाही.</div>`;
        return list.map((r) => `
      <div class="card-box" style="padding:8px 10px;margin-bottom:6px;">
        <div class="row-between" style="font-size:0.78rem;">
          <span class="badge">${esc(r.action || "EVENT")}</span>
          <span class="muted">${esc(fmtDateShort(String(r.ts || "").slice(0, 10)))} ${esc(String(r.ts || "").slice(11, 16))}</span>
        </div>
        <div style="font-size:0.84rem;margin-top:4px;">${esc(r.detail || r.details || "-")}</div>
      </div>
    `).join("");
    };
    openTitledModal("vcpAuditModal", `Audit Log नोंदवही (${rows.length})`, `
    <input id="vcpAuditSearch" placeholder="शोधा (उदा. CASE_UPDATED, नाव...)" style="width:100%;margin-bottom:10px;" />
    <div id="vcpAuditList" style="max-height:60vh;overflow:auto;">${renderRows()}</div>
  `);
    document.getElementById("vcpAuditSearch")?.addEventListener("input", (ev) => {
        const el = document.getElementById("vcpAuditList");
        if (el)
            el.innerHTML = renderRows(ev.target.value);
    });
}
export function openSystemGuardianModal() {
    const logs = (() => {
        try {
            return JSON.parse(localStorage.getItem(CRASH_KEY) || "[]");
        }
        catch {
            return [];
        }
    })();
    const listHtml = logs.length
        ? logs.map((l) => `
        <div class="card-box" style="padding:8px 10px;margin-bottom:6px;border-left:3px solid #ef4444;">
          <div class="row-between" style="font-size:0.75rem;"><strong>[${esc(l.kind)}]</strong><span class="muted">${esc(l.ts.replace("T", " ").slice(0, 19))}</span></div>
          <div style="font-size:0.78rem;margin-top:4px;word-break:break-word;">${esc(l.msg)}</div>
        </div>`).join("")
        : `<div class="muted" style="padding:16px;text-align:center;">✅ कोणताही Crash किंवा एरर नाही! अ‍ॅप पूर्णपणे सुरक्षित आहे.</div>`;
    openTitledModal("vcpGuardianModal", "🛡️ System Guardian & Crash Monitor", `
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
      <button type="button" id="vcpCopyLogsBtn" class="sm">📋 लॉग कॉपी</button>
      <button type="button" id="vcpClearLogsBtn" class="sm" style="background:#991b1b;color:#fff;">🧹 साफ करा</button>
      <button type="button" id="vcpAutoRepairBtn" class="success">🔧 Auto-Repair (Cache Reset)</button>
    </div>
    <div style="max-height:52vh;overflow:auto;">${listHtml}</div>
  `);
    document.getElementById("vcpCopyLogsBtn")?.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(JSON.stringify(logs, null, 2));
            showToast("लॉग्ज कॉपी झाले.", "ok");
        }
        catch {
            showToast("कॉपी करता आले नाही.", "err");
        }
    });
    document.getElementById("vcpClearLogsBtn")?.addEventListener("click", () => {
        localStorage.removeItem(CRASH_KEY);
        showToast("लॉग्ज साफ झाले.", "ok");
        closeModal("vcpGuardianModal");
    });
    document.getElementById("vcpAutoRepairBtn")?.addEventListener("click", async () => {
        const ok = await openConfirmDialog({
            title: "Auto-Repair सुरू करायचे का?",
            message: "याने फक्त स्थानिक Browser Cache व Service Worker रिसेट होईल. तुमचा क्लाउड डेटा १००% सुरक्षित राहील.",
            confirmText: "हो, रिपेअर करा"
        });
        if (!ok)
            return;
        try {
            if ("caches" in window) {
                const keys = await caches.keys();
                await Promise.all(keys.map((k) => caches.delete(k)));
            }
            if ("serviceWorker" in navigator) {
                const regs = await navigator.serviceWorker.getRegistrations();
                await Promise.all(regs.map((r) => r.unregister()));
            }
        }
        catch { }
        showToast("रिपेअर पूर्ण! पेज रीलोड होत आहे...", "ok");
        setTimeout(() => window.location.reload(), 600);
    });
}
