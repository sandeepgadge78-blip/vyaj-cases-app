import { db } from "../core/firebase.js";
import { esc, openModal, closeModal, showToast } from "../ui/dom-utils.js";
const LS_KEY_PREFIX = "vcp_master_profile_v1_";
const safeImgSrc = (s) => (typeof s === "string" && /^data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/.test(s) ? s : "");
const EMPTY_PROFILE = {
    appName: "", companyName: "", tagline: "", logoDataUrl: "",
    ownerNameEn: "", ownerNameMr: "", designation: "Proprietor",
    mobile: "", altMobile: "", whatsapp: "", email: "", officeAddress: "", cityPin: "",
    defaultPlaintiff: "", defaultCa: "", licenseNumbers: "", panNo: "", gstOrRegNo: "",
    defaultAdvocateName: "", defaultAdvocateMobile: "", defaultAdvocateBarReg: "", defaultCourtName: "",
    bankName: "", bankAccount: "", bankIfsc: "", upiId: "", signatureDataUrl: "", updatedAt: ""
};
let _profUid = "";
let _profCache = null;
export function resetMasterProfileSession() {
    _profUid = "";
    _profCache = null;
}
export function getCachedMasterProfile() {
    if (_profCache)
        return _profCache;
    try {
        const raw = _profUid ? localStorage.getItem(LS_KEY_PREFIX + _profUid) : null;
        if (raw) {
            _profCache = { ...EMPTY_PROFILE, ...JSON.parse(raw) };
            return _profCache;
        }
    }
    catch { }
    return { ...EMPTY_PROFILE };
}
function persistLocal(p, uid = _profUid) {
    _profCache = p;
    if (uid) {
        try {
            localStorage.setItem(LS_KEY_PREFIX + uid, JSON.stringify(p));
        }
        catch { }
    }
}
export async function loadMasterProfile(uid, force = false) {
    if (!uid)
        return getCachedMasterProfile();
    if (!force && _profUid === uid && _profCache) {
        applyMasterProfileBranding();
        return _profCache;
    }
    try {
        const snap = await db.collection("users").doc(uid).collection("meta").doc("masterProfile").get();
        _profUid = uid;
        if (snap.exists)
            persistLocal({ ...EMPTY_PROFILE, ...(snap.data() || {}) }, uid);
        else
            _profCache = getCachedMasterProfile();
    }
    catch {
        _profCache = getCachedMasterProfile();
    }
    applyMasterProfileBranding();
    return _profCache;
}
async function saveMasterProfile(uid, next) {
    const clean = { ...EMPTY_PROFILE, ...next, updatedAt: new Date().toISOString() };
    persistLocal(clean);
    if (uid) {
        await db.collection("users").doc(uid).collection("meta").doc("masterProfile").set(clean);
        _profUid = uid;
    }
    applyMasterProfileBranding();
}
export function applyMasterProfileBranding() {
    const p = getCachedMasterProfile();
    const appTitle = (p.appName || "").trim();
    if (appTitle) {
        document.title = appTitle;
        const brand = document.getElementById("brandTitleText");
        if (brand)
            brand.textContent = appTitle;
        const cosTitle = document.querySelector("#courtCasesWorkspace .cos-title");
        if (cosTitle && cosTitle.dataset.vcpBrand !== appTitle) {
            cosTitle.dataset.vcpBrand = appTitle;
            cosTitle.innerHTML = `<span style="color:#60a5fa">⚖️</span> ${esc(appTitle)}`;
        }
    }
}
export function computeProfileCompletion(p) {
    const checks = [p.appName, p.companyName, p.ownerNameEn || p.ownerNameMr, p.mobile, p.officeAddress, p.licenseNumbers, p.defaultPlaintiff, p.defaultAdvocateName, p.defaultCourtName, p.logoDataUrl || p.signatureDataUrl];
    const filled = checks.filter((v) => String(v || "").trim().length > 0).length;
    return { pct: Math.round((filled / checks.length) * 100), filled, total: checks.length };
}
export function renderDrawerProfileCardHtml(email) {
    const p = getCachedMasterProfile();
    const comp = computeProfileCompletion(p);
    const title = p.appName || p.companyName || "Vyaj Cases Pro";
    const owner = p.ownerNameEn || p.ownerNameMr || "तुमचं नाव सेट करा";
    const sub = p.companyName && p.companyName !== title ? p.companyName : (email || "प्रोफाइल अपडेट करा");
    const avatar = safeImgSrc(p.logoDataUrl)
        ? `<img src="${safeImgSrc(p.logoDataUrl)}" alt="Logo" style="width:46px;height:46px;border-radius:12px;object-fit:cover;border:1.5px solid rgba(96,165,250,.55);flex:0 0 46px" />`
        : `<div style="width:46px;height:46px;border-radius:12px;background:linear-gradient(135deg,#2563eb,#7c3aed);display:flex;align-items:center;justify-content:center;font-size:1.3rem;font-weight:800;color:#fff;flex:0 0 46px">${esc((owner || "V").slice(0, 1).toUpperCase())}</div>`;
    return `
    <div style="padding:11px;border-radius:14px;background:linear-gradient(135deg,rgba(37,99,235,.18),rgba(124,58,237,.14));border:1px solid rgba(96,165,250,.35);margin-bottom:10px">
      <div style="display:flex;align-items:center;gap:10px">
        ${avatar}
        <div style="flex:1;min-width:0">
          <div style="font-weight:800;font-size:.94rem;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(title)}</div>
          <div style="font-size:.78rem;color:#93c5fd;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">👤 ${esc(owner)}</div>
          <div style="font-size:.7rem;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(sub)}</div>
        </div>
      </div>
      <div style="margin-top:8px;display:flex;align-items:center;gap:6px">
        <div style="flex:1;height:5px;border-radius:99px;background:rgba(255,255,255,.12);overflow:hidden"><div style="width:${comp.pct}%;height:100%;background:linear-gradient(90deg,#34d399,#60a5fa)"></div></div>
        <span style="font-size:.68rem;color:#34d399;font-weight:700">${comp.pct}%</span>
      </div>
      <div style="display:flex;gap:6px;margin-top:8px">
        <button type="button" id="drwMasterProfileEditBtn" class="primary xs" style="flex:1;padding:7px;font-weight:700">✏️ प्रोफाइल अपडेट करा</button>
        <button type="button" id="drwShareCardBtn" class="xs" style="padding:7px 9px;background:rgba(16,185,129,.16);border-color:rgba(16,185,129,.45);color:#34d399">📲 कार्ड</button>
      </div>
    </div>`;
}
export function renderProfileLetterheadHtml() {
    const p = getCachedMasterProfile();
    if (!p.companyName && !p.ownerNameEn && !p.ownerNameMr)
        return "";
    return `
    <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #1e293b;padding-bottom:8px;margin-bottom:12px">
      <div style="display:flex;align-items:center;gap:10px">
        ${safeImgSrc(p.logoDataUrl) ? `<img src="${safeImgSrc(p.logoDataUrl)}" style="width:52px;height:52px;object-fit:contain;border-radius:6px" />` : ""}
        <div>
          <div style="font-size:16px;font-weight:800;color:#0f172a">${esc(p.companyName || p.appName || "Legal Firm")}</div>
          ${p.tagline ? `<div style="font-size:11px;color:#475569">${esc(p.tagline)}</div>` : ""}
          <div style="font-size:11px;color:#334155">${esc([p.ownerNameEn, p.ownerNameMr, p.designation].filter(Boolean).join(" • "))}</div>
        </div>
      </div>
      <div style="text-align:right;font-size:10.5px;color:#334155;line-height:1.45">
        ${p.licenseNumbers ? `<div><b>परवाना:</b> ${esc(p.licenseNumbers)}</div>` : ""}
        ${p.mobile ? `<div>📞 ${esc(p.mobile)}${p.altMobile ? ` / ${esc(p.altMobile)}` : ""}</div>` : ""}
        ${p.officeAddress ? `<div>${esc(p.officeAddress)}${p.cityPin ? `, ${esc(p.cityPin)}` : ""}</div>` : ""}
      </div>
    </div>`;
}
export function shareDigitalVisitingCard(override) {
    const p = override || getCachedMasterProfile();
    if (!p.companyName && !p.ownerNameEn && !p.ownerNameMr && !p.mobile) {
        showToast("आधी तुमचं नाव, कंपनी व मोबाईल प्रोफाइलमध्ये सेव्ह करा.", "err");
        return;
    }
    const lines = [
        `*${p.companyName || p.appName || "Legal Office"}*`,
        p.tagline ? `_${p.tagline}_` : "",
        p.ownerNameEn || p.ownerNameMr ? `👤 ${[p.ownerNameEn, p.ownerNameMr].filter(Boolean).join(" / ")}${p.designation ? ` (${p.designation})` : ""}` : "",
        p.licenseNumbers ? `🪪 परवाना क्र.: ${p.licenseNumbers}` : "",
        p.mobile ? `📞 मोबाईल: ${p.mobile}${p.altMobile ? ` / ${p.altMobile}` : ""}` : "",
        p.email ? `✉️ ईमेल: ${p.email}` : "",
        p.officeAddress ? `📍 पत्ता: ${p.officeAddress}${p.cityPin ? `, ${p.cityPin}` : ""}` : "",
        p.defaultCourtName ? `⚖️ मुख्य कोर्ट: ${p.defaultCourtName}` : ""
    ].filter(Boolean);
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`, "_blank");
}
function compressImageToDataUrl(file, maxDim = 380) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onerror = () => reject(new Error("फोटो वाचता आला नाही"));
        r.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error("अवैध फोटो"));
            img.onload = () => {
                const sc = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
                const c = document.createElement("canvas");
                c.width = Math.max(1, Math.round(img.width * sc));
                c.height = Math.max(1, Math.round(img.height * sc));
                const ctx = c.getContext("2d");
                if (!ctx) {
                    resolve(String(r.result || ""));
                    return;
                }
                ctx.drawImage(img, 0, 0, c.width, c.height);
                resolve(c.toDataURL("image/jpeg", 0.82));
            };
            img.src = String(r.result || "");
        };
        r.readAsDataURL(file);
    });
}
export async function openMasterProfileModal(uid, onSaved) {
    const cur = await loadMasterProfile(uid, true);
    let draft = { ...cur };
    let tab = "brand";
    const render = () => {
        const comp = computeProfileCompletion(draft);
        const tabBtn = (k, lbl) => `<button type="button" data-mp-tab="${k}" class="xs" style="flex:1;padding:7px 4px;font-weight:700;border-radius:8px;${tab === k ? "background:#2563eb;color:#fff;border-color:#60a5fa" : "background:rgba(255,255,255,.04);color:#cbd5e1"}">${lbl}</button>`;
        const brandHtml = `
      <div class="field-group"><label for="mpAppName">अ‍ॅपचं कस्टम नाव (टॉप बारवर दिसेल)</label><input id="mpAppName" value="${esc(draft.appName)}" placeholder="उदा. Gadge Legal OS" /></div>
      <div class="field-group"><label for="mpCompName">कंपनी / फर्मचं नाव</label><input id="mpCompName" value="${esc(draft.companyName)}" placeholder="उदा. Shri Ganesh Finance & Legal" /></div>
      <div class="field-group"><label for="mpTagline">टॅगलाइन / कामाचं वर्णन (ऐच्छिक)</label><input id="mpTagline" value="${esc(draft.tagline)}" placeholder="उदा. अधिकृत सावकारी व न्यायालयीन कामकाज" /></div>
      <div class="field-group"><label for="mpLogoFile">🖼️ कंपनी लोगो / प्रोफाइल फोटो</label><div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">${draft.logoDataUrl ? `<img src="${draft.logoDataUrl}" style="width:52px;height:52px;border-radius:10px;object-fit:cover;border:1px solid #60a5fa" /><button type="button" class="xs" id="mpClearLogo" style="color:#f87171">🗑️ लोगो काढा</button>` : `<span style="font-size:.75rem;color:#94a3b8">अद्याप लोगो अपलोड केलेला नाही</span>`}</div><input type="file" id="mpLogoFile" accept="image/*" /></div>`;
        const ownerHtml = `
      <div class="grid-2"><div class="field-group"><label for="mpOwnerEn">तुमचं पूर्ण नाव (English)</label><input id="mpOwnerEn" value="${esc(draft.ownerNameEn)}" placeholder="Sandip Gadge" /></div><div class="field-group"><label for="mpOwnerMr">तुमचं नाव (मराठी)</label><input id="mpOwnerMr" value="${esc(draft.ownerNameMr)}" placeholder="संदीप गाडगे" /></div></div>
      <div class="grid-2"><div class="field-group"><label for="mpDesig">पद (Designation)</label><input id="mpDesig" value="${esc(draft.designation)}" placeholder="Proprietor / Partner / CA" /></div><div class="field-group"><label for="mpEmail">ईमेल</label><input type="email" id="mpEmail" value="${esc(draft.email)}" placeholder="name@gmail.com" /></div></div>
      <div class="grid-2"><div class="field-group"><label for="mpMob">मुख्य मोबाईल</label><input type="tel" id="mpMob" value="${esc(draft.mobile)}" placeholder="10 अंकी नंबर" /></div><div class="field-group"><label for="mpAltMob">पर्यायी / WhatsApp नंबर</label><input type="tel" id="mpAltMob" value="${esc(draft.altMobile)}" placeholder="पर्यायी नंबर" /></div></div>
      <div class="field-group"><label for="mpAddr">ऑफिस / बिझनेस पत्ता (PDF लेटरहेडसाठी)</label><textarea id="mpAddr" rows="2" placeholder="पूर्ण पत्ता...">${esc(draft.officeAddress)}</textarea></div>
      <div class="field-group"><label for="mpCity">शहर व पिनकोड</label><input id="mpCity" value="${esc(draft.cityPin)}" placeholder="Kurla West, Mumbai - 400070" /></div>`;
        const legalHtml = `
      <div class="field-group"><label for="mpLic">🪪 मुख्य परवाना क्रमांक (कॉमा देऊन अनेक लिहा)</label><input id="mpLic" value="${esc(draft.licenseNumbers)}" placeholder="RBE-1897, RBE-1482" /></div>
      <div class="grid-2"><div class="field-group"><label for="mpPl">डीफॉल्ट वादी (Default Plaintiff)</label><input id="mpPl" value="${esc(draft.defaultPlaintiff)}" placeholder="Mrs. Radhabai Sandip Gadge" /></div><div class="field-group"><label for="mpCa">कुलमुखत्यार (Default CA)</label><input id="mpCa" value="${esc(draft.defaultCa)}" placeholder="Sandip Gadge" /></div></div>
      <div class="grid-2"><div class="field-group"><label for="mpPan">PAN क्रमांक (ऐच्छिक)</label><input id="mpPan" value="${esc(draft.panNo)}" placeholder="ABCDE1234F" /></div><div class="field-group"><label for="mpGst">GST / Shop Act / Udyam क्र.</label><input id="mpGst" value="${esc(draft.gstOrRegNo)}" placeholder="नोंदणी क्र." /></div></div>
      <div class="grid-2"><div class="field-group"><label for="mpAdvName">नियमित वकिलाचे नाव</label><input id="mpAdvName" value="${esc(draft.defaultAdvocateName)}" placeholder="Adv. नाव" /></div><div class="field-group"><label for="mpAdvMob">वकील मोबाईल</label><input type="tel" id="mpAdvMob" value="${esc(draft.defaultAdvocateMobile)}" placeholder="10 अंकी नंबर" /></div></div>
      <div class="grid-2"><div class="field-group"><label for="mpAdvBar">वकील Bar Reg. No.</label><input id="mpAdvBar" value="${esc(draft.defaultAdvocateBarReg)}" placeholder="MAH/..." /></div><div class="field-group"><label for="mpCourt">मुख्य कोर्टाचे नाव</label><input id="mpCourt" value="${esc(draft.defaultCourtName)}" placeholder="CITY CIVIL COURT MUMBAI" /></div></div>`;
        const bankHtml = `
      <div class="field-group"><label for="mpBank">बँकेचे नाव (ऐच्छिक)</label><input id="mpBank" value="${esc(draft.bankName)}" placeholder="State Bank of India" /></div>
      <div class="grid-2"><div class="field-group"><label for="mpAcc">खाते क्रमांक (A/C No.)</label><input id="mpAcc" value="${esc(draft.bankAccount)}" placeholder="Account Number" /></div><div class="field-group"><label for="mpIfsc">IFSC कोड</label><input id="mpIfsc" value="${esc(draft.bankIfsc)}" placeholder="SBIN0001234" /></div></div>
      <div class="field-group"><label for="mpUpi">UPI ID (पावतीसाठी)</label><input id="mpUpi" value="${esc(draft.upiId)}" placeholder="name@okaxis" /></div>
      <div class="field-group"><label for="mpSigFile">✍️ डिजिटल सही / फर्म स्टॅम्प (PDF वर प्रिंटसाठी)</label><div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">${draft.signatureDataUrl ? `<img src="${draft.signatureDataUrl}" style="height:44px;max-width:160px;object-fit:contain;background:#fff;padding:3px;border-radius:6px" /><button type="button" class="xs" id="mpClearSig" style="color:#f87171">🗑️ सही काढा</button>` : `<span style="font-size:.75rem;color:#94a3b8">अद्याप सही अपलोड केलेली नाही</span>`}</div><input type="file" id="mpSigFile" accept="image/*" /></div>`;
        const card = openModal("masterProfileModal", `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <div style="font-weight:800;font-size:1rem;color:#60a5fa">👤 Master Profile & Branding Studio</div>
        <button type="button" class="sm" id="mpCloseBtn">✕</button>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
        <div style="flex:1;height:6px;border-radius:99px;background:rgba(255,255,255,.1);overflow:hidden"><div style="width:${comp.pct}%;height:100%;background:linear-gradient(90deg,#34d399,#60a5fa)"></div></div>
        <span style="font-size:.72rem;color:#34d399;font-weight:700">प्रोफाइल ${comp.pct}% पूर्ण</span>
      </div>
      <div style="display:flex;gap:4px;margin-bottom:10px">${tabBtn("brand", "🏢 ब्रँड")}${tabBtn("owner", "👤 मालक")}${tabBtn("legal", "⚖️ कायदेशीर")}${tabBtn("bank", "🏦 बँक/सही")}</div>
      <div style="max-height:52vh;overflow-y:auto;padding-right:2px">${tab === "brand" ? brandHtml : tab === "owner" ? ownerHtml : tab === "legal" ? legalHtml : bankHtml}</div>
      <div style="display:flex;gap:6px;margin-top:10px">
        <button type="button" class="primary" id="mpSaveBtn" style="flex:1.4;padding:10px;font-weight:800">💾 प्रोफाइल सेव्ह करा</button>
        <button type="button" class="sm" id="mpShareBtn" style="flex:.8;background:rgba(16,185,129,.16);border-color:rgba(16,185,129,.45);color:#34d399">📲 कार्ड</button>
      </div>
    `);
        const captureCurrentTab = () => {
            const v = (id) => card.querySelector(`#${id}`)?.value;
            if (tab === "brand") {
                draft.appName = (v("mpAppName") ?? draft.appName).trim();
                draft.companyName = (v("mpCompName") ?? draft.companyName).trim();
                draft.tagline = (v("mpTagline") ?? draft.tagline).trim();
            }
            else if (tab === "owner") {
                draft.ownerNameEn = (v("mpOwnerEn") ?? draft.ownerNameEn).trim();
                draft.ownerNameMr = (v("mpOwnerMr") ?? draft.ownerNameMr).trim();
                draft.designation = (v("mpDesig") ?? draft.designation).trim();
                draft.email = (v("mpEmail") ?? draft.email).trim();
                draft.mobile = (v("mpMob") ?? draft.mobile).trim();
                draft.altMobile = (v("mpAltMob") ?? draft.altMobile).trim();
                draft.officeAddress = (v("mpAddr") ?? draft.officeAddress).trim();
                draft.cityPin = (v("mpCity") ?? draft.cityPin).trim();
            }
            else if (tab === "legal") {
                draft.licenseNumbers = (v("mpLic") ?? draft.licenseNumbers).trim().toUpperCase();
                draft.defaultPlaintiff = (v("mpPl") ?? draft.defaultPlaintiff).trim();
                draft.defaultCa = (v("mpCa") ?? draft.defaultCa).trim();
                draft.panNo = (v("mpPan") ?? draft.panNo).trim().toUpperCase();
                draft.gstOrRegNo = (v("mpGst") ?? draft.gstOrRegNo).trim().toUpperCase();
                draft.defaultAdvocateName = (v("mpAdvName") ?? draft.defaultAdvocateName).trim();
                draft.defaultAdvocateMobile = (v("mpAdvMob") ?? draft.defaultAdvocateMobile).trim();
                draft.defaultAdvocateBarReg = (v("mpAdvBar") ?? draft.defaultAdvocateBarReg).trim();
                draft.defaultCourtName = (v("mpCourt") ?? draft.defaultCourtName).trim();
            }
            else {
                draft.bankName = (v("mpBank") ?? draft.bankName).trim();
                draft.bankAccount = (v("mpAcc") ?? draft.bankAccount).trim();
                draft.bankIfsc = (v("mpIfsc") ?? draft.bankIfsc).trim().toUpperCase();
                draft.upiId = (v("mpUpi") ?? draft.upiId).trim();
            }
        };
        card.querySelector("#mpCloseBtn")?.addEventListener("click", () => closeModal("masterProfileModal"));
        card.querySelectorAll("[data-mp-tab]").forEach((b) => b.addEventListener("click", () => { captureCurrentTab(); tab = b.getAttribute("data-mp-tab") || "brand"; render(); }));
        card.querySelector("#mpClearLogo")?.addEventListener("click", () => { captureCurrentTab(); draft.logoDataUrl = ""; render(); });
        card.querySelector("#mpClearSig")?.addEventListener("click", () => { captureCurrentTab(); draft.signatureDataUrl = ""; render(); });
        card.querySelector("#mpLogoFile")?.addEventListener("change", async (e) => { const f = e.target.files?.[0]; if (!f)
            return; captureCurrentTab(); try {
            draft.logoDataUrl = await compressImageToDataUrl(f, 360);
            render();
        }
        catch {
            showToast("लोगो लोड करता आला नाही.", "err");
        } });
        card.querySelector("#mpSigFile")?.addEventListener("change", async (e) => { const f = e.target.files?.[0]; if (!f)
            return; captureCurrentTab(); try {
            draft.signatureDataUrl = await compressImageToDataUrl(f, 420);
            render();
        }
        catch {
            showToast("सही लोड करता आली नाही.", "err");
        } });
        card.querySelector("#mpShareBtn")?.addEventListener("click", () => { captureCurrentTab(); shareDigitalVisitingCard(draft); });
        card.querySelector("#mpSaveBtn")?.addEventListener("click", async () => {
            captureCurrentTab();
            try {
                await saveMasterProfile(uid, draft);
                closeModal("masterProfileModal");
                showToast("✅ Master Profile व Branding सेव्ह झाले!", "ok");
                if (onSaved)
                    onSaved();
            }
            catch (e) {
                showToast(e?.message || "प्रोफाइल सेव्ह करता आले नाही.", "err");
            }
        });
    };
    render();
}
