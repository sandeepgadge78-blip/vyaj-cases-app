import { getState } from "../core/store.js";
import { getIstTodayIso, formatPaiseInr, toPaise } from "../core/ledger-v16.js";
import { CASE_TYPE_LABELS, CASE_STAGES, listCourtCases, saveCourtCase, diffDaysFromToday, computeNi138Deadlines, computeDarkhastAlert, isCaseClosedOrWithdrawn, getCaseRecoveryAmt, getEffectivePrincipal, getCaseFees } from "../data/cases-repo.js";
import { esc, fmtDateShort, cleanMobile, showToast, triggerCall, openWhatsApp, openModal, closeModal, printPureWhiteA4 } from "../ui/dom-utils.js";
function openTitledModal(id, title, bodyHtml, maxWidth = "660px") {
    const modal = openModal(id, `<div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="sm" data-vcp-close="${esc(id)}">✕</button></div>${bodyHtml}`, { maxWidth });
    modal.querySelector(`[data-vcp-close="${id}"]`)?.addEventListener("click", () => closeModal(id));
    return modal;
}
function money(n) {
    if (getState().ui.hideAmounts)
        return "₹••••";
    return formatPaiseInr(toPaise(n));
}
function addDaysIso(baseIso, days) {
    const dt = new Date(`${baseIso}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
}
const NOTIF_LAST_KEY = "vcp_daily_notif_iso_";
export function maybeNotifyDailyHearings(cases) {
    try {
        if (typeof Notification === "undefined" || Notification.permission !== "granted")
            return;
        const uid = getState().user?.uid || "anon";
        const todayIso = getIstTodayIso(0);
        if (localStorage.getItem(`${NOTIF_LAST_KEY}${uid}`) === todayIso)
            return;
        const todayList = cases.filter((c) => !isCaseClosedOrWithdrawn(c) && diffDaysFromToday(c.nextHearingDate || "") === 0);
        const tomList = cases.filter((c) => !isCaseClosedOrWithdrawn(c) && diffDaysFromToday(c.nextHearingDate || "") === 1);
        if (!todayList.length && !tomList.length)
            return;
        const parts = [];
        if (todayList.length)
            parts.push(`आज ${todayList.length} सुनावण्या`);
        if (tomList.length)
            parts.push(`उद्या ${tomList.length} सुनावण्या`);
        new Notification("⚖️ Vyaj Cases Pro — सुनावणी अलर्ट", {
            body: `${parts.join(" • ")}. तपशीलासाठी अ‍ॅप उघडा.`,
            icon: "./icon-192.png?v=2.0.3"
        });
        localStorage.setItem(`${NOTIF_LAST_KEY}${uid}`, todayIso);
    }
    catch { }
}
export function computeCaseAlerts(cases) {
    const alerts = [];
    for (const c of cases) {
        if (isCaseClosedOrWithdrawn(c))
            continue;
        const d = diffDaysFromToday(c.nextHearingDate || "");
        if (d === 0) {
            alerts.push({ severity: "urgent", tag: "आज सुनावणी", title: c.borrowerName, sub: `${c.caseNo || c.cnr || ""} • ${c.courtName || ""} • ${c.stage || ""}`, date: c.nextHearingDate });
        }
        else if (d === 1) {
            alerts.push({ severity: "urgent", tag: "उद्या सुनावणी", title: c.borrowerName, sub: `${c.caseNo || c.cnr || ""} • ${c.courtName || ""} • ${c.advocateName || ""}`, date: c.nextHearingDate });
        }
        else if (d !== null && d > 1 && d <= 7) {
            alerts.push({ severity: "info", tag: `${d} दिवसांत`, title: c.borrowerName, sub: `${fmtDateShort(c.nextHearingDate || "")} • ${c.courtName || ""}`, date: c.nextHearingDate });
        }
        else if (d === null || d < 0) {
            alerts.push({ severity: "warn", tag: "तारीख प्रलंबित", title: c.borrowerName, sub: c.nextHearingDate ? `जुनी तारीख: ${fmtDateShort(c.nextHearingDate)}` : "पुढील तारीख नोंदवा" });
        }
        if (c.caseType === "ni138" && (c.chequeBounceDate || c.noticeDate)) {
            const ni = computeNi138Deadlines(c.chequeBounceDate, c.noticeDate);
            if (!c.noticeDate && ni.noticeDaysLeft !== null && ni.noticeDaysLeft <= 7) {
                const msg = ni.noticeDaysLeft < 0
                    ? `नोटीस मुदत (30 दिवस) उलटली (${fmtDateShort(ni.noticeDeadline)})`
                    : `नोटीस पाठवण्यास ${ni.noticeDaysLeft} दिवस बाकी (${fmtDateShort(ni.noticeDeadline)})`;
                alerts.push({ severity: "urgent", tag: "NI 138 नोटीस", title: c.borrowerName, sub: msg });
            }
            if (c.noticeDate && !c.filingDate && ni.filingDaysLeft !== null && ni.filingDaysLeft <= 10) {
                const msg = ni.filingDaysLeft < 0
                    ? `केस दाखल मुदत (45 दिवस) उलटली (${fmtDateShort(ni.filingDeadline)})`
                    : `केस दाखल करण्यास ${ni.filingDaysLeft} दिवस बाकी (${fmtDateShort(ni.filingDeadline)})`;
                alerts.push({ severity: "urgent", tag: "NI 138 दाखल", title: c.borrowerName, sub: msg });
            }
        }
        if (c.decreeDate) {
            const dk = computeDarkhastAlert(c.decreeDate);
            if (dk && (dk.daysRemaining12Yr <= 365 || dk.requiresOrder21Rule22)) {
                const urgent = dk.daysRemaining12Yr <= 180;
                const msg = dk.daysRemaining12Yr <= 365
                    ? `12 वर्षांची Darkhast मुदत संपण्यास ${dk.daysRemaining12Yr} दिवस बाकी`
                    : `डिक्रीला ${dk.daysSinceDecree} दिवस झाले — Order 21 Rule 22 नोटीस आवश्यक`;
                alerts.push({ severity: urgent ? "urgent" : "warn", tag: "Darkhast मुदत", title: c.borrowerName, sub: msg });
            }
        }
    }
    const rank = { urgent: 0, warn: 1, info: 2 };
    alerts.sort((a, b) => rank[a.severity] - rank[b.severity]);
    return alerts;
}
function downloadHearingsIcs(cases) {
    const active = cases.filter((c) => !isCaseClosedOrWithdrawn(c) && c.nextHearingDate && /^\d{4}-\d{2}-\d{2}$/.test(c.nextHearingDate));
    if (!active.length) {
        showToast("कॅलेंडरसाठी कोणतीही सुनावणी तारीख नाही.", "err");
        return;
    }
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Vyaj Cases Pro//MR"];
    for (const c of active) {
        const dt = String(c.nextHearingDate).replace(/-/g, "");
        lines.push("BEGIN:VEVENT", `UID:${c.id}@vyaj-cases-pro`, `DTSTART;VALUE=DATE:${dt}`, `SUMMARY:सुनावणी: ${c.borrowerName} (${c.caseNo || c.cnr || ""})`, `LOCATION:${c.courtName || ""}`, `DESCRIPTION:वकील: ${c.advocateName || "-"} | स्टेज: ${c.stage || "-"}`, "END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `vyaj-hearings-${getIstTodayIso(0)}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    showToast(`📅 ${active.length} सुनावण्या .ics कॅलेंडर फाइलमध्ये सेव्ह झाल्या!`, "ok");
}
function bindVoiceDictation(btn, target, langSel, statusEl) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    let rec = null;
    let active = false;
    const stop = () => {
        active = false;
        try {
            rec?.stop();
        }
        catch { }
        rec = null;
        if (btn) {
            btn.textContent = "🎙️ बोला (Voice)";
            btn.classList.remove("danger");
        }
        if (statusEl)
            statusEl.textContent = "";
    };
    if (!btn || !target)
        return stop;
    if (!SR) {
        btn.addEventListener("click", () => showToast("या ब्राउझरमध्ये Voice-to-Text उपलब्ध नाही (Chrome / Samsung Browser वापरा).", "err"));
        return stop;
    }
    btn.addEventListener("click", () => {
        if (active) {
            stop();
            return;
        }
        try {
            rec = new SR();
            rec.lang = langSel?.value || "mr-IN";
            rec.interimResults = false;
            rec.continuous = false;
            active = true;
            btn.textContent = "⏹️ थांबा...";
            btn.classList.add("danger");
            if (statusEl)
                statusEl.textContent = "🎙️ ऐकत आहे... स्पष्ट बोला";
            rec.onresult = (ev) => {
                const parts = [];
                for (let i = ev.resultIndex; i < ev.results.length; i++) {
                    if (ev.results[i]?.isFinal)
                        parts.push(String(ev.results[i][0]?.transcript || "").trim());
                }
                const spoken = parts.join(" ").trim();
                if (spoken) {
                    target.value = target.value.trim() ? `${target.value.trim()} ${spoken}` : spoken;
                    showToast("✅ आवाज मजकुरात जोडला!", "ok");
                }
            };
            rec.onerror = (ev) => {
                if (ev?.error !== "aborted")
                    showToast(`Voice एरर: ${ev?.error || "माईक परवानगी तपासा"}`, "err");
                stop();
            };
            rec.onend = () => stop();
            rec.start();
        }
        catch {
            showToast("माईक सुरू करता आला नाही.", "err");
            stop();
        }
    });
    return stop;
}
export async function openSmartAlertsModal(preloaded) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const cases = preloaded || await listCourtCases(uid);
    const alerts = computeCaseAlerts(cases);
    const notifState = typeof Notification !== "undefined" ? Notification.permission : "unsupported";
    const listHtml = alerts.length
        ? alerts.map((a) => {
            const col = a.severity === "urgent" ? "#ef4444" : (a.severity === "warn" ? "#f59e0b" : "#38bdf8");
            return `
          <div class="card-box" style="padding:8px 10px;margin-bottom:6px;border-left:3px solid ${col};">
            <div class="row-between">
              <strong>${esc(a.title)}</strong>
              <span class="badge" style="border-color:${col};color:${col};">${esc(a.tag)}</span>
            </div>
            <div class="muted" style="font-size:0.78rem;margin-top:3px;">${esc(a.sub)}</div>
          </div>`;
        }).join("")
        : `<div class="muted" style="padding:18px;text-align:center;">🎉 सध्या कोणताही तातडीचा अलर्ट नाही!</div>`;
    openTitledModal("vcpAlertsModal", `🔔 स्मार्ट सुनावणी व मुदत अलर्ट (${alerts.length})`, `
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
      <button type="button" id="vcpAlertWaBtn" class="success sm" style="flex:1;">📲 WhatsApp समरी</button>
      <button type="button" id="vcpAlertIcsBtn" class="primary sm" style="flex:1;">📅 Calendar (.ics)</button>
      ${notifState !== "unsupported" ? `<button type="button" id="vcpAlertNotifBtn" class="sm" style="flex:1;">${notifState === "granted" ? "✅ अलर्ट चालू" : "🔔 Browser अलर्ट"}</button>` : ""}
    </div>
    <div style="max-height:58vh;overflow:auto;">${listHtml}</div>
  `);
    document.getElementById("vcpAlertWaBtn")?.addEventListener("click", () => {
        const urgent = alerts.filter((a) => a.severity === "urgent").slice(0, 20);
        const items = urgent.length ? urgent : alerts.slice(0, 15);
        const text = `⚖️ *Vyaj Cases Pro — सुनावणी अलर्ट (${fmtDateShort(getIstTodayIso(0))})*\n\n` +
            items.map((a, i) => `${i + 1}. [${a.tag}] *${a.title}* — ${a.sub}`).join("\n");
        openWhatsApp("", text);
    });
    document.getElementById("vcpAlertIcsBtn")?.addEventListener("click", () => downloadHearingsIcs(cases));
    document.getElementById("vcpAlertNotifBtn")?.addEventListener("click", async () => {
        if (typeof Notification === "undefined")
            return;
        const perm = await Notification.requestPermission();
        if (perm === "granted") {
            try {
                localStorage.removeItem(`${NOTIF_LAST_KEY}${uid}`);
            }
            catch { }
            maybeNotifyDailyHearings(cases);
            showToast("✅ डेली सुनावणी Browser अलर्ट चालू झाले!", "ok");
        }
        else {
            showToast("ब्राउझर सेटिंग्जमधून Notification परवानगी द्या.", "err");
        }
    });
}
export async function openHearingCalendarModal(preloaded, onUpdated) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const cases = preloaded || await listCourtCases(uid);
    const todayIso = getIstTodayIso(0);
    const [ty, tm] = todayIso.split("-").map(Number);
    let viewYear = ty;
    let viewMonth = tm - 1;
    let selectedIso = todayIso;
    const MONTHS_MR = ["जानेवारी", "फेब्रुवारी", "मार्च", "एप्रिल", "मे", "जून", "जुलै", "ऑगस्ट", "सप्टेंबर", "ऑक्टोबर", "नोव्हेंबर", "डिसेंबर"];
    const DAYS_MR = ["रवि", "सोम", "मंगळ", "बुध", "गुरु", "शुक्र", "शनि"];
    const byDate = new Map();
    for (const c of cases) {
        if (isCaseClosedOrWithdrawn(c) || !c.nextHearingDate)
            continue;
        const d = c.nextHearingDate.slice(0, 10);
        if (!byDate.has(d))
            byDate.set(d, []);
        byDate.get(d).push(c);
    }
    const render = () => {
        const firstDow = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
        const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
        const ymPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}`;
        let monthTotal = 0;
        let cells = DAYS_MR.map((d) => `<div class="muted" style="text-align:center;font-size:0.68rem;font-weight:700;padding:3px 0;">${d}</div>`).join("");
        for (let i = 0; i < firstDow; i++)
            cells += `<div></div>`;
        for (let day = 1; day <= daysInMonth; day++) {
            const iso = `${ymPrefix}-${String(day).padStart(2, "0")}`;
            const cnt = byDate.get(iso)?.length || 0;
            monthTotal += cnt;
            const isToday = iso === todayIso;
            const isSel = iso === selectedIso;
            const bg = isSel ? "var(--accent)" : (isToday ? "rgba(239,68,68,0.18)" : (cnt ? "rgba(56,189,248,0.12)" : "var(--meta-bg)"));
            const fg = isSel ? "#090a0d" : "inherit";
            const brd = isToday ? "1px solid #ef4444" : "1px solid var(--border)";
            cells += `<button type="button" data-cal-day="${iso}" style="min-height:40px;padding:3px 2px;border-radius:8px;background:${bg};color:${fg};border:${brd};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;font-size:0.76rem;">
        <span>${day}</span>
        ${cnt ? `<span style="font-size:0.62rem;font-weight:800;padding:0 5px;border-radius:999px;background:${isSel ? "#090a0d" : "#2563eb"};color:#fff;">${cnt}</span>` : ""}
      </button>`;
        }
        const dayCases = byDate.get(selectedIso) || [];
        const dayListHtml = dayCases.length
            ? dayCases.map((c, idx) => `
          <div class="card-box" style="padding:8px 10px;margin-bottom:6px;border-left:3px solid var(--accent);">
            <div class="row-between" style="gap:6px;">
              <strong style="font-size:0.84rem;">${idx + 1}. ${esc(c.borrowerName)}</strong>
              <button type="button" class="xs primary" data-cal-voice="${esc(c.id)}">🎙️ नोंद</button>
            </div>
            <div class="muted" style="font-size:0.74rem;margin-top:2px;">${esc(c.caseNo || c.cnr || "-")} • ${esc(c.courtName || "-")} • ${esc(c.stage || "-")}</div>
          </div>`).join("")
            : `<div class="muted" style="padding:12px;text-align:center;font-size:0.78rem;">${esc(fmtDateShort(selectedIso))} रोजी कोणतीही सुनावणी नाही.</div>`;
        openTitledModal("vcpCalendarModal", `📅 मासिक सुनावणी कॅलेंडर (${monthTotal} सुनावण्या)`, `
      <div class="row-between" style="margin-bottom:8px;gap:6px;">
        <button type="button" id="calPrevBtn" class="sm">◀ मागे</button>
        <strong style="font-size:0.92rem;">${MONTHS_MR[viewMonth]} ${viewYear}</strong>
        <div style="display:flex;gap:4px;">
          <button type="button" id="calTodayBtn" class="xs">आज</button>
          <button type="button" id="calNextBtn" class="sm">पुढे ▶</button>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:10px;">${cells}</div>
      <div class="row-between" style="margin-bottom:6px;padding-top:6px;border-top:1px solid var(--border);">
        <strong style="font-size:0.84rem;">📋 ${esc(fmtDateShort(selectedIso))} (${dayCases.length})</strong>
        ${dayCases.length ? `<button type="button" id="calBulkBtn" class="xs success">⚡ एकत्र तारीख बदला</button>` : ""}
      </div>
      <div style="max-height:30vh;overflow:auto;">${dayListHtml}</div>
    `);
        const root = document.getElementById("vcpCalendarModal");
        if (!root)
            return;
        root.querySelector("#calPrevBtn")?.addEventListener("click", () => { viewMonth--; if (viewMonth < 0) {
            viewMonth = 11;
            viewYear--;
        } render(); });
        root.querySelector("#calNextBtn")?.addEventListener("click", () => { viewMonth++; if (viewMonth > 11) {
            viewMonth = 0;
            viewYear++;
        } render(); });
        root.querySelector("#calTodayBtn")?.addEventListener("click", () => { viewYear = ty; viewMonth = tm - 1; selectedIso = todayIso; render(); });
        root.querySelectorAll("[data-cal-day]").forEach((b) => b.addEventListener("click", () => {
            selectedIso = b.getAttribute("data-cal-day") || todayIso;
            render();
        }));
        root.querySelector("#calBulkBtn")?.addEventListener("click", () => {
            closeModal("vcpCalendarModal");
            void openBulkAdjournModal(cases, selectedIso, onUpdated);
        });
        root.querySelectorAll("[data-cal-voice]").forEach((b) => b.addEventListener("click", () => {
            const cid = b.getAttribute("data-cal-voice") || "";
            closeModal("vcpCalendarModal");
            void openVoiceHearingNoteModal(cases, cid, onUpdated);
        }));
    };
    render();
}
export async function openBulkAdjournModal(preloaded, initialDate, onUpdated) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const cases = preloaded || await listCourtCases(uid);
    let fromDate = initialDate || getIstTodayIso(0);
    let stopVoice = null;
    const render = () => {
        stopVoice?.();
        const matches = cases.filter((c) => !isCaseClosedOrWithdrawn(c) && (fromDate === "ALL_PENDING"
            ? ((diffDaysFromToday(c.nextHearingDate || "") ?? -1) < 0)
            : c.nextHearingDate === fromDate));
        const stageOpts = `<option value="">-- सध्याचाच स्टेज ठेवा --</option>` +
            CASE_STAGES.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
        const rowsHtml = matches.length ? matches.map((c) => `
      <label class="card-box" style="display:flex;align-items:flex-start;gap:8px;padding:8px;margin-bottom:5px;cursor:pointer;">
        <input type="checkbox" data-ba-chk="${esc(c.id)}" checked style="margin-top:3px;" />
        <span style="flex:1;min-width:0;font-size:0.8rem;">
          <strong>${esc(c.borrowerName)}</strong> <span class="muted">(${esc(c.caseNo || c.cnr || "-")})</span>
          <div class="muted" style="font-size:0.72rem;">${esc(c.courtName || "-")} • ${esc(c.stage || "-")}</div>
        </span>
      </label>`).join("")
            : `<div class="muted" style="padding:14px;text-align:center;">या तारखेला एकही चालू केस नाही. वरून दुसरी तारीख निवडा.</div>`;
        openTitledModal("vcpBulkAdjournModal", "⚡ एकत्र सुनावणी तारीख बदला (Bulk Update)", `
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;align-items:center;">
        <input type="date" id="baFromDate" value="${fromDate === "ALL_PENDING" ? getIstTodayIso(0) : fromDate}" style="flex:1;" />
        <button type="button" id="baTodayBtn" class="xs">आज</button>
        <button type="button" id="baOverdueBtn" class="xs warn">जुन्या बाकी</button>
      </div>
      <div class="row-between" style="margin-bottom:6px;font-size:0.76rem;">
        <span>निवडलेल्या केसेस (${matches.length}):</span>
        <div style="display:flex;gap:6px;">
          <button type="button" id="baAllBtn" class="xs">सर्व निवडा</button>
          <button type="button" id="baNoneBtn" class="xs">कोणीही नाही</button>
        </div>
      </div>
      <div style="max-height:26vh;overflow:auto;margin-bottom:10px;">${rowsHtml}</div>
      <div class="card-box" style="padding:10px;">
        <div class="grid-2" style="gap:6px;margin-bottom:6px;">
          <div class="field"><label>📅 नवीन पुढील तारीख *</label><input type="date" id="baNextDate" value="${addDaysIso(getIstTodayIso(0), 15)}" /></div>
          <div class="field"><label>📌 नवीन स्टेज (ऐच्छिक)</label><select id="baNextStage">${stageOpts}</select></div>
        </div>
        <div class="field" style="margin-bottom:8px;">
          <div class="row-between"><label>📝 ऑर्डर / कारण टीप</label><div style="display:flex;gap:4px;"><select id="baLang" class="xs" style="padding:2px 4px;font-size:0.7rem;"><option value="mr-IN">मराठी</option><option value="en-IN">EN</option></select><button type="button" id="baVoiceBtn" class="xs primary">🎙️ बोला (Voice)</button></div></div>
          <input type="text" id="baNote" placeholder="उदा. न्यायाधीश रजेवर / पुढील तारीख दिली" />
        </div>
        <button type="button" id="baApplyBtn" class="success" style="width:100%;" ${matches.length ? "" : "disabled"}>✅ निवडलेल्या केसेस अपडेट करा</button>
        <div id="baStatus" class="muted" style="font-size:0.76rem;margin-top:6px;"></div>
      </div>
    `);
        const root = document.getElementById("vcpBulkAdjournModal");
        if (!root)
            return;
        stopVoice = bindVoiceDictation(root.querySelector("#baVoiceBtn"), root.querySelector("#baNote"), root.querySelector("#baLang"), root.querySelector("#baStatus"));
        root.querySelector("#baFromDate")?.addEventListener("change", (ev) => { fromDate = ev.target.value || getIstTodayIso(0); render(); });
        root.querySelector("#baTodayBtn")?.addEventListener("click", () => { fromDate = getIstTodayIso(0); render(); });
        root.querySelector("#baOverdueBtn")?.addEventListener("click", () => { fromDate = "ALL_PENDING"; render(); });
        root.querySelector("#baAllBtn")?.addEventListener("click", () => root.querySelectorAll("[data-ba-chk]").forEach((c) => { c.checked = true; }));
        root.querySelector("#baNoneBtn")?.addEventListener("click", () => root.querySelectorAll("[data-ba-chk]").forEach((c) => { c.checked = false; }));
        root.querySelector("#baApplyBtn")?.addEventListener("click", async () => {
            const nextDate = root.querySelector("#baNextDate")?.value || "";
            const nextStage = root.querySelector("#baNextStage")?.value || "";
            const note = root.querySelector("#baNote")?.value.trim() || "पुढील तारीख दिली (Bulk Update)";
            if (!nextDate) {
                showToast("नवीन पुढील तारीख निवडा.", "err");
                return;
            }
            const selectedIds = Array.from(root.querySelectorAll("[data-ba-chk]:checked")).map((x) => x.getAttribute("data-ba-chk") || "");
            if (!selectedIds.length) {
                showToast("किमान एक केस निवडा.", "err");
                return;
            }
            const btn = root.querySelector("#baApplyBtn");
            const st = root.querySelector("#baStatus");
            btn.disabled = true;
            let done = 0;
            let failed = 0;
            for (const id of selectedIds) {
                const c = matches.find((x) => x.id === id);
                if (!c)
                    continue;
                st.textContent = `अपडेट होत आहे: ${done + failed + 1}/${selectedIds.length} (${c.borrowerName})...`;
                try {
                    const hist = [...(c.hearings || [])];
                    if (c.nextHearingDate) {
                        hist.unshift({ date: c.nextHearingDate, stage: c.stage || "सुनावणी", orderNote: note, nextDate });
                    }
                    await saveCourtCase(uid, {
                        ...c,
                        nextHearingDate: nextDate,
                        stage: nextStage || c.stage,
                        hearings: hist
                    });
                    done++;
                }
                catch {
                    failed++;
                }
            }
            stopVoice?.();
            showToast(`✅ ${done} केसेस अपडेट झाल्या${failed ? ` (${failed} अयशस्वी)` : ""}!`, done ? "ok" : "err");
            closeModal("vcpBulkAdjournModal");
            onUpdated?.();
        });
    };
    render();
}
export async function openVoiceHearingNoteModal(preloaded, preselectCaseId, onUpdated) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const cases = (preloaded || await listCourtCases(uid)).filter((c) => !isCaseClosedOrWithdrawn(c));
    if (!cases.length) {
        showToast("कोणतीही चालू केस उपलब्ध नाही.", "err");
        return;
    }
    const opts = cases.map((c) => `<option value="${esc(c.id)}" ${c.id === preselectCaseId ? "selected" : ""}>${esc(c.borrowerName)} (${esc(c.caseNo || c.cnr || "-")})</option>`).join("");
    const stageOpts = `<option value="">-- सध्याचाच स्टेज --</option>` +
        CASE_STAGES.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
    openTitledModal("vcpVoiceNoteModal", "🎙️ बोलून सुनावणी नोंद (Voice-to-Text)", `
    <div style="display:flex;flex-direction:column;gap:8px;">
      <div class="field">
        <label>⚖️ केस निवडा</label>
        <select id="vnCaseSel" style="width:100%;">${opts}</select>
      </div>
      <div style="display:flex;gap:6px;align-items:center;">
        <select id="vnLang" style="flex:1;">
          <option value="mr-IN">🇮🇳 मराठी (Marathi)</option>
          <option value="en-IN">🇬🇧 English (India)</option>
          <option value="hi-IN">🇮🇳 हिंदी (Hindi)</option>
        </select>
        <button type="button" id="vnMicBtn" class="primary" style="flex:1;">🎙️ बोला (Voice)</button>
      </div>
      <div id="vnStatus" class="muted" style="font-size:0.76rem;min-height:16px;"></div>
      <div class="field">
        <label>📝 कोर्ट ऑर्डर / सुनावणी टीप (बोलून किंवा टाईप करा)</label>
        <textarea id="vnText" rows="4" placeholder="उदा. समन्स बजावले गेले, प्रतिवादी हजर, पुढील तारीख पुराव्यासाठी दिली..."></textarea>
      </div>
      <div class="grid-2" style="gap:6px;">
        <div class="field"><label>📅 पुढील तारीख (ऐच्छिक)</label><input type="date" id="vnNextDate" /></div>
        <div class="field"><label>📌 नवीन स्टेज (ऐच्छिक)</label><select id="vnStage">${stageOpts}</select></div>
      </div>
      <button type="button" id="vnSaveBtn" class="success" style="width:100%;">💾 सुनावणी नोंद सेव्ह करा</button>
    </div>
  `);
    const root = document.getElementById("vcpVoiceNoteModal");
    if (!root)
        return;
    const stopVoice = bindVoiceDictation(root.querySelector("#vnMicBtn"), root.querySelector("#vnText"), root.querySelector("#vnLang"), root.querySelector("#vnStatus"));
    root.querySelector("#vnSaveBtn")?.addEventListener("click", async () => {
        const cid = root.querySelector("#vnCaseSel")?.value || "";
        const note = root.querySelector("#vnText")?.value.trim() || "";
        const nextDate = root.querySelector("#vnNextDate")?.value || "";
        const nextStage = root.querySelector("#vnStage")?.value || "";
        if (!note && !nextDate) {
            showToast("आधी टीप बोला/लिहा किंवा पुढील तारीख निवडा.", "err");
            return;
        }
        const c = cases.find((x) => x.id === cid);
        if (!c)
            return;
        stopVoice();
        try {
            const hist = [...(c.hearings || [])];
            hist.unshift({
                date: c.nextHearingDate || getIstTodayIso(0),
                stage: nextStage || c.stage || "सुनावणी",
                orderNote: note || "सुनावणी अपडेट",
                ...(nextDate ? { nextDate } : {})
            });
            await saveCourtCase(uid, {
                ...c,
                ...(nextDate ? { nextHearingDate: nextDate } : {}),
                ...(nextStage ? { stage: nextStage } : {}),
                hearings: hist
            });
            showToast(`✅ '${c.borrowerName}' ची सुनावणी नोंद सेव्ह झाली!`, "ok");
            closeModal("vcpVoiceNoteModal");
            onUpdated?.();
        }
        catch (e) {
            showToast(e?.message || "सेव्ह करताना त्रुटी आली.", "err");
        }
    });
}
export async function openCauseListProModal(preloaded) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const cases = preloaded || await listCourtCases(uid);
    const todayIso = getIstTodayIso(0);
    const tomorrowIso = addDaysIso(todayIso, 1);
    let selectedDate = todayIso;
    let groupBy = "court";
    const renderBody = () => {
        const matches = cases.filter((c) => !isCaseClosedOrWithdrawn(c) && c.nextHearingDate === selectedDate);
        const groups = new Map();
        for (const c of matches) {
            const key = groupBy === "court" ? (c.courtName || "कोर्ट नमूद नाही") : (c.advocateName || "वकील नमूद नाही");
            if (!groups.has(key))
                groups.set(key, []);
            groups.get(key).push(c);
        }
        const html = groups.size
            ? Array.from(groups.entries()).map(([k, list]) => `
          <div class="card-box" style="padding:10px;margin-bottom:8px;">
            <div style="font-weight:700;color:var(--accent);margin-bottom:6px;">${groupBy === "court" ? "🏛️" : "👨‍⚖️"} ${esc(k)} (${list.length})</div>
            ${list.map((c, idx) => `
              <div style="padding:6px 0;border-top:1px solid var(--border);font-size:0.83rem;">
                <div><strong>${idx + 1}. ${esc(c.borrowerName)}</strong> <span class="muted">(${esc(c.caseNo || c.cnr || "-")})</span></div>
                <div class="muted" style="font-size:0.76rem;">स्टेज: ${esc(c.stage || "-")} • ${groupBy === "court" ? `वकील: ${esc(c.advocateName || "-")}` : `कोर्ट: ${esc(c.courtName || "-")}`}</div>
              </div>
            `).join("")}
          </div>`).join("")
            : `<div class="muted" style="padding:20px;text-align:center;">${esc(fmtDateShort(selectedDate))} रोजी कोणतीही सुनावणी नोंदवलेली नाही.</div>`;
        const el = document.getElementById("vcpCauseBody");
        if (el)
            el.innerHTML = html;
        return { matches, groups };
    };
    openTitledModal("vcpCauseListModal", "📋 Today Board & Daily Cause List", `
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;align-items:center;">
      <button type="button" id="clTodayBtn" class="sm primary">आज</button>
      <button type="button" id="clTomBtn" class="sm">उद्या</button>
      <input type="date" id="clDateInp" value="${todayIso}" style="flex:1;min-width:130px;" />
      <select id="clGroupSel">
        <option value="court">कोर्टानुसार</option>
        <option value="advocate">वकिलांनुसार</option>
      </select>
    </div>
    <div style="display:flex;gap:8px;margin-bottom:10px;">
      <button type="button" id="clPrintBtn" class="sm" style="flex:1;">🖨️ A4 Print</button>
      <button type="button" id="clWaBtn" class="sm success" style="flex:1;">📲 WhatsApp Cause List</button>
    </div>
    <div id="vcpCauseBody" style="max-height:54vh;overflow:auto;"></div>
  `);
    renderBody();
    const dateInp = document.getElementById("clDateInp");
    document.getElementById("clTodayBtn")?.addEventListener("click", () => { selectedDate = todayIso; dateInp.value = todayIso; renderBody(); });
    document.getElementById("clTomBtn")?.addEventListener("click", () => { selectedDate = tomorrowIso; dateInp.value = tomorrowIso; renderBody(); });
    dateInp?.addEventListener("change", () => { selectedDate = dateInp.value || todayIso; renderBody(); });
    document.getElementById("clGroupSel")?.addEventListener("change", (ev) => {
        groupBy = ev.target.value;
        renderBody();
    });
    document.getElementById("clPrintBtn")?.addEventListener("click", () => {
        const bodyEl = document.getElementById("vcpCauseBody");
        if (!bodyEl)
            return;
        printPureWhiteA4(`<h2>Daily Cause List — ${esc(fmtDateShort(selectedDate))}</h2>${bodyEl.innerHTML}`);
    });
    document.getElementById("clWaBtn")?.addEventListener("click", () => {
        const { matches, groups } = renderBody();
        if (!matches.length) {
            showToast("या तारखेला सुनावणी नाही.", "err");
            return;
        }
        let txt = `📋 *Daily Cause List — ${fmtDateShort(selectedDate)} (${matches.length} केसेस)*\n`;
        for (const [k, list] of groups.entries()) {
            txt += `\n*${k}* (${list.length}):\n`;
            list.forEach((c, i) => { txt += `${i + 1}. ${c.borrowerName} (${c.caseNo || c.cnr || "-"}) — ${c.stage || "-"}\n`; });
        }
        openWhatsApp("", txt);
    });
}
export async function openAdvocateDirectoryModal(preloaded) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const cases = preloaded || await listCourtCases(uid);
    const advMap = new Map();
    const judgeMap = new Map();
    for (const c of cases) {
        const adv = String(c.advocateName || "").trim();
        if (adv) {
            const k = adv.toLowerCase();
            const cur = advMap.get(k) || { name: adv, mobile: "", active: 0, closed: 0, totalFees: 0, courts: new Set() };
            if (!cur.mobile && c.advocateMobile)
                cur.mobile = cleanMobile(c.advocateMobile);
            if (isCaseClosedOrWithdrawn(c))
                cur.closed++;
            else
                cur.active++;
            cur.totalFees += getCaseFees(c).adv;
            if (c.courtName)
                cur.courts.add(c.courtName);
            advMap.set(k, cur);
        }
        const j = String(c.judgeName || "").trim();
        if (j) {
            const k = j.toLowerCase();
            const cur = judgeMap.get(k) || { name: j, count: 0, courts: new Set() };
            cur.count++;
            if (c.courtName)
                cur.courts.add(c.courtName);
            judgeMap.set(k, cur);
        }
    }
    let tab = "adv";
    const render = (q = "") => {
        const needle = q.trim().toLowerCase();
        const body = document.getElementById("vcpDirBody");
        if (!body)
            return;
        if (tab === "adv") {
            const list = Array.from(advMap.values())
                .filter((x) => !needle || `${x.name} ${x.mobile} ${Array.from(x.courts).join(" ")}`.toLowerCase().includes(needle))
                .sort((a, b) => b.active - a.active);
            body.innerHTML = list.length ? list.map((a) => `
        <div class="card-box" style="padding:10px;margin-bottom:8px;">
          <div class="row-between">
            <strong>👨‍⚖️ ${esc(a.name)}</strong>
            <span class="badge paid">सुरू: ${a.active} | बंद: ${a.closed}</span>
          </div>
          <div class="muted" style="font-size:0.78rem;margin:4px 0;">वकील फी: <strong>${esc(money(a.totalFees))}</strong> • कोर्ट: ${esc(Array.from(a.courts).slice(0, 2).join(", ") || "-")}</div>
          ${a.mobile ? `<div style="display:flex;gap:6px;margin-top:6px;">
            <button type="button" class="sm" data-dir-call="${esc(a.mobile)}">📞 Call</button>
            <button type="button" class="sm success" data-dir-wa="${esc(a.mobile)}" data-dir-name="${esc(a.name)}">📲 WhatsApp</button>
          </div>` : ""}
        </div>`).join("") : `<div class="muted" style="padding:16px;text-align:center;">कोणत्याही वकिलाची नोंद नाही.</div>`;
            body.querySelectorAll("[data-dir-call]").forEach((b) => b.addEventListener("click", () => triggerCall(b.getAttribute("data-dir-call") || "")));
            body.querySelectorAll("[data-dir-wa]").forEach((b) => b.addEventListener("click", () => openWhatsApp(b.getAttribute("data-dir-wa") || "", `नमस्कार ${b.getAttribute("data-dir-name") || ""} जी,`)));
        }
        else {
            const list = Array.from(judgeMap.values())
                .filter((x) => !needle || `${x.name} ${Array.from(x.courts).join(" ")}`.toLowerCase().includes(needle))
                .sort((a, b) => b.count - a.count);
            body.innerHTML = list.length ? list.map((j) => `
        <div class="card-box" style="padding:10px;margin-bottom:8px;">
          <div class="row-between"><strong>⚖️ ${esc(j.name)}</strong><span class="badge">${j.count} केसेस</span></div>
          <div class="muted" style="font-size:0.78rem;margin-top:4px;">${esc(Array.from(j.courts).join(" • ") || "-")}</div>
        </div>`).join("") : `<div class="muted" style="padding:16px;text-align:center;">न्यायाधीशांची नोंद नाही.</div>`;
        }
    };
    openTitledModal("vcpDirModal", "👨‍⚖️ वकील व न्यायाधीश डिरेक्टरी", `
    <div style="display:flex;gap:8px;margin-bottom:8px;">
      <button type="button" id="dirTabAdv" class="primary" style="flex:1;">वकील (${advMap.size})</button>
      <button type="button" id="dirTabJudge" class="sm" style="flex:1;">न्यायाधीश (${judgeMap.size})</button>
    </div>
    <input id="vcpDirSearch" placeholder="नाव किंवा कोर्ट शोधा..." style="width:100%;margin-bottom:10px;" />
    <div id="vcpDirBody" style="max-height:55vh;overflow:auto;"></div>
  `);
    render();
    const inp = document.getElementById("vcpDirSearch");
    inp?.addEventListener("input", () => render(inp.value));
    document.getElementById("dirTabAdv")?.addEventListener("click", () => { tab = "adv"; render(inp.value); });
    document.getElementById("dirTabJudge")?.addEventListener("click", () => { tab = "judge"; render(inp.value); });
}
export async function openCaseTimelineModal(preloaded) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const cases = preloaded || await listCourtCases(uid);
    if (!cases.length) {
        showToast("कोणतीही केस उपलब्ध नाही.", "err");
        return;
    }
    const opts = cases.map((c) => `<option value="${esc(c.id)}">${esc(c.borrowerName)} (${esc(c.caseNo || c.cnr || "-")})</option>`).join("");
    openTitledModal("vcpTimelineModal", "🕒 केस टाईमलाईन व संपूर्ण इतिहास", `
    <select id="tlCaseSel" style="width:100%;margin-bottom:8px;">${opts}</select>
    <div style="display:flex;gap:8px;margin-bottom:10px;">
      <button type="button" id="tlPrintBtn" class="sm" style="flex:1;">🖨️ A4 Print इतिहास</button>
      <button type="button" id="tlWaBtn" class="sm success" style="flex:1;">📲 WhatsApp समरी</button>
    </div>
    <div id="vcpTlBody" style="max-height:55vh;overflow:auto;"></div>
  `);
    const buildEvents = (c) => {
        const evs = [];
        if (c.filingDate)
            evs.push({ date: c.filingDate, tag: "केस दाखल", text: `${c.caseNo || c.cnr || ""} • ${c.courtName || ""}` });
        if (c.chequeBounceDate)
            evs.push({ date: c.chequeBounceDate, tag: "चेक बाऊन्स", text: "चेक बाऊन्स तारीख नोंद" });
        if (c.noticeDate)
            evs.push({ date: c.noticeDate, tag: "नोटीस", text: c.noticeRpadNo ? `कायदेशीर नोटीस (RPAD: ${c.noticeRpadNo})` : "कायदेशीर नोटीस पाठवली" });
        for (const h of c.hearings || []) {
            evs.push({ date: h.date || "", tag: h.stage || "सुनावणी", text: h.orderNote || "सुनावणी नोंद" });
        }
        for (const l of c.ledgerEntries || []) {
            evs.push({ date: l.date || "", tag: l.kind === "recovery" ? "वसुली" : "खर्च", text: `${money(Number(l.amount || 0))} — ${l.note || ""}` });
        }
        if (c.decreeDate)
            evs.push({ date: c.decreeDate, tag: "डिक्री / आदेश", text: `दावा रक्कम: ${money(getEffectivePrincipal(c))}` });
        if (c.nextHearingDate)
            evs.push({ date: c.nextHearingDate, tag: "पुढील सुनावणी", text: `स्टेज: ${c.stage || "-"}` });
        evs.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
        return evs;
    };
    const sel = document.getElementById("tlCaseSel");
    const render = () => {
        const c = cases.find((x) => x.id === sel.value) || cases[0];
        const evs = buildEvents(c);
        const body = document.getElementById("vcpTlBody");
        if (!body)
            return;
        body.innerHTML = `
      <div class="card-box" style="padding:10px;margin-bottom:8px;">
        <strong>${esc(c.borrowerName)}</strong> • <span class="muted">${esc(c.caseNo || c.cnr || "-")}</span>
        <div class="muted" style="font-size:0.78rem;margin-top:3px;">दावा: ${esc(money(getEffectivePrincipal(c)))} | वसुली: ${esc(money(getCaseRecoveryAmt(c)))} | खर्च: ${esc(money(getCaseFees(c).totalExp))}</div>
      </div>
      ${evs.length ? evs.map((e) => `
        <div class="card-box" style="padding:8px 10px;margin-bottom:6px;border-left:3px solid var(--accent);">
          <div class="row-between" style="font-size:0.76rem;"><span class="badge">${esc(e.tag)}</span><span class="muted">${esc(e.date ? fmtDateShort(e.date) : "-")}</span></div>
          <div style="font-size:0.83rem;margin-top:3px;">${esc(e.text)}</div>
        </div>`).join("") : `<div class="muted" style="text-align:center;padding:12px;">कोणतीही टाईमलाईन नोंद नाही.</div>`}
    `;
        return { c, evs };
    };
    render();
    sel?.addEventListener("change", () => render());
    document.getElementById("tlPrintBtn")?.addEventListener("click", () => {
        const body = document.getElementById("vcpTlBody");
        if (body)
            printPureWhiteA4(`<h2>केस टाईमलाईन इतिहास</h2>${body.innerHTML}`);
    });
    document.getElementById("tlWaBtn")?.addEventListener("click", () => {
        const res = render();
        if (!res)
            return;
        const { c, evs } = res;
        const txt = `⚖️ *केस इतिहास: ${c.borrowerName}* (${c.caseNo || c.cnr || "-"})\nकोर्ट: ${c.courtName || "-"}\nस्टेज: ${c.stage || "-"}\n\n` +
            evs.slice(0, 12).map((e) => `• ${e.date ? fmtDateShort(e.date) : "-"} [${e.tag}]: ${e.text}`).join("\n");
        openWhatsApp("", txt);
    });
}
const LEGAL_SECTIONS = [
    { cat: "NI Act 1881", title: "कलम 138 — चेक बाऊन्स मुदत", body: "1) चेक बाऊन्स झाल्यापासून 30 दिवसांच्या आत लेखी डिमांड नोटीस पाठवणे आवश्यक.\n2) नोटीस मिळाल्यापासून आरोपीला पैसे भरण्यासाठी 15 दिवसांची मुदत.\n3) 15 दिवस संपल्यापासून पुढील 30 दिवसांत मॅजिस्ट्रेट कोर्टात केस दाखल करणे." },
    { cat: "NI Act 1881", title: "कलम 143A व 148 — अंतरिम भरपाई (20%)", body: "कलम 143A: ट्रायल सुरू असताना कोर्ट आरोपीला चेक रकमेच्या 20% पर्यंत अंतरिम भरपाई (60 दिवसांत) देण्याचा आदेश देऊ शकते.\nकलम 148: अपीलात किमान 20% रक्कम जमा करणे बंधनकारक." },
    { cat: "CPC 1908", title: "Order 37 — Summary Suit (त्वरित वसुली दावा)", body: "चेक, प्रॉमिसरी नोट (वचनचिठ्ठी), बिल ऑफ एक्सचेंज किंवा लेखी करारावर आधारित निश्चित रकमेच्या वसुलीसाठी. प्रतिवादीला समन्स मिळाल्यापासून 10 दिवसांत हजर राहावे लागते; ठोस कारण नसेल तर त्वरित डिक्री मिळते." },
    { cat: "CPC 1908", title: "कलम 60 — पगार जप्ती नियम (Salary Attachment)", body: "डिक्री वसुलीसाठी पगार जप्त करताना पहिल्या ₹1,000 + उर्वरित पगाराचा 2/3 भाग जप्तीतून मुक्त असतो; म्हणजेच (निव्वळ पगार - ₹1,000) च्या 1/3 भागापर्यंतच जप्ती होऊ शकते (जास्तीत जास्त 24 महिने)." },
    { cat: "Limitation Act", title: "दावा व दरखास्त मुदत (Limitation)", body: "साधा पैशाचा / वचनचिठ्ठीचा दावा (Money Suit): देय तारखेपासून 3 वर्षे.\nडिक्री अंमलबजावणी (Darkhast / Execution): डिक्री तारखेपासून 12 वर्षे (Article 136)." },
    { cat: "Maharashtra Act", title: "महाराष्ट्र कोर्ट फी अधिनियम — कलम 43 रिफंड", body: "लोकअदालत किंवा समझोत्याने (Compromise / Settlement) केस निकाली निघाल्यास भरलेल्या कोर्ट फी चा 100% पर्यंत (किंवा टप्प्यानुसार 50%) रिफंड सर्टिफिकेट कोर्टाकडून मिळू शकते." },
    { cat: "Maharashtra Act", title: "महाराष्ट्र सावकारी (नियमन) अधिनियम, 2014", body: "वैध सावकारी परवाना असल्यासच न्यायालयात सावकारी कर्जाचा दावा चालतो (कलम 13). फॉर्म 8 (कॅशबुक), फॉर्म 9 (खातेवही), फॉर्म 10 (स्टेटमेंट) आणि वार्षिक हिशोब अद्ययावत ठेवणे बंधनकारक." }
];
export function openLegalReadyReckonerModal() {
    const render = (q = "") => {
        const needle = q.trim().toLowerCase();
        const list = LEGAL_SECTIONS.filter((x) => !needle || `${x.cat} ${x.title} ${x.body}`.toLowerCase().includes(needle));
        return list.map((x) => `
      <div class="card-box" style="padding:10px;margin-bottom:8px;">
        <span class="badge" style="margin-bottom:4px;">${esc(x.cat)}</span>
        <div style="font-weight:700;margin:4px 0;">${esc(x.title)}</div>
        <div style="font-size:0.82rem;white-space:pre-line;line-height:1.5;">${esc(x.body)}</div>
      </div>`).join("") || `<div class="muted" style="text-align:center;padding:16px;">संदर्भ सापडला नाही.</div>`;
    };
    openTitledModal("vcpLegalRefModal", "📚 ऑफलाइन कायदेशीर संदर्भ (Bare Acts)", `
    <input id="vcpLegalSearch" placeholder="कलम शोधा (उदा. 138, Order 37, Darkhast, Sec 60...)" style="width:100%;margin-bottom:10px;" />
    <div id="vcpLegalList" style="max-height:60vh;overflow:auto;">${render()}</div>
  `);
    document.getElementById("vcpLegalSearch")?.addEventListener("input", (ev) => {
        const el = document.getElementById("vcpLegalList");
        if (el)
            el.innerHTML = render(ev.target.value);
    });
}
export async function openPortfolioAnalyticsModal(preloaded) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const cases = preloaded || await listCourtCases(uid);
    let totalClaim = 0;
    let totalRec = 0;
    let totalAdv = 0;
    let totalBailiff = 0;
    let totalOther = 0;
    let activeCount = 0;
    let closedCount = 0;
    const byType = new Map();
    for (const c of cases) {
        const claim = getEffectivePrincipal(c);
        const rec = getCaseRecoveryAmt(c);
        const fees = getCaseFees(c);
        if (!isCaseClosedOrWithdrawn(c))
            totalClaim += claim;
        totalRec += rec;
        totalAdv += fees.adv;
        totalBailiff += fees.bSum + fees.bDec;
        totalOther += fees.otherExp;
        if (isCaseClosedOrWithdrawn(c))
            closedCount++;
        else
            activeCount++;
        const label = CASE_TYPE_LABELS[c.caseType] || String(c.caseType || "इतर");
        const cur = byType.get(label) || { count: 0, claim: 0, rec: 0 };
        cur.count++;
        cur.claim += claim;
        cur.rec += rec;
        byType.set(label, cur);
    }
    const totalExp = totalAdv + totalBailiff + totalOther;
    const netBalance = Math.max(0, totalClaim - totalRec);
    const typeRows = Array.from(byType.entries()).sort((a, b) => b[1].count - a[1].count).map(([k, v]) => `
    <div class="row-between" style="padding:6px 0;border-top:1px solid var(--border);font-size:0.83rem;">
      <div><strong>${esc(k)}</strong> <span class="muted">(${v.count})</span></div>
      <div>${esc(money(v.claim))}</div>
    </div>`).join("");
    openTitledModal("vcpAnalyticsModal", "📊 पोर्टफोलिओ व कायदेशीर खर्च Analytics", `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
      <div class="card-box" style="padding:10px;"><div class="muted" style="font-size:0.75rem;">एकूण केसेस</div><div style="font-size:1.1rem;font-weight:700;">${cases.length} <span class="muted" style="font-size:0.75rem;">(${activeCount} सुरू / ${closedCount} बंद)</span></div></div>
      <div class="card-box" style="padding:10px;"><div class="muted" style="font-size:0.75rem;">एकूण दावा (Claim)</div><div style="font-size:1.1rem;font-weight:700;color:#60a5fa;">${esc(money(totalClaim))}</div></div>
      <div class="card-box" style="padding:10px;"><div class="muted" style="font-size:0.75rem;">एकूण वसुली (Recovery)</div><div style="font-size:1.1rem;font-weight:700;color:#34d399;">${esc(money(totalRec))}</div></div>
      <div class="card-box" style="padding:10px;"><div class="muted" style="font-size:0.75rem;">येणे शिल्लक</div><div style="font-size:1.1rem;font-weight:700;color:#fbbf24;">${esc(money(netBalance))}</div></div>
    </div>
    <div class="card-box" style="padding:10px;margin-bottom:10px;">
      <h4 style="margin:0 0 6px;">💸 एकूण कायदेशीर खर्च: ${esc(money(totalExp))}</h4>
      <div class="muted" style="font-size:0.8rem;">वकील फी: <strong>${esc(money(totalAdv))}</strong> • बेलिफ खर्च: <strong>${esc(money(totalBailiff))}</strong> • इतर खर्च: <strong>${esc(money(totalOther))}</strong></div>
    </div>
    <div class="card-box" style="padding:10px;">
      <h4 style="margin:0 0 6px;">⚖️ केस प्रकारानुसार विभागणी</h4>
      ${typeRows || `<div class="muted">डेटा उपलब्ध नाही.</div>`}
    </div>
  `);
}
