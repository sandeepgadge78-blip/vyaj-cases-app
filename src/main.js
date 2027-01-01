import { installLicenseModalBilingualEnhancer } from "./features/bilingual-ocr-engine.js";
import { loadMasterProfile, applyMasterProfileBranding, renderDrawerProfileCardHtml, openMasterProfileModal, shareDigitalVisitingCard, resetMasterProfileSession } from "./features/master-profile.js";
import { requireVaultAccess, resetVaultLockSession, loadVaultLockConfig, lockVaultNow, openVaultSecuritySettingsModal } from "./features/vault-lock-pro.js";
import { resetPoaSession } from "./features/poa-vault.js";
import { clearGeminiSession } from "./core/pdf-ai-pro.js";
import { terminateImageWorkerPool } from "./core/background.js";
import { nativeSetSecureScreen } from "./core/native-bridge.js";
import { installErrorMonitor } from "./core/error-monitor.js";
import { auth, initOfflinePersistence } from "./core/firebase.js";
import { getState, setState } from "./core/store.js";
import { formatPaiseInr, toPaise } from "./core/ledger-v16.js";
import { listCourtCases, isCaseClosedOrWithdrawn, getEffectivePrincipal, computeCasesPortfolioTotals, diffDaysFromToday } from "./data/cases-repo.js";
import { initSecurityWatcher, isPinEnabled, isUnlockedInSession, showPinOverlay, lockSessionNow, syncProfileFromCloud, secureSignOut } from "./features/cases-security.js";
import { isWeeklyBackupDue } from "./features/cases-vault.js";
import { maybeNotifyDailyHearings, computeCaseAlerts } from "./features/cases-suite.js";
import { closeAllModals, esc, showToast, fmtDateShort } from "./ui/dom-utils.js";
const $ = (id) => document.getElementById(id);
const APP_VERSION = "v3.1.0";
const THEME_KEY = "vcp_theme_v2";
let cachedCases = [];
let casesHydratedUid = "";
function getSavedTheme() {
    try {
        return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
    }
    catch {
        return "dark";
    }
}
function applyTheme(mode) {
    const isLight = mode === "light";
    document.body.classList.toggle("light-mode", isLight);
    document.body.classList.toggle("theme-pro-light", isLight);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme)
        metaTheme.setAttribute("content", isLight ? "#fbfaf7" : "#090a0d");
    try {
        localStorage.setItem(THEME_KEY, mode);
    }
    catch { }
}
function toggleTheme() {
    const next = getSavedTheme() === "light" ? "dark" : "light";
    applyTheme(next);
    showToast(next === "light" ? "☀️ Daylight Light Mode चालू" : "🌙 Dark Mode चालू", "ok");
    return next;
}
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
function money(n) {
    if (getState().ui.hideAmounts)
        return "₹••••";
    return formatPaiseInr(toPaise(n));
}
function getDrawerItems() {
    const alertCount = computeCaseAlerts(cachedCases).length;
    const backupDue = isWeeklyBackupDue();
    return [
        { id: "cases", section: "मुख्य कामकाज", icon: "⚖️", label: "कोर्ट केसेस (Court Cases OS)", sub: "सर्व केसेस, PDFs, Smart PDF, Pro टूल्स", keywords: "cases court os pdf", action: () => void openCasesWorkspace() },
        { id: "planner", section: "मुख्य कामकाज", icon: "📍", label: "कोर्ट भेट व केस तपासणी", sub: "कोर्टनुसार यादी, बाकी कामे, कोर्ट जमा", keywords: "planner visit health recovery", action: async () => { const owner = getState().user; const m = await import("./features/court-planner.js"); if (owner === getState().user)
                m.openPlanner(cachedCases); } },
        { id: "cause", section: "मुख्य कामकाज", icon: "📋", label: "Today Board & Daily Cause List", sub: "कोर्ट / वकिलांनुसार सुनावणी यादी + A4 Print", keywords: "cause list today board tomorrow hearing", action: async () => (await import("./features/cases-suite.js")).openCauseListProModal(cachedCases) },
        { id: "calendar", section: "मुख्य कामकाज", icon: "📅", label: "मासिक सुनावणी कॅलेंडर (Calendar)", sub: "महिन्यातील सर्व तारखा व सुनावणी संख्या पहा", keywords: "calendar month grid hearing date schedule", action: async () => (await import("./features/cases-suite.js")).openHearingCalendarModal(cachedCases, () => { void refreshHomeData(); void openCasesWorkspace(); }) },
        { id: "bulkadj", section: "मुख्य कामकाज", icon: "⚡", label: "एकत्र तारीख बदला (Bulk Update)", sub: "एका दिवसाच्या अनेक केसेसना नवीन तारीख द्या", keywords: "bulk adjourn update date stage multiple", action: async () => (await import("./features/cases-suite.js")).openBulkAdjournModal(cachedCases, undefined, () => { void refreshHomeData(); void openCasesWorkspace(); }) },
        { id: "voicenote", section: "मुख्य कामकाज", icon: "🎙️", label: "बोलून सुनावणी नोंद (Voice Note)", sub: "मराठी / इंग्रजी बोलून कोर्ट ऑर्डर सेव्ह करा", keywords: "voice mic speech dictate hearing note marathi", action: async () => (await import("./features/cases-suite.js")).openVoiceHearingNoteModal(cachedCases, undefined, () => { void refreshHomeData(); void openCasesWorkspace(); }) },
        { id: "qr", section: "मुख्य कामकाज", icon: "📷", label: "CNR QR स्कॅनर व केस शोध", sub: "eCourts QR स्कॅन करा किंवा 16-अंकी CNR शोधा", keywords: "qr scan cnr camera ecourts lookup", action: async () => (await import("./features/cases-suite.js")).openCnrQrScannerModal(cachedCases, "", () => { void refreshHomeData(); void openCasesWorkspace(); }) },
        { id: "books", section: "मुख्य कामकाज", icon: "📚", label: "वैधानिक वह्या (Statutory Books)", sub: "Form 8, 9, 10, 13 व बॅलन्स शीट", keywords: "books statutory form 8 9 10 13", action: async () => { const uid = getState().user?.uid || ""; await requireVaultAccess(uid, "books", async () => (await import("./features/books.js")).openStatutoryBooksWorkspace(cachedCases, "balance")); } },
        { id: "alerts", section: "मुख्य कामकाज", icon: "🔔", label: "स्मार्ट सुनावणी व मुदत अलर्ट", sub: "उद्याच्या सुनावण्या, NI 138, Darkhast + .ics", keywords: "alert bell reminder ni138 darkhast calendar notification", badgeHtml: alertCount > 0 ? `<span class="badge pending">${alertCount}</span>` : "", action: async () => (await import("./features/cases-suite.js")).openSmartAlertsModal(cachedCases) },
        { id: "calc", section: "अ‍ॅडव्हान्स्ड टूल्स", icon: "🧮", label: "महाराष्ट्र कोर्ट फी व मुदत कॅल्क्युलेटर", sub: "Ad Valorem कोर्ट फी, रिफंड व Limitation तारीख", keywords: "court fee calculator maharashtra limitation ni138 darkhast", action: async () => (await import("./features/cases-suite.js")).openCourtFeeLimitationModal() },
        { id: "dir", section: "अ‍ॅडव्हान्स्ड टूल्स", icon: "👨‍⚖️", label: "वकील व न्यायाधीश डिरेक्टरी", sub: "केस संख्या, वकील फी, थेट Call/WhatsApp", keywords: "advocate lawyer judge directory fee", action: async () => (await import("./features/cases-suite.js")).openAdvocateDirectoryModal(cachedCases) },
        { id: "timeline", section: "अ‍ॅडव्हान्स्ड टूल्स", icon: "🕒", label: "केस टाईमलाईन व संपूर्ण इतिहास", sub: "दाखल ते आजपर्यंतचा तारीखवार इतिहास", keywords: "timeline history hearing print whatsapp", action: async () => (await import("./features/cases-suite.js")).openCaseTimelineModal(cachedCases) },
        { id: "analytics", section: "अ‍ॅडव्हान्स्ड टूल्स", icon: "📊", label: "व्हिज्युअल Analytics व अडकलेल्या केसेस", sub: "वसुली चार्ट, स्टेज ग्राफ व 90+ दिवस अलर्ट", keywords: "analytics portfolio claim recovery expense stuck chart", action: async () => (await import("./features/cases-suite.js")).openPortfolioAnalyticsModal(cachedCases, () => { void refreshHomeData(); void openCasesWorkspace(); }) },
        { id: "bareacts", section: "अ‍ॅडव्हान्स्ड टूल्स", icon: "📖", label: "ऑफलाइन कायदेशीर संदर्भ (Bare Acts)", sub: "NI 138, BNS/BNSS/BSA 2023, Order 37, Sec 60", keywords: "bare acts law 138 bns bnss bsa order 37 limitation sec 60", action: async () => (await import("./features/cases-suite.js")).openLegalReadyReckonerModal() },
        { id: "vault", section: "बॅकअप व सुरक्षा", icon: "🗄️", label: "Encrypted Backup Vault Pro", sub: "AES-256 Backup, 3-Mode Restore, CSV/JSON", keywords: "backup vault restore export import encrypt csv json", badgeHtml: backupDue ? `<span class="badge partial">बाकी</span>` : "", action: async () => { const uid = getState().user?.uid || ""; await requireVaultAccess(uid, "docs", async () => (await import("./features/cases-vault.js")).openBackupVaultModal(() => void refreshHomeData())); } },
        { id: "trash", section: "बॅकअप व सुरक्षा", icon: "🗑️", label: "Recycle Bin (हटवलेल्या केसेस)", sub: "३० दिवसांत हटवलेल्या केसेस परत आणा", keywords: "trash recycle bin delete restore recover", action: async () => (await import("./features/cases-vault.js")).openRecycleBinModal(() => { void refreshHomeData(); void openCasesWorkspace(); }) },
        { id: "security", section: "बॅकअप व सुरक्षा", icon: "🛡️", label: "Super Ultra Vault Lock व सुरक्षा", sub: "PIN, गुप्त प्रश्न, Stealth Privacy व मॉड्यूल लॉक", keywords: "pin lock vault security privacy stealth settings", action: async () => { const uid = getState().user?.uid || ""; await openVaultSecuritySettingsModal(uid); } },
        { id: "audit", section: "बॅकअप व सुरक्षा", icon: "🧾", label: "Audit Log नोंदवही", sub: "प्रत्येक केस बदलाची सुरक्षित नोंद", keywords: "audit log history security", action: async () => (await import("./features/cases-security.js")).openAuditLogModal() },
        { id: "guardian", section: "बॅकअप व सुरक्षा", icon: "🛡️", label: "System Guardian & Auto-Repair", sub: "Crash Monitor व Cache रिपेअर", keywords: "guardian crash error repair cache", action: async () => (await import("./features/cases-security.js")).openSystemGuardianModal() },
        { id: "logout", section: "बॅकअप व सुरक्षा", icon: "🚪", label: "सुरक्षित लॉगआउट (Sign Out)", sub: "सेशन बंद करा", keywords: "logout signout exit", action: () => void secureSignOut() }
    ];
}
function closeSideDrawer() {
    $("sideDrawer")?.classList.remove("open");
    $("drawerBackdrop")?.classList.add("hidden");
    $("sideDrawer")?.classList.add("hidden");
}
function openSideDrawer() {
    const drawer = $("sideDrawer");
    const backdrop = $("drawerBackdrop");
    if (!drawer || !backdrop)
        return;
    const user = getState().user;
    const biz = getState().profile?.bizName || "Vyaj Cases Pro";
    const items = getDrawerItems();
    const isLight = getSavedTheme() === "light";
    const isPrivate = Boolean(getState().ui.hideAmounts);
    const renderList = (q = "") => {
        const needle = q.trim().toLowerCase();
        const filtered = items.filter((it) => !needle || `${it.label} ${it.sub} ${it.keywords}`.toLowerCase().includes(needle));
        const sections = new Map();
        for (const it of filtered) {
            if (!sections.has(it.section))
                sections.set(it.section, []);
            sections.get(it.section).push(it);
        }
        if (!sections.size)
            return `<div class="muted" style="padding:16px;text-align:center;">कोणतेही ऑप्शन सापडले नाही.</div>`;
        return Array.from(sections.entries()).map(([sec, list]) => `
      <div style="margin-bottom:12px;">
        <div class="muted" style="font-size:0.72rem;text-transform:uppercase;letter-spacing:.5px;padding:4px 8px;">${esc(sec)}</div>
        ${list.map((it) => `
          <button type="button" data-drw="${esc(it.id)}" style="width:100%;text-align:left;display:flex;align-items:center;gap:10px;padding:10px;border-radius:10px;margin-bottom:4px;background:rgba(255,255,255,0.03);border:1px solid var(--border);color:inherit;cursor:pointer;">
            <span style="font-size:1.15rem;">${it.icon}</span>
            <span style="flex:1;min-width:0;">
              <div style="font-weight:600;font-size:0.86rem;">${esc(it.label)}</div>
              <div class="muted" style="font-size:0.72rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(it.sub)}</div>
            </span>
            ${it.badgeHtml || ""}
          </button>`).join("")}
      </div>`).join("");
    };
    drawer.innerHTML = `
    <div style="padding:12px;height:100%;display:flex;flex-direction:column;">
      <div class="row-between" style="margin-bottom:10px;">
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:1rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(biz)}</div>
          <div class="muted" style="font-size:0.74rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(user?.email || "")}</div>
        </div>
        <button type="button" id="drwCloseBtn" class="sm">✕</button>
      </div>

      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:10px;">
        <button type="button" id="drwQuickPrivacy" class="sm ${isPrivate ? "warn" : ""}" title="रकमा लपवा/दाखवा">${isPrivate ? "🙈 लपवले" : "👁️ Privacy"}</button>
        <button type="button" id="drwQuickTheme" class="sm" title="Light / Dark थीम">${isLight ? "🌙 Dark" : "☀️ Light"}</button>
        <button type="button" id="drwQuickLock" class="sm" title="App Lock करा">🔒 Lock</button>
      </div>

      ${renderDrawerProfileCardHtml(user?.email || "")}
      <input id="drwSearchInp" placeholder="🔍 मेन्यू शोधा (उदा. QR, Court Fee, Calendar...)" style="width:100%;margin-bottom:10px;" />
      <div id="drwListWrap" style="flex:1;overflow:auto;">${renderList()}</div>

      <div class="row-between" style="padding-top:8px;margin-top:6px;border-top:1px solid var(--border);font-size:0.72rem;">
        <span class="muted">${APP_VERSION} • ${navigator.onLine ? "Online" : "Offline"}</span>
        <button type="button" id="drwUpdateBtn" class="xs">🔄 अपडेट तपासा</button>
      </div>
    </div>
  `;
    drawer.querySelector("#drwMasterProfileEditBtn")?.addEventListener("click", () => {
        closeSideDrawer();
        const uid = getState().user?.uid || "";
        void openMasterProfileModal(uid, () => applyMasterProfileBranding());
    });
    drawer.querySelector("#drwShareCardBtn")?.addEventListener("click", () => { closeSideDrawer(); shareDigitalVisitingCard(); });
    const bindClicks = () => {
        drawer.querySelectorAll("[data-drw]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-drw");
                const found = items.find((x) => x.id === id);
                closeSideDrawer();
                if (found)
                    void Promise.resolve(found.action()).catch((e) => showToast(e?.message || "एरर आला", "err"));
            });
        });
    };
    bindClicks();
    drawer.querySelector("#drwQuickPrivacy")?.addEventListener("click", () => {
        const next = !getState().ui.hideAmounts;
        setState({ ui: { hideAmounts: next } });
        document.body.classList.toggle("vcp-privacy-blur", next);
        void nativeSetSecureScreen(next);
        renderHomeDashboard();
        showToast(next ? "🙈 Privacy Mode चालू (रकमा लपवल्या)" : "👁️ Privacy Mode बंद", "ok");
        openSideDrawer();
    });
    drawer.querySelector("#drwQuickTheme")?.addEventListener("click", () => {
        toggleTheme();
        openSideDrawer();
    });
    drawer.querySelector("#drwQuickLock")?.addEventListener("click", async () => {
        closeSideDrawer();
        const uid = getState().user?.uid || "";
        const cfg = uid ? await loadVaultLockConfig(uid) : null;
        if (cfg?.enabled) {
            lockVaultNow();
            if (isPinEnabled())
                lockSessionNow();
        }
        else if (isPinEnabled()) {
            lockSessionNow();
        }
        else {
            await openVaultSecuritySettingsModal(uid);
        }
    });
    drawer.querySelector("#drwUpdateBtn")?.addEventListener("click", async () => {
        try {
            if ("serviceWorker" in navigator) {
                const reg = await navigator.serviceWorker.getRegistration();
                if (reg) {
                    await reg.update();
                    showToast("✅ अपडेट तपासणी पूर्ण! नवीन व्हर्जन असल्यास रीलोड होत आहे...", "ok");
                    if (reg.waiting)
                        window.location.reload();
                    return;
                }
            }
            window.location.reload();
        }
        catch {
            showToast("अपडेट तपासताना त्रुटी आली.", "err");
        }
    });
    drawer.querySelector("#drwCloseBtn")?.addEventListener("click", closeSideDrawer);
    drawer.querySelector("#drwSearchInp")?.addEventListener("input", (ev) => {
        const wrap = drawer.querySelector("#drwListWrap");
        if (wrap) {
            wrap.innerHTML = renderList(ev.target.value);
            bindClicks();
        }
    });
    backdrop.classList.remove("hidden");
    drawer.classList.remove("hidden");
    drawer.classList.add("open");
}
async function openCasesWorkspace() {
    const mod = await import("./features/cases.js");
    await mod.openCourtCasesModal();
}
function moneyPaise(p) {
    if (getState().ui.hideAmounts)
        return "₹••••";
    return formatPaiseInr(p);
}
function renderHomeDashboard() {
    if (document.getElementById("vcpHideLegacyHome"))
        return;
    const root = $("homeDashboardRoot");
    if (!root)
        return;
    const totals = computeCasesPortfolioTotals(cachedCases);
    const active = cachedCases.filter((c) => !isCaseClosedOrWithdrawn(c));
    const closed = cachedCases.length - active.length;
    const pendingDate = active.filter((c) => { const d = diffDaysFromToday(c.nextHearingDate || ""); return d === null || d < 0; }).length;
    const alerts = computeCaseAlerts(cachedCases);
    const bellPill = $("bellCountPill");
    if (bellPill)
        bellPill.textContent = String(alerts.length);
    const bnr = $("weeklyBackupBanner");
    if (bnr) {
        if (isWeeklyBackupDue())
            bnr.classList.remove("hidden");
        else
            bnr.classList.add("hidden");
    }
    const sortedActive = [...active].sort((a, b) => (a.nextHearingDate || "9999-99-99").localeCompare(b.nextHearingDate || "9999-99-99"));
    const previewCards = sortedActive.slice(0, 6).map((c) => {
        const d = c.nextHearingDate ? diffDaysFromToday(c.nextHearingDate) : null;
        const dateBadge = d === 0 ? `<span class="badge pending">🔴 आज</span>`
            : d !== null && d > 0 && d <= 7 ? `<span class="badge paid">📅 ${d} दि.</span>`
                : c.nextHearingDate ? `<span class="badge">${esc(fmtDateShort(c.nextHearingDate))}</span>`
                    : `<span class="badge">तारीख प्रलंबित</span>`;
        return `<button type="button" data-open-cases-card="${esc(c.id)}" class="card-box" style="width:100%;text-align:left;padding:10px 12px;margin-bottom:8px;cursor:pointer;display:block;color:inherit;">
      <div class="row-between" style="gap:8px;"><strong style="font-size:0.9rem;">${esc(c.borrowerName)}</strong>${dateBadge}</div>
      <div class="row-between muted" style="font-size:0.76rem;margin-top:4px;"><span>${esc(c.caseNo || c.cnr || "-")} • ${esc(c.stage || "-")}</span><strong style="color:#60a5fa;">${esc(money(getEffectivePrincipal(c)))}</strong></div>
    </button>`;
    }).join("");
    root.innerHTML = `
    <section class="card-box" style="padding:14px;margin-bottom:12px;">
      <div class="row-between" style="margin-bottom:10px;gap:8px;">
        <div>
          <div style="font-size:0.76rem;" class="muted">चालू केसेस एकूण दावा (${totals.activeCount} चालू / ${cachedCases.length} एकूण)</div>
          <div style="font-size:1.38rem;font-weight:800;color:#60a5fa;">${esc(moneyPaise(totals.claimPaise))}</div>
        </div>
        <button type="button" id="homeOpenCasesBtn" class="primary" style="padding:10px 14px;font-weight:700;white-space:nowrap;">⚖️ सर्व केसेस (${cachedCases.length})</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:12px;text-align:center;">
        <div class="card-box" style="padding:8px 4px;"><div class="muted" style="font-size:0.7rem;">चालू</div><div style="font-weight:700;color:#34d399;font-size:1rem;">${totals.activeCount}</div></div>
        <div class="card-box" style="padding:8px 4px;"><div class="muted" style="font-size:0.7rem;">बंद/मागे</div><div style="font-weight:700;font-size:1rem;">${closed}</div></div>
        <div class="card-box" style="padding:8px 4px;"><div class="muted" style="font-size:0.7rem;">७ दिवसांत</div><div style="font-weight:700;color:#60a5fa;font-size:1rem;">${totals.upcoming7Count}</div></div>
        <div class="card-box" style="padding:8px 4px;"><div class="muted" style="font-size:0.7rem;">तारीख बाकी</div><div style="font-weight:700;color:#f59e0b;font-size:1rem;">${pendingDate}</div></div>
      </div>
      <div class="row-between" style="font-size:0.8rem;padding-top:8px;border-top:1px solid var(--border);">
        <span class="muted">वसुली: <strong style="color:#34d399;">${esc(moneyPaise(totals.recoveredPaise))}</strong></span>
        <span class="muted">कायदेशीर खर्च: <strong style="color:#fbbf24;">${esc(moneyPaise(totals.expensesPaise))}</strong></span>
      </div>
    </section>
    <section style="margin-bottom:12px;">
      <div class="row-between" style="margin-bottom:8px;">
        <strong style="font-size:0.9rem;">⚖️ चालू केसेस (${totals.activeCount})</strong>
        <button type="button" id="homeAllCasesLink" class="sm primary">सर्व ${cachedCases.length} केसेस पहा →</button>
      </div>
      ${previewCards || `<div class="card-box muted" style="padding:14px;text-align:center;">कोणतीही चालू केस नाही.</div>`}
    </section>
    <section style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
      <button type="button" id="qaCauseList" class="card-box" style="padding:12px;text-align:left;cursor:pointer;color:inherit;"><div style="font-size:1.2rem;">📋</div><div style="font-weight:700;font-size:0.86rem;margin-top:4px;">Daily Cause List</div><div class="muted" style="font-size:0.72rem;">आज / उद्या सुनावणी यादी</div></button>
      <button type="button" id="qaDirectory" class="card-box" style="padding:12px;text-align:left;cursor:pointer;color:inherit;"><div style="font-size:1.2rem;">👨‍⚖️</div><div style="font-weight:700;font-size:0.86rem;margin-top:4px;">वकील व न्यायाधीश</div><div class="muted" style="font-size:0.72rem;">फी, केसेस व Call/WA</div></button>
      <button type="button" id="qaTimeline" class="card-box" style="padding:12px;text-align:left;cursor:pointer;color:inherit;"><div style="font-size:1.2rem;">🕒</div><div style="font-weight:700;font-size:0.86rem;margin-top:4px;">केस टाईमलाईन</div><div class="muted" style="font-size:0.72rem;">तारीखनिहाय संपूर्ण इतिहास</div></button>
      <button type="button" id="qaBooks" class="card-box" style="padding:12px;text-align:left;cursor:pointer;color:inherit;"><div style="font-size:1.2rem;">📚</div><div style="font-weight:700;font-size:0.86rem;margin-top:4px;">वैधानिक पुस्तके</div><div class="muted" style="font-size:0.72rem;">Form 8, 9, 10, 13</div></button>
      <button type="button" id="qaVault" class="card-box" style="padding:12px;text-align:left;cursor:pointer;color:inherit;"><div style="font-size:1.2rem;">🗄️</div><div style="font-weight:700;font-size:0.86rem;margin-top:4px;">Backup Vault</div><div class="muted" style="font-size:0.72rem;">AES-256 बॅकअप / रिस्टोअर</div></button>
      <button type="button" id="qaLegalRef" class="card-box" style="padding:12px;text-align:left;cursor:pointer;color:inherit;"><div style="font-size:1.2rem;">📖</div><div style="font-weight:700;font-size:0.86rem;margin-top:4px;">Bare Acts संदर्भ</div><div class="muted" style="font-size:0.72rem;">NI 138, BNS/BNSS, Sec 60</div></button>
    </section>
  `;
    $("homeOpenCasesBtn")?.addEventListener("click", () => { void openCasesWorkspace(); });
    $("homeAllCasesLink")?.addEventListener("click", () => { void openCasesWorkspace(); });
    root.querySelectorAll("[data-open-cases-card]").forEach((el) => el.addEventListener("click", async () => { const mod = await import("./features/cases.js"); await mod.openCourtCasesModal(undefined, el.getAttribute("data-open-cases-card") || ""); }));
    $("qaCauseList")?.addEventListener("click", async () => { const mod = await import("./features/cases-suite.js"); void mod.openCauseListProModal(cachedCases); });
    $("qaDirectory")?.addEventListener("click", async () => { const mod = await import("./features/cases-suite.js"); void mod.openAdvocateDirectoryModal(cachedCases); });
    $("qaTimeline")?.addEventListener("click", async () => { const mod = await import("./features/cases-suite.js"); void mod.openCaseTimelineModal(cachedCases); });
    $("qaBooks")?.addEventListener("click", async () => { const uid = getState().user?.uid || ""; await requireVaultAccess(uid, "books", async () => { const mod = await import("./features/books.js"); mod.openStatutoryBooksWorkspace(cachedCases, "balance"); }); });
    $("qaVault")?.addEventListener("click", async () => { const uid = getState().user?.uid || ""; await requireVaultAccess(uid, "docs", async () => { const mod = await import("./features/cases-vault.js"); mod.openBackupVaultModal(refreshHomeData); }); });
    $("qaLegalRef")?.addEventListener("click", async () => { const mod = await import("./features/cases-suite.js"); mod.openLegalReadyReckonerModal(); });
}
async function refreshHomeData(initial) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    try {
        const session = getState().user;
        const rows = initial || await listCourtCases(uid);
        if (session !== getState().user)
            return;
        casesHydratedUid = uid;
        cachedCases = rows.filter(c => !c.duplicateOf && !c.userClosed);
    }
    catch (e) {
        showToast(e?.message || "केसेस लोड करताना त्रुटी.", "err");
    }
    renderHomeDashboard();
    try {
        (await import("./features/cases-suite.js")).maybeNotifyDailyHearings?.(cachedCases);
    }
    catch { }
}
async function handleLaunchShortcutOrShare() {
    try {
        const params = new URLSearchParams(window.location.search);
        const action = (params.get("action") || "").toLowerCase();
        const shared = [params.get("text"), params.get("title"), params.get("url")].filter(Boolean).join(" ").trim();
        if (!action && !shared)
            return;
        try {
            window.history.replaceState({}, "", "./index.html");
        }
        catch { }
        const onUpdated = () => { void refreshHomeData(); void openCasesWorkspace(); };
        if (shared) {
            const mod = await import("./features/cases-suite.js");
            void mod.openCnrQrScannerModal(cachedCases, shared, onUpdated);
            return;
        }
        if (action === "calendar") {
            const mod = await import("./features/cases-suite.js");
            void mod.openHearingCalendarModal(cachedCases, onUpdated);
        }
        else if (action === "voice") {
            const mod = await import("./features/cases-suite.js");
            void mod.openVoiceHearingNoteModal(cachedCases, undefined, onUpdated);
        }
        else if (action === "qr") {
            const mod = await import("./features/cases-suite.js");
            void mod.openCnrQrScannerModal(cachedCases, "", onUpdated);
        }
        else if (action === "vault") {
            const uid = getState().user?.uid || "";
            void requireVaultAccess(uid, "docs", async () => {
                const mod = await import("./features/cases-vault.js");
                void mod.openBackupVaultModal(() => void refreshHomeData());
            });
        }
        else if (action === "calc") {
            const mod = await import("./features/cases-suite.js");
            mod.openCourtFeeLimitationModal();
        }
    }
    catch { }
}
function wireEvents() {
    window.addEventListener("online", updateNetBadge);
    window.addEventListener("offline", updateNetBadge);
    updateNetBadge();
    $("menuOpenBtn")?.addEventListener("click", openSideDrawer);
    document.addEventListener("click", (ev) => {
        const target = ev.target;
        if (target?.closest?.("#courtCasesWorkspace .cos-back-btn")) {
            ev.preventDefault();
            ev.stopPropagation();
            ev.stopImmediatePropagation();
            openSideDrawer();
        }
    }, true);
    $("drawerBackdrop")?.addEventListener("click", closeSideDrawer);
    $("navHomeBtn")?.addEventListener("click", () => { closeSideDrawer(); window.scrollTo({ top: 0, behavior: "smooth" }); });
    $("navCasesBtn")?.addEventListener("click", () => { closeSideDrawer(); void openCasesWorkspace(); });
    $("navCauseBtn")?.addEventListener("click", async () => { closeSideDrawer(); const mod = await import("./features/cases-suite.js"); void mod.openCauseListProModal(cachedCases); });
    $("navAlertsBtn")?.addEventListener("click", async () => { closeSideDrawer(); const mod = await import("./features/cases-suite.js"); void mod.openSmartAlertsModal(cachedCases); });
    $("navMenuBtn")?.addEventListener("click", openSideDrawer);
    $("headerPrivacyBtn")?.addEventListener("click", () => {
        const next = !getState().ui.hideAmounts;
        setState({ ui: { hideAmounts: next } });
        document.body.classList.toggle("vcp-privacy-blur", next);
        void nativeSetSecureScreen(next);
        renderHomeDashboard();
        showToast(next ? "🙈 Privacy Mode चालू (रकमा लपवल्या)" : "👁️ Privacy Mode बंद", "ok");
    });
    $("headerLockBtn")?.addEventListener("click", async () => {
        const uid = getState().user?.uid || "";
        const cfg = uid ? await loadVaultLockConfig(uid) : null;
        if (cfg?.enabled) {
            lockVaultNow();
            if (isPinEnabled())
                lockSessionNow();
        }
        else if (isPinEnabled()) {
            lockSessionNow();
        }
        else {
            await openVaultSecuritySettingsModal(uid);
        }
    });
    $("headerBellBtn")?.addEventListener("click", async () => {
        (await import("./features/cases-suite.js")).openSmartAlertsModal(cachedCases);
    });
    $("bannerBackupBtn")?.addEventListener("click", async () => {
        const uid = getState().user?.uid || "";
        await requireVaultAccess(uid, "docs", async () => {
            (await import("./features/cases-vault.js")).openBackupVaultModal(() => void refreshHomeData());
        });
    });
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
            const cap = window.Capacitor;
            if (cap?.isNativePlatform?.() && cap?.Plugins?.FirebaseAuthentication) {
                const res = await cap.Plugins.FirebaseAuthentication.signInWithGoogle();
                const idToken = res.credential?.idToken;
                if (!idToken)
                    throw new Error('Google ID token मिळाला नाही.');
                const cred = window.firebase.auth.GoogleAuthProvider.credential(idToken);
                await auth.signInWithCredential(cred);
            }
            else {
                const provider = new window.firebase.auth.GoogleAuthProvider();
                await auth.signInWithPopup(provider);
            }
        }
        catch (err) {
            setAuthMsg(err?.message || "Google Sign-In अयशस्वी.");
        }
    });
    $("forgotPassBtn")?.addEventListener("click", async () => {
        const email = $("loginEmail")?.value.trim();
        if (!email) {
            setAuthMsg("पासवर्ड रिसेटसाठी आधी वर Gmail पत्ता टाका.");
            return;
        }
        try {
            await auth.sendPasswordResetEmail(email);
            setAuthMsg(`पासवर्ड रिसेट लिंक ${email} वर पाठवली आहे.`);
        }
        catch (err) {
            setAuthMsg(err?.message || "रिसेट ईमेल पाठवता आला नाही.");
        }
    });
}
async function boot() {
    applyTheme(getSavedTheme());
    initSecurityWatcher();
    await Promise.race([initOfflinePersistence(), new Promise((r) => setTimeout(r, 2000))]);
    wireEvents();
    window.addEventListener("cases-loaded", (event) => {
        const { rows, user } = event.detail;
        if (user === getState().user)
            void refreshHomeData(rows);
    });
    setInterval(() => { if (getState().user && cachedCases.length)
        void maybeNotifyDailyHearings(cachedCases); }, 60000);
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("./sw.js").then((reg) => { reg.update().catch(() => { }); }).catch(() => { });
        navigator.serviceWorker.addEventListener("controllerchange", () => {
            const swKey = `vcp_sw_${APP_VERSION}`;
            if (!sessionStorage.getItem(swKey)) {
                sessionStorage.setItem(swKey, "1");
                location.reload();
            }
        });
    }
    let authVersion = 0;
    auth.onAuthStateChanged(async (u) => {
        const version = ++authVersion;
        clearGeminiSession();
        resetVaultLockSession();
        resetPoaSession();
        resetMasterProfileSession();
        terminateImageWorkerPool();
        cachedCases = [];
        casesHydratedUid = "";
        if (getState().user) {
            const old = await import("./features/cases.js");
            if (version !== authVersion)
                return;
            old.resetWorkspaceSession();
            document.querySelectorAll("dialog").forEach(d => { d.close(); d.remove(); });
            closeAllModals();
            document.querySelectorAll(".modal-backdrop").forEach(m => m.remove());
            closeSideDrawer();
            $("appShell")?.classList.add("hidden");
            $("homeDashboardRoot")?.replaceChildren();
        }
        $("splashScreen")?.classList.add("hidden");
        if (!u) {
            cachedCases = [];
            casesHydratedUid = "";
            setState({ user: null });
            $("appShell")?.classList.add("hidden");
            $("authScreen")?.classList.remove("hidden");
            return;
        }
        setState({ user: { uid: u.uid, email: u.email, displayName: u.displayName } });
        const session = getState().user;
        const prof = await syncProfileFromCloud();
        void loadMasterProfile(u.uid);
        void loadVaultLockConfig(u.uid);
        if (session !== getState().user)
            return;
        const titleEl = $("brandTitleText");
        if (titleEl)
            titleEl.textContent = prof.bizName || "Vyaj Cases Pro";
        $("authScreen")?.classList.add("hidden");
        $("appShell")?.classList.remove("hidden");
        const launch = async () => {
            try {
                await openCasesWorkspace();
            }
            finally {
                $("splashScreen")?.classList.add("hidden");
            }
            if (casesHydratedUid !== u.uid)
                void refreshHomeData();
            void handleLaunchShortcutOrShare();
        };
        if (isPinEnabled() && !isUnlockedInSession()) {
            showPinOverlay({ mode: "unlock", title: prof.bizName || "Vyaj Cases Pro", onVerified: () => void launch() });
        }
        else {
            await launch();
        }
    });
}
installErrorMonitor();
installLicenseModalBilingualEnhancer();
void boot();
void import("./ui/marathi-assist.js").then((m) => m.initMarathiAssist()).catch(() => { });
