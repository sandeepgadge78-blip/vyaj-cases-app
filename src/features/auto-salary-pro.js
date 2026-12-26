import { esc, openModal, closeModal, showToast } from "../ui/dom-utils.js";
const MR_MONTHS = ["जाने", "फेब्रु", "मार्च", "एप्रिल", "मे", "जून", "जुलै", "ऑग", "सप्टें", "ऑक्टो", "नोव्हें", "डिसें"];
const fmtInr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;
export function getCurrentYm() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export function getTodayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function fmtYmMr(ym) {
    const m = String(ym || "").match(/^(\d{4})-(\d{2})$/);
    return m ? `${MR_MONTHS[Math.max(0, Math.min(11, Number(m[2]) - 1))]} ${m[1]}` : ym || "-";
}
function nextYm(ym) {
    const m = ym.match(/^(\d{4})-(\d{2})$/);
    if (!m)
        return getCurrentYm();
    let y = Number(m[1]), mo = Number(m[2]) + 1;
    if (mo > 12) {
        mo = 1;
        y++;
    }
    return `${y}-${String(mo).padStart(2, "0")}`;
}
function getReceipts(c) {
    const arr = c.salaryReceipts;
    return Array.isArray(arr) ? arr : [];
}
export function isAutoSalaryPaused(c) {
    return Boolean((c.legalMeta || {}).autoSalaryPaused);
}
export function isCaseClosedOrSettled(c) {
    const anyC = c;
    return Boolean(anyC.userClosed || Number(anyC.fullSettlement?.amount || 0) > 0);
}
export function getEffectiveMonthlyRate(c) {
    const explicit = Number(c.monthlySalaryAmount || 0);
    if (explicit > 0)
        return explicit;
    const recs = getReceipts(c).filter((r) => r.status !== "carried_forward" && Number(r.amount) > 0);
    if (!recs.length)
        return 0;
    return Number([...recs].sort((a, b) => (b.month || "").localeCompare(a.month || ""))[0]?.amount || 0);
}
export function recalcCaseVasuliTotals(c, nextReceipts) {
    const anyC = c;
    const courtPending = nextReceipts.filter((r) => r.status === "court_deposited").reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const salaryWithdrawn = nextReceipts.filter((r) => r.status === "withdrawn").reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const totalWithdrawn = salaryWithdrawn + Number(anyC.fullSettlement?.amount || 0);
    const totalDeposited = totalWithdrawn + courtPending;
    const cleanReceipts = nextReceipts.map((r) => {
        const o = { id: r.id, month: r.month, amount: Number(r.amount) || 0, status: r.status };
        if (r.depositedDate)
            o.depositedDate = r.depositedDate;
        if (r.withdrawnDate)
            o.withdrawnDate = r.withdrawnDate;
        if (r.note)
            o.note = r.note;
        if (r.carriedAmount)
            o.carriedAmount = Number(r.carriedAmount) || 0;
        if (r.mergedIntoMonth)
            o.mergedIntoMonth = r.mergedIntoMonth;
        return o;
    });
    return {
        ...c,
        salaryReceipts: cleanReceipts,
        courtDepositedTotal: totalDeposited,
        courtWithdrawnTotal: totalWithdrawn,
        recoveredTotal: Math.max(totalWithdrawn, Number(c.recoveredTotal || 0) - Math.max(0, Number(anyC.courtWithdrawnTotal || 0) - totalWithdrawn)),
        updatedAt: new Date().toISOString()
    };
}
export function computeMonthlyAndCourtStats(cases) {
    const curYm = getCurrentYm();
    let monthlyTotal = 0, monthlyActiveCases = 0, courtPendingTotal = 0, courtPendingCases = 0, courtPendingMonths = 0;
    const monthlyList = [];
    const courtList = [];
    for (const c of cases) {
        const recs = getReceipts(c);
        const pendingRows = recs.filter((r) => r.status === "court_deposited" && Number(r.amount) > 0).sort((a, b) => (b.month || "").localeCompare(a.month || ""));
        const pendingAmt = pendingRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
        if (pendingAmt > 0) {
            courtPendingTotal += pendingAmt;
            courtPendingCases++;
            courtPendingMonths += pendingRows.length;
            courtList.push({ c, pendingAmt, rows: pendingRows });
        }
        const rate = getEffectiveMonthlyRate(c), paused = isAutoSalaryPaused(c);
        if (rate > 0 && !isCaseClosedOrSettled(c)) {
            if (!paused) {
                monthlyTotal += rate;
                monthlyActiveCases++;
            }
            const curRow = recs.find((r) => r.month === curYm);
            const recent = [...recs].sort((a, b) => (b.month || "").localeCompare(a.month || "")).slice(0, 2);
            monthlyList.push({ c, rate, paused, curStatus: curRow ? curRow.status : "not_added", pendingAmt, pendingCount: pendingRows.length, missedStreak: recent.filter((r) => r.status === "carried_forward").length });
        }
    }
    monthlyList.sort((a, b) => b.rate - a.rate);
    courtList.sort((a, b) => b.pendingAmt - a.pendingAmt);
    return { monthlyTotal, monthlyActiveCases, courtPendingTotal, courtPendingCases, courtPendingMonths, monthlyList, courtList };
}
export function renderMonthlyAndCourtStripHtml(cases) {
    const st = computeMonthlyAndCourtStats(cases);
    return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:0 0 7px">
    <button type="button" id="ccMonthlyCutTile" style="display:flex;align-items:center;justify-content:space-between;padding:7px 10px;border-radius:11px;background:rgba(59,130,246,.12);border:1px solid rgba(96,165,250,.4);text-align:left;cursor:pointer">
      <div style="min-width:0"><div style="font-size:.63rem;color:#93c5fd;font-weight:800">📅 मासिक पगार कटिंग</div><div style="font-size:.88rem;font-weight:900;color:#fff;margin-top:1px">${esc(fmtInr(st.monthlyTotal))}<span style="font-size:.64rem;color:#94a3b8">/म</span></div><div style="font-size:.6rem;color:#cbd5e1">${st.monthlyActiveCases} चालू केसेस • पहा ›</div></div>
    </button>
    <button type="button" id="ccCourtJamaTile" style="display:flex;align-items:center;justify-content:space-between;padding:7px 10px;border-radius:11px;background:rgba(245,158,11,.13);border:1px solid rgba(251,191,36,.45);text-align:left;cursor:pointer">
      <div style="min-width:0"><div style="font-size:.63rem;color:#fbbf24;font-weight:800">🏛️ कोर्टात जमा (बाकी)</div><div style="font-size:.88rem;font-weight:900;color:#fde68a;margin-top:1px">${esc(fmtInr(st.courtPendingTotal))}</div><div style="font-size:.6rem;color:#cbd5e1">${st.courtPendingCases} केसेस (${st.courtPendingMonths} म.) • काढा ›</div></div>
    </button>
  </div>`;
}
let _autoTickKey = "";
export async function runAutoMonthlySalaryTick(uid, cases, saveCase, force = false) {
    const curYm = getCurrentYm();
    const key = `${uid}|${curYm}`;
    if (!uid || !cases.length)
        return 0;
    if (!force && _autoTickKey === key)
        return 0;
    _autoTickKey = key;
    let addedMonthsTotal = 0;
    let updatedCases = 0;
    for (const c of cases) {
        if (isCaseClosedOrSettled(c) || isAutoSalaryPaused(c))
            continue;
        const rate = getEffectiveMonthlyRate(c);
        if (rate <= 0)
            continue;
        const recs = getReceipts(c);
        const existingMonths = new Set(recs.map((r) => r.month));
        const validMonths = recs.map((r) => r.month).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
        const startYm = validMonths.length ? nextYm(validMonths[validMonths.length - 1]) : curYm;
        if (startYm > curYm)
            continue;
        const unmerged = recs.filter((r) => r.status === "carried_forward" && !r.mergedIntoMonth && Number(r.carriedAmount || 0) > 0);
        let carriedPending = unmerged.reduce((s, r) => s + Number(r.carriedAmount || 0), 0);
        let firstMergedMonth = "";
        const newRows = [];
        let cursor = startYm;
        let guard = 0;
        while (cursor <= curYm && guard < 24) {
            guard++;
            if (!existingMonths.has(cursor)) {
                const extra = carriedPending > 0 ? carriedPending : 0;
                const note = extra > 0
                    ? `🔁 ${unmerged.length + 1} महिने एकत्र (${unmerged.map((u) => fmtYmMr(u.month)).join(" + ")} + ${fmtYmMr(cursor)})`
                    : "ऑटो मासिक कटिंग";
                if (extra > 0) {
                    firstMergedMonth = cursor;
                    carriedPending = 0;
                }
                newRows.push({
                    id: `sal_${cursor}_${Math.random().toString(36).slice(2, 6)}`,
                    month: cursor,
                    amount: rate + extra,
                    status: "court_deposited",
                    depositedDate: getTodayIso(),
                    note
                });
                existingMonths.add(cursor);
            }
            cursor = nextYm(cursor);
        }
        if (!newRows.length)
            continue;
        const updatedRecs = [
            ...newRows.reverse(),
            ...recs.map((r) => (firstMergedMonth && unmerged.some((u) => u.id === r.id)) ? { ...r, mergedIntoMonth: firstMergedMonth } : r)
        ];
        try {
            await saveCase(recalcCaseVasuliTotals({ ...c, monthlySalaryAmount: rate }, updatedRecs));
            updatedCases++;
            addedMonthsTotal += newRows.length;
        }
        catch { }
    }
    if (addedMonthsTotal > 0) {
        showToast(`📅 ऑटो पगार कटिंग: ${updatedCases} केसेससाठी ${addedMonthsTotal} महिने कोर्टात जमा नोंदवले!`, "ok");
    }
    return addedMonthsTotal;
}
export function openMonthlyCuttingHubModal(cases, initialTab, saveCase, onDone) {
    let tab = initialTab, localCases = [...cases];
    const applyCaseUpdate = async (updated, msg) => {
        await saveCase(updated);
        localCases = localCases.map((x) => x.id === updated.id ? updated : x);
        showToast(msg, "ok");
        await onDone();
        render();
    };
    const render = () => {
        const st = computeMonthlyAndCourtStats(localCases), curYm = getCurrentYm();
        const dupCases = localCases.filter((c) => { const ms = getReceipts(c).map((r) => r.month); return new Set(ms).size < ms.length; });
        let body = "";
        if (tab === "court") {
            body = `<div class="meta-box row-between" style="margin-bottom:8px;border-left:3px solid #fbbf24;font-size:.73rem"><div><div><b>🏛️ कोर्टात एकूण जमा (काढायचे बाकी):</b> <span style="color:#fde68a;font-size:.86rem;font-weight:900">${esc(fmtInr(st.courtPendingTotal))}</span></div><div class="muted" style="font-size:.67rem">${st.courtPendingCases} केसेस • ${st.courtPendingMonths} महिने प्रलंबित</div></div><div class="row" style="gap:4px">${st.courtPendingMonths > 0 ? `<button type="button" class="success xs" id="mcBulkWithdraw">⚡ सर्व काढले</button>` : ""}<button type="button" class="primary xs" id="mcCourtPdf">🖨️ PDF</button></div></div>
        ${st.courtList.length ? st.courtList.map(({ c, pendingAmt, rows }) => `<div class="meta-box" style="margin-bottom:7px;border-left:3px solid #f59e0b"><div class="row-between" style="margin-bottom:5px"><div style="min-width:0"><div style="font-weight:800;font-size:.82rem">${esc(c.borrowerName)}</div><div class="muted" style="font-size:.67rem">${esc(c.caseNo || c.cnr || "-")} ${c.garnisheeEmployer ? `• 🏢 ${esc(c.garnisheeEmployer)}` : ""}</div></div><b style="color:#fde68a;font-size:.85rem">${esc(fmtInr(pendingAmt))}</b></div><div style="display:flex;flex-direction:column;gap:4px">${rows.map((r) => `<div class="row-between" style="padding:5px 7px;border-radius:8px;background:rgba(15,23,42,.6);border:1px solid var(--border);font-size:.71rem;gap:5px"><div style="min-width:0"><b>${esc(fmtYmMr(r.month))}</b> • <b style="color:#fde68a">${esc(fmtInr(r.amount))}</b>${r.note ? `<div class="muted" style="font-size:.62rem">${esc(r.note)}</div>` : ""}</div><div class="row" style="gap:3px;flex-shrink:0"><button type="button" class="success xs" data-mc-w="${esc(c.id)}|${esc(r.id)}">✅ काढले</button><button type="button" class="xs" data-mc-cf="${esc(c.id)}|${esc(r.id)}">⏳ पुढे ढकला</button><button type="button" class="xs" data-mc-2x="${esc(c.id)}|${esc(r.id)}">×2/✏️</button></div></div>`).join("")}</div></div>`).join("") : `<div class="muted" style="text-align:center;padding:20px;font-size:.76rem">सध्या कोर्टात काढायचे बाकी पैसे नाहीत! 🎉</div>`}`;
        }
        else if (tab === "monthly") {
            body = `<div class="meta-box row-between" style="margin-bottom:8px;border-left:3px solid #60a5fa;font-size:.73rem"><div><div><b>📅 एकूण मासिक कटिंग:</b> <span style="color:#93c5fd;font-size:.86rem;font-weight:900">${esc(fmtInr(st.monthlyTotal))}/महिना</span></div><div class="muted" style="font-size:.67rem">${st.monthlyActiveCases} ऑटो-चालू केसेस • ${esc(fmtYmMr(curYm))}</div></div>${dupCases.length ? `<button type="button" class="warn xs" id="mcCleanDups">🧹 डुप्लिकेट (${dupCases.length})</button>` : ""}</div>
        ${st.monthlyList.length ? st.monthlyList.map(({ c, rate, paused, curStatus, pendingAmt, missedStreak }) => `<div class="meta-box" style="margin-bottom:6px;border-left:3px solid ${paused ? "#64748b" : missedStreak >= 2 ? "#f87171" : "#34d399"}"><div class="row-between" style="margin-bottom:4px"><div style="min-width:0"><div style="font-weight:800;font-size:.82rem">${esc(c.borrowerName)} ${paused ? `<span class="badge">⏸️ थांबवले</span>` : `<span class="badge paid">🔁 Auto ON</span>`}</div><div class="muted" style="font-size:.67rem">${esc(c.caseNo || "-")} ${c.garnisheeEmployer ? `• 🏢 ${esc(c.garnisheeEmployer)}` : ""}</div></div><b style="color:#34d399;font-size:.86rem">${esc(fmtInr(rate))}/म</b></div><div class="row-between" style="font-size:.69rem;margin-bottom:5px"><span>${esc(fmtYmMr(curYm))}: ${curStatus === "withdrawn" ? `<b style="color:#34d399">✅ काढले</b>` : curStatus === "court_deposited" ? `<b style="color:#fbbf24">🏛️ कोर्टात जमा</b>` : curStatus === "carried_forward" ? `<b style="color:#93c5fd">⏳ पुढे ढकलले</b>` : `<span class="muted">प्रलंबित</span>`}</span><span>कोर्टात बाकी: <b style="color:#fde68a">${esc(fmtInr(pendingAmt))}</b></span></div>${missedStreak >= 2 ? `<div style="font-size:.66rem;color:#fca5a5;margin-bottom:5px">⚠️ सलग २ महिने कटिंग चुकले — ऑफिस तपासा!</div>` : ""}<div class="row" style="gap:4px"><button type="button" class="xs" data-mc-toggle="${esc(c.id)}">${paused ? "▶️ Auto सुरू" : "⏸️ Auto थांबवा"}</button><button type="button" class="xs" data-mc-rate="${esc(c.id)}">✏️ दरमहा ₹</button><button type="button" class="xs primary" data-mc-addnext="${esc(c.id)}">➕ पुढचा महिना</button></div></div>`).join("") : `<div class="muted" style="text-align:center;padding:20px;font-size:.76rem">केसच्या <b>💰 वसुली</b> टॅबमध्ये एकदा पगार कटिंग जोडा, मग दरमहा आपोआप येईल!</div>`}`;
        }
        else {
            const empMap = new Map();
            for (const m of st.monthlyList) {
                const k = (m.c.garnisheeEmployer || "ऑफिस नोंद नाही").trim();
                const cur = empMap.get(k) || { emp: k, count: 0, monthly: 0, pending: 0 };
                cur.count++;
                if (!m.paused)
                    cur.monthly += m.rate;
                cur.pending += m.pendingAmt;
                empMap.set(k, cur);
            }
            const empRows = [...empMap.values()].sort((a, b) => b.monthly - a.monthly);
            body = empRows.length ? empRows.map((e) => `<div class="meta-box row-between" style="margin-bottom:6px;font-size:.75rem"><div><b>🏢 ${esc(e.emp)}</b><div class="muted" style="font-size:.67rem">${e.count} केसेस • कोर्टात बाकी: ${esc(fmtInr(e.pending))}</div></div><b style="color:#93c5fd">${esc(fmtInr(e.monthly))}/म</b></div>`).join("") : `<div class="muted" style="text-align:center;padding:18px;font-size:.75rem">ऑफिसनिहाय माहिती नाही.</div>`;
        }
        openModal("monthlyCuttingHubModal", `
      <div class="modal-head"><h3>🏛️ पगार कटिंग व कोर्ट जमा हब</h3><button type="button" class="sm" id="mcX">✕</button></div>
      <div class="row" style="gap:4px;margin-bottom:8px">
        <button type="button" class="${tab === "court" ? "primary" : ""} xs" style="flex:1" data-mct="court">🏛️ कोर्टात जमा (${st.courtPendingCases})</button>
        <button type="button" class="${tab === "monthly" ? "primary" : ""} xs" style="flex:1" data-mct="monthly">📅 मासिक कटिंग (${st.monthlyActiveCases})</button>
        <button type="button" class="${tab === "employer" ? "primary" : ""} xs" style="flex:1" data-mct="employer">🏢 ऑफिसनिहाय</button>
      </div>
      <div style="max-height:62vh;overflow:auto">${body}</div>
    `, {
            onAfterRender: (card) => {
                if (!card)
                    return;
                card.querySelector("#mcX")?.addEventListener("click", () => closeModal("monthlyCuttingHubModal"));
                card.querySelectorAll("[data-mct]").forEach((b) => b.addEventListener("click", () => { tab = b.getAttribute("data-mct") || "court"; render(); }));
                card.querySelectorAll("[data-mc-w]").forEach((b) => b.addEventListener("click", async () => {
                    const [cid, rid] = (b.getAttribute("data-mc-w") || "").split("|"), c = localCases.find((x) => x.id === cid);
                    if (!c)
                        return;
                    await applyCaseUpdate(recalcCaseVasuliTotals(c, getReceipts(c).map((r) => r.id === rid ? { ...r, status: "withdrawn", withdrawnDate: getTodayIso() } : r)), "✅ कोर्टातून काढले (जमा) नोंदवले!");
                }));
                card.querySelectorAll("[data-mc-cf]").forEach((b) => b.addEventListener("click", async () => {
                    const [cid, rid] = (b.getAttribute("data-mc-cf") || "").split("|"), c = localCases.find((x) => x.id === cid);
                    if (!c)
                        return;
                    const recs = getReceipts(c), target = recs.find((r) => r.id === rid);
                    if (!target)
                        return;
                    const amt = Number(target.amount) || getEffectiveMonthlyRate(c), nYm = nextYm(target.month);
                    const hasNext = recs.some((r) => r.month === nYm && r.status === "court_deposited");
                    const nextRecs = recs.map((r) => r.id === rid ? { ...r, status: "carried_forward", carriedAmount: amt, amount: 0, note: `आले नाही — ${fmtYmMr(nYm)} मध्ये एकत्र`, ...(hasNext ? { mergedIntoMonth: nYm } : {}) } : (hasNext && r.month === nYm && r.status === "court_deposited") ? { ...r, amount: (Number(r.amount) || 0) + amt, note: `🔁 एकत्र (${fmtYmMr(target.month)} + ${fmtYmMr(nYm)})` } : r);
                    await applyCaseUpdate(recalcCaseVasuliTotals(c, nextRecs), `⏳ ${fmtYmMr(target.month)} पुढे ढकलले — ${fmtYmMr(nYm)} मध्ये एकत्र येईल!`);
                }));
                card.querySelectorAll("[data-mc-2x]").forEach((b) => b.addEventListener("click", async () => {
                    const [cid, rid] = (b.getAttribute("data-mc-2x") || "").split("|"), c = localCases.find((x) => x.id === cid);
                    if (!c)
                        return;
                    const recs = getReceipts(c), target = recs.find((r) => r.id === rid);
                    if (!target)
                        return;
                    const suggested = (Number(target.amount) || 0) * 2;
                    const inp = prompt(`${fmtYmMr(target.month)} साठी रक्कम टाका (२ महिने एकत्र असल्यास ${suggested}):`, String(suggested));
                    if (inp === null)
                        return;
                    const val = Number(inp);
                    if (!Number.isFinite(val) || val <= 0) {
                        showToast("वैध रक्कम टाका", "err");
                        return;
                    }
                    await applyCaseUpdate(recalcCaseVasuliTotals(c, recs.map((r) => r.id === rid ? { ...r, amount: val, note: val === suggested ? "🔁 २ महिने एकत्र कटिंग" : (r.note || "रक्कम अपडेट") } : r)), `✅ ${fmtYmMr(target.month)} रक्कम ${fmtInr(val)} अपडेट झाली!`);
                }));
                card.querySelector("#mcBulkWithdraw")?.addEventListener("click", async () => {
                    if (!confirm(`कोर्टातील सर्व ${fmtInr(st.courtPendingTotal)} (${st.courtPendingCases} केसेस) 'काढले (जमा)' मार्क करायचे का?`))
                        return;
                    const btn = card.querySelector("#mcBulkWithdraw");
                    btn.disabled = true;
                    btn.textContent = "⏳ होत आहे...";
                    let done = 0;
                    for (const item of st.courtList) {
                        try {
                            const upd = recalcCaseVasuliTotals(item.c, getReceipts(item.c).map((r) => r.status === "court_deposited" ? { ...r, status: "withdrawn", withdrawnDate: getTodayIso() } : r));
                            await saveCase(upd);
                            localCases = localCases.map((x) => x.id === upd.id ? upd : x);
                            done++;
                        }
                        catch { }
                    }
                    showToast(`✅ ${done} केसेसचे सर्व कोर्ट जमा पैसे काढले!`, "ok");
                    await onDone();
                    render();
                });
                card.querySelector("#mcCourtPdf")?.addEventListener("click", () => {
                    const w = window.open("", "_blank");
                    if (!w) {
                        showToast("Popup Allow करा", "err");
                        return;
                    }
                    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>कोर्टात जमा यादी</title><style>@page{size:A4 portrait;margin:12mm}body{font-family:sans-serif;color:#111;font-size:12px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #333;padding:6px;text-align:left}th{background:#f1f5f9}.r{text-align:right}.tot{font-weight:700;background:#eef2ff}</style></head><body><h2>🏛️ कोर्टात जमा (काढायचे बाकी) पगार कटिंग यादी</h2><div>तारीख: ${esc(getTodayIso())} • एकूण केसेस: ${st.courtPendingCases} • एकूण शिल्लक: <b>${esc(fmtInr(st.courtPendingTotal))}</b></div><table><thead><tr><th>अ.क्र.</th><th>ग्राहक नाव</th><th>केस क्र.</th><th>महिने</th><th class="r">कोर्टात जमा (₹)</th></tr></thead><tbody>${st.courtList.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.c.borrowerName)}</td><td>${esc(x.c.caseNo || "-")}</td><td>${esc(x.rows.map((r) => fmtYmMr(r.month)).join(", "))}</td><td class="r"><b>${esc(fmtInr(x.pendingAmt))}</b></td></tr>`).join("")}<tr class="tot"><td colspan="4">एकूण काढायचे बाकी</td><td class="r">${esc(fmtInr(st.courtPendingTotal))}</td></tr></tbody></table><script>setTimeout(function(){window.print()},250)</script></body></html>`);
                    w.document.close();
                });
                card.querySelectorAll("[data-mc-toggle]").forEach((b) => b.addEventListener("click", async () => {
                    const c = localCases.find((x) => x.id === b.getAttribute("data-mc-toggle"));
                    if (!c)
                        return;
                    const nextPaused = !isAutoSalaryPaused(c);
                    await applyCaseUpdate({ ...c, legalMeta: { ...(c.legalMeta || {}), autoSalaryPaused: nextPaused }, updatedAt: new Date().toISOString() }, nextPaused ? "⏸️ ऑटो कटिंग थांबवले" : "▶️ ऑटो कटिंग सुरू केले!");
                }));
                card.querySelectorAll("[data-mc-rate]").forEach((b) => b.addEventListener("click", async () => {
                    const c = localCases.find((x) => x.id === b.getAttribute("data-mc-rate"));
                    if (!c)
                        return;
                    const inp = prompt(`${c.borrowerName} साठी दरमहा पगार कटिंग रक्कम (₹):`, String(getEffectiveMonthlyRate(c)));
                    if (inp === null)
                        return;
                    const v = Number(inp);
                    if (!Number.isFinite(v) || v <= 0) {
                        showToast("वैध रक्कम टाका", "err");
                        return;
                    }
                    await applyCaseUpdate({ ...c, monthlySalaryAmount: v, updatedAt: new Date().toISOString() }, `✅ दरमहा कटिंग ${fmtInr(v)} सेव्ह झाले!`);
                }));
                card.querySelectorAll("[data-mc-addnext]").forEach((b) => b.addEventListener("click", async () => {
                    const c = localCases.find((x) => x.id === b.getAttribute("data-mc-addnext"));
                    if (!c)
                        return;
                    const recs = getReceipts(c), sorted = [...recs].sort((a, b) => (b.month || "").localeCompare(a.month || ""));
                    const targetYm = sorted.length ? nextYm(sorted[0].month) : getCurrentYm();
                    if (recs.some((r) => r.month === targetYm)) {
                        showToast(`${fmtYmMr(targetYm)} आधीच आहे`, "err");
                        return;
                    }
                    const rate = getEffectiveMonthlyRate(c), unmerged = recs.filter((r) => r.status === "carried_forward" && !r.mergedIntoMonth && Number(r.carriedAmount || 0) > 0);
                    const carriedSum = unmerged.reduce((s, r) => s + Number(r.carriedAmount || 0), 0);
                    const nextRecs = recs.map((r) => unmerged.some((u) => u.id === r.id) ? { ...r, mergedIntoMonth: targetYm } : r);
                    nextRecs.unshift({ id: `sal_${targetYm}_${Math.random().toString(36).slice(2, 6)}`, month: targetYm, amount: rate + carriedSum, status: "court_deposited", depositedDate: getTodayIso(), note: unmerged.length ? `🔁 ${unmerged.length + 1} महिने एकत्र` : "मासिक पगार कटिंग" });
                    await applyCaseUpdate(recalcCaseVasuliTotals(c, nextRecs), `✅ ${fmtYmMr(targetYm)} (${fmtInr(rate + carriedSum)}) कोर्टात जमा जोडले!`);
                }));
                card.querySelector("#mcCleanDups")?.addEventListener("click", async () => {
                    if (!confirm(`${dupCases.length} केसेसमधील डुप्लिकेट महिने काढून स्वच्छ करायचे का?`))
                        return;
                    let cleaned = 0;
                    for (const c of dupCases) {
                        const seen = new Set(), deduped = [];
                        for (const r of getReceipts(c))
                            if (!seen.has(r.month)) {
                                seen.add(r.month);
                                deduped.push(r);
                            }
                        const upd = recalcCaseVasuliTotals(c, deduped);
                        await saveCase(upd);
                        localCases = localCases.map((x) => x.id === upd.id ? upd : x);
                        cleaned++;
                    }
                    showToast(`🧹 ${cleaned} केसेसमधील डुप्लिकेट महिने स्वच्छ केले!`, "ok");
                    await onDone();
                    render();
                });
            }
        });
    };
    render();
}
