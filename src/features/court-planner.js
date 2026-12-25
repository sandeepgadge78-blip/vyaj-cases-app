import { isCaseClosedOrWithdrawn, computeCasesPortfolioTotals } from "../data/cases-repo.js";
import { getIstTodayIso, toPaise, formatPaiseInr } from "../core/ledger-v16.js";
import { getState } from "../core/store.js";
import { esc, openModal, closeModal, fmtDateShort } from "../ui/dom-utils.js";
import { computeCaseVasuliStats } from "./vasuli-pro.js";
export function healthFlags(c, today) {
    const flags = [];
    if (!isCaseClosedOrWithdrawn(c) && (!c.nextHearingDate || c.nextHearingDate < today))
        flags.push("पुढील तारीख तपासा");
    if (!c.caseFiles?.length && !c.courtDocs?.length)
        flags.push("कागदपत्रे नाहीत");
    if (c.caseFiles?.some(f => !f.verified || f.tags?.includes("Review")))
        flags.push("कागदपत्र तपासणी बाकी");
    if (c.caseType === "execution" && !c.parentCaseId)
        flags.push("मूळ केस जोडा");
    const recovery = computeCaseVasuliStats(c);
    if (recovery.courtPendingTotal > 0)
        flags.push("कोर्टातील रक्कम काढणे बाकी");
    if (recovery.missedMonths)
        flags.push("पगार कपात तपासा");
    if (c.tasks?.some(t => !t.done))
        flags.push("काम बाकी");
    return flags;
}
export function openPlanner(rows) {
    const today = getIstTodayIso();
    const cases = rows.filter(c => !c.duplicateOf && !c.userClosed);
    const totals = computeCasesPortfolioTotals(cases);
    const amount = (p) => getState().ui.hideAmounts ? "••••" : formatPaiseInr(p);
    const pending = cases.reduce((n, c) => n + toPaise(computeCaseVasuliStats(c).courtPendingTotal), 0n);
    const modal = openModal("courtPlanner", `
    <div class="modal-head"><h3>कोर्ट भेट व केस तपासणी</h3><button id="plannerExit">✕</button></div>
    <div class="card-box">चालू दावे व वसूलपात्र खर्चातून वसुली वजा करून बाकी <strong>${amount(totals.netPendingPaise)}</strong><br>
    कोर्टात जमा, काढणे बाकी <strong>${amount(pending)}</strong></div>
    <p class="muted">कोर्टातील जमा रक्कम हातात आलेल्या वसुलीत धरलेली नाही.</p>
    <input aria-label="तारीख" type="date" value="${today}"><select aria-label="यादी">
    <option value="visit">दिवसाचे नियोजन</option><option value="health">सर्व सूचना</option><option value="recovery">कोर्ट जमा बाकी</option></select>
    <div id="plannerList"></div><button id="plannerMore">आणखी दाखवा</button>`);
    const date = modal.querySelector("input"), mode = modal.querySelector("select");
    const more = modal.querySelector("#plannerMore");
    const list = modal.querySelector("#plannerList");
    let limit = 50;
    function render() {
        const filtered = cases.filter(c => mode.value === "visit" ? !!date.value && c.nextHearingDate === date.value && !isCaseClosedOrWithdrawn(c) :
            mode.value === "health" ? healthFlags(c, today).length : computeCaseVasuliStats(c).courtPendingTotal > 0)
            .sort((a, b) => (a.courtName || "").localeCompare(b.courtName || ""));
        more.hidden = filtered.length <= limit;
        list.innerHTML = `<p>${filtered.length} केसेस</p>` + filtered.slice(0, limit).map(c => {
            const flags = healthFlags(c, today);
            const tasks = (c.tasks || []).filter(t => !t.done).map(t => t.title).join(" · ");
            return `<section class="card-box" style="margin:8px 0;padding:12px">
      <strong>${esc(c.courtName || "कोर्ट नोंदलेले नाही")} · ${esc(fmtDateShort(c.nextHearingDate))}</strong>
      <p>${esc(c.borrowerName)} · ${esc(c.caseNo || c.cnr || "")}<br>${esc(c.stage)}</p>
      <p>${esc(c.advocateName || "")} ${esc(c.advocateMobile || "")}</p>
      <p>${esc(flags.join(" · "))}</p><p>${esc(tasks)}</p>
      <button data-open="${esc(c.id)}">केस उघडा</button></section>`;
        }).join("");
    }
    list.onclick = async (e) => {
        const id = e.target.closest("button")?.dataset.open;
        if (!id)
            return;
        const owner = getState().user;
        closeModal("courtPlanner");
        const mod = await import("./cases.js");
        if (getState().user === owner)
            await mod.openCourtCasesModal(undefined, id);
    };
    date.onchange = mode.onchange = () => { limit = 50; render(); };
    more.onclick = () => { limit += 50; render(); };
    modal.querySelector("#plannerExit").onclick = () => closeModal("courtPlanner");
    render();
}
