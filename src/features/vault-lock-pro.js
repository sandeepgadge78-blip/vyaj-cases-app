import { db } from "../core/firebase.js";
import { getWebCrypto } from "../core/wasm-engine.js";
import { isNativeAndroid, nativeAuthenticateBiometric } from "../core/native-bridge.js";
import { esc, openModal, closeModal, showToast } from "../ui/dom-utils.js";
const DEFAULT_MODULES = {
    license: true, vasuli: true, books: true, decree: true, docs: true
};
const MODULE_LABELS = {
    license: "🪪 परवाना व Power of Attorney",
    vasuli: "💰 वसुली / पगार कटिंग / कोर्टात जमा",
    books: "📚 Books (संपूर्ण पोर्टफोलिओ हिशोब)",
    decree: "⚖️ Judgment / व्याज व बंद खाते",
    docs: "📄 कागदपत्रे / Smart PDF / Export"
};
const PRESET_QUESTIONS = [
    "तुमच्या आईचे माहेरचे आडनाव काय आहे?",
    "तुमच्या पहिल्या शाळेचे नाव काय आहे?",
    "तुमच्या आवडत्या शहराचे नाव काय आहे?",
    "तुमच्या मुलाचे / जवळच्या व्यक्तीचे टोपणनाव काय आहे?",
    "तुमच्या पहिल्या गाडीचा नंबर काय होता?"
];
let _cfgUid = "";
let _cfgCache = null;
let _unlockedUntil = 0;
let _failedTries = 0;
let _cooldownUntil = 0;
let _autoLockTimer = null;
function randSalt() {
    try {
        if (typeof crypto !== "undefined" && crypto.getRandomValues) {
            const b = new Uint8Array(16);
            crypto.getRandomValues(b);
            return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
        }
    }
    catch { }
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
const VAULT_PBKDF2_ITER = 150000, VAULT_PBKDF2_PREFIX = "pbkdf2$150000$";
function constantTimeEqual(a, b) { if (a.length !== b.length)
    return false; let d = 0; for (let i = 0; i < a.length; i++)
    d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function legacySha256Hex(input) { const wc = await getWebCrypto(); const h = await wc.subtle.digest("SHA-256", new TextEncoder().encode(input)); return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join(""); }
export async function hashVaultSecret(salt, secret) {
    const wc = await getWebCrypto();
    const km = await wc.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveBits"]);
    const bits = await wc.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: VAULT_PBKDF2_ITER, hash: "SHA-256" }, km, 256);
    return `${VAULT_PBKDF2_PREFIX}${Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
export async function verifyVaultSecret(salt, secret, storedHash) {
    if (!storedHash)
        return { ok: false, needsUpgrade: false };
    if (storedHash.startsWith("pbkdf2$")) {
        const iter = Number(storedHash.split("$")[1] || VAULT_PBKDF2_ITER);
        const wc = await getWebCrypto();
        const km = await wc.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveBits"]);
        const bits = await wc.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: iter, hash: "SHA-256" }, km, 256);
        const comp = `pbkdf2$${iter}$${Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
        return { ok: constantTimeEqual(comp, storedHash), needsUpgrade: iter < VAULT_PBKDF2_ITER };
    }
    return { ok: constantTimeEqual(await legacySha256Hex(`${salt}:${secret}`), storedHash), needsUpgrade: true };
}
function normAnswer(s) {
    return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
}
function ensureStealthCss() {
    if (document.getElementById("vcp-vault-stealth-css"))
        return;
    const st = document.createElement("style");
    st.id = "vcp-vault-stealth-css";
    st.textContent = `body.vcp-stealth-locked #courtCasesWorkspace .lf-hero-amt,body.vcp-stealth-locked #courtCasesWorkspace .cc-stat-val,body.vcp-stealth-locked #courtCasesWorkspace .cc-kpi-val,body.vcp-stealth-locked #courtCasesWorkspace #ccMonthlyCutTile b,body.vcp-stealth-locked #courtCasesWorkspace #ccCourtJamaTile b,body.vcp-stealth-locked #courtCasesWorkspace .case-b-card b,body.vcp-stealth-locked #courtCasesWorkspace .meta-box b,body.vcp-privacy-blur #courtCasesWorkspace .lf-hero-amt,body.vcp-privacy-blur #courtCasesWorkspace #ccMonthlyCutTile b,body.vcp-privacy-blur #courtCasesWorkspace #ccCourtJamaTile b,body.vcp-privacy-blur #courtCasesWorkspace .case-b-card b{filter:blur(7px)!important;user-select:none!important;transition:filter .2s ease!important}`;
    document.head.appendChild(st);
}
export function applyVaultStealthUi() {
    ensureStealthCss();
    const locked = Boolean(_cfgCache?.enabled && _cfgCache?.stealthPrivacy && !isVaultUnlocked());
    document.body.classList.toggle("vcp-stealth-locked", locked);
    const btn = document.getElementById("cosVaultLockBtn");
    if (btn) {
        if (!_cfgCache?.enabled) {
            btn.textContent = "🛡️";
            btn.title = "Super Ultra Vault Lock सेट करा";
        }
        else if (isVaultUnlocked()) {
            btn.textContent = "🔓";
            btn.title = "Vault उघडा आहे — लॉक/सेटिंग्जसाठी दाबा";
        }
        else {
            btn.textContent = "🔒";
            btn.title = "Vault लॉक आहे — उघडण्यासाठी दाबा";
        }
    }
}
export function isVaultUnlocked() {
    if (!_cfgCache?.enabled)
        return true;
    return Date.now() < _unlockedUntil;
}
export function resetVaultLockSession() {
    _cfgUid = "";
    _cfgCache = null;
    _unlockedUntil = 0;
    _failedTries = 0;
    _cooldownUntil = 0;
    if (_autoLockTimer)
        clearTimeout(_autoLockTimer);
    _autoLockTimer = null;
    document.body.classList.remove("vcp-stealth-locked", "vcp-privacy-blur");
}
export function lockVaultNow(silent = false) {
    _unlockedUntil = 0;
    if (_autoLockTimer)
        clearTimeout(_autoLockTimer);
    _autoLockTimer = null;
    applyVaultStealthUi();
    if (!silent)
        showToast("🔒 Super Ultra Vault लॉक केले!", "ok");
}
function markUnlocked() {
    const mins = Math.max(1, Number(_cfgCache?.autoLockMinutes || 5));
    _unlockedUntil = Date.now() + mins * 60_000;
    _failedTries = 0;
    if (_autoLockTimer)
        clearTimeout(_autoLockTimer);
    _autoLockTimer = setTimeout(() => { _unlockedUntil = 0; applyVaultStealthUi(); }, mins * 60_000 + 250);
    applyVaultStealthUi();
}
export async function loadVaultLockConfig(uid, force = false) {
    if (!uid)
        return null;
    if (!force && _cfgUid === uid && _cfgCache) {
        applyVaultStealthUi();
        return _cfgCache;
    }
    try {
        const snap = await db.collection("users").doc(uid).collection("meta").doc("vaultLockPro").get();
        _cfgUid = uid;
        if (snap.exists) {
            const d = snap.data() || {};
            _cfgCache = {
                enabled: Boolean(d.enabled),
                pinSalt: String(d.pinSalt || ""),
                pinHash: String(d.pinHash || ""),
                secQuestion: String(d.secQuestion || ""),
                secAnswerSalt: String(d.secAnswerSalt || ""),
                secAnswerHash: String(d.secAnswerHash || ""),
                autoLockMinutes: Math.max(1, Number(d.autoLockMinutes || 5)),
                stealthPrivacy: Boolean(d.stealthPrivacy),
                lockedModules: { ...DEFAULT_MODULES, ...(d.lockedModules || {}) },
                intruderLogs: Array.isArray(d.intruderLogs) ? d.intruderLogs.slice(0, 20) : [],
                updatedAt: String(d.updatedAt || "")
            };
        }
        else {
            _cfgCache = null;
        }
    }
    catch { }
    applyVaultStealthUi();
    return _cfgCache;
}
async function saveVaultLockConfig(uid, cfg) {
    cfg.updatedAt = new Date().toISOString();
    await db.collection("users").doc(uid).collection("meta").doc("vaultLockPro").set(cfg);
    _cfgUid = uid;
    _cfgCache = cfg;
    applyVaultStealthUi();
}
async function logIntruderAttempt(uid, moduleLabel) {
    if (!_cfgCache)
        return;
    const nextLogs = [{ at: new Date().toLocaleString("en-IN"), module: moduleLabel }, ...(_cfgCache.intruderLogs || [])].slice(0, 20);
    _cfgCache = { ..._cfgCache, intruderLogs: nextLogs };
    try {
        await db.collection("users").doc(uid).collection("meta").doc("vaultLockPro").set({ intruderLogs: nextLogs }, { merge: true });
    }
    catch { }
}
export async function requireVaultAccess(uid, moduleKey, onAllowed) {
    const cfg = await loadVaultLockConfig(uid);
    if (!cfg || !cfg.enabled || !cfg.lockedModules[moduleKey] || isVaultUnlocked()) {
        await onAllowed();
        return;
    }
    openVaultUnlockModal(uid, MODULE_LABELS[moduleKey], async () => { await onAllowed(); });
}
export function openVaultUnlockModal(uid, reasonLabel, onSuccess) {
    const cfg = _cfgCache;
    if (!cfg || !cfg.enabled) {
        void onSuccess();
        return;
    }
    const card = openModal("vaultUnlockModal", `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
      <div style="font-weight:800;font-size:1rem;color:#fbbf24">🔒 Super Ultra Vault Lock</div>
      <button type="button" class="sm" id="vuCloseBtn">✕</button>
    </div>
    <div style="font-size:.82rem;color:#cbd5e1;margin-bottom:10px;padding:8px 10px;border-radius:10px;background:rgba(251,191,36,.08);border:1px solid rgba(251,191,36,.25)">
      उघडण्यासाठी पासवर्ड टाका: <b>${esc(reasonLabel)}</b>
    </div>
    <div class="field-group">
      <label for="vuPinInp">Vault पासवर्ड / PIN</label>
      <input type="password" id="vuPinInp" autocomplete="off" placeholder="तुमचा गुप्त पासवर्ड टाका..." style="font-size:1rem;letter-spacing:2px" />
    </div>
    <div id="vuErr" style="color:#f87171;font-size:.78rem;min-height:18px;margin-bottom:8px"></div>
    <button type="button" class="primary" id="vuUnlockBtn" style="width:100%;padding:11px;font-weight:800">🔓 अनलॉक करा</button>
    ${isNativeAndroid() ? `<button type="button" id="vuBioBtn" style="width:100%;margin-top:8px;padding:10px;font-weight:700;border-radius:10px;border:1px solid rgba(96,165,250,.45);background:rgba(59,130,246,.14);color:#93c5fd;cursor:pointer">👆 फिंगरप्रिंट / फेस लॉकने अनलॉक करा</button>` : ""}
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px">
      <button type="button" class="xs" id="vuForgotBtn" style="background:transparent;border:none;color:#60a5fa;text-decoration:underline">🔑 पासवर्ड बदला / विसरलात?</button>
      <span style="font-size:.7rem;color:#94a3b8">PBKDF2-SHA256 (150k)</span>
    </div>
  `);
    const pinInp = card.querySelector("#vuPinInp");
    const errEl = card.querySelector("#vuErr");
    setTimeout(() => pinInp?.focus(), 60);
    card.querySelector("#vuCloseBtn")?.addEventListener("click", () => closeModal("vaultUnlockModal"));
    card.querySelector("#vuForgotBtn")?.addEventListener("click", () => { closeModal("vaultUnlockModal"); openSecurityQuestionResetModal(uid, "change_pin"); });
    const tryUnlock = async () => {
        const now = Date.now();
        if (now < _cooldownUntil) {
            errEl.textContent = `⏳ खूप चुकीचे प्रयत्न! ${Math.ceil((_cooldownUntil - now) / 1000)} सेकंद थांबा.`;
            return;
        }
        const raw = (pinInp?.value || "").trim();
        if (!raw) {
            errEl.textContent = "कृपया पासवर्ड टाका.";
            return;
        }
        const check = await verifyVaultSecret(cfg.pinSalt, raw, cfg.pinHash);
        if (check.ok) {
            if (check.needsUpgrade)
                void hashVaultSecret(cfg.pinSalt, raw).then((u) => saveVaultLockConfig(uid, { ...cfg, pinHash: u })).catch(() => { });
            markUnlocked();
            closeModal("vaultUnlockModal");
            showToast("🔓 Vault अनलॉक झाले!", "ok");
            await onSuccess();
        }
        else {
            _failedTries++;
            void logIntruderAttempt(uid, reasonLabel);
            if (_failedTries >= 5) {
                _cooldownUntil = Date.now() + 30_000;
                _failedTries = 0;
                errEl.textContent = "🚫 ५ वेळा चुकीचा पासवर्ड! ३० सेकंद लॉक केले (Intruder Log नोंदवले).";
            }
            else {
                errEl.textContent = `❌ चुकीचा पासवर्ड! (${5 - _failedTries} प्रयत्न बाकी)`;
            }
            pinInp.value = "";
            pinInp.focus();
        }
    };
    card.querySelector("#vuUnlockBtn")?.addEventListener("click", () => void tryUnlock());
    card.querySelector("#vuBioBtn")?.addEventListener("click", async () => {
        const bio = await nativeAuthenticateBiometric("Vyaj Cases Pro Vault", `अनलॉक करा: ${reasonLabel}`);
        if (bio.ok) {
            markUnlocked();
            closeModal("vaultUnlockModal");
            showToast("🔓 Biometric Vault अनलॉक झाले!", "ok");
            await onSuccess();
        }
        else if (bio.error) {
            errEl.textContent = `⚠️ ${bio.error}`;
        }
    });
    pinInp?.addEventListener("keydown", (e) => { if (e.key === "Enter")
        void tryUnlock(); });
}
export function openSecurityQuestionResetModal(uid, mode) {
    const cfg = _cfgCache;
    if (!cfg)
        return;
    const title = mode === "disable_lock" ? "🔓 लॉक बंद करण्यासाठी पडताळणी" : "🔑 पासवर्ड बदलण्यासाठी गुप्त प्रश्न";
    const card = openModal("vaultSecQModal", `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
      <div style="font-weight:800;font-size:.98rem;color:#60a5fa">${title}</div>
      <button type="button" class="sm" id="vsqCloseBtn">✕</button>
    </div>
    <div style="padding:10px;border-radius:10px;background:rgba(96,165,250,.1);border:1px solid rgba(96,165,250,.28);margin-bottom:10px">
      <div style="font-size:.72rem;color:#93c5fd;margin-bottom:4px">तुमचा गुप्त प्रश्न (Security Question):</div>
      <div style="font-size:.9rem;font-weight:700;color:#f8fafc">${esc(cfg.secQuestion)}</div>
    </div>
    <div class="field-group"><label for="vsqAnsInp">तुमचं अचूक उत्तर टाका *</label><input type="text" id="vsqAnsInp" autocomplete="off" placeholder="गुप्त प्रश्नाचं उत्तर..." /></div>
    ${mode === "change_pin" ? `<div class="field-group"><label for="vsqNewPin">नवीन पासवर्ड / PIN (किमान ४ अक्षरे/अंक) *</label><input type="password" id="vsqNewPin" autocomplete="off" placeholder="नवीन पासवर्ड टाका" /></div><div class="field-group"><label for="vsqNewPin2">नवीन पासवर्ड पुन्हा टाका *</label><input type="password" id="vsqNewPin2" autocomplete="off" placeholder="पुन्हा टाका" /></div>` : ""}
    <div id="vsqErr" style="color:#f87171;font-size:.78rem;min-height:18px;margin-bottom:8px"></div>
    <button type="button" class="primary" id="vsqSaveBtn" style="width:100%;padding:11px;font-weight:800">${mode === "disable_lock" ? "✅ उत्तर तपासा व लॉक बंद करा" : "✅ उत्तर तपासा व नवीन पासवर्ड सेव्ह करा"}</button>
  `);
    const errEl = card.querySelector("#vsqErr");
    card.querySelector("#vsqCloseBtn")?.addEventListener("click", () => closeModal("vaultSecQModal"));
    card.querySelector("#vsqSaveBtn")?.addEventListener("click", async () => {
        const ans = normAnswer(card.querySelector("#vsqAnsInp")?.value || "");
        if (!ans) {
            errEl.textContent = "कृपया गुप्त प्रश्नाचं उत्तर टाका.";
            return;
        }
        const ansCheck = await verifyVaultSecret(cfg.secAnswerSalt, ans, cfg.secAnswerHash);
        if (!ansCheck.ok) {
            void logIntruderAttempt(uid, "Security Question Failed");
            errEl.textContent = "❌ उत्तर चुकलं आहे! अचूक उत्तर दिल्याशिवाय बदल करता येणार नाही.";
            return;
        }
        if (mode === "disable_lock") {
            await saveVaultLockConfig(uid, { ...cfg, enabled: false });
            closeModal("vaultSecQModal");
            showToast("🔓 Super Ultra Vault Lock बंद केले.", "ok");
            return;
        }
        const p1 = (card.querySelector("#vsqNewPin")?.value || "").trim();
        const p2 = (card.querySelector("#vsqNewPin2")?.value || "").trim();
        if (p1.length < 4) {
            errEl.textContent = "पासवर्ड किमान ४ अक्षरे/अंकांचा असावा.";
            return;
        }
        if (p1 !== p2) {
            errEl.textContent = "दोन्ही पासवर्ड जुळत नाहीत.";
            return;
        }
        const newSalt = randSalt();
        await saveVaultLockConfig(uid, { ...cfg, pinSalt: newSalt, pinHash: await hashVaultSecret(newSalt, p1), enabled: true });
        markUnlocked();
        closeModal("vaultSecQModal");
        showToast("✅ नवीन पासवर्ड सुरक्षितपणे बदलला गेला!", "ok");
    });
}
export async function openVaultSecuritySettingsModal(uid) {
    const cfg = await loadVaultLockConfig(uid, true);
    if (cfg && cfg.enabled && !isVaultUnlocked()) {
        openVaultUnlockModal(uid, "🔐 Security Control Panel", () => void openVaultSecuritySettingsModal(uid));
        return;
    }
    if (!cfg || !cfg.enabled) {
        const card = openModal("vaultSetupModal", `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
        <div style="font-weight:800;font-size:1rem;color:#34d399">🛡️ Super Ultra Vault Lock सेटअप</div>
        <button type="button" class="sm" id="vsCloseBtn">✕</button>
      </div>
      <div style="font-size:.8rem;color:#cbd5e1;margin-bottom:10px">पासवर्ड सेट करा — पुढे कधीही पासवर्ड बदलायचा असेल तर आधी तुमचा <b>गुप्त प्रश्न (Security Question)</b> विचारला जाईल.</div>
      <div class="field-group"><label for="vsPin1">नवीन पासवर्ड / PIN (किमान ४ अंक/अक्षरे) *</label><input type="password" id="vsPin1" autocomplete="off" placeholder="उदा. 1234 किंवा तुमचा पासवर्ड" /></div>
      <div class="field-group"><label for="vsPin2">पासवर्ड पुन्हा टाका *</label><input type="password" id="vsPin2" autocomplete="off" placeholder="पुन्हा टाका" /></div>
      <div class="field-group"><label for="vsQSel">गुप्त प्रश्न निवडा (Security Question) *</label><select id="vsQSel">${PRESET_QUESTIONS.map((q) => `<option value="${esc(q)}">${esc(q)}</option>`).join("")}<option value="__custom__">✏️ स्वतःचा वेगळा प्रश्न लिहा...</option></select></div>
      <div class="field-group hidden" id="vsCustomQWrap"><label for="vsCustomQ">तुमचा स्वतःचा गुप्त प्रश्न *</label><input type="text" id="vsCustomQ" placeholder="तुमचा प्रश्न लिहा..." /></div>
      <div class="field-group"><label for="vsAns">गुप्त प्रश्नाचं उत्तर *</label><input type="text" id="vsAns" autocomplete="off" placeholder="अचूक उत्तर लक्षात ठेवा..." /></div>
      <div style="margin:10px 0;padding:10px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1)">
        <div style="font-size:.78rem;font-weight:700;color:#93c5fd;margin-bottom:6px">कोणत्या फीचर्सना लॉक लावायचे?</div>
        ${Object.keys(MODULE_LABELS).map((k) => `<label style="display:flex;align-items:center;gap:8px;font-size:.8rem;margin:5px 0;cursor:pointer"><input type="checkbox" data-vs-mod="${k}" checked style="width:auto" /> ${MODULE_LABELS[k]}</label>`).join("")}
        <label style="display:flex;align-items:center;gap:8px;font-size:.8rem;margin:8px 0 2px;cursor:pointer;color:#fbbf24"><input type="checkbox" id="vsStealthChk" checked style="width:auto" /> 👁️ Stealth Privacy Mode (लॉक असताना सर्व ₹ रकमा लपवा)</label>
      </div>
      <div id="vsErr" style="color:#f87171;font-size:.78rem;min-height:18px;margin-bottom:6px"></div>
      <button type="button" class="primary" id="vsActivateBtn" style="width:100%;padding:11px;font-weight:800">🔒 Super Ultra Lock चालू करा</button>
    `);
        const qSel = card.querySelector("#vsQSel");
        const cWrap = card.querySelector("#vsCustomQWrap");
        const errEl = card.querySelector("#vsErr");
        qSel?.addEventListener("change", () => cWrap?.classList.toggle("hidden", qSel.value !== "__custom__"));
        card.querySelector("#vsCloseBtn")?.addEventListener("click", () => closeModal("vaultSetupModal"));
        card.querySelector("#vsActivateBtn")?.addEventListener("click", async () => {
            const p1 = (card.querySelector("#vsPin1")?.value || "").trim();
            const p2 = (card.querySelector("#vsPin2")?.value || "").trim();
            const q = qSel.value === "__custom__" ? (card.querySelector("#vsCustomQ")?.value || "").trim() : qSel.value;
            const ans = normAnswer(card.querySelector("#vsAns")?.value || "");
            if (p1.length < 4) {
                errEl.textContent = "पासवर्ड किमान ४ अक्षरे/अंकांचा असावा.";
                return;
            }
            if (p1 !== p2) {
                errEl.textContent = "दोन्ही पासवर्ड जुळत नाहीत.";
                return;
            }
            if (q.length < 4) {
                errEl.textContent = "कृपया गुप्त प्रश्न निवडा किंवा लिहा.";
                return;
            }
            if (ans.length < 2) {
                errEl.textContent = "कृपया गुप्त प्रश्नाचं उत्तर टाका.";
                return;
            }
            const mods = { ...DEFAULT_MODULES };
            card.querySelectorAll("[data-vs-mod]").forEach((el) => { const inp = el; mods[inp.getAttribute("data-vs-mod")] = inp.checked; });
            const pinSalt = randSalt(), secAnswerSalt = randSalt();
            await saveVaultLockConfig(uid, {
                enabled: true, pinSalt, pinHash: await hashVaultSecret(pinSalt, p1), secQuestion: q, secAnswerSalt, secAnswerHash: await hashVaultSecret(secAnswerSalt, ans),
                autoLockMinutes: 5, stealthPrivacy: Boolean(card.querySelector("#vsStealthChk")?.checked), lockedModules: mods, intruderLogs: cfg?.intruderLogs || [], updatedAt: new Date().toISOString()
            });
            markUnlocked();
            closeModal("vaultSetupModal");
            showToast("🛡️ Super Ultra Vault Lock यशस्वीरित्या चालू झाले!", "ok");
        });
        return;
    }
    const card = openModal("vaultPanelModal", `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
      <div style="font-weight:800;font-size:1rem;color:#34d399">🔐 Super Ultra Security Panel</div>
      <button type="button" class="sm" id="vpCloseBtn">✕</button>
    </div>
    <div style="display:flex;gap:8px;margin-bottom:12px">
      <button type="button" class="primary" id="vpPanicLockBtn" style="flex:1;background:#dc2626;border-color:#ef4444">🔒 आता लॉक करा</button>
      <button type="button" class="sm" id="vpChangePinBtn" style="flex:1">🔑 पासवर्ड बदला</button>
    </div>
    <div style="padding:10px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);margin-bottom:10px">
      <div style="font-size:.78rem;font-weight:700;color:#93c5fd;margin-bottom:6px">कोणत्या फीचर्सवर लॉक चालू ठेवायचे?</div>
      ${Object.keys(MODULE_LABELS).map((k) => `<label style="display:flex;align-items:center;gap:8px;font-size:.8rem;margin:5px 0;cursor:pointer"><input type="checkbox" data-vp-mod="${k}" ${cfg.lockedModules[k] ? "checked" : ""} style="width:auto" /> ${MODULE_LABELS[k]}</label>`).join("")}
      <label style="display:flex;align-items:center;gap:8px;font-size:.8rem;margin:8px 0 4px;cursor:pointer;color:#fbbf24"><input type="checkbox" id="vpStealthChk" ${cfg.stealthPrivacy ? "checked" : ""} style="width:auto" /> 👁️ Stealth Privacy Mode (लॉक असताना ₹ रकमा लपवा)</label>
      <div class="field-group" style="margin-top:8px"><label for="vpAutoMin">⏱️ ऑटो-लॉक वेळ (मिनिटे)</label><select id="vpAutoMin">${[1, 5, 15, 30].map((m) => `<option value="${m}" ${cfg.autoLockMinutes === m ? "selected" : ""}>${m} मिनिटे</option>`).join("")}</select></div>
      <button type="button" class="primary sm" id="vpSaveCfgBtn" style="width:100%;margin-top:6px">💾 सेटिंग्ज सेव्ह करा</button>
    </div>
    <div style="padding:10px;border-radius:10px;background:rgba(239,68,68,.06);border:1px solid rgba(239,68,68,.2);margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <span style="font-size:.78rem;font-weight:700;color:#fca5a5">🕵️ Intruder Alert Log (${cfg.intruderLogs.length})</span>
        ${cfg.intruderLogs.length ? `<button type="button" class="xs" id="vpClearLogBtn">साफ करा</button>` : ""}
      </div>
      ${cfg.intruderLogs.length ? `<div style="max-height:110px;overflow:auto;font-size:.72rem;color:#fecaca">${cfg.intruderLogs.map((l) => `<div>• ${esc(l.at)} — ${esc(l.module)}</div>`).join("")}</div>` : `<div style="font-size:.74rem;color:#94a3b8">कोणताही चुकीचा प्रयत्न आढळलेला नाही ✅</div>`}
    </div>
    <button type="button" class="xs" id="vpDisableBtn" style="width:100%;color:#f87171;border-color:rgba(248,113,113,.35)">🔓 लॉक पूर्णपणे बंद करा (गुप्त प्रश्न आवश्यक)</button>
  `);
    card.querySelector("#vpCloseBtn")?.addEventListener("click", () => closeModal("vaultPanelModal"));
    card.querySelector("#vpPanicLockBtn")?.addEventListener("click", () => { closeModal("vaultPanelModal"); lockVaultNow(); });
    card.querySelector("#vpChangePinBtn")?.addEventListener("click", () => { closeModal("vaultPanelModal"); openSecurityQuestionResetModal(uid, "change_pin"); });
    card.querySelector("#vpDisableBtn")?.addEventListener("click", () => { closeModal("vaultPanelModal"); openSecurityQuestionResetModal(uid, "disable_lock"); });
    card.querySelector("#vpClearLogBtn")?.addEventListener("click", async () => { await saveVaultLockConfig(uid, { ...cfg, intruderLogs: [] }); closeModal("vaultPanelModal"); showToast("Intruder Log साफ केले.", "ok"); });
    card.querySelector("#vpSaveCfgBtn")?.addEventListener("click", async () => {
        const mods = { ...cfg.lockedModules };
        card.querySelectorAll("[data-vp-mod]").forEach((el) => { const inp = el; mods[inp.getAttribute("data-vp-mod")] = inp.checked; });
        await saveVaultLockConfig(uid, { ...cfg, lockedModules: mods, stealthPrivacy: Boolean(card.querySelector("#vpStealthChk")?.checked), autoLockMinutes: Math.max(1, Number(card.querySelector("#vpAutoMin")?.value || 5)) });
        markUnlocked();
        closeModal("vaultPanelModal");
        showToast("✅ Security सेटिंग्ज सेव्ह झाल्या!", "ok");
    });
}
