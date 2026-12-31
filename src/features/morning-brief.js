import { isCaseClosedOrWithdrawn } from "../data/cases-repo.js";
import { computeLimitationAlerts } from "./legal-pro-stage4.js";
import { formatPaiseInr, getIstTodayIso, toPaise } from "../core/ledger-v16.js";
import { esc, fmtDateShort, openModal, closeModal, printPureWhiteA4, showToast } from "../ui/dom-utils.js";
export function buildMorningBriefSummary(cases, todayIso = getIstTodayIso()) {
    const tomorrowIso = getIstTodayIso(1);
    const active = cases.filter((c) => c && !c.duplicateOf && !isCaseClosedOrWithdrawn(c));
    const todayCases = active.filter((c) => (c.nextHearingDate || "").slice(0, 10) === todayIso);
    const tomorrowCases = active.filter((c) => (c.nextHearingDate || "").slice(0, 10) === tomorrowIso);
    const criticalLimits = computeLimitationAlerts(cases, todayIso).filter((a) => a.severity === "critical");
    let pendingWithdrawalPaise = 0n, pendingWithdrawalCount = 0;
    for (const c of cases) {
        if (!c || c.duplicateOf)
            continue;
        for (const s of c.salaryReceipts || []) {
            if (s && s.status === "court_deposited" && Number(s.amount) > 0) {
                pendingWithdrawalPaise += toPaise(s.amount);
                pendingWithdrawalCount++;
            }
        }
    }
    return { todayIso, tomorrowIso, todayCases, tomorrowCases, criticalLimits, pendingWithdrawalPaise, pendingWithdrawalCount };
}
export function buildMorningCourtBriefText(cases, todayIso = getIstTodayIso()) {
    const s = buildMorningBriefSummary(cases, todayIso);
    const lines = [
        `⚖️ *Vyaj Cases Pro — सकाळचा कोर्ट ब्रीफ (${fmtDateShort(s.todayIso)})*`,
        `━━━━━━━━━━━━━━━━━━`,
        `📅 *आजच्या सुनावण्या (${s.todayCases.length}):*`
    ];
    if (s.todayCases.length)
        s.todayCases.forEach((c, i) => lines.push(`${i + 1}. ${c.borrowerName} | ${c.caseNo || c.cnr || "Pending"} | ${c.courtName || "-"} (${c.stage || "-"})`));
    else
        lines.push("• आज कोणतीही सुनावणी नाही.");
    lines.push(`\n📆 *उद्याच्या सुनावण्या (${s.tomorrowCases.length}):*`);
    if (s.tomorrowCases.length)
        s.tomorrowCases.forEach((c, i) => lines.push(`${i + 1}. ${c.borrowerName} | ${c.caseNo || c.cnr || "Pending"} | ${c.courtName || "-"}`));
    else
        lines.push("• उद्या कोणतीही सुनावणी नाही.");
    if (s.criticalLimits.length) {
        lines.push(`\n🚨 *अतितातडीच्या कायदेशीर मुदती (${s.criticalLimits.length}):*`);
        s.criticalLimits.forEach((a) => lines.push(`• ${a.borrowerName}: ${a.rule} — ${a.detail}`));
    }
    if (s.pendingWithdrawalCount > 0)
        lines.push(`\n💰 *कोर्टात जमा (काढणे बाकी):* ${s.pendingWithdrawalCount} नोंदी • एकूण ${formatPaiseInr(s.pendingWithdrawalPaise)}`);
    return lines.join("\n");
}
export function openMorningCourtBriefModal(cases) {
    const briefText = buildMorningCourtBriefText(cases);
    const s = buildMorningBriefSummary(cases);
    openModal("morningBriefModal", `
    <div class="modal-head"><h3>☀️ सकाळचा कोर्ट ब्रीफ (${esc(fmtDateShort(s.todayIso))})</h3><button type="button" class="sm" id="mbX">✕</button></div>
    <div class="meta-box row-between" style="font-size:.73rem;margin-bottom:8px">
      <span>आज: <b>${s.todayCases.length}</b></span><span>उद्या: <b>${s.tomorrowCases.length}</b></span>
      <span>तातडी मुदत: <b style="color:#f87171">${s.criticalLimits.length}</b></span>
      <span>जमा बाकी: <b class="ok">${esc(formatPaiseInr(s.pendingWithdrawalPaise))}</b></span>
    </div>
    <textarea id="mbTxt" readonly style="width:100%;height:44vh;font-size:.75rem;line-height:1.45;margin-bottom:8px">${esc(briefText)}</textarea>
    <div class="row" style="gap:6px">
      <button type="button" class="primary sm" id="mbCopy" style="flex:1">📋 कॉपी करा</button>
      <button type="button" class="success sm" id="mbWa" style="flex:1">💬 WhatsApp</button>
      <button type="button" class="sm" id="mbPrint">🖨️ A4</button>
    </div>`, {
        maxWidth: "680px",
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#mbX")?.addEventListener("click", () => closeModal("morningBriefModal"));
            card.querySelector("#mbCopy")?.addEventListener("click", async () => { try {
                await navigator.clipboard.writeText(briefText);
                showToast("✅ कॉपी झाला!", "ok");
            }
            catch {
                showToast("कॉपी अयशस्वी", "err");
            } });
            card.querySelector("#mbWa")?.addEventListener("click", () => window.open(`https://wa.me/?text=${encodeURIComponent(briefText)}`, "_blank", "noopener"));
            card.querySelector("#mbPrint")?.addEventListener("click", () => printPureWhiteA4(`<pre style="font-family:sans-serif;white-space:pre-wrap;font-size:12px;line-height:1.6">${esc(briefText)}</pre>`));
        }
    });
}
