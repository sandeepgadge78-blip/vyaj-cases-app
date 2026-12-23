// Vyaj Cases Pro v2.0 - Smart Alerts, Daily Cause List, Advocate/Judge Directory, Case Timeline, Offline Bare Acts & Portfolio Analytics
import { getState } from "../core/store.js";
import { getIstTodayIso, formatPaiseInr, toPaise } from "../core/ledger-v16.js";
import {
  type CourtCase,
  CASE_TYPE_LABELS,
  listCourtCases,
  diffDaysFromToday,
  computeNi138Deadlines,
  computeDarkhastAlert,
  isCaseClosedOrWithdrawn,
  getCaseRecoveryAmt,
  getEffectivePrincipal,
  getCaseFees
} from "../data/cases-repo.js";
import { esc, fmtDateShort, cleanMobile, showToast, triggerCall, openWhatsApp, openModal, closeModal, printPureWhiteA4 } from "../ui/dom-utils.js";

function openTitledModal(id: string, title: string, bodyHtml: string, maxWidth = "660px"): HTMLElement {
  const modal = openModal(id, `<div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="sm" data-vcp-close="${esc(id)}">✕</button></div>${bodyHtml}`, { maxWidth });
  modal.querySelector(`[data-vcp-close="${id}"]`)?.addEventListener("click", () => closeModal(id));
  return modal;
}

function money(n: number): string {
  if (getState().ui.hideAmounts) return "₹••••";
  return formatPaiseInr(toPaise(n));
}

function addDaysIso(baseIso: string, days: number): string {
  const dt = new Date(`${baseIso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export interface AlertItem {
  severity: "urgent" | "warn" | "info";
  tag: string;
  title: string;
  sub: string;
  date?: string;
}

export function computeCaseAlerts(cases: CourtCase[]): AlertItem[] {
  const alerts: AlertItem[] = [];
  for (const c of cases) {
    if (isCaseClosedOrWithdrawn(c)) continue;
    const d = diffDaysFromToday(c.nextHearingDate || "");
    if (d === 0) {
      alerts.push({ severity: "urgent", tag: "आज सुनावणी", title: c.borrowerName, sub: `${c.caseNo || c.cnr || ""} • ${c.courtName || ""} • ${c.stage || ""}`, date: c.nextHearingDate });
    } else if (d === 1) {
      alerts.push({ severity: "urgent", tag: "उद्या सुनावणी", title: c.borrowerName, sub: `${c.caseNo || c.cnr || ""} • ${c.courtName || ""} • ${c.advocateName || ""}`, date: c.nextHearingDate });
    } else if (d !== null && d > 1 && d <= 7) {
      alerts.push({ severity: "info", tag: `${d} दिवसांत`, title: c.borrowerName, sub: `${fmtDateShort(c.nextHearingDate || "")} • ${c.courtName || ""}`, date: c.nextHearingDate });
    } else if (d === null || d < 0) {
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

function downloadHearingsIcs(cases: CourtCase[]): void {
  const active = cases.filter((c) => !isCaseClosedOrWithdrawn(c) && c.nextHearingDate && /^\d{4}-\d{2}-\d{2}$/.test(c.nextHearingDate));
  if (!active.length) { showToast("कॅलेंडरसाठी कोणतीही सुनावणी तारीख नाही.", "err"); return; }
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Vyaj Cases Pro//MR"];
  for (const c of active) {
    const dt = String(c.nextHearingDate).replace(/-/g, "");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${c.id}@vyaj-cases-pro`,
      `DTSTART;VALUE=DATE:${dt}`,
      `SUMMARY:सुनावणी: ${c.borrowerName} (${c.caseNo || c.cnr || ""})`,
      `LOCATION:${c.courtName || ""}`,
      `DESCRIPTION:वकील: ${c.advocateName || "-"} | स्टेज: ${c.stage || "-"}`,
      "END:VEVENT"
    );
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

// ===== 1. Smart Hearing & Deadline Bell =====
export async function openSmartAlertsModal(preloaded?: CourtCase[]): Promise<void> {
  const uid = getState().user?.uid;
  if (!uid) return;
  const cases = preloaded || await listCourtCases(uid);
  const alerts = computeCaseAlerts(cases);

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
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
      <button type="button" id="vcpAlertWaBtn" class="success" style="flex:1;">📲 WhatsApp समरी पाठवा</button>
      <button type="button" id="vcpAlertIcsBtn" class="primary" style="flex:1;">📅 Calendar (.ics)</button>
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
}

// ===== 2. Today Board & Advocate/Court-Wise Daily Cause List =====
export async function openCauseListProModal(preloaded?: CourtCase[]): Promise<void> {
  const uid = getState().user?.uid;
  if (!uid) return;
  const cases = preloaded || await listCourtCases(uid);
  const todayIso = getIstTodayIso(0);
  const tomorrowIso = addDaysIso(todayIso, 1);

  let selectedDate = todayIso;
  let groupBy: "court" | "advocate" = "court";

  const renderBody = () => {
    const matches = cases.filter((c) => !isCaseClosedOrWithdrawn(c) && c.nextHearingDate === selectedDate);
    const groups = new Map<string, CourtCase[]>();
    for (const c of matches) {
      const key = groupBy === "court" ? (c.courtName || "कोर्ट नमूद नाही") : (c.advocateName || "वकील नमूद नाही");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(c);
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
    if (el) el.innerHTML = html;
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
  const dateInp = document.getElementById("clDateInp") as HTMLInputElement;
  document.getElementById("clTodayBtn")?.addEventListener("click", () => { selectedDate = todayIso; dateInp.value = todayIso; renderBody(); });
  document.getElementById("clTomBtn")?.addEventListener("click", () => { selectedDate = tomorrowIso; dateInp.value = tomorrowIso; renderBody(); });
  dateInp?.addEventListener("change", () => { selectedDate = dateInp.value || todayIso; renderBody(); });
  document.getElementById("clGroupSel")?.addEventListener("change", (ev) => {
    groupBy = (ev.target as HTMLSelectElement).value as "court" | "advocate";
    renderBody();
  });

  document.getElementById("clPrintBtn")?.addEventListener("click", () => {
    const bodyEl = document.getElementById("vcpCauseBody");
    if (!bodyEl) return;
    printPureWhiteA4(`<h2>Daily Cause List — ${esc(fmtDateShort(selectedDate))}</h2>${bodyEl.innerHTML}`);
  });

  document.getElementById("clWaBtn")?.addEventListener("click", () => {
    const { matches, groups } = renderBody();
    if (!matches.length) { showToast("या तारखेला सुनावणी नाही.", "err"); return; }
    let txt = `📋 *Daily Cause List — ${fmtDateShort(selectedDate)} (${matches.length} केसेस)*\n`;
    for (const [k, list] of groups.entries()) {
      txt += `\n*${k}* (${list.length}):\n`;
      list.forEach((c, i) => { txt += `${i + 1}. ${c.borrowerName} (${c.caseNo || c.cnr || "-"}) — ${c.stage || "-"}\n`; });
    }
    openWhatsApp("", txt);
  });
}

// ===== 3. Advocate, Judge & Opposing Lawyer Directory =====
export async function openAdvocateDirectoryModal(preloaded?: CourtCase[]): Promise<void> {
  const uid = getState().user?.uid;
  if (!uid) return;
  const cases = preloaded || await listCourtCases(uid);

  type DirRow = { name: string; mobile: string; active: number; closed: number; totalFees: number; courts: Set<string> };
  const advMap = new Map<string, DirRow>();
  const judgeMap = new Map<string, { name: string; count: number; courts: Set<string> }>();

  for (const c of cases) {
    const adv = String(c.advocateName || "").trim();
    if (adv) {
      const k = adv.toLowerCase();
      const cur = advMap.get(k) || { name: adv, mobile: "", active: 0, closed: 0, totalFees: 0, courts: new Set<string>() };
      if (!cur.mobile && c.advocateMobile) cur.mobile = cleanMobile(c.advocateMobile);
      if (isCaseClosedOrWithdrawn(c)) cur.closed++; else cur.active++;
      cur.totalFees += getCaseFees(c).adv;
      if (c.courtName) cur.courts.add(c.courtName);
      advMap.set(k, cur);
    }
    const j = String(c.judgeName || "").trim();
    if (j) {
      const k = j.toLowerCase();
      const cur = judgeMap.get(k) || { name: j, count: 0, courts: new Set<string>() };
      cur.count++;
      if (c.courtName) cur.courts.add(c.courtName);
      judgeMap.set(k, cur);
    }
  }

  let tab: "adv" | "judge" = "adv";
  const render = (q = "") => {
    const needle = q.trim().toLowerCase();
    const body = document.getElementById("vcpDirBody");
    if (!body) return;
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
    } else {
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
  const inp = document.getElementById("vcpDirSearch") as HTMLInputElement;
  inp?.addEventListener("input", () => render(inp.value));
  document.getElementById("dirTabAdv")?.addEventListener("click", () => { tab = "adv"; render(inp.value); });
  document.getElementById("dirTabJudge")?.addEventListener("click", () => { tab = "judge"; render(inp.value); });
}

// ===== 4. Chronological Case Timeline & Hearing History =====
export async function openCaseTimelineModal(preloaded?: CourtCase[]): Promise<void> {
  const uid = getState().user?.uid;
  if (!uid) return;
  const cases = preloaded || await listCourtCases(uid);
  if (!cases.length) { showToast("कोणतीही केस उपलब्ध नाही.", "err"); return; }

  const opts = cases.map((c) => `<option value="${esc(c.id)}">${esc(c.borrowerName)} (${esc(c.caseNo || c.cnr || "-")})</option>`).join("");
  openTitledModal("vcpTimelineModal", "🕒 केस टाईमलाईन व संपूर्ण इतिहास", `
    <select id="tlCaseSel" style="width:100%;margin-bottom:8px;">${opts}</select>
    <div style="display:flex;gap:8px;margin-bottom:10px;">
      <button type="button" id="tlPrintBtn" class="sm" style="flex:1;">🖨️ A4 Print इतिहास</button>
      <button type="button" id="tlWaBtn" class="sm success" style="flex:1;">📲 WhatsApp समरी</button>
    </div>
    <div id="vcpTlBody" style="max-height:55vh;overflow:auto;"></div>
  `);

  const buildEvents = (c: CourtCase) => {
    const evs: Array<{ date: string; tag: string; text: string }> = [];
    if (c.filingDate) evs.push({ date: c.filingDate, tag: "केस दाखल", text: `${c.caseNo || c.cnr || ""} • ${c.courtName || ""}` });
    if (c.chequeBounceDate) evs.push({ date: c.chequeBounceDate, tag: "चेक बाऊन्स", text: "चेक बाऊन्स तारीख नोंद" });
    if (c.noticeDate) evs.push({ date: c.noticeDate, tag: "नोटीस", text: c.noticeRpadNo ? `कायदेशीर नोटीस (RPAD: ${c.noticeRpadNo})` : "कायदेशीर नोटीस पाठवली" });
    for (const h of c.hearings || []) {
      evs.push({ date: h.date || "", tag: h.stage || "सुनावणी", text: h.orderNote || "सुनावणी नोंद" });
    }
    for (const l of c.ledgerEntries || []) {
      evs.push({ date: l.date || "", tag: l.kind === "recovery" ? "वसुली" : "खर्च", text: `${money(Number(l.amount || 0))} — ${l.note || ""}` });
    }
    if (c.decreeDate) evs.push({ date: c.decreeDate, tag: "डिक्री / आदेश", text: `दावा रक्कम: ${money(getEffectivePrincipal(c))}` });
    if (c.nextHearingDate) evs.push({ date: c.nextHearingDate, tag: "पुढील सुनावणी", text: `स्टेज: ${c.stage || "-"}` });
    evs.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    return evs;
  };

  const sel = document.getElementById("tlCaseSel") as HTMLSelectElement;
  const render = () => {
    const c = cases.find((x) => x.id === sel.value) || cases[0];
    const evs = buildEvents(c);
    const body = document.getElementById("vcpTlBody");
    if (!body) return;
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
    if (body) printPureWhiteA4(`<h2>केस टाईमलाईन इतिहास</h2>${body.innerHTML}`);
  });
  document.getElementById("tlWaBtn")?.addEventListener("click", () => {
    const res = render();
    if (!res) return;
    const { c, evs } = res;
    const txt = `⚖️ *केस इतिहास: ${c.borrowerName}* (${c.caseNo || c.cnr || "-"})\nकोर्ट: ${c.courtName || "-"}\nस्टेज: ${c.stage || "-"}\n\n` +
      evs.slice(0, 12).map((e) => `• ${e.date ? fmtDateShort(e.date) : "-"} [${e.tag}]: ${e.text}`).join("\n");
    openWhatsApp("", txt);
  });
}

// ===== 5. Offline Legal Ready Reckoner (Bare Acts & Limitation Guide) =====
const LEGAL_SECTIONS = [
  { cat: "NI Act 1881", title: "कलम 138 — चेक बाऊन्स मुदत", body: "1) चेक बाऊन्स झाल्यापासून 30 दिवसांच्या आत लेखी डिमांड नोटीस पाठवणे आवश्यक.\n2) नोटीस मिळाल्यापासून आरोपीला पैसे भरण्यासाठी 15 दिवसांची मुदत.\n3) 15 दिवस संपल्यापासून पुढील 30 दिवसांत मॅजिस्ट्रेट कोर्टात केस दाखल करणे." },
  { cat: "NI Act 1881", title: "कलम 143A व 148 — अंतरिम भरपाई (20%)", body: "कलम 143A: ट्रायल सुरू असताना कोर्ट आरोपीला चेक रकमेच्या 20% पर्यंत अंतरिम भरपाई (60 दिवसांत) देण्याचा आदेश देऊ शकते.\nकलम 148: अपीलात किमान 20% रक्कम जमा करणे बंधनकारक." },
  { cat: "CPC 1908", title: "Order 37 — Summary Suit (त्वरित वसुली दावा)", body: "चेक, प्रॉमिसरी नोट (वचनचिठ्ठी), बिल ऑफ एक्सचेंज किंवा लेखी करारावर आधारित निश्चित रकमेच्या वसुलीसाठी. प्रतिवादीला समन्स मिळाल्यापासून 10 दिवसांत हजर राहावे लागते; ठोस कारण नसेल तर त्वरित डिक्री मिळते." },
  { cat: "CPC 1908", title: "कलम 60 — पगार जप्ती नियम (Salary Attachment)", body: "डिक्री वसुलीसाठी पगार जप्त करताना पहिल्या ₹1,000 + उर्वरित पगाराचा 2/3 भाग जप्तीतून मुक्त असतो; म्हणजेच (निव्वळ पगार - ₹1,000) च्या 1/3 भागापर्यंतच जप्ती होऊ शकते (जास्तीत जास्त 24 महिने)." },
  { cat: "Limitation Act", title: "दावा व दरखास्त मुदत (Limitation)", body: "साधा पैशाचा / वचनचिठ्ठीचा दावा (Money Suit): देय तारखेपासून 3 वर्षे.\nडिक्री अंमलबजावणी (Darkhast / Execution): डिक्री तारखेपासून 12 वर्षे (Article 136)." },
  { cat: "Maharashtra Act", title: "महाराष्ट्र कोर्ट फी अधिनियम — कलम 43 रिफंड", body: "लोकअदालत किंवा समझोत्याने (Compromise / Settlement) केस निकाली निघाल्यास भरलेल्या कोर्ट फी चा 100% पर्यंत (किंवा टप्प्यानुसार 50%) रिफंड सर्टिफिकेट कोर्टाकडून मिळू शकते." },
  { cat: "Maharashtra Act", title: "महाराष्ट्र सावकारी (नियमन) अधिनियम, 2014", body: "वैध सावकारी परवाना असल्यासच न्यायालयात सावकारी कर्जाचा दावा चालतो (कलम 13). फॉर्म 8 (कॅशबुक), फॉर्म 9 (खातेवही), फॉर्म 10 (स्टेटमेंट) आणि वार्षिक हिशोब अद्ययावत ठेवणे बंधनकारक." }
];

export function openLegalReadyReckonerModal(): void {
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
    if (el) el.innerHTML = render((ev.target as HTMLInputElement).value);
  });
}

// ===== 6. Portfolio, Recovery & Legal Expense Analytics =====
export async function openPortfolioAnalyticsModal(preloaded?: CourtCase[]): Promise<void> {
  const uid = getState().user?.uid;
  if (!uid) return;
  const cases = preloaded || await listCourtCases(uid);

  let totalClaim = 0; let totalRec = 0; let totalAdv = 0; let totalBailiff = 0; let totalOther = 0;
  let activeCount = 0; let closedCount = 0;
  const byType = new Map<string, { count: number; claim: number; rec: number }>();

  for (const c of cases) {
    const claim = getEffectivePrincipal(c);
    const rec = getCaseRecoveryAmt(c);
    const fees = getCaseFees(c);
    if (!isCaseClosedOrWithdrawn(c)) totalClaim += claim;
    totalRec += rec;
    totalAdv += fees.adv;
    totalBailiff += fees.bSum + fees.bDec;
    totalOther += fees.otherExp;
    if (isCaseClosedOrWithdrawn(c)) closedCount++; else activeCount++;
    const label = CASE_TYPE_LABELS[c.caseType as keyof typeof CASE_TYPE_LABELS] || String(c.caseType || "इतर");
    const cur = byType.get(label) || { count: 0, claim: 0, rec: 0 };
    cur.count++; cur.claim += claim; cur.rec += rec;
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
