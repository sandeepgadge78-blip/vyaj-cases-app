import { auth, initOfflinePersistence } from "./core/firebase.js";
import { getState, setState } from "./core/store.js";
import { formatPaiseInr, toPaise } from "./core/ledger-v16.js";
import { listCourtCases, isCaseClosedOrWithdrawn, getEffectivePrincipal, getCaseRecoveryAmt, getCaseFees, diffDaysFromToday } from "./data/cases-repo.js";
import { initSecurityWatcher, isPinEnabled, isUnlockedInSession, showPinOverlay, lockSessionNow, syncProfileFromCloud, secureSignOut } from "./features/cases-security.js";
import { isWeeklyBackupDue } from "./features/cases-vault.js";
import { computeCaseAlerts } from "./features/cases-suite.js";
import { esc, showToast } from "./ui/dom-utils.js";
const $ = (id) => document.getElementById(id);
let cachedCases = [];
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
    return [
        { id: "cases", section: "मुख्य कामकाज", icon: "⚖️", label: "कोर्ट केसेस (Court Cases OS)", sub: "सर्व केसेस, PDFs, Smart PDF, Pro टूल्स", keywords: "cases court os pdf", action: () => void openCasesWorkspace() },
        { id: "cause", section: "मुख्य कामकाज", icon: "📋", label: "Today Board & Daily Cause List", sub: "कोर्ट / वकिलांनुसार सुनावणी यादी + A4 Print", keywords: "cause list today board tomorrow hearing", action: async () => (await import("./features/cases-suite.js")).openCauseListProModal(cachedCases) },
        { id: "books", section: "मुख्य कामकाज", icon: "📚", label: "वैधानिक वह्या (Statutory Books)", sub: "Form 8, 9, 10, 13 व बॅलन्स शीट", keywords: "books statutory form 8 9 10 13", action: async () => (await import("./features/books.js")).openStatutoryBooksWorkspace(cachedCases, "balance") },
        { id: "alerts", section: "मुख्य कामकाज", icon: "🔔", label: "स्मार्ट सुनावणी व मुदत अलर्ट", sub: "उद्याच्या सुनावण्या, NI 138, Darkhast + .ics", keywords: "alert bell reminder ni138 darkhast calendar", action: async () => (await import("./features/cases-suite.js")).openSmartAlertsModal(cachedCases) },
        { id: "dir", section: "अ‍ॅडव्हान्स्ड टूल्स", icon: "👨‍⚖️", label: "वकील व न्यायाधीश डिरेक्टरी", sub: "केस संख्या, वकील फी, थेट Call/WhatsApp", keywords: "advocate lawyer judge directory fee", action: async () => (await import("./features/cases-suite.js")).openAdvocateDirectoryModal(cachedCases) },
        { id: "timeline", section: "अ‍ॅडव्हान्स्ड टूल्स", icon: "🕒", label: "केस टाईमलाईन व संपूर्ण इतिहास", sub: "दाखल ते आजपर्यंतचा तारीखवार इतिहास", keywords: "timeline history hearing print whatsapp", action: async () => (await import("./features/cases-suite.js")).openCaseTimelineModal(cachedCases) },
        { id: "analytics", section: "अ‍ॅडव्हान्स्ड टूल्स", icon: "📊", label: "पोर्टफोलिओ व खर्च Analytics", sub: "दावा, वसुली, वकील/बेलिफ खर्च सारांश", keywords: "analytics portfolio claim recovery expense", action: async () => (await import("./features/cases-suite.js")).openPortfolioAnalyticsModal(cachedCases) },
        { id: "bareacts", section: "अ‍ॅडव्हान्स्ड टूल्स", icon: "📖", label: "ऑफलाइन कायदेशीर संदर्भ (Bare Acts)", sub: "NI 138, Order 37, Sec 60, सावकारी कायदा", keywords: "bare acts law 138 order 37 limitation sec 60", action: async () => (await import("./features/cases-suite.js")).openLegalReadyReckonerModal() },
        { id: "vault", section: "बॅकअप व सुरक्षा", icon: "🗄️", label: "Encrypted Backup Vault", sub: "AES-256 Backup, Restore व Verify Drill", keywords: "backup vault restore export import encrypt", action: async () => (await import("./features/cases-vault.js")).openBackupVaultModal(() => void refreshHomeData()) },
        { id: "security", section: "बॅकअप व सुरक्षा", icon: "🔐", label: "App Lock (PIN / Biometric) व प्रोफाईल", sub: "PIN, Fingerprint, Auto-Lock, फर्म माहिती", keywords: "pin lock biometric fingerprint profile settings", action: async () => (await import("./features/cases-security.js")).openProfileAndSecurityModal() },
        { id: "audit", section: "बॅकअप व सुरक्षा", icon: "🧾", label: "Audit Log नोंदवही", sub: "प्रत्येक केस बदलाची सुरक्षित नोंद", keywords: "audit log history security", action: async () => (await import("./features/cases-security.js")).openAuditLogModal() },
        { id: "guardian", section: "बॅकअप व सुरक्षा", icon: "🛡️", label: "System Guardian & Auto-Repair", sub: "Crash Monitor व Cache रिपेअर", keywords: "guardian crash error repair cache", action: async () => (await import("./features/cases-security.js")).openSystemGuardianModal() },
        { id: "logout", section: "बॅकअप व सुरक्षा", icon: "🚪", label: "सुरक्षित लॉगआउट (Sign Out)", sub: "सेशन बंद करा", keywords: "logout signout exit", action: () => void secureSignOut() }
    ];
}
function closeSideDrawer() {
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
          </button>`).join("")}
      </div>`).join("");
    };
    drawer.innerHTML = `
    <div style="padding:14px;height:100%;display:flex;flex-direction:column;">
      <div class="row-between" style="margin-bottom:10px;">
        <div>
          <div style="font-weight:700;font-size:1rem;">${esc(biz)}</div>
          <div class="muted" style="font-size:0.75rem;">${esc(user?.email || "")}</div>
        </div>
        <button type="button" id="drwCloseBtn" class="sm">✕</button>
      </div>
      <input id="drwSearchInp" placeholder="🔍 मेन्यू शोधा (उदा. Backup, PIN, Cause...)" style="width:100%;margin-bottom:10px;" />
      <div id="drwListWrap" style="flex:1;overflow:auto;">${renderList()}</div>
    </div>
  `;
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
}
async function openCasesWorkspace() {
    const mod = await import("./features/cases.js");
    await mod.openCourtCasesModal();
}
function renderHomeDashboard() {
    const root = $("homeDashboardRoot");
    if (!root)
        return;
    const active = cachedCases.filter((c) => !isCaseClosedOrWithdrawn(c));
    const closed = cachedCases.length - active.length;
    const upcoming7 = active.filter((c) => { const d = diffDaysFromToday(c.nextHearingDate || ""); return d !== null && d >= 0 && d <= 7; }).length;
    const pendingDate = active.filter((c) => { const d = diffDaysFromToday(c.nextHearingDate || ""); return d === null || d < 0; }).length;
    const totalClaim = cachedCases.reduce((s, c) => s + getEffectivePrincipal(c), 0);
    const totalRec = cachedCases.reduce((s, c) => s + getCaseRecoveryAmt(c), 0);
    const totalExp = cachedCases.reduce((s, c) => s + getCaseFees(c).totalExp, 0);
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
    root.innerHTML = `
    <section class="card-box" style="padding:14px;margin-bottom:12px;">
      <div class="row-between" style="margin-bottom:10px;">
        <div>
          <div style="font-size:0.78rem;" class="muted">एकूण दावा पोर्टफोलिओ (${cachedCases.length} केसेस)</div>
          <div style="font-size:1.35rem;font-weight:800;color:#60a5fa;">${esc(money(totalClaim))}</div>
        </div>
        <button type="button" id="homeOpenCasesBtn" class="primary" style="padding:10px 16px;font-weight:700;">⚖️ केसेस उघडा</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:12px;text-align:center;">
        <div class="card-box" style="padding:8px 4px;"><div class="muted" style="font-size:0.7rem;">सुरू</div><div style="font-weight:700;color:#34d399;">${active.length}</div></div>
        <div class="card-box" style="padding:8px 4px;"><div class="muted" style="font-size:0.7rem;">निकाली</div><div style="font-weight:700;">${closed}</div></div>
        <div class="card-box" style="padding:8px 4px;"><div class="muted" style="font-size:0.7rem;">७ दिवसांत</div><div style="font-weight:700;color:#38bdf8;">${upcoming7}</div></div>
        <div class="card-box" style="padding:8px 4px;"><div class="muted" style="font-size:0.7rem;">तारीख बाकी</div><div style="font-weight:700;color:#f59e0b;">${pendingDate}</div></div>
      </div>
      <div class="muted" style="font-size:0.78rem;display:flex;justify-content:space-between;border-top:1px solid var(--border);padding-top:8px;">
        <span>वसुली: <strong style="color:#34d399;">${esc(money(totalRec))}</strong></span>
        <span>कायदेशीर खर्च: <strong style="color:#fbbf24;">${esc(money(totalExp))}</strong></span>
      </div>
    </section>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <button type="button" id="qCauseBtn" class="card-box" style="padding:12px;text-align:left;cursor:pointer;color:inherit;">
        <div style="font-size:1.2rem;">📋</div>
        <div style="font-weight:700;font-size:0.86rem;margin-top:4px;">Daily Cause List</div>
        <div class="muted" style="font-size:0.72rem;">आज/उद्या सुनावणी यादी</div>
      </button>
      <button type="button" id="qDirBtn" class="card-box" style="padding:12px;text-align:left;cursor:pointer;color:inherit;">
        <div style="font-size:1.2rem;">👨‍⚖️</div>
        <div style="font-weight:700;font-size:0.86rem;margin-top:4px;">वकील व न्यायाधीश</div>
        <div class="muted" style="font-size:0.72rem;">फी, केसेस व Call/WA</div>
      </button>
      <button type="button" id="qTimelineBtn" class="card-box" style="padding:12px;text-align:left;cursor:pointer;color:inherit;">
        <div style="font-size:1.2rem;">🕒</div>
        <div style="font-weight:700;font-size:0.86rem;margin-top:4px;">केस टाईमलाईन</div>
        <div class="muted" style="font-size:0.72rem;">तारीखवार संपूर्ण इतिहास</div>
      </button>
      <button type="button" id="qBooksBtn" class="card-box" style="padding:12px;text-align:left;cursor:pointer;color:inherit;">
        <div style="font-size:1.2rem;">📚</div>
        <div style="font-weight:700;font-size:0.86rem;margin-top:4px;">Statutory Books</div>
        <div class="muted" style="font-size:0.72rem;">Form 8, 9, 10, 13</div>
      </button>
      <button type="button" id="qVaultBtn" class="card-box" style="padding:12px;text-align:left;cursor:pointer;color:inherit;">
        <div style="font-size:1.2rem;">🗄️</div>
        <div style="font-weight:700;font-size:0.86rem;margin-top:4px;">Backup Vault</div>
        <div class="muted" style="font-size:0.72rem;">AES-256 Backup/Restore</div>
      </button>
      <button type="button" id="qBareActsBtn" class="card-box" style="padding:12px;text-align:left;cursor:pointer;color:inherit;">
        <div style="font-size:1.2rem;">📖</div>
        <div style="font-weight:700;font-size:0.86rem;margin-top:4px;">Bare Acts संदर्भ</div>
        <div class="muted" style="font-size:0.72rem;">NI 138, Order 37, Sec 60</div>
      </button>
    </div>
  `;
    root.querySelector("#homeOpenCasesBtn")?.addEventListener("click", () => void openCasesWorkspace());
    root.querySelector("#qCauseBtn")?.addEventListener("click", async () => (await import("./features/cases-suite.js")).openCauseListProModal(cachedCases));
    root.querySelector("#qDirBtn")?.addEventListener("click", async () => (await import("./features/cases-suite.js")).openAdvocateDirectoryModal(cachedCases));
    root.querySelector("#qTimelineBtn")?.addEventListener("click", async () => (await import("./features/cases-suite.js")).openCaseTimelineModal(cachedCases));
    root.querySelector("#qBooksBtn")?.addEventListener("click", async () => (await import("./features/books.js")).openStatutoryBooksWorkspace(cachedCases, "balance"));
    root.querySelector("#qVaultBtn")?.addEventListener("click", async () => (await import("./features/cases-vault.js")).openBackupVaultModal(() => void refreshHomeData()));
    root.querySelector("#qBareActsBtn")?.addEventListener("click", async () => (await import("./features/cases-suite.js")).openLegalReadyReckonerModal());
}
async function refreshHomeData() {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    try {
        cachedCases = await listCourtCases(uid);
    }
    catch (e) {
        showToast(e?.message || "केसेस लोड करताना त्रुटी.", "err");
    }
    renderHomeDashboard();
}
function wireEvents() {
    window.addEventListener("online", updateNetBadge);
    window.addEventListener("offline", updateNetBadge);
    updateNetBadge();
    $("menuOpenBtn")?.addEventListener("click", openSideDrawer);
    $("drawerBackdrop")?.addEventListener("click", closeSideDrawer);
    $("headerPrivacyBtn")?.addEventListener("click", () => {
        const next = !getState().ui.hideAmounts;
        setState({ ui: { hideAmounts: next } });
        renderHomeDashboard();
        showToast(next ? "🙈 Privacy Mode चालू (रकमा लपवल्या)" : "👁️ Privacy Mode बंद", "ok");
    });
    $("headerLockBtn")?.addEventListener("click", async () => {
        if (isPinEnabled()) {
            lockSessionNow();
        }
        else {
            (await import("./features/cases-security.js")).openProfileAndSecurityModal();
        }
    });
    $("headerBellBtn")?.addEventListener("click", async () => {
        (await import("./features/cases-suite.js")).openSmartAlertsModal(cachedCases);
    });
    $("bannerBackupBtn")?.addEventListener("click", async () => {
        (await import("./features/cases-vault.js")).openBackupVaultModal(() => void refreshHomeData());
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
            const provider = new window.firebase.auth.GoogleAuthProvider();
            await auth.signInWithPopup(provider);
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
    initSecurityWatcher();
    await initOfflinePersistence();
    wireEvents();
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("./sw.js").catch(() => { });
    }
    auth.onAuthStateChanged(async (u) => {
        $("splashScreen")?.classList.add("hidden");
        if (!u) {
            cachedCases = [];
            setState({ user: null });
            $("appShell")?.classList.add("hidden");
            $("authScreen")?.classList.remove("hidden");
            return;
        }
        setState({ user: { uid: u.uid, email: u.email, displayName: u.displayName } });
        const prof = await syncProfileFromCloud();
        const titleEl = $("brandTitleText");
        if (titleEl)
            titleEl.textContent = prof.bizName || "Vyaj Cases Pro";
        $("authScreen")?.classList.add("hidden");
        $("appShell")?.classList.remove("hidden");
        const launch = async () => {
            await refreshHomeData();
        };
        if (isPinEnabled() && !isUnlockedInSession()) {
            showPinOverlay({ mode: "unlock", title: prof.bizName || "Vyaj Cases Pro", onVerified: () => void launch() });
        }
        else {
            await launch();
        }
    });
}
void boot();
