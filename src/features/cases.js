import { injectLawFirmProCss, isCourtCompactMode, toggleCourtCompactMode, renderNextHearingStripHtml, renderExecutiveKpiGridHtml, renderCaseCardQuickActionsHtml } from "./law-firm-ui.js";
import { getCachedMasterProfile } from "./master-profile.js";
import { loadVaultLockConfig, requireVaultAccess, openVaultSecuritySettingsModal, applyVaultStealthUi, isVaultUnlocked } from "./vault-lock-pro.js";
import { loadPoaIndex, openPoaManagerModal, viewPoaForLicense, getCachedPoaForLicense } from "./poa-vault.js";
import { renderMonthlyAndCourtStripHtml, openMonthlyCuttingHubModal, runAutoMonthlySalaryTick } from "./auto-salary-pro.js";
import { renderEditFormDecreeSectionHtml, bindEditFormDecreeLiveCalc, openDecreeCalculatorModal, getCaseDecreeSummary } from "./decree-engine.js";
import { syncLicensesFromCloud, openLicenseVaultModal, openCaseLicensePickerModal, resolveCaseLicense, getUrgentLicenseAlerts, viewOrPrintLicenseCopy, getSavedLicenses, resetLicenseSession } from "./license-vault.js";
import { renderVasuliTabHtml, wireVasuliTabEvents } from "./vasuli-pro.js";
import { documentGroups, roles } from "./case-intake.js";
import { openStatutoryBooksWorkspace } from "./books.js";
import { openQuickFeesModal, openDupWrongModal, openSmartMergeModal, openCaseReceiptsAndBillModal, openSettlementPlanModal, openBulkMissingEditModal, openCasesProHub } from "./cases-pro.js";
import { getState, isDemoSandboxActive } from "../core/store.js";
import { sharedCaseSearchIndex } from "../core/search-index.js";
import { formatPaiseInr, getIstTodayIso, paiseToRupees, toPaise } from "../core/ledger-v16.js";
import { CASE_TYPE_LABELS, CASE_STAGES, recoverableExpenses, listCourtCases, saveCourtCase, deleteCourtCase, diffDaysFromToday, computeNi138Deadlines, parseUploadedCaseFile, parseRawCaseText, buildCaseUpsertPlan, computeCasesPortfolioTotals, loadEcourtsLiveConfig, saveEcourtsLiveConfig, testEcourtsLiveProxy, syncSingleCaseLiveFromEcourts, computeCourtInterestPaise, computeMaharashtraSec43RefundPaise, parseAdvancedCourtPdfFile, COURT_DOC_SLOTS, saveCourtCaseDocBlob, loadCourtCaseDocBlob, discardStagedPages, computeDarkhastAlert, computeCpcSec60AttachablePaise, isCompleteCaseNo, sanitizeJudgeName, computeCaseSha256, buildCaseEvidenceChecks, answerCasePdfQuestion, findDuplicateActiveCaseGroups, reviewDuplicateGroups, setDuplicateLink, mergeCourtCasePair, getVerifiedDupSet, markDupGroupVerified, isCaseClosedOrWithdrawn, isCaseWithdrawn, getCaseRecoveryAmt, getEffectivePrincipal, getCaseFees, getMissingCaseFields, getPdfSummaryFields } from "../data/cases-repo.js";
import { esc, fmtDateShort, cleanMobile, showToast, triggerCall, openWhatsApp, openModal, closeModal, openConfirmDialog, printPureWhiteA4 } from "../ui/dom-utils.js";
const fmtInr = (v) => formatPaiseInr(toPaise(v));
let casesCache = [];
let linkedCopies = [];
let casesSearch = "";
let casesVisibleLimit = 40;
let _dupCacheRef = null;
let _dupCacheVal = [];
function getCachedDupGroups() { if (_dupCacheRef !== casesCache) {
    _dupCacheRef = casesCache;
    _dupCacheVal = findDuplicateActiveCaseGroups(casesCache);
} const ok = getVerifiedDupSet(); return _dupCacheVal.filter((g) => !ok.has(g.map((x) => x.id).sort().join("|"))); }
let casesSearchDebounceTimer = null;
let casesLoadMoreObserver = null;
let casesFilter = "all";
let casesSort = "date";
let activeOsTab = "cases";
let selectedCaseId = null;
let showMoreCaseTabs = false;
let maskSensitiveCaseView = false;
let savedCasesScrollY = 0;
let expandedCaseId = null;
let expandedCaseTab = "summary";
let workspaceUid = "";
function extractVcUrl(c) {
    const hay = `${c.judgeName || ""} ${c.courtName || ""} ${c.notes || ""}`;
    const m = hay.match(/(?:https?:\/\/)?(meet\.google\.com\/[a-z0-9-]+|zoom\.us\/j\/\d+[^\s]*)/i);
    if (!m || !m[1])
        return null;
    return `https://${m[1].replace(/[.,;)\]]+$/, "")}`;
}
function isAwaitingNextDate(c) {
    if (c.status !== "active")
        return false;
    if (!c.nextHearingDate)
        return true;
    const d = diffDaysFromToday(c.nextHearingDate);
    return d !== null && d < 0;
}
function formatHearingBadge(iso, status) {
    if (status === "closed") {
        return iso ? `<span class="muted">⚖️ निकाल: ${esc(fmtDateShort(iso))}</span>` : `<span class="muted">⚖️ निकाली</span>`;
    }
    if (!iso)
        return `<span class="err" style="font-weight:800">⚠️ तारीख प्रलंबित</span>`;
    const d = diffDaysFromToday(iso);
    if (d === 0)
        return `<span class="err" style="font-weight:900">🔴 आज तारीख! (${esc(fmtDateShort(iso))})</span>`;
    if (d === 1)
        return `<span class="warn-text" style="font-weight:900">🟠 उद्या (${esc(fmtDateShort(iso))})</span>`;
    if (d !== null && d < 0)
        return `<span class="err" style="font-weight:800">⚠️ उलटली (${esc(fmtDateShort(iso))})</span>`;
    if (d !== null && d <= 7)
        return `<span class="warn-text" style="font-weight:800">🔔 ${d} दिवसांत (${esc(fmtDateShort(iso))})</span>`;
    return `<span style="color:var(--accent);font-weight:700">📅 ${esc(fmtDateShort(iso))}</span>`;
}
function sortActiveCases(list) {
    return [...list].sort((a, b) => {
        const da = a.nextHearingDate || "9999-12-31";
        const db = b.nextHearingDate || "9999-12-31";
        if (da !== db)
            return da.localeCompare(db);
        return a.borrowerName.localeCompare(b.borrowerName);
    });
}
function sortClosedCases(list) {
    return [...list].sort((a, b) => {
        const da = a.nextHearingDate || "0000-00-00";
        const db = b.nextHearingDate || "0000-00-00";
        if (da !== db)
            return db.localeCompare(da);
        return a.borrowerName.localeCompare(b.borrowerName);
    });
}
const _caseSearchIdx = new WeakMap();
function getCaseSearchHaystack(c) {
    let s = _caseSearchIdx.get(c);
    if (s === undefined) {
        s = `${c.borrowerName || ""} ${c.mobile || ""} ${c.cnr || ""} ${c.caseNo || ""} ${c.legalMeta?.licenseNo || ""} ${c.courtName || ""} ${c.stage || ""} ${c.advocateName || ""} ${c.judgeName || ""} ${c.garnisheeEmployer || ""} ${c.claimAmount} ${c.nextHearingDate || ""} ${c.notes || ""} ${Object.values(c.legalMeta || {}).join(" ")} ${(c.caseFiles || []).map(f => [f.fileName, ...(f.pageTexts || []), ...Object.values(f.fields || {})].join(" ")).join(" ")}`.toLowerCase();
        _caseSearchIdx.set(c, s);
    }
    return s;
}
let _filtRef = null;
let _filtKey = "";
let _filtOut = [];
let _totRef = null;
let _totOut = null;
function getCachedPortfolioTotals() {
    if (_totRef !== casesCache || !_totOut) {
        _totRef = casesCache;
        _totOut = computeCasesPortfolioTotals(casesCache);
    }
    return _totOut;
}
function getFilteredCases() {
    const key = `${casesFilter}|${casesSort}|${casesSearch}`;
    if (_filtRef === casesCache && _filtKey === key)
        return _filtOut;
    const q = casesSearch.trim().toLowerCase();
    let indexedHits = null;
    if (q) {
        sharedCaseSearchIndex.ensureBuilt(casesCache);
        indexedHits = sharedCaseSearchIndex.searchIds(q);
    }
    const matched = casesCache.filter((c) => {
        if (casesFilter === "userClosed") {
            if (!c.userClosed)
                return false;
        }
        else if (c.userClosed)
            return false;
        if (casesFilter === "active" && isCaseClosedOrWithdrawn(c))
            return false;
        if (casesFilter === "closed" && c.status !== "closed")
            return false;
        if (casesFilter === "withdrawn" && !isCaseClosedOrWithdrawn(c))
            return false;
        if (casesFilter === "claim" && getEffectivePrincipal(c) <= 0)
            return false;
        if (casesFilter === "recovered" && getCaseRecoveryAmt(c) <= 0)
            return false;
        if (casesFilter === "missing" && !getMissingCaseFields(c).length)
            return false;
        if (casesFilter === "ni138" && c.caseType !== "ni138")
            return false;
        if (casesFilter === "awaiting" && !isAwaitingNextDate(c))
            return false;
        if (casesFilter === "upcoming7") {
            if (c.status !== "active")
                return false;
            const d = diffDaysFromToday(c.nextHearingDate || "");
            if (d === null || d < 0 || d > 7)
                return false;
        }
        if (!q)
            return true;
        if (indexedHits)
            return indexedHits.has(c.id);
        return getCaseSearchHaystack(c).includes(q);
    });
    let out;
    if (casesSort === "claim")
        out = [...matched].sort((a, b) => (b.decreePrincipal || b.claimAmount || 0) - (a.decreePrincipal || a.claimAmount || 0));
    else if (casesSort === "name")
        out = [...matched].sort((a, b) => (a.borrowerName || "").localeCompare(b.borrowerName || ""));
    else {
        const act = sortActiveCases(matched.filter((c) => c.status === "active"));
        const cls = sortClosedCases(matched.filter((c) => c.status !== "active"));
        out = [...act, ...cls];
    }
    _filtRef = casesCache;
    _filtKey = key;
    _filtOut = out;
    return out;
}
function buildPdfRowsHtml(rows, isClosedSection) {
    return rows.map((c, idx) => `
<tr><td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:center">${idx + 1}</td><td style="padding:5px 6px;border:1px solid #cbd5e1"><strong>${esc(c.borrowerName)}</strong>${c.mobile ? `<div style="font-size:10px;color:#475569">${esc(c.mobile)}</div>` : ""}</td><td style="padding:5px 6px;border:1px solid #cbd5e1"><div>${esc(CASE_TYPE_LABELS[c.caseType] || c.caseType)}</div>${c.cnr ? `<div style="font-size:10px;font-weight:700">CNR: ${esc(c.cnr)}</div>` : ""}${c.caseNo ? `<div style="font-size:10px;color:#475569">क्र.: ${esc(c.caseNo)}</div>` : ""}</td><td style="padding:5px 6px;border:1px solid #cbd5e1"><div>${esc(c.courtName || "-")}</div>${c.advocateName ? `<div style="font-size:10px;color:#475569">वकील: ${esc(c.advocateName)}</div>` : ""}</td><td style="padding:5px 6px;border:1px solid #cbd5e1">${esc(c.stage)}</td><td style="padding:5px 6px;border:1px solid #cbd5e1;white-space:nowrap">${c.nextHearingDate ? esc(fmtDateShort(c.nextHearingDate)) : (isClosedSection ? "निकाली" : "प्रलंबित")}</td><td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:right;white-space:nowrap"><strong>${esc(formatPaiseInr(toPaise(c.claimAmount)))}</strong><div style="font-size:10px;color:#475569">खर्च: ${esc(formatPaiseInr(toPaise(c.expensesTotal)))} • जमा: ${esc(formatPaiseInr(toPaise(c.recoveredTotal)))}</div></td></tr>
`).join("");
}
function printAllCasesListPdf(list, mode = "both") {
    const activeList = sortActiveCases(list.filter((c) => c.status === "active"));
    const closedList = sortClosedCases(list.filter((c) => c.status !== "active"));
    const targetList = mode === "active" ? activeList : mode === "closed" ? closedList : [...activeList, ...closedList];
    if (!targetList.length) {
        showToast("प्रिंट करण्यासाठी कोणतीही केस नोंद नाही.", "err");
        return;
    }
    const biz = String(getState().profile?.bizName || "व्याज हिशोब वही");
    const todayStr = fmtDateShort(getIstTodayIso(0));
    injectLawFirmProCss();
    const totals = computeCasesPortfolioTotals(targetList);
    const actTotals = computeCasesPortfolioTotals(activeList);
    const clsTotals = computeCasesPortfolioTotals(closedList);
    const tableHeader = (dateColLabel) => `
<thead><tr style="background:#f1f5f9"><th style="padding:6px;border:1px solid #cbd5e1;width:28px">क्र.</th><th style="padding:6px;border:1px solid #cbd5e1;text-align:left">ग्राहक / प्रतिवादी</th><th style="padding:6px;border:1px solid #cbd5e1;text-align:left">केस प्रकार / CNR / क्र.</th><th style="padding:6px;border:1px solid #cbd5e1;text-align:left">कोर्ट व वकील</th><th style="padding:6px;border:1px solid #cbd5e1;text-align:left">स्टेज / निकाल</th><th style="padding:6px;border:1px solid #cbd5e1;text-align:left">${esc(dateColLabel)}</th><th style="padding:6px;border:1px solid #cbd5e1;text-align:right">दावा / खर्च / वसुली</th></tr></thead>
`;
    const activeSectionHtml = (mode === "both" || mode === "active") && activeList.length
        ? `
<h3 style="margin:10px 0 5px;font-size:14px;color:#0f766e;border-bottom:2px solid #0f766e;padding-bottom:3px">🟢 विभाग १: चालू / सक्रिय केसेस (${activeList.length} केसेस — पुढच्या तारखेनुसार क्रमाने)</h3><table style="width:100%;border-collapse:collapse;font-size:10px;margin-bottom:10px;table-layout:auto">
${tableHeader("पुढची तारीख")}
<tbody>
${buildPdfRowsHtml(activeList, false)}
<tr style="background:#f0fdfa;font-weight:800;break-inside:avoid"><td colspan="6" style="padding:5px 6px;border:1px solid #cbd5e1;text-align:right">चालू केसेस एकूण (${activeList.length}) — निव्वळ बाकी: ${esc(formatPaiseInr(actTotals.netPendingPaise))}</td><td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:right;white-space:nowrap">${esc(formatPaiseInr(actTotals.claimPaise))}</td></tr></tbody></table>
` : "";
    const closedSectionHtml = (mode === "both" || mode === "closed") && closedList.length
        ? `
<h3 style="margin:14px 0 5px;font-size:14px;color:#334155;border-bottom:2px solid #475569;padding-bottom:3px">⚖️ विभाग ${mode === "both" ? "२" : "१"}: निकाली / Judgment झालेल्या केसेस (${closedList.length} केसेस)</h3><table style="width:100%;border-collapse:collapse;font-size:10px;margin-bottom:10px;table-layout:auto">
${tableHeader("निकाल तारीख")}
<tbody>
${buildPdfRowsHtml(closedList, true)}
<tr style="background:#f8fafc;font-weight:800;break-inside:avoid"><td colspan="6" style="padding:5px 6px;border:1px solid #cbd5e1;text-align:right">निकाली केसेस एकूण (${closedList.length}) — वसुली: ${esc(formatPaiseInr(clsTotals.recoveredPaise))}</td><td style="padding:5px 6px;border:1px solid #cbd5e1;text-align:right;white-space:nowrap">${esc(formatPaiseInr(clsTotals.claimPaise))}</td></tr></tbody></table>
` : "";
    const countLabel = mode === "active"
        ? `फक्त चालू केसेस: <strong>${activeList.length}</strong>`
        : mode === "closed"
            ? `फक्त निकाली केसेस: <strong>${closedList.length}</strong>`
            : `एकूण: <strong>${totals.totalCount}</strong> (चालू: <strong>${activeList.length}</strong> • निकाली: <strong>${closedList.length}</strong>)`;
    printPureWhiteA4(`
<style>
@page { size: A4 portrait;margin: 8mm; }
table { width: 100%;border-collapse: collapse; }
thead { display: table-header-group; }
tr { break-inside: avoid;page-break-inside: avoid; }
</style><div style="font-family:sans-serif;padding:4px;color:#0f172a"><h2 style="margin:0 0 3px;font-size:15px">${esc(biz)} — संपूर्ण न्यायालयीन केसेस रजिस्टर (Court Cases Register)</h2><div style="font-size:10.5px;color:#475569;margin-bottom:8px">
प्रिंट दिनांक: ${esc(todayStr)} • ${countLabel} • एकूण दावा: <strong>${esc(formatPaiseInr(totals.claimPaise))}</strong> • खर्च: <strong>${esc(formatPaiseInr(totals.expensesPaise))}</strong> • वसुली: <strong>${esc(formatPaiseInr(totals.recoveredPaise))}</strong></div>
${activeSectionHtml}
${closedSectionHtml}
</div>
`);
}
function shareCauseListWhatsApp(list) {
    const upcoming = sortActiveCases(list.filter((c) => {
        if (c.status !== "active" || !c.nextHearingDate)
            return false;
        const d = diffDaysFromToday(c.nextHearingDate);
        return d !== null && d >= 0 && d <= 14;
    }));
    if (!upcoming.length) {
        showToast("पुढच्या १४ दिवसांत कोणत्याही सुनावण्या नाहीत.", "err");
        return;
    }
    const lines = upcoming.map((c, i) => `${i + 1}. *${c.borrowerName}* — 📅 ${fmtDateShort(c.nextHearingDate)}\n   CNR: ${c.cnr || "-"} | ${c.caseNo || "-"}\n   कोर्ट: ${c.courtName || "-"} | स्टेज: ${c.stage}`);
    const msg = `⚖️ *आगामी सुनावणी यादी (Cause List)*\nदिनांक: ${fmtDateShort(getIstTodayIso(0))}\n\n${lines.join("\n\n")}`;
    openWhatsApp("", msg);
}
function printSingleCasePdf(c) {
    const hearingsHtml = (c.hearings || []).length
        ? c.hearings.map((h, i) => `<tr><td style="padding:5px;border:1px solid #cbd5e1;text-align:center">${i + 1}</td><td style="padding:5px;border:1px solid #cbd5e1">${esc(fmtDateShort(h.date))}</td><td style="padding:5px;border:1px solid #cbd5e1">${esc(h.stage)}</td><td style="padding:5px;border:1px solid #cbd5e1">${esc(h.orderNote || "-")}</td><td style="padding:5px;border:1px solid #cbd5e1">${h.nextDate ? esc(fmtDateShort(h.nextDate)) : "-"}</td></tr>`).join("")
        : `<tr><td colspan="5" style="padding:8px;border:1px solid #cbd5e1;text-align:center;color:#64748b">अजून सुनावणी नोंद नाही.</td></tr>`;
    const ni = c.caseType === "ni138" ? computeNi138Deadlines(c.chequeBounceDate, c.noticeDate) : null;
    const ledgerHtml = (c.ledgerEntries || []).length
        ? c.ledgerEntries.map((l, i) => `<tr><td style="padding:5px;border:1px solid #cbd5e1;text-align:center">${i + 1}</td><td style="padding:5px;border:1px solid #cbd5e1">${esc(fmtDateShort(l.date))}</td><td style="padding:5px;border:1px solid #cbd5e1">${l.kind === "recovery" ? "वसुली जमा" : "खर्च"}</td><td style="padding:5px;border:1px solid #cbd5e1">${esc(l.note || "-")}</td><td style="padding:5px;border:1px solid #cbd5e1;text-align:right">${esc(formatPaiseInr(toPaise(l.amount)))}</td></tr>`).join("")
        : `<tr><td colspan="5" style="padding:8px;border:1px solid #cbd5e1;text-align:center;color:#64748b">खर्च किंवा वसुली नोंद नाही.</td></tr>`;
    printPureWhiteA4(`
<style>@page { size: A4 portrait;margin: 12mm; }</style><div style="font-family:sans-serif;padding:10px;color:#0f172a"><h2 style="margin:0 0 4px">⚖️ केस तपशील अहवाल — ${esc(c.borrowerName)}</h2><div style="font-size:12px;color:#475569;margin-bottom:10px">प्रकार: ${esc(CASE_TYPE_LABELS[c.caseType])} • स्थिती: ${c.status === "closed" ? "निकाली" : "चालू"} • स्टेज: ${esc(c.stage)} • CNR: ${esc(c.cnr || "-")} • केस क्र.: ${esc(c.caseNo || "-")}</div><table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:12px"><tr><td style="padding:6px;border:1px solid #cbd5e1"><strong>कोर्ट:</strong> ${esc(c.courtName || "-")}</td><td style="padding:6px;border:1px solid #cbd5e1"><strong>न्यायाधीश:</strong> ${esc(c.judgeName || "-")}</td></tr><tr><td style="padding:6px;border:1px solid #cbd5e1"><strong>वकील:</strong> ${esc(c.advocateName || "-")} ${c.advocateMobile ? `(${esc(c.advocateMobile)})` : ""}</td><td style="padding:6px;border:1px solid #cbd5e1"><strong>पुढची / निकाल तारीख:</strong> ${c.nextHearingDate ? esc(fmtDateShort(c.nextHearingDate)) : "-"}</td></tr><tr><td style="padding:6px;border:1px solid #cbd5e1"><strong>दावा रक्कम:</strong> ${esc(formatPaiseInr(toPaise(c.claimAmount)))}</td><td style="padding:6px;border:1px solid #cbd5e1"><strong>खर्च:</strong> ${esc(formatPaiseInr(toPaise(c.expensesTotal)))} • <strong>वसुली:</strong> ${esc(formatPaiseInr(toPaise(c.recoveredTotal)))}</td></tr></table>
${ni ? `<div style="padding:8px;border:1px solid #f59e0b;background:#fffbeb;font-size:12px;margin-bottom:12px"><strong>NI Act 138 मुदती:</strong> चेक बाउन्स: ${esc(c.chequeBounceDate || "-")} | नोटीस शेवटची तारीख: ${esc(ni.noticeDeadline || "-")} | केस दाखल शेवटची तारीख: ${esc(ni.filingDeadline || "-")}</div>` : ""}
<h3 style="margin:0 0 6px;font-size:14px">📅 सुनावणी इतिहास (Hearing Timeline)</h3><table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:12px"><thead><tr style="background:#f1f5f9"><th style="padding:5px;border:1px solid #cbd5e1">क्र.</th><th style="padding:5px;border:1px solid #cbd5e1">दिनांक</th><th style="padding:5px;border:1px solid #cbd5e1">स्टेज</th><th style="padding:5px;border:1px solid #cbd5e1">कोर्ट आदेश / नोंद</th><th style="padding:5px;border:1px solid #cbd5e1">पुढची तारीख</th></tr></thead><tbody>${hearingsHtml}</tbody></table><h3 style="margin:0 0 6px;font-size:14px">💰 वकील / कोर्ट खर्च व वसुली</h3><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="background:#f1f5f9"><th style="padding:5px;border:1px solid #cbd5e1">क्र.</th><th style="padding:5px;border:1px solid #cbd5e1">दिनांक</th><th style="padding:5px;border:1px solid #cbd5e1">प्रकार</th><th style="padding:5px;border:1px solid #cbd5e1">तपशील</th><th style="padding:5px;border:1px solid #cbd5e1;text-align:right">रक्कम</th></tr></thead><tbody>${ledgerHtml}</tbody></table></div>
`);
}
function openCaseFormModal(existing) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const borrowers = getState().borrowers || [];
    const bOpts = `<option value="">-- ग्राहक लिंक करा (ऐच्छिक) --</option>` + borrowers.map((b) => `<option value="${esc(b.id)}" ${existing?.borrowerId === b.id ? "selected" : ""}>${esc(b.name)}${b.mobile ? ` (${esc(b.mobile)})` : ""}</option>`).join("");
    const typeOpts = Object.keys(CASE_TYPE_LABELS).map((k) => `<option value="${k}" ${(existing?.caseType || "ni138") === k ? "selected" : ""}>${esc(CASE_TYPE_LABELS[k])}</option>`).join("");
    const stageOpts = CASE_STAGES.map((st) => `<option value="${esc(st)}" ${(existing?.stage || CASE_STAGES[0]) === st ? "selected" : ""}>${esc(st)}</option>`).join("");
    openModal("caseFormModal", `
<div class="modal-head"><h3>${existing ? "✏️ केस तपशील संपादन" : "⚖️ नवीन कोर्ट केस नोंदवा"}</h3><button type="button" class="sm" id="cfCloseBtn">✕</button></div><div class="field-group"><label for="cfBorrowerSel">विद्यमान ग्राहक निवडा (ऑटो-लिंक)</label><select id="cfBorrowerSel">${bOpts}</select></div><div class="grid-2"><div class="field-group"><label for="cfName">ग्राहक / प्रतिवादी नाव *</label><input type="text" id="cfName" value="${esc(existing?.borrowerName || "")}" placeholder="उदा. राजेश पाटील" /></div><div class="field-group"><label for="cfMob">मोबाईल</label><input type="tel" id="cfMob" value="${esc(existing?.mobile || "")}" placeholder="10 अंकी नंबर" /></div></div><div class="grid-2"><div class="field-group"><label for="cfType">केस प्रकार</label><select id="cfType">${typeOpts}</select></div><div class="field-group"><label for="cfStage">सध्याचा स्टेज</label><select id="cfStage">${stageOpts}</select></div></div><div class="grid-2"><div class="field-group"><label for="cfCnr">CNR नंबर (16 अक्षरी)</label><input type="text" id="cfCnr" value="${esc(existing?.cnr || "")}" placeholder="MHCC010012342026" /></div><div class="field-group"><label for="cfCaseNo">केस क्रमांक</label><input type="text" id="cfCaseNo" value="${esc(existing?.caseNo || "")}" placeholder="SCC/1245/2026" /></div></div><div class="grid-2"><div class="field-group"><label for="cfCourt">कोर्टाचे नाव</label><input type="text" id="cfCourt" value="${esc(existing?.courtName || (!existing ? getCachedMasterProfile().defaultCourtName : ""))}" placeholder="JMFC / सिटी सिव्हिल कोर्ट" /></div><div class="field-group"><label for="cfJudge">न्यायाधीश / कोर्ट रूम / VC</label><input type="text" id="cfJudge" value="${esc(existing?.judgeName || "")}" placeholder="कोर्ट रूम क्र. / VC लिंक" /></div></div><div class="grid-2"><div class="field-group"><label for="cfClaim">दावा रक्कम (₹)</label><input type="number" id="cfClaim" value="${esc(existing?.claimAmount || "")}" placeholder="50000" /></div><div class="field-group"><label for="cfNext">पुढची / निकाल तारीख</label><input type="date" id="cfNext" value="${esc(existing?.nextHearingDate || "")}" /></div></div>${renderEditFormDecreeSectionHtml(existing)}<div class="grid-2"><div class="field-group"><label for="cfAdvName">वकीलाचे नाव</label><input type="text" id="cfAdvName" value="${esc(existing?.advocateName || (!existing ? getCachedMasterProfile().defaultAdvocateName : ""))}" placeholder="Adv. नाव" /></div><div class="field-group"><label for="cfAdvMob">वकील मोबाईल</label><input type="tel" id="cfAdvMob" value="${esc(existing?.advocateMobile || (!existing ? getCachedMasterProfile().defaultAdvocateMobile : ""))}" placeholder="10 अंकी नंबर" /></div></div><div class="grid-2"><div class="field-group"><label for="cfBounce">चेक बाउन्स तारीख (NI 138)</label><input type="date" id="cfBounce" value="${esc(existing?.chequeBounceDate || "")}" /></div><div class="field-group"><label for="cfNotice">नोटीस तारीख (NI 138)</label><input type="date" id="cfNotice" value="${esc(existing?.noticeDate || "")}" /></div></div><div class="field-group"><label for="cfLicenseNo">🪪 परवाना क्र. (License No.)</label><input type="text" id="cfLicenseNo" value="${esc(existing?.legalMeta?.licenseNo || (!existing ? (getCachedMasterProfile().licenseNumbers.split(",")[0] || "").trim() : ""))}" placeholder="उदा. ML/2024/00123" /></div><div class="grid-2"><div class="field-group"><label for="cfFiling">दाखल तारीख</label><input type="date" id="cfFiling" value="${esc(existing?.filingDate || "")}" /></div><div class="field-group"><label for="cfStatus">केस स्थिती</label><select id="cfStatus"><option value="active" ${(existing?.status || "active") === "active" ? "selected" : ""}>सक्रिय (चालू)</option><option value="closed" ${existing?.status === "closed" ? "selected" : ""}>निकाली / बंद</option></select></div></div><div class="field-group"><label for="cfNotes">महत्त्वाची टिप / आदेश</label><textarea id="cfNotes" rows="2" placeholder="केसचा सारांश किंवा महत्त्वाचे मुद्दे...">${esc(existing?.notes || "")}</textarea></div><div class="row" style="gap:8px;margin-top:10px"><button type="button" class="success" style="flex:1" id="cfSaveBtn">💾 सेव्ह करा</button><button type="button" id="cfCancelBtn">रद्द करा</button></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#cfCloseBtn")?.addEventListener("click", () => closeModal("caseFormModal"));
            card.querySelector("#cfCancelBtn")?.addEventListener("click", () => closeModal("caseFormModal"));
            bindEditFormDecreeLiveCalc(card, existing);
            const bSel = card.querySelector("#cfBorrowerSel");
            bSel?.addEventListener("change", () => {
                const b = borrowers.find((x) => x.id === bSel.value);
                if (!b)
                    return;
                const nameEl = card.querySelector("#cfName");
                const mobEl = card.querySelector("#cfMob");
                const claimEl = card.querySelector("#cfClaim");
                if (nameEl && !nameEl.value.trim())
                    nameEl.value = b.name || "";
                if (mobEl && !mobEl.value.trim() && b.mobile)
                    mobEl.value = b.mobile;
                if (claimEl && (!claimEl.value || Number(claimEl.value) === 0))
                    claimEl.value = String(b.principal || 0);
            });
            const formId = existing?.id || "case_" + crypto.randomUUID();
            const saveButton = card.querySelector("#cfSaveBtn");
            saveButton?.addEventListener("click", async () => {
                if (saveButton.disabled)
                    return;
                const name = (card.querySelector("#cfName")?.value || "").trim();
                if (!name) {
                    showToast("ग्राहक / प्रतिवादी नाव आवश्यक आहे.", "err");
                    return;
                }
                const val = (id) => (card.querySelector(`#${id}`)?.value || "").trim();
                const now = new Date().toISOString();
                const stageVal = val("cfStage") || CASE_STAGES[0];
                const statusVal = (val("cfStatus") === "closed" || /निकाली/i.test(stageVal)) ? "closed" : "active";
                const cnr = val("cfCnr").replace(/[\s-]/g, "").toUpperCase();
                if (cnr && casesCache.some(x => x.id !== existing?.id && x.cnr === cnr)) {
                    showToast("CNR already exists", "err");
                    return;
                }
                const record = {
                    ...existing,
                    id: existing?.id || (val("cfCnr") ? "cnr_" + val("cfCnr").replace(/[\s-]/g, "").toUpperCase() : formId),
                    borrowerId: val("cfBorrowerSel") || undefined,
                    borrowerName: name,
                    mobile: cleanMobile(val("cfMob")) || undefined,
                    caseType: val("cfType") || "ni138",
                    cnr: val("cfCnr").toUpperCase() || undefined,
                    caseNo: val("cfCaseNo") || undefined,
                    courtName: val("cfCourt") || undefined,
                    judgeName: val("cfJudge") || undefined,
                    advocateName: val("cfAdvName") || undefined,
                    advocateMobile: cleanMobile(val("cfAdvMob")) || undefined,
                    filingDate: val("cfFiling"),
                    chequeBounceDate: val("cfBounce") || undefined,
                    noticeDate: val("cfNotice") || undefined,
                    claimAmount: Number(val("cfClaim")) || 0,
                    decreePrincipal: Number(val("cfDecreePrin")) || undefined,
                    decreeDate: val("cfDecreeDate") || undefined,
                    courtInterestPct: Number(val("cfDecreeRate")) || undefined,
                    courtInterestStartDate: val("cfIntStart") || undefined,
                    stage: stageVal,
                    nextHearingDate: val("cfNext") || undefined,
                    status: statusVal,
                    legalMeta: { ...(existing?.legalMeta || {}), ...(val("cfLicenseNo") ? { licenseNo: val("cfLicenseNo").toUpperCase() } : {}), ...(val("cfDecreeCost") !== "" ? { decreeCosts: Number(val("cfDecreeCost")) || 0 } : {}), interestCalcMode: val("cfIntMode") === "compound_yearly" ? "compound_yearly" : "simple" },
                    notes: val("cfNotes") || undefined,
                    hearings: existing?.hearings || [],
                    ledgerEntries: existing?.ledgerEntries || [],
                    expensesTotal: existing?.expensesTotal || 0,
                    recoveredTotal: existing?.recoveredTotal || 0,
                    createdAt: existing?.createdAt || now,
                    updatedAt: now
                };
                saveButton.disabled = true;
                try {
                    await saveCourtCase(uid, record);
                }
                catch (error) {
                    showToast(error instanceof Error ? error.message : "केस सेव्ह झाली नाही.", "err");
                    return;
                }
                finally {
                    saveButton.disabled = false;
                }
                if (!card.isConnected || workspaceUid !== uid)
                    return;
                closeModal("caseFormModal");
                showToast(existing ? "✅ केस तपशील अपडेट झाला." : "✅ नवीन कोर्ट केस सेव्ह झाली.", "ok");
                await refreshWorkspace();
            });
        }
    });
}
function openAddHearingModal(c) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const stageOpts = CASE_STAGES.map((st) => `<option value="${esc(st)}" ${c.stage === st ? "selected" : ""}>${esc(st)}</option>`).join("");
    openModal("caseHearingModal", `
<div class="modal-head"><h3>📅 सुनावणी नोंद — ${esc(c.borrowerName)}</h3><button type="button" class="sm" id="chCloseBtn">✕</button></div><div class="grid-2"><div class="field-group"><label for="chDate">आजची सुनावणी तारीख</label><input type="date" id="chDate" value="${esc(c.nextHearingDate || getIstTodayIso(0))}" /></div><div class="field-group"><label for="chNext">पुढची तारीख</label><input type="date" id="chNext" value="" /></div></div><div class="field-group"><label for="chStage">नवीन स्टेज</label><select id="chStage">${stageOpts}</select></div><div class="field-group"><label for="chNote">कोर्टाचा आदेश / काय घडले?</label><textarea id="chNote" rows="2" placeholder="उदा. समन्स बजावले, पुढील तारीख पुराव्यासाठी..."></textarea></div><div class="row" style="gap:8px;margin-top:10px"><button type="button" class="success" style="flex:1" id="chSaveBtn">💾 सुनावणी सेव्ह करा</button><button type="button" id="chCancelBtn">रद्द करा</button></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#chCloseBtn")?.addEventListener("click", () => closeModal("caseHearingModal"));
            card.querySelector("#chCancelBtn")?.addEventListener("click", () => closeModal("caseHearingModal"));
            card.querySelector("#chSaveBtn")?.addEventListener("click", async () => {
                const date = (card.querySelector("#chDate")?.value || getIstTodayIso(0)).trim();
                const nextDate = (card.querySelector("#chNext")?.value || "").trim();
                const stage = (card.querySelector("#chStage")?.value || c.stage).trim();
                const orderNote = (card.querySelector("#chNote")?.value || "").trim();
                const updated = {
                    ...c,
                    stage,
                    nextHearingDate: nextDate || c.nextHearingDate,
                    status: /निकाली/i.test(stage) ? "closed" : c.status,
                    hearings: [{ date, stage, orderNote, nextDate: nextDate || undefined }, ...(c.hearings || [])],
                    updatedAt: new Date().toISOString()
                };
                await saveCourtCase(uid, updated);
                closeModal("caseHearingModal");
                showToast("📅 सुनावणी व पुढची तारीख अपडेट झाली.", "ok");
                await refreshWorkspace();
            });
        }
    });
}
function openCaseMoneyModal(c) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    openModal("caseMoneyModal", `
<div class="modal-head"><h3>💰 खर्च / वसुली — ${esc(c.borrowerName)}</h3><button type="button" class="sm" id="cmCloseBtn">✕</button></div><div class="grid-2"><div class="field-group"><label for="cmKind">प्रकार</label><select id="cmKind"><option value="expense">केस खर्च</option><option value="recovery">कोर्ट / तडजोड वसुली जमा</option></select></div><div class="field-group"><label for="cmAmt">रक्कम (₹)</label><input type="number" id="cmAmt" placeholder="2000" /></div></div><div class="grid-2"><div id="cmCosts"><label>खर्च प्रकार<select id="cmCat"><option>Bailiff visit</option><option>Process fee</option><option>Advocate</option><option>Court fee</option><option>Postal</option><option>Travel</option><option>Certified copy</option><option>Execution</option><option selected>Other</option></select></label><label id="cmVisit" hidden>भेट निकाल<select id="cmResult"><option>Pending</option><option>Served</option><option>Not found</option><option>Refused</option><option>Revisit</option><option>Other</option></select></label><label>Report / Receipt PDF<select id="cmProof"><option value="">Optional</option>${(c.caseFiles || []).map(f => `<option value="${esc(f.sha256)}">${esc(f.fileName)}</option>`).join("")}</select></label><label>पावती / रिपोर्ट क्र.<input id="cmReceipt" maxlength="90"></label><small>हा खर्च आपोआप थकबाकीत जोडला जाणार नाही.</small></div><div class="field-group"><label for="cmDate">दिनांक</label><input type="date" id="cmDate" value="${esc(getIstTodayIso(0))}" /></div><div class="field-group"><label for="cmNote">तपशील</label><input type="text" id="cmNote" placeholder="वकील फी / स्टॅम्प / कोर्ट जमा" /></div></div><div class="row" style="gap:8px;margin-top:10px"><button type="button" class="success" style="flex:1" id="cmSaveBtn">💾 नोंद सेव्ह करा</button><button type="button" id="cmCancelBtn">रद्द करा</button></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#cmCloseBtn")?.addEventListener("click", () => closeModal("caseMoneyModal"));
            card.querySelector("#cmCancelBtn")?.addEventListener("click", () => closeModal("caseMoneyModal"));
            const costField = (id) => card.querySelector(id).value.trim();
            card.querySelector("#cmKind")?.addEventListener("change", () => {
                card.querySelector("#cmCosts")?.toggleAttribute("hidden", costField("#cmKind") === "recovery");
            });
            card.querySelector("#cmCat")?.addEventListener("change", () => {
                card.querySelector("#cmVisit")?.toggleAttribute("hidden", costField("#cmCat") !== "Bailiff visit");
            });
            const saveCost = card.querySelector("#cmSaveBtn");
            saveCost?.addEventListener("click", async () => {
                if (saveCost.disabled)
                    return;
                const kind = (card.querySelector("#cmKind")?.value === "recovery" ? "recovery" : "expense");
                const raw = card.querySelector("#cmAmt")?.value || "";
                if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(raw)) {
                    showToast("रक्कम दोन दशांशांपर्यंत टाका.", "err");
                    return;
                }
                const amount = paiseToRupees(toPaise(raw));
                if (!Number.isFinite(amount) || amount < 0 || (amount === 0 && !(kind === "expense" && costField("#cmCat") === "Bailiff visit"))) {
                    showToast("योग्य रक्कम टाका.", "err");
                    return;
                }
                const date = (card.querySelector("#cmDate")?.value || getIstTodayIso(0)).trim();
                const note = (card.querySelector("#cmNote")?.value || "").trim();
                const category = kind === "expense" ? costField("#cmCat") : "";
                const visitResult = category === "Bailiff visit" ? costField("#cmResult") : "";
                const receiptRef = category ? costField("#cmReceipt") : "";
                if (receiptRef && c.ledgerEntries.some(x => x.category === category && x.receiptRef?.toLowerCase() === receiptRef.toLowerCase())) {
                    showToast("Duplicate receipt", "err");
                    return;
                }
                const proof = category ? c.caseFiles?.find(f => f.sha256 === costField("#cmProof")) : undefined;
                const detail = [category, visitResult, receiptRef, proof?.fileName, note].filter(Boolean).join(" · ");
                const newLedger = [{ id: crypto.randomUUID(), date, kind, amount, note: detail, ...(category ? { category, visitResult, receiptRef, proofHash: proof?.sha256 || "", internalCost: true } : {}) }, ...(c.ledgerEntries || [])];
                saveCost.disabled = true;
                try {
                    const expensesTotal = paiseToRupees(toPaise(c.expensesTotal || 0) + (kind === "expense" ? toPaise(raw) : 0n));
                    const recoveredTotal = paiseToRupees(toPaise(c.recoveredTotal || 0) + (kind === "recovery" ? toPaise(raw) : 0n));
                    await saveCourtCase(uid, { ...c, ledgerEntries: newLedger, expensesTotal, recoveredTotal, updatedAt: new Date().toISOString() });
                }
                catch (e) {
                    showToast(e instanceof Error ? e.message : "Save failed", "err");
                    return;
                }
                finally {
                    saveCost.disabled = false;
                }
                closeModal("caseMoneyModal");
                showToast(kind === "recovery" ? "✅ वसुली नोंदवली गेली." : "✅ केस खर्च नोंदवला गेला.", "ok");
                await refreshWorkspace();
            });
        }
    });
}
function renderLiveEcourtsPanelHtml() {
    const cfg = loadEcourtsLiveConfig();
    const activeWithCnr = casesCache.filter((c) => c.status === "active" && /^[A-Z]{4}\d{12}$/.test(String(c.cnr || "").toUpperCase().replace(/[^A-Z0-9]/g, "")));
    return `
<div class="meta-box" style="margin-bottom:10px;padding:10px;border-left:3px solid var(--accent)"><div style="font-weight:900;font-size:.86rem;margin-bottom:4px">🌐 थेट eCourts Live Auto-Sync (Cloudflare Worker)</div><div class="muted" style="font-size:.72rem;margin-bottom:8px">तुमच्या Cloudflare Worker Proxy द्वारे सर्व चालू केसेसची (${activeWithCnr.length} CNR) पुढची तारीख व स्टेज एका क्लिकवर अपडेट करा.</div><div class="field-group"><label for="ecProxyUrl">Cloudflare Worker Proxy URL</label><input type="url" id="ecProxyUrl" value="${esc(cfg.proxyUrl)}" placeholder="https://vyaj-ecourts-proxy.yourname.workers.dev" /></div><div class="grid-2"><div class="field-group"><label for="ecProvider">API Provider</label><select id="ecProvider"><option value="ecourtsindia" ${cfg.provider === "ecourtsindia" ? "selected" : ""}>eCourtsIndia API</option><option value="kleopatra" ${cfg.provider === "kleopatra" ? "selected" : ""}>Kleopatra API</option><option value="custom" ${cfg.provider === "custom" ? "selected" : ""}>Custom Proxy</option></select></div><div class="field-group"><label for="ecProxyTok">Proxy Token (या सत्रापुरता)</label><input type="password" id="ecProxyTok" value="${esc(cfg.proxyAuthToken || "")}" placeholder="X-Proxy-Token" /></div></div><div class="field-group"><label for="ecApiKey">API Key (या सत्रापुरती)</label><input type="password" id="ecApiKey" value="${esc(cfg.apiKey || "")}" placeholder="ऐच्छिक API Key" /></div><div class="row" style="gap:6px;margin-bottom:7px;flex-wrap:wrap"><button type="button" class="sm" style="flex:1" id="ecSaveCfgBtn">💾 सेटिंग सेव्ह</button><button type="button" class="teal sm" style="flex:1" id="ecTestCfgBtn">🔌 कनेक्शन तपासा</button></div><button type="button" class="success" style="width:100%" id="ecBulkSyncBtn">🔄 सर्व ${activeWithCnr.length} चालू केसेस Live Sync करा</button><div id="ecLiveLog" style="margin-top:7px;font-size:.72rem"></div></div>
`;
}
function bindLiveEcourtsPanel(root) {
    const readForm = () => ({
        provider: (root.querySelector("#ecProvider")?.value || "ecourtsindia"),
        proxyUrl: (root.querySelector("#ecProxyUrl")?.value || "").trim(),
        proxyAuthToken: (root.querySelector("#ecProxyTok")?.value || "").trim(),
        apiKey: (root.querySelector("#ecApiKey")?.value || "").trim()
    });
    const logEl = root.querySelector("#ecLiveLog");
    root.querySelector("#ecSaveCfgBtn")?.addEventListener("click", () => {
        saveEcourtsLiveConfig(readForm());
        showToast("✅ eCourts Proxy सेटिंग सेव्ह झाले.", "ok");
    });
    root.querySelector("#ecTestCfgBtn")?.addEventListener("click", async () => {
        const cfg = readForm();
        saveEcourtsLiveConfig(cfg);
        if (logEl)
            logEl.innerHTML = `<div class="muted">⏳ कनेक्शन तपासत आहे...</div>`;
        const res = await testEcourtsLiveProxy(cfg);
        if (logEl)
            logEl.innerHTML = `<div class="${res.ok ? "ok" : "err"}" style="font-weight:700">${res.ok ? "✅" : "❌"} ${esc(res.message)}</div>`;
        showToast(res.message, res.ok ? "ok" : "err");
    });
    const bulkBtn = root.querySelector("#ecBulkSyncBtn");
    bulkBtn?.addEventListener("click", async () => {
        const uid = getState().user?.uid;
        if (!uid)
            return;
        const cfg = readForm();
        saveEcourtsLiveConfig(cfg);
        if (!/^https?:\/\/.+/i.test(cfg.proxyUrl)) {
            showToast("आधी वैध Cloudflare Worker Proxy URL टाका.", "err");
            return;
        }
        const targets = casesCache.filter((c) => c.status === "active" && /^[A-Z]{4}\d{12}$/.test(String(c.cnr || "").toUpperCase().replace(/[^A-Z0-9]/g, "")));
        if (!targets.length) {
            showToast("Live Sync साठी कोणतीही चालू CNR केस नाही.", "err");
            return;
        }
        bulkBtn.disabled = true;
        let updatedCount = 0;
        let failedCount = 0;
        if (logEl)
            logEl.replaceChildren();
        for (let i = 0; i < targets.length; i++) {
            if (uid !== workspaceUid || !bulkBtn.isConnected)
                return;
            const c = targets[i];
            bulkBtn.textContent = `⏳ Live Sync (${i + 1}/${targets.length}): ${c.borrowerName.slice(0, 14)}...`;
            try {
                const res = await syncSingleCaseLiveFromEcourts(c, cfg);
                if (res.changed) {
                    await saveCourtCase(uid, res.updated);
                    updatedCount++;
                    logEl?.insertAdjacentHTML("beforeend", `<div class="ok">✅ <strong>${esc(c.borrowerName)}</strong>: ${esc(res.summary)}</div>`);
                }
                else {
                    logEl?.insertAdjacentHTML("beforeend", `<div class="muted">• ${esc(c.borrowerName)}: अद्ययावत</div>`);
                }
            }
            catch (e) {
                failedCount++;
                const msg = e instanceof Error ? e.message : "त्रुटी";
                logEl?.insertAdjacentHTML("beforeend", `<div class="err">❌ <strong>${esc(c.borrowerName)}</strong>: ${esc(msg)}</div>`);
            }
        }
        await refreshWorkspace(false);
        bulkBtn.disabled = false;
        bulkBtn.textContent = `🔄 सर्व ${targets.length} चालू केसेस Live Sync करा`;
        showToast(`Live Sync पूर्ण: अपडेट ${updatedCount} • त्रुटी ${failedCount}`, failedCount ? "info" : "ok", 4000);
    });
}
function openBorrowerDocsBridge(borrowerId) {
    closeCourtCasesWorkspace();
    setTimeout(() => {
        const tabBtn = document.querySelector(`[data-card-tab="docs"][data-id="${CSS.escape(borrowerId)}"]`);
        if (tabBtn) {
            tabBtn.scrollIntoView({ behavior: "smooth", block: "center" });
            tabBtn.click();
            showToast("📄 लिंक केलेल्या ग्राहकाची कागदपत्रे उघडली.", "ok");
        }
        else {
            showToast("मुख्य यादीत ग्राहक कार्ड उघडून 'कागदपत्रे' टॅब पहा.", "info");
        }
    }, 120);
}
function openCaseProFinanceModal(c) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const o37Stages = ["", "Plaint Filed", "Summons Issued", "Appearance Entered (10d)", "Summons for Judgment", "Leave to Defend / WS", "Ex-Parte / Evidence", "Decreed", "Execution / Darkhast", "Settled / Closed"];
    const settleModes = ["", "Lok Adalat (Sec 21 LSA)", "Mediation (Sec 89 CPC)", "Court Consent Terms (O23 R3)", "Out-of-Court Compromise / OTS"];
    const refundStats = ["Not Applicable", "Eligible - Not Applied", "Applied", "Certificate Issued", "Refund Credited"];
    openModal("caseProFinModal", `
<div class="modal-head"><h3>⚖️ डिक्री, व्याज, डिपॉझिट व वकील फी — ${esc(c.borrowerName)}</h3><button type="button" class="sm" id="cpfCloseBtn">✕</button></div><div class="grid-2"><div class="field-group"><label for="cpfPriority">केस प्राधान्य</label><select id="cpfPriority"><option value="normal" ${(c.priority || "normal") === "normal" ? "selected" : ""}>🟢 सामान्य (Normal)</option><option value="high" ${c.priority === "high" ? "selected" : ""}>🟠 उच्च (High)</option><option value="urgent" ${c.priority === "urgent" ? "selected" : ""}>🔴 तात्काळ (Urgent)</option></select></div><div class="field-group"><label for="cpfO37">Order 37 / Darkhast टप्पा</label><select id="cpfO37">${o37Stages.map((s) => `<option value="${esc(s)}" ${(c.order37Stage || "") === s ? "selected" : ""}>${esc(s || "-- निवडा --")}</option>`).join("")}</select></div></div><div class="grid-2"><div class="field-group"><label for="cpfDecree">डिक्री / मूळ रक्कम (₹)</label><input type="number" id="cpfDecree" value="${esc(c.decreePrincipal || c.claimAmount || "")}" /></div><div class="field-group"><label for="cpfIntPct">कोर्ट व्याज दर (% वार्षिक)</label><input type="number" step="0.1" id="cpfIntPct" value="${esc(c.courtInterestPct || "")}" placeholder="उदा. 9 किंवा 18" /></div></div><div class="grid-2"><div class="field-group"><label for="cpfIntStart">व्याज सुरू तारीख</label><input type="date" id="cpfIntStart" value="${esc(c.courtInterestStartDate || c.filingDate || "")}" /></div><div class="field-group"><label for="cpfRpad">नोटीस RPAD क्र. (ऐच्छिक)</label><input type="text" id="cpfRpad" value="${esc(c.noticeRpadNo || "")}" placeholder="RM123456789IN" /></div></div><div class="grid-2"><div class="field-group"><label for="cpfDep">कोर्टात जमा रक्कम (₹)</label><input type="number" id="cpfDep" value="${esc(c.courtDepositedTotal || "")}" /></div><div class="field-group"><label for="cpfWdr">कोर्टातून काढलेली रक्कम (₹)</label><input type="number" id="cpfWdr" value="${esc(c.courtWithdrawnTotal || "")}" /></div></div><div class="grid-2"><div class="field-group"><label for="cpfAdvAgree">ठरलेली वकील फी (₹)</label><input type="number" id="cpfAdvAgree" value="${esc(c.advocateFeeAgreed || "")}" /></div><div class="field-group"><label for="cpfAdvPaid">दिलेली वकील फी (₹)</label><input type="number" id="cpfAdvPaid" value="${esc(c.advocateFeePaid || "")}" /></div></div><div class="grid-2"><div class="field-group"><label for="cpfSettleMode">तडजोड / OTS प्रकार</label><select id="cpfSettleMode">${settleModes.map((m) => `<option value="${esc(m)}" ${(c.settlementMode || "") === m ? "selected" : ""}>${esc(m || "-- लागू नाही --")}</option>`).join("")}</select></div><div class="field-group"><label for="cpfSettleAmt">तडजोड रक्कम (₹)</label><input type="number" id="cpfSettleAmt" value="${esc(c.settlementAmount || "")}" /></div></div><div class="grid-2"><div class="field-group"><label for="cpfCourtFee">भरलेली कोर्ट फी (₹)</label><input type="number" id="cpfCourtFee" value="${esc(c.courtFeePaid || "")}" /></div><div class="field-group"><label for="cpfRefundStat">Sec 43 रिफंड स्थिती</label><select id="cpfRefundStat">${refundStats.map((r) => `<option value="${esc(r)}" ${(c.courtFeeRefundStatus || "Not Applicable") === r ? "selected" : ""}>${esc(r)}</option>`).join("")}</select></div></div><div class="row" style="gap:8px;margin-top:10px"><button type="button" class="success" style="flex:1" id="cpfSaveBtn">💾 सेव्ह करा</button><button type="button" id="cpfCancelBtn">रद्द करा</button></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#cpfCloseBtn")?.addEventListener("click", () => closeModal("caseProFinModal"));
            card.querySelector("#cpfCancelBtn")?.addEventListener("click", () => closeModal("caseProFinModal"));
            card.querySelector("#cpfSaveBtn")?.addEventListener("click", async () => {
                const val = (id) => (card.querySelector(`#${id}`)?.value || "").trim();
                const num = (id) => { const n = Number(val(id)); return Number.isFinite(n) && n > 0 ? n : 0; };
                const updated = {
                    ...c,
                    priority: val("cpfPriority") || "normal",
                    order37Stage: val("cpfO37") || undefined,
                    decreePrincipal: num("cpfDecree") || undefined,
                    courtInterestPct: num("cpfIntPct") || undefined,
                    courtInterestStartDate: val("cpfIntStart") || undefined,
                    noticeRpadNo: val("cpfRpad") || undefined,
                    courtDepositedTotal: num("cpfDep"),
                    courtWithdrawnTotal: num("cpfWdr"),
                    advocateFeeAgreed: num("cpfAdvAgree"),
                    advocateFeePaid: num("cpfAdvPaid"),
                    settlementMode: val("cpfSettleMode") || undefined,
                    settlementAmount: num("cpfSettleAmt") || undefined,
                    courtFeePaid: num("cpfCourtFee") || undefined,
                    courtFeeRefundStatus: val("cpfRefundStat") || undefined,
                    updatedAt: new Date().toISOString()
                };
                await saveCourtCase(uid, updated);
                closeModal("caseProFinModal");
                showToast("✅ Pro कायदेशीर व आर्थिक तपशील सेव्ह झाला.", "ok");
                await refreshWorkspace();
            });
        }
    });
}
function openAddTaskModal(c) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    openModal("caseTaskModal", `
<div class="modal-head"><h3>✅ नवीन काम जोडा — ${esc(c.borrowerName)}</h3><button type="button" class="sm" id="ctCloseBtn">✕</button></div><div class="field-group"><label for="ctTitle">कामाचा तपशील *</label><input type="text" id="ctTitle" placeholder="उदा. बेलिफ फी भरणे / सर्टिफाईड कॉपी आणणे" /></div><div class="grid-2"><div class="field-group"><label for="ctDue">अंतिम तारीख</label><input type="date" id="ctDue" value="${esc(c.nextHearingDate || getIstTodayIso(0))}" /></div><div class="field-group"><label for="ctPrio">प्राधान्य</label><select id="ctPrio"><option value="normal">🟢 सामान्य</option><option value="high">🟠 उच्च</option><option value="urgent">🔴 तात्काळ</option></select></div></div><div class="row" style="gap:8px;margin-top:10px"><button type="button" class="success" style="flex:1" id="ctSaveBtn">💾 काम सेव्ह करा</button><button type="button" id="ctCancelBtn">रद्द करा</button></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#ctCloseBtn")?.addEventListener("click", () => closeModal("caseTaskModal"));
            card.querySelector("#ctCancelBtn")?.addEventListener("click", () => closeModal("caseTaskModal"));
            card.querySelector("#ctSaveBtn")?.addEventListener("click", async () => {
                const title = (card.querySelector("#ctTitle")?.value || "").trim();
                if (!title) {
                    showToast("कामाचा तपशील टाका.", "err");
                    return;
                }
                const dueDate = (card.querySelector("#ctDue")?.value || "").trim() || undefined;
                const priority = (card.querySelector("#ctPrio")?.value || "normal");
                const task = { id: `tk_${Date.now()}`, title, dueDate, done: false, priority };
                await saveCourtCase(uid, { ...c, tasks: [task, ...(c.tasks || [])], updatedAt: new Date().toISOString() });
                closeModal("caseTaskModal");
                showToast("✅ काम जोडले गेले.", "ok");
                await refreshWorkspace();
            });
        }
    });
}
function renderCaseProPanelsHtml(c) {
    const ci = computeCourtInterestPaise(c.decreePrincipal || c.claimAmount || 0, c.courtInterestPct || 0, c.courtInterestStartDate);
    const depP = toPaise(c.courtDepositedTotal || 0);
    const wdrP = toPaise(c.courtWithdrawnTotal || 0);
    const pendCourtP = depP > wdrP ? depP - wdrP : 0n;
    const advAgreeP = toPaise(c.advocateFeeAgreed || 0);
    const advPaidP = toPaise(c.advocateFeePaid || 0);
    const advPendP = advAgreeP > advPaidP ? advAgreeP - advPaidP : 0n;
    const ref = computeMaharashtraSec43RefundPaise(c.courtFeePaid || 0, c.settlementMode);
    const tasks = c.tasks || [];
    return `
${c.borrowerId ? `<div style="margin-bottom:8px"><button type="button" class="primary sm" style="width:100%" id="cdOpenDocsBridgeBtn">📄 लिंक केलेल्या ग्राहकाची कागदपत्रे उघडा (Promissory Note / Form 10 / Cheque)</button></div>` : ""}
${c.caseType === "notice" ? `<div style="margin-bottom:8px"><button type="button" class="warn sm" style="width:100%" id="cdConvertNoticeBtn">⚖️ ही लीगल नोटीस सक्रिय कोर्ट केसमध्ये रूपांतरित करा</button></div>` : ""}
<div class="meta-box" style="padding:9px 10px;margin-bottom:8px;border-left:3px solid var(--accent)"><div class="row-between" style="margin-bottom:6px"><strong style="font-size:.82rem">⚖️ डिक्री, कोर्ट व्याज, डिपॉझिट व वकील फी</strong><button type="button" class="warn xs" id="cdProFinBtn">⚙️ अपडेट करा</button></div><div class="muted" style="font-size:.72rem;line-height:1.55">
${c.order37Stage ? `<div>Order 37 / Darkhast टप्पा: <strong style="color:var(--text)">${esc(c.order37Stage)}</strong></div>` : ""}
${c.courtInterestPct ? `<div>कोर्ट व्याज (${esc(c.courtInterestPct)}% • ${ci.days} दिवस): <strong class="gold-text">${esc(formatPaiseInr(ci.interestPaise))}</strong> • एकूण: <strong>${esc(formatPaiseInr(ci.totalPaise))}</strong></div>` : ""}
<div>कोर्टात जमा: <strong>${esc(formatPaiseInr(depP))}</strong> • काढलेले: <strong class="ok">${esc(formatPaiseInr(wdrP))}</strong> • कोर्टात शिल्लक: <strong class="warn-text">${esc(formatPaiseInr(pendCourtP))}</strong></div><div>वकील फी ठरलेली: <strong>${esc(formatPaiseInr(advAgreeP))}</strong> • दिलेली: <strong class="ok">${esc(formatPaiseInr(advPaidP))}</strong> • बाकी: <strong class="err">${esc(formatPaiseInr(advPendP))}</strong></div>
${c.settlementMode ? `<div>तडजोड (${esc(c.settlementMode)}): <strong>${esc(formatPaiseInr(toPaise(c.settlementAmount || 0)))}</strong> • Sec 43 कोर्ट फी रिफंड (${ref.pct}%): <strong class="ok">${esc(formatPaiseInr(ref.refundPaise))}</strong> (${esc(c.courtFeeRefundStatus || "-")})</div>` : ""}
</div></div><div class="meta-box" style="padding:9px 10px;margin-bottom:8px"><div class="row-between" style="margin-bottom:6px"><strong style="font-size:.82rem">✅ केस कामे (${tasks.filter((t) => !t.done).length} प्रलंबित)</strong><button type="button" class="success xs" id="cdAddTaskBtn">➕ काम जोडा</button></div>
${tasks.length
        ? tasks.map((t) => `<div class="row-between" style="padding:5px 0;border-top:1px solid var(--border);font-size:.73rem;gap:6px"><label style="display:flex;align-items:center;gap:6px;flex:1;cursor:pointer;${t.done ? "text-decoration:line-through;opacity:0.6;" : ""}"><input type="checkbox" data-tk-toggle="${esc(t.id)}" ${t.done ? "checked" : ""} /><span>${t.priority === "urgent" ? "🔴" : t.priority === "high" ? "🟠" : "🟢"} ${esc(t.title)} ${t.dueDate ? `<span class="muted">(${esc(fmtDateShort(t.dueDate))})</span>` : ""}</span></label><button type="button" class="danger xs" data-tk-del="${esc(t.id)}">✕</button></div>`).join("")
        : `<div class="muted" style="font-size:.72rem">अजून कोणतेही काम जोडलेले नाही.</div>`}
</div>
`;
}
function bindCaseProPanels(shell, c) {
    shell.querySelector("#cdOpenDocsBridgeBtn")?.addEventListener("click", () => { if (c.borrowerId)
        openBorrowerDocsBridge(c.borrowerId); });
    shell.querySelector("#cdProFinBtn")?.addEventListener("click", () => openCaseProFinanceModal(c));
    shell.querySelector("#cdAddTaskBtn")?.addEventListener("click", () => openAddTaskModal(c));
    shell.querySelector("#cdConvertNoticeBtn")?.addEventListener("click", async () => {
        if (!await openConfirmDialog({ title: "कोर्ट केसमध्ये रूपांतरित करा", message: `'${c.borrowerName}' ची लीगल नोटीस सक्रिय कोर्ट केसमध्ये बदलायची का?`, confirmText: "हो, केस बनवा" }))
            return;
        await saveCourtCase(workspaceUid, { ...c, caseType: "ni138", stage: CASE_STAGES[0], status: "active", updatedAt: new Date().toISOString() });
        showToast("⚖️ नोटीस सक्रिय कोर्ट केसमध्ये रूपांतरित झाली.", "ok");
        await refreshWorkspace();
    });
    shell.querySelectorAll("[data-tk-toggle]").forEach((cb) => {
        cb.addEventListener("change", async () => {
            const tid = cb.getAttribute("data-tk-toggle");
            const nextTasks = (c.tasks || []).map((t) => (t.id === tid ? { ...t, done: !t.done } : t));
            await saveCourtCase(workspaceUid, { ...c, tasks: nextTasks, updatedAt: new Date().toISOString() });
            await refreshWorkspace();
        });
    });
    shell.querySelectorAll("[data-tk-del]").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const tid = btn.getAttribute("data-tk-del");
            const nextTasks = (c.tasks || []).filter((t) => t.id !== tid);
            await saveCourtCase(workspaceUid, { ...c, tasks: nextTasks, updatedAt: new Date().toISOString() });
            await refreshWorkspace();
        });
    });
}
function renderTasksAndNoticesTabHtml() {
    const notices = casesCache.filter((c) => c.caseType === "notice" && c.status === "active");
    const openTasks = [];
    for (const c of casesCache) {
        for (const t of (c.tasks || [])) {
            if (!t.done)
                openTasks.push({ c, t });
        }
    }
    const prioRank = (p) => (p === "urgent" ? 0 : p === "high" ? 1 : 2);
    openTasks.sort((a, b) => prioRank(a.t.priority) - prioRank(b.t.priority) || (a.t.dueDate || "9999").localeCompare(b.t.dueDate || "9999"));
    return `
<div class="meta-box" style="padding:10px;margin-bottom:10px;border-left:3px solid var(--warn)"><div class="row-between" style="margin-bottom:6px"><strong style="font-size:.84rem">📨 प्री-लिटिगेशन लीगल नोटीस (${notices.length})</strong><button type="button" class="warn xs" id="tnNewNoticeBtn">➕ नवीन नोटीस</button></div>
${notices.length
        ? notices.map((n) => `<div class="row-between" style="padding:6px 0;border-top:1px solid var(--border);gap:6px;font-size:.74rem"><div data-c-open="${esc(n.id)}" style="cursor:pointer;flex:1"><strong>${esc(n.borrowerName)}</strong> ${n.noticeRpadNo ? `<span class="muted">(RPAD: ${esc(n.noticeRpadNo)})</span>` : ""}
<div class="muted" style="font-size:.68rem">नोटीस दिनांक: ${n.noticeDate ? esc(fmtDateShort(n.noticeDate)) : "-"} • दावा: ${esc(formatPaiseInr(toPaise(n.claimAmount)))}</div></div><button type="button" class="success xs" data-conv-notice="${esc(n.id)}">⚖️ केस बनवा</button></div>`).join("")
        : `<div class="muted" style="font-size:.73rem">सध्या कोणतीही प्रलंबित लीगल नोटीस नाही.</div>`}
</div><div class="meta-box" style="padding:10px"><strong style="font-size:.84rem;display:block;margin-bottom:6px">✅ सर्व केसेसची प्रलंबित कामे (${openTasks.length})</strong>
${openTasks.length
        ? openTasks.map(({ c, t }) => `<div class="row-between" style="padding:6px 0;border-top:1px solid var(--border);gap:6px;font-size:.74rem"><div data-c-open="${esc(c.id)}" style="cursor:pointer;flex:1"><div>${t.priority === "urgent" ? "🔴" : t.priority === "high" ? "🟠" : "🟢"} <strong>${esc(t.title)}</strong></div><div class="muted" style="font-size:.68rem">केस: ${esc(c.borrowerName)} ${t.dueDate ? `• अंतिम तारीख: ${esc(fmtDateShort(t.dueDate))}` : ""}</div></div><button type="button" class="success xs" data-gtk-done="${esc(c.id)}|${esc(t.id)}">✓ पूर्ण</button></div>`).join("")
        : `<div class="muted" style="font-size:.73rem">सध्या कोणतेही प्रलंबित काम नाही. कोणत्याही केसवर क्लिक करून <strong>➕ काम जोडा</strong>.</div>`}
</div>
`;
}
function bindTasksAndNoticesTab(shell) {
    shell.querySelector("#tnNewNoticeBtn")?.addEventListener("click", () => openCaseFormModal());
    shell.querySelectorAll("[data-conv-notice]").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const cid = btn.getAttribute("data-conv-notice");
            const c = casesCache.find((x) => x.id === cid);
            if (!c)
                return;
            if (!await openConfirmDialog({ title: "कोर्ट केसमध्ये रूपांतरित करा", message: `'${c.borrowerName}' ची नोटीस सक्रिय कोर्ट केसमध्ये बदलायची का?`, confirmText: "हो, केस बनवा" }))
                return;
            await saveCourtCase(workspaceUid, { ...c, caseType: "ni138", stage: CASE_STAGES[0], status: "active", updatedAt: new Date().toISOString() });
            showToast("⚖️ नोटीस सक्रिय कोर्ट केस बनली.", "ok");
            await refreshWorkspace();
        });
    });
    shell.querySelectorAll("[data-gtk-done]").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const [cid, tid] = (btn.getAttribute("data-gtk-done") || "").split("|");
            const c = casesCache.find((x) => x.id === cid);
            if (!c)
                return;
            const nextTasks = (c.tasks || []).map((t) => (t.id === tid ? { ...t, done: true } : t));
            await saveCourtCase(workspaceUid, { ...c, tasks: nextTasks, updatedAt: new Date().toISOString() });
            showToast("✅ काम पूर्ण झाले.", "ok");
            await refreshWorkspace();
        });
    });
}
const MAX_INLINE_VAULT_BYTES = 740000;
function calcInlineVaultBytes(docs) {
    return docs.reduce((sum, d) => sum + (d.dataUrl ? d.dataUrl.length : 0), 0);
}
function getSlotLabel(doc) {
    if (doc.label && doc.label.trim())
        return doc.label.trim();
    return COURT_DOC_SLOTS.find((s) => s.key === doc.slot)?.label || doc.fileName;
}
async function resolveDocDataUrl(uid, caseId, doc) {
    if (doc.dataUrl)
        return doc.dataUrl;
    const firstId = doc.pageSubDocIds?.[0] || doc.subDocId;
    if (firstId)
        return loadCourtCaseDocBlob(uid, caseId, firstId);
    return "";
}
async function resolveAllDocPageUrls(uid, caseId, doc) {
    if (doc.pageSubDocIds && doc.pageSubDocIds.length > 0) {
        const out = [];
        for (let i = 0; i < doc.pageSubDocIds.length; i += 4) {
            const batch = doc.pageSubDocIds.slice(i, i + 4);
            const loaded = await Promise.all(batch.map((id) => loadCourtCaseDocBlob(uid, caseId, id)));
            for (const u of loaded)
                if (u)
                    out.push(u);
        }
        return out;
    }
    const single = await resolveDocDataUrl(uid, caseId, doc);
    return single ? [single] : [];
}
async function persistHybridDoc(uid, caseId, existingDocs, draftDoc) {
    const withoutSame = existingDocs.filter((x) => x.slot !== draftDoc.slot);
    const subDocId = crypto.randomUUID();
    const subOk = await saveCourtCaseDocBlob(uid, caseId, subDocId, draftDoc.dataUrl, draftDoc.mimeType);
    if (subOk) {
        const metaDoc = { ...draftDoc, subDocId, pageSubDocIds: [subDocId], pageCount: 1, dataUrl: "" };
        return { docs: [...withoutSame, metaDoc], saved: true };
    }
    if (calcInlineVaultBytes(withoutSame) + draftDoc.dataUrl.length <= MAX_INLINE_VAULT_BYTES) {
        return { docs: [...withoutSame, draftDoc], saved: true };
    }
    return { docs: existingDocs, saved: false };
}
function uint8ToBase64(bytes) {
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)));
    }
    return btoa(bin);
}
async function jpegBytesToHdDataUrl(jpegBytes) {
    if (jpegBytes.byteLength <= 680 * 1024 && jpegBytes[0] === 0xFF && jpegBytes[1] === 0xD8) {
        return { dataUrl: `data:image/jpeg;base64,${uint8ToBase64(jpegBytes)}`, mimeType: "image/jpeg" };
    }
    const blob = new Blob([jpegBytes], { type: "image/jpeg" });
    const imgUrl = URL.createObjectURL(blob);
    try {
        const img = await new Promise((resolve, reject) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.onerror = () => reject(new Error("इमेज त्रुटी"));
            i.src = imgUrl;
        });
        const scale = Math.min(1, 2000 / Math.max(img.width, img.height, 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx)
            throw new Error("Canvas त्रुटी");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        let dataUrl = canvas.toDataURL("image/jpeg", 0.90);
        if (dataUrl.length > 900000)
            dataUrl = canvas.toDataURL("image/jpeg", 0.78);
        return { dataUrl, mimeType: "image/jpeg" };
    }
    finally {
        URL.revokeObjectURL(imgUrl);
    }
}
async function persistMultiPageExtractedDoc(uid, caseId, existingDocs, cand, srcName) {
    const pages = cand.pages && cand.pages.length
        ? cand.pages
        : [{ pageNumber: cand.pageNumber, jpegBytes: cand.jpegBytes, ocrText: cand.ocrSnippet }];
    if (!pages.length || (cand.pageCount && cand.pageCount !== pages.length))
        throw new Error("पानांची संख्या जुळत नाही.");
    const pageSubDocIds = [];
    const pageNumbers = [];
    const pageOcrTexts = [];
    try {
        for (const pg of pages) {
            const { dataUrl, mimeType } = await jpegBytesToHdDataUrl(pg.jpegBytes);
            const sid = crypto.randomUUID();
            pageSubDocIds.push(sid);
            if (!await saveCourtCaseDocBlob(uid, caseId, sid, dataUrl, mimeType))
                throw new Error("पान सेव्ह झाले नाही: " + pg.pageNumber);
            pageNumbers.push(pg.pageNumber);
            pageOcrTexts.push(pg.ocrText || "");
        }
    }
    catch (error) {
        await discardStagedPages(uid, caseId, pageSubDocIds);
        throw error;
    }
    const withoutSame = existingDocs.filter((x) => x.slot !== cand.slot);
    const startP = pageNumbers[0] || cand.pageNumber;
    const endP = pageNumbers[pageNumbers.length - 1] || cand.endPageNumber || startP;
    const pageRange = endP > startP ? `प.${startP}–${endP}` : `प.${startP}`;
    const baseSlug = srcName.replace(/\.[^.]+$/, "").slice(0, 22);
    if (pageSubDocIds.length > 0) {
        const meta = {
            slot: cand.slot, label: cand.label, exhibitTag: cand.exhibitTag,
            pageNumber: startP, pageCount: pageSubDocIds.length, pageRange, pageNumbers, pageSubDocIds, pageOcrTexts,
            ocrSnippet: pageOcrTexts.filter(Boolean).join(" | ").slice(0, 400),
            subDocId: pageSubDocIds[0],
            fileName: `${cand.slot}_${baseSlug}.pdf`,
            mimeType: "image/jpeg", dataUrl: "", uploadedAt: new Date().toISOString()
        };
        return { docs: [...withoutSame, meta], saved: true };
    }
    return { docs: existingDocs, saved: false };
}
function getJpegDimensions(bytes) {
    let i = 2;
    while (i + 9 < bytes.length) {
        if (bytes[i] !== 0xFF)
            break;
        const marker = bytes[i + 1];
        const len = (bytes[i + 2] << 8) | bytes[i + 3];
        if (marker === 0xC0 || marker === 0xC1 || marker === 0xC2) {
            return { h: (bytes[i + 5] << 8) | bytes[i + 6], w: (bytes[i + 7] << 8) | bytes[i + 8] };
        }
        if (len < 2)
            break;
        i += 2 + len;
    }
    return { w: 1240, h: 1754 };
}
async function dataUrlToJpegBytes(dataUrl) {
    if (dataUrl.startsWith("data:image/jpeg;base64,")) {
        const raw = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
        const arr = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++)
            arr[i] = raw.charCodeAt(i);
        return arr;
    }
    const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error("इमेज त्रुटी"));
        im.src = dataUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || 1240;
    canvas.height = img.naturalHeight || 1754;
    const ctx = canvas.getContext("2d");
    if (!ctx)
        throw new Error("Canvas त्रुटी");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    const jpgUrl = canvas.toDataURL("image/jpeg", 0.92);
    const raw = atob(jpgUrl.slice(jpgUrl.indexOf(",") + 1));
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++)
        arr[i] = raw.charCodeAt(i);
    return arr;
}
async function buildMultiPagePdfBlob(dataUrls) {
    const enc = new TextEncoder();
    const parts = [];
    const offsets = [0];
    let cursor = 0;
    const pushStr = (str) => { const b = enc.encode(str); parts.push(b); cursor += b.length; };
    const pushBytes = (b) => { parts.push(b); cursor += b.length; };
    const startObj = (id) => { offsets[id] = cursor; pushStr(`${id} 0 obj\n`); };
    const imgs = await Promise.all(dataUrls.map((u) => dataUrlToJpegBytes(u)));
    const n = imgs.length;
    pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    startObj(1);
    pushStr("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    const pageIds = Array.from({ length: n }, (_, i) => 3 + i * 3);
    startObj(2);
    pushStr(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${n} >>\nendobj\n`);
    for (let i = 0; i < n; i++) {
        const pId = 3 + i * 3;
        const cId = pId + 1;
        const imId = pId + 2;
        const jpg = imgs[i];
        const { w, h } = getJpegDimensions(jpg);
        const pw = 595.28;
        const ph = 841.89;
        const margin = 16;
        const scale = Math.min((pw - margin * 2) / w, (ph - margin * 2) / h);
        const dw = (w * scale).toFixed(2);
        const dh = (h * scale).toFixed(2);
        const dx = ((pw - w * scale) / 2).toFixed(2);
        const dy = ((ph - h * scale) / 2).toFixed(2);
        startObj(pId);
        pushStr(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${imId} 0 R >> >> /Contents ${cId} 0 R >>\nendobj\n`);
        const content = `q\n${dw} 0 0 ${dh} ${dx} ${dy} cm\n/Im0 Do\nQ\n`;
        startObj(cId);
        pushStr(`<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);
        startObj(imId);
        pushStr(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
        pushBytes(jpg);
        pushStr("\nendstream\nendobj\n");
    }
    const xrefPos = cursor;
    const totalObjs = 2 + n * 3;
    pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
    for (let i = 1; i <= totalObjs; i++) {
        pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);
    return new Blob(parts, { type: "application/pdf" });
}
function planImport(working, draft) {
    const plan = buildCaseUpsertPlan(working, draft);
    const choices = plan.candidateMatches || [];
    if (!choices.length || !draft.cnr)
        return plan;
    const list = choices.map((c, i) => [i + 1, c.borrowerName, c.caseNo, c.courtName, c.filingDate].filter(Boolean).join(" · ")).join("\n");
    const answer = window.prompt([draft.borrowerName, draft.cnr, draft.caseNo, list, "Existing case number from list, or 0 for a separate case"].join("\n"));
    if (answer === "0")
        return plan;
    const chosen = choices[Number(answer) - 1];
    if (!chosen || chosen.cnr)
        throw new Error("Review cancelled");
    const linked = buildCaseUpsertPlan([{ ...chosen, cnr: draft.cnr }], draft);
    linked.existingCase = chosen;
    linked.changes.unshift("CNR linked: " + draft.cnr);
    return linked;
}
async function launchFiles(selected, initial, view) {
    const owner = getState().user;
    if (!owner || !workspaceUid)
        return;
    const uid = workspaceUid;
    const check = () => {
        if (!document.getElementById("courtCasesWorkspace") || getState().user !== owner || owner.uid !== uid || workspaceUid !== uid || isDemoSandboxActive())
            throw new Error("Session changed");
    };
    try {
        const path = "../case-files/panel.mjs";
        const module = await import(path);
        check();
        if (view && selected) {
            const record = selected.caseFiles?.[view.index];
            const group = record && documentGroups(record).find(x => x.start === view.start);
            if (record && group)
                await module.showGroup({ selected, record, group, check, read: (id, key) => loadCourtCaseDocBlob(uid, id, key) });
            return;
        }
        module.openFiles({ selected, initial, cases: casesCache, borrowers: getState().borrowers || [], check,
            ocr: async () => (await import("./ocr-scanner.js")).loadTesseractOnDemand(),
            create: (borrowerName, caseType, cnr, hash) => {
                const draft = buildCaseUpsertPlan([], { borrowerName, caseType, cnr }).mergedCase;
                if (!cnr)
                    draft.id = "file_" + hash;
                return draft;
            },
            write: (id, key, data) => saveCourtCaseDocBlob(uid, id, key, data, "application/octet-stream"),
            read: (id, key) => loadCourtCaseDocBlob(uid, id, key),
            discard: (id, ids) => discardStagedPages(uid, id, ids),
            save: (item) => saveCourtCase(uid, item), removeFile: async (item, sha) => { await saveCourtCase(uid, { ...item, caseFiles: (item.caseFiles || []).filter(f => f.sha256 !== sha), updatedAt: new Date().toISOString() }, { allowFileRemoval: true }); }, refresh: async (id, existing = false) => {
                check();
                selectedCaseId = null;
                activeOsTab = "cases";
                expandedCaseId = id;
                expandedCaseTab = "docs";
                casesFilter = "all";
                casesSearch = "";
                await refreshWorkspace();
                showToast(existing ? "कागदपत्रे उपलब्ध आहेत" : "कागदपत्रे सेव्ह झाली", "ok");
                document.querySelector('[data-cdoc-list]')?.scrollIntoView({ block: "nearest" });
            } });
    }
    catch (e) {
        showToast(e instanceof Error ? e.message : "Files unavailable", "err");
    }
}
function openSmartLegalPdfModal() {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const borrowers = getState().borrowers || [];
    let plans = [];
    let lastAnalysis = null;
    let srcName = "";
    openModal("smartLegalPdfModal", `
<div class="modal-head"><h3>📥 Smart PDF Auto-Splitter & eCourts Import</h3><button type="button" class="sm" id="spCloseBtn">✕</button></div><div class="meta-box" style="margin-bottom:8px;font-size:.72rem;line-height:1.45">
कोणतीही कोर्ट <strong>Plaint / Summary Suit / Judgment / Decree / Salary Slip PDF</strong> किंवा <code>myCases.txt</code> अपलोड करा. PDF मधील सर्व कागदपत्रे आपोआप वेगळी होऊन अमर्याद डायनॅमिक स्लॉट्समध्ये सेव्ह होतील!
</div><div class="field-group"><label for="spFile">१. फाईल निवडा (PDF / Camera / Gallery / myCases.txt)</label><label><input type="checkbox" id="legacyPdf"> Legacy PDF analysis (manual review)</label><input type="file" id="spFile" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.csv,.json,.html,.htm,application/pdf,text/plain,application/json,text/csv" /><input type="file" id="spCamFile" accept="image/*" capture="environment" class="hidden" /><input type="file" id="spGalFile" accept="image/*" class="hidden" /></div><div class="row" style="gap:5px;margin-bottom:8px;flex-wrap:wrap"><button type="button" class="primary xs" id="spScanBtn">🔍 Deep Scan</button><button type="button" class="teal xs" id="spCamBtn">📷 Camera</button><button type="button" class="xs" id="spGalBtn">🖼️ Gallery</button><button type="button" class="success xs hidden" style="flex:1" id="spSaveBtn">✅ रिव्ह्यू नंतर सेव्ह करा</button></div><div id="spResult" style="max-height:50vh;overflow-y:auto"></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#spCloseBtn")?.addEventListener("click", () => closeModal("smartLegalPdfModal"));
            const fileEl = card.querySelector("#spFile");
            const resEl = card.querySelector("#spResult");
            const saveBtn = card.querySelector("#spSaveBtn");
            const runScan = async () => {
                plans = [];
                saveBtn?.classList.add("hidden");
                const f = fileEl?.files?.[0];
                if (!f || !resEl || !saveBtn) {
                    showToast("कृपया आधी फाईल निवडा.", "err");
                    return;
                }
                if (/\.(?:jpe?g|png|webp)$/i.test(f.name) || /\.pdf$/i.test(f.name) && !card.querySelector("#legacyPdf")?.checked) {
                    closeModal("smartLegalPdfModal");
                    await launchFiles(undefined, f);
                    return;
                }
                srcName = f.name;
                resEl.innerHTML = `<div class="muted" style="text-align:center;padding:12px">⏳ PDF मधील सर्व पाने व कागदपत्रे स्कॅन होत आहेत...</div>`;
                lastAnalysis = await parseAdvancedCourtPdfFile(f, borrowers);
                const working = [...casesCache];
                const planned = new Set();
                plans = lastAnalysis.drafts.map((d) => {
                    const pl = planImport(working, d);
                    if (planned.has(pl.mergedCase.id))
                        throw new Error("Repeated case in batch");
                    planned.add(pl.mergedCase.id);
                    if (lastAnalysis?.courtInterestPct && !pl.mergedCase.courtInterestPct) {
                        pl.mergedCase.courtInterestPct = lastAnalysis.courtInterestPct;
                        pl.changes.push(`कोर्ट व्याज: ${lastAnalysis.courtInterestPct}%`);
                    }
                    if (lastAnalysis?.courtFeePaid && lastAnalysis.courtFeePaid !== pl.mergedCase.courtFeePaid) {
                        pl.mergedCase.courtFeePaid = lastAnalysis.courtFeePaid;
                        pl.changes.push(`कोर्ट फी चलन: ₹${lastAnalysis.courtFeePaid.toLocaleString("en-IN")}`);
                    }
                    if (lastAnalysis?.challanGrn && !pl.mergedCase.challanGrn) {
                        pl.mergedCase.challanGrn = lastAnalysis.challanGrn;
                        pl.changes.push(`GRN: ${lastAnalysis.challanGrn}`);
                    }
                    if (lastAnalysis?.loanDate && !pl.mergedCase.loanDate) {
                        pl.mergedCase.loanDate = lastAnalysis.loanDate;
                        pl.changes.push(`कर्ज दिनांक: ${lastAnalysis.loanDate}`);
                    }
                    if (lastAnalysis?.legalMeta) {
                        const mergedMeta = { ...(pl.mergedCase.legalMeta || {}) };
                        for (const [mk, mv] of Object.entries(lastAnalysis.legalMeta)) {
                            if (mv !== undefined && mv !== "" && !mergedMeta[mk])
                                mergedMeta[mk] = mv;
                        }
                        if (Object.keys(mergedMeta).length)
                            pl.mergedCase.legalMeta = mergedMeta;
                        if (lastAnalysis.legalMeta.defendantOfficeAddr && !pl.mergedCase.garnisheeEmployer) {
                            pl.mergedCase.garnisheeEmployer = lastAnalysis.legalMeta.defendantOfficeAddr.slice(0, 90);
                            pl.changes.push("ऑफिस पत्ता (Garnishee) जोडला");
                        }
                        if (lastAnalysis.legalMeta.defendantEmpId)
                            pl.changes.push(`Emp ID: ${lastAnalysis.legalMeta.defendantEmpId}`);
                        if (lastAnalysis.legalMeta.challanCin)
                            pl.changes.push("चलन Bank CIN जोडला");
                    }
                    if (lastAnalysis?.auditWarnings.length)
                        pl.mergedCase.auditWarnings = lastAnalysis.auditWarnings;
                    const idx = working.findIndex((x) => x.id === pl.mergedCase.id);
                    if (idx >= 0)
                        working[idx] = pl.mergedCase;
                    else
                        working.push(pl.mergedCase);
                    return pl;
                });
                const auditHtml = lastAnalysis.auditWarnings.length ? `<div class="meta-box" style="margin-bottom:7px;border-left:3px solid var(--err);background:rgba(239,68,68,.08);font-size:.72rem"><strong class="err">🚨 Legal Audit (${lastAnalysis.auditWarnings.length}):</strong>${lastAnalysis.auditWarnings.map((w) => `<div style="margin-top:3px">• ${esc(w)}</div>`).join("")}</div>` : "";
                const totalExtractedPages = lastAnalysis.extractedDocs.reduce((acc, ed) => acc + (ed.pageCount || 1), 0);
                const docsHtml = lastAnalysis.extractedDocs.length ? `<div class="meta-box" style="margin-bottom:7px;border-left:3px solid var(--ok);font-size:.72rem"><div style="font-weight:800;margin-bottom:5px">📂 सर्व ${totalExtractedPages} पाने सुरक्षित (${lastAnalysis.extractedDocs.length} विभाग • ० पाने मिस) — गरज असल्यास विभाग बदला:</div>${lastAnalysis.extractedDocs.map((ed, i) => { const pc = ed.pageCount || 1; const rng = ed.endPageNumber && ed.endPageNumber > ed.pageNumber ? `प.${ed.pageNumber}–${ed.endPageNumber} (${pc}p)` : `प.${ed.pageNumber}`; const hasStd = COURT_DOC_SLOTS.some((s) => s.key === ed.slot); return `<div style="display:flex;align-items:center;gap:5px;margin-bottom:4px;flex-wrap:wrap"><input type="checkbox" class="sp-doc-chk" data-doc-idx="${i}" checked /><select class="sp-doc-slot" data-doc-idx="${i}" style="flex:1;min-width:165px;font-size:.69rem;padding:3px 5px">${!hasStd ? `<option value="${esc(ed.slot)}" selected>${esc(ed.label)}</option>` : ""}${COURT_DOC_SLOTS.map((s) => `<option value="${esc(s.key)}" ${s.key === ed.slot ? "selected" : ""}>${esc(s.label)}</option>`).join("")}</select><span class="muted" style="font-size:.66rem;white-space:nowrap">${rng}</span></div>`; }).join("")}</div>` : "";
                const salHtml = lastAnalysis.netSalaryInr && lastAnalysis.attachableSalaryPaise !== undefined ? `<div class="meta-box" style="margin-bottom:7px;border-left:3px solid var(--ok);font-size:.73rem">💼 <strong>CPC Sec 60 पगार जप्ती:</strong> निव्वळ ${esc(formatPaiseInr(toPaise(lastAnalysis.netSalaryInr)))} → जप्ती पात्र: <strong class="ok">${esc(formatPaiseInr(lastAnalysis.attachableSalaryPaise))}/महिना</strong></div>` : "";
                const p0 = plans[0];
                const grnDup = p0?.existingCase;
                const reviewHtml = plans.length === 1 && p0 ? `
${grnDup ? `<div class="meta-box" style="margin-bottom:6px;border-left:3px solid var(--err);background:rgba(239,68,68,.1);font-size:.71rem"><strong class="err">🚨 डुप्लिकेट केस अलर्ट:</strong> हीच केस (${esc(grnDup.borrowerName)} • ₹${Number(grnDup.claimAmount || 0).toLocaleString("en-IN")}${grnDup.challanGrn ? ` • GRN: ${esc(grnDup.challanGrn)}` : ""}) अ‍ॅपमध्ये आधीच आहे! डुप्लिकेट टाळण्यासाठी खाली <strong>जुन्या केसला लिंक/अपडेट</strong> निवडले आहे.</div>` : ""}
<div class="meta-box" style="margin-bottom:7px;padding:8px;border-left:3px solid var(--warn);font-size:.71rem"><div style="font-weight:800;margin-bottom:5px">🛡️ पायरी १–३: सुरक्षित रिव्ह्यू व केस निवड (Safe Review)</div><div class="grid-2" style="gap:5px"><div><label style="font-size:.65rem">प्रतिवादी नाव</label><input type="text" id="spRevName" value="${esc(p0.mergedCase.borrowerName)}" /></div><div><label style="font-size:.65rem">दावा रक्कम (₹)</label><input type="number" id="spRevClaim" value="${esc(p0.mergedCase.claimAmount || 0)}" /></div><div><label style="font-size:.65rem">केस क्र. ${isCompleteCaseNo(p0.mergedCase.caseNo) ? "✅" : "<span class=\"warn-text\">(Pending)</span>"}</label><input type="text" id="spRevCaseNo" value="${esc(p0.mergedCase.caseNo || "")}" placeholder="रिकामे = Pending" /></div><div><label style="font-size:.65rem">CNR क्र.</label><input type="text" id="spRevCnr" value="${esc(p0.mergedCase.cnr || "")}" placeholder="16 अक्षरी CNR" /></div><div><label style="font-size:.65rem">दाखल दिनांक ${p0.mergedCase.filingDate ? "✅" : "<span class=\"warn-text\">(Review)</span>"}</label><input type="date" id="spRevFiling" value="${esc(p0.mergedCase.filingDate || "")}" /></div><div><label style="font-size:.65rem">नोटीस दिनांक (प.37)</label><input type="date" id="spRevNotice" value="${esc(p0.mergedCase.noticeDate || "")}" /></div><div><label style="font-size:.65rem">कोर्टाचे नाव</label><input type="text" id="spRevCourt" value="${esc(p0.mergedCase.courtName || "")}" placeholder="कोर्टाचे नाव" /></div><div><label style="font-size:.65rem">वकील नाव</label><input type="text" id="spRevAdv" value="${esc(p0.mergedCase.advocateName || "")}" placeholder="वकिलाचे नाव" /></div><div><label style="font-size:.65rem">न्यायाधीश (पुरावा नसल्यास रिक्त)</label><input type="text" id="spRevJudge" value="${esc(sanitizeJudgeName(p0.mergedCase.judgeName))}" placeholder="रिक्त ठेवा" /></div><div><label style="font-size:.65rem">कोर्ट फी चलन (₹)</label><input type="number" id="spRevFee" value="${esc(p0.mergedCase.courtFeePaid || 0)}" /></div></div><div style="margin-top:6px"><label style="font-size:.66rem;font-weight:700">पायरी २: सेव्ह मोड निवडा (ऑटो-मर्ज बंद)</label><select id="spSaveMode"><option value="new" ${p0.action === "create" ? "selected" : ""}>✨ नवीन केस तयार करा (New Case)</option><option value="draft">📝 ड्राफ्ट म्हणून सेव्ह करा (Save Draft)</option>
${casesCache.map((ec) => `<option value="link:${esc(ec.id)}" ${p0.existingCase?.id === ec.id ? "selected" : ""}>🔗 जुन्या केसला लिंक करा: ${esc(ec.borrowerName)} (${esc(ec.caseNo || ec.cnr || "Pending")})</option>`).join("")}
</select></div>
${p0.needsManualLink ? `<div class="warn-text" style="margin-top:4px;font-size:.68rem">⚠️ जुळणारे नाव आढळले — पण ऑटो-अपडेट बंद ठेवले आहे. वरून योग्य केस निवडा.</div>` : ""}
<div id="spDiffBox" class="muted" style="margin-top:5px;font-size:.68rem;line-height:1.45">✅ पायरी ३: रिकामे फील्ड जुनी माहिती कधीही पुसणार नाही.</div></div>` : "";
                resEl.innerHTML = `
${lastAnalysis.warning ? `<div class="warn-text" style="font-size:.73rem;margin-bottom:6px">⚠️ ${esc(lastAnalysis.warning)}</div>` : ""}
<div class="meta-box" style="margin-bottom:7px;font-size:.72rem">प्रकार: <span class="badge paid">${esc(lastAnalysis.docKind)}</span>${lastAnalysis.legalMeta?.claimedInterestPct ? ` • मागणी व्याज: <strong>${esc(lastAnalysis.legalMeta.claimedInterestPct)}%</strong> (कोर्ट दर: Pending)` : ""}${lastAnalysis.courtFeePaid ? ` • कोर्ट फी: <strong>₹${lastAnalysis.courtFeePaid.toLocaleString("en-IN")}</strong>` : ""}${lastAnalysis.challanGrn ? ` • GRN: <code>${esc(lastAnalysis.challanGrn)}</code>` : ""}</div>
${auditHtml}${salHtml}${reviewHtml}
${plans.length > 1 ? plans.map((pl, idx) => `
<div class="meta-box" style="margin-bottom:6px;padding:7px 9px;border-left:3px solid ${pl.action === "create" ? "var(--ok)" : "var(--accent)"};"><div class="row-between" style="gap:6px"><strong style="font-size:.8rem">${idx + 1}. ${esc(pl.mergedCase.borrowerName)}</strong><span class="badge ${pl.action === "create" ? "paid" : "partial"}">${pl.action === "create" ? "✨ नवीन केस" : "🔄 जुनी अपडेट"}</span></div><div class="muted" style="font-size:.7rem;margin-top:2px">दावा: <strong>${esc(formatPaiseInr(toPaise(pl.mergedCase.claimAmount)))}</strong> • ${esc(pl.mergedCase.stage)}</div></div>`).join("") : (!plans.length ? `<div class="muted" style="text-align:center;padding:10px">केस डेटा आढळला नाही.</div>` : "")}
${docsHtml}
`;
                if (plans.length) {
                    const dc = lastAnalysis.extractedDocs.length;
                    saveBtn.textContent = dc > 0 && plans.length === 1 ? `✅ केस + ${dc} कागदपत्रे सेव्ह करा` : `✅ सर्व ${plans.length} केसेस सेव्ह करा`;
                    saveBtn.classList.remove("hidden");
                }
                else
                    saveBtn.classList.add("hidden");
            };
            const camEl = card.querySelector("#spCamFile");
            const galEl = card.querySelector("#spGalFile");
            card.querySelector("#spCamBtn")?.addEventListener("click", () => camEl?.click());
            card.querySelector("#spGalBtn")?.addEventListener("click", () => galEl?.click());
            const handleImgCapture = async (inp) => {
                const f = inp?.files?.[0];
                if (!f || !resEl)
                    return;
                closeModal("smartLegalPdfModal");
                await launchFiles(undefined, f);
            };
            camEl?.addEventListener("change", () => { void handleImgCapture(camEl); });
            galEl?.addEventListener("change", () => { void handleImgCapture(galEl); });
            fileEl?.addEventListener("change", () => { void runScan().catch(e => showToast(e.message, "err")); });
            card.querySelector("#spScanBtn")?.addEventListener("click", () => { void runScan().catch(e => showToast(e.message, "err")); });
            saveBtn?.addEventListener("click", async () => {
                if (!plans.length)
                    return;
                saveBtn.disabled = true;
                let created = 0;
                let updated = 0;
                let docsSaved = 0;
                const checkedIdxs = plans.length === 1 && lastAnalysis?.extractedDocs.length
                    ? Array.from(card.querySelectorAll(".sp-doc-chk")).filter((el) => el.checked).map((el) => Number(el.getAttribute("data-doc-idx")))
                    : [];
                for (let i = 0; i < plans.length; i += 5) {
                    const chunk = plans.slice(i, i + 5);
                    saveBtn.textContent = `⏳ केस सेव्ह (${Math.min(i + chunk.length, plans.length)}/${plans.length})...`;
                    for (const pl of chunk) {
                        let target = { ...pl.mergedCase, id: pl.mergedCase.id || crypto.randomUUID() };
                        if (plans.length === 1) {
                            const mode = String(card.querySelector("#spSaveMode")?.value || "new");
                            const rvName = String(card.querySelector("#spRevName")?.value || "").trim();
                            const rvClaim = Number(card.querySelector("#spRevClaim")?.value || 0);
                            const rvCaseNo = String(card.querySelector("#spRevCaseNo")?.value || "").trim();
                            const rvCnr = String(card.querySelector("#spRevCnr")?.value || "").trim().toUpperCase();
                            const rvFiling = String(card.querySelector("#spRevFiling")?.value || "").trim();
                            const rvNotice = String(card.querySelector("#spRevNotice")?.value || "").trim();
                            const rvCourt = String(card.querySelector("#spRevCourt")?.value || "").trim();
                            const rvAdv = String(card.querySelector("#spRevAdv")?.value || "").trim();
                            const rvJudge = sanitizeJudgeName(card.querySelector("#spRevJudge")?.value || "");
                            const rvFee = Number(card.querySelector("#spRevFee")?.value || 0);
                            if (mode.startsWith("link:")) {
                                const linkId = mode.slice(5);
                                const ex = casesCache.find((x) => x.id === linkId);
                                if (ex) {
                                    if (ex.cnr && rvCnr && ex.cnr.toUpperCase() !== rvCnr)
                                        throw new Error("CNR conflict");
                                    const baseMerged = mergeCourtCasePair(ex, target);
                                    target = {
                                        ...baseMerged,
                                        borrowerName: rvName || baseMerged.borrowerName,
                                        claimAmount: rvClaim > 0 ? Math.max(rvClaim, baseMerged.claimAmount || 0) : baseMerged.claimAmount,
                                        caseNo: rvCaseNo || baseMerged.caseNo,
                                        cnr: rvCnr || baseMerged.cnr,
                                        courtName: rvCourt || baseMerged.courtName,
                                        advocateName: rvAdv || baseMerged.advocateName,
                                        filingDate: rvFiling || baseMerged.filingDate,
                                        noticeDate: rvNotice || baseMerged.noticeDate,
                                        judgeName: rvJudge || baseMerged.judgeName,
                                        courtFeePaid: rvFee > 0 ? rvFee : baseMerged.courtFeePaid,
                                        updatedAt: new Date().toISOString()
                                    };
                                    pl.action = "update";
                                }
                            }
                            else {
                                if (rvCnr && casesCache.some(c => c.cnr?.toUpperCase() === rvCnr))
                                    throw new Error("CNR already exists");
                                target.id = rvCnr ? "cnr_" + rvCnr.replace(/[\s-]/g, "") : crypto.randomUUID();
                                if (rvName)
                                    target.borrowerName = rvName;
                                if (rvClaim > 0)
                                    target.claimAmount = rvClaim;
                                target.caseNo = rvCaseNo;
                                target.cnr = rvCnr;
                                if (rvCourt)
                                    target.courtName = rvCourt;
                                if (rvAdv)
                                    target.advocateName = rvAdv;
                                target.filingDate = rvFiling;
                                target.noticeDate = rvNotice;
                                target.judgeName = rvJudge;
                                if (rvFee > 0)
                                    target.courtFeePaid = rvFee;
                                target.legalMeta = { ...(target.legalMeta || {}), isDraft: mode === "draft" };
                                pl.action = "create";
                            }
                        }
                        const sha = await computeCaseSha256(target);
                        target.legalMeta = { ...(target.legalMeta || {}), sha256Hash: sha, lastVerifiedAt: new Date().toISOString() };
                        const staged = [];
                        try {
                            for (const index of checkedIdxs) {
                                const rawCand = lastAnalysis?.extractedDocs[index];
                                if (!rawCand)
                                    throw new Error("कागदपत्र सापडले नाही.");
                                const selEl = card.querySelector(`.sp-doc-slot[data-doc-idx="${index}"]`);
                                const chosenSlot = selEl?.value || rawCand.slot;
                                const chosenLabel = COURT_DOC_SLOTS.find((s) => s.key === chosenSlot)?.label || rawCand.label;
                                const cand = chosenSlot !== rawCand.slot ? { ...rawCand, slot: chosenSlot, label: chosenLabel } : rawCand;
                                const res = await persistMultiPageExtractedDoc(uid, target.id, target.courtDocs || [], cand, srcName);
                                if (!res.saved)
                                    throw new Error("अपूर्ण कागदपत्र");
                                target.courtDocs = res.docs;
                                staged.push(...(res.docs.at(-1)?.pageSubDocIds || []));
                                docsSaved++;
                            }
                            await saveCourtCase(uid, target);
                            if (pl.action === "create")
                                created++;
                            else
                                updated++;
                        }
                        catch (error) {
                            if (staged.length)
                                await discardStagedPages(uid, target.id, staged).catch(() => { });
                            saveBtn.textContent = "आयात थांबली";
                            showToast(error instanceof Error ? error.message : "आयात अयशस्वी", "err");
                            await refreshWorkspace();
                            return;
                        }
                    }
                }
                closeModal("smartLegalPdfModal");
                showToast(`✅ Smart Import पूर्ण! नवीन: ${created} • अपडेट: ${updated}${docsSaved ? ` • ${docsSaved} कागदपत्रे ऑटो-अपलोड` : ""}`, "ok", 4500);
                await refreshWorkspace();
            });
        }
    });
}
async function readCourtDocAsDataUrl(file) {
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (isPdf) {
        if (file.size > 450 * 1024)
            throw new Error("PDF फाईल 450 KB पेक्षा लहान असावी.");
        const dataUrl = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result || ""));
            r.onerror = () => reject(new Error("PDF त्रुटी"));
            r.readAsDataURL(file);
        });
        return { dataUrl, mimeType: "application/pdf" };
    }
    const imgUrl = URL.createObjectURL(file);
    try {
        const img = await new Promise((resolve, reject) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.onerror = () => reject(new Error("इमेज त्रुटी"));
            i.src = imgUrl;
        });
        const scale = Math.min(1, 1050 / Math.max(img.width, img.height, 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx)
            throw new Error("Canvas सपोर्ट नाही.");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/webp", 0.68);
        return dataUrl.length > 160000 ? { dataUrl: canvas.toDataURL("image/jpeg", 0.56), mimeType: "image/jpeg" } : { dataUrl, mimeType: "image/webp" };
    }
    finally {
        URL.revokeObjectURL(imgUrl);
    }
}
function printCourtDocPagesA4(customerName, dataUrls, mimeType, fileName, inkBoost = false) {
    if (!dataUrls.length)
        return;
    if (mimeType === "application/pdf" && dataUrls.length === 1 && dataUrls[0].startsWith("data:application/pdf")) {
        if (!window.open(dataUrls[0], "_blank", "noopener"))
            showToast("पॉपअप ब्लॉक आहे.", "err");
        return;
    }
    const f = inkBoost ? "filter:grayscale(100%) contrast(122%) brightness(92%);" : "";
    const pagesHtml = dataUrls.map((u, idx) => `
<div style="font-family:sans-serif;text-align:center;padding:3px;${idx < dataUrls.length - 1 ? "page-break-after:always;break-after:page;" : ""}"><div style="font-size:15px;font-weight:800;color:#0f172a;margin-bottom:5px">${esc(customerName)}</div><img src="${esc(u)}" alt="${esc(fileName)}" style="max-width:100%;max-height:262mm;width:auto;height:auto;object-fit:contain;${f}" /></div>
`).join("");
    printPureWhiteA4(`<style>@page { size: A4 portrait;margin: 5mm; } body { margin: 0;background: #fff; }</style>${pagesHtml}`);
}
function printExhibitIndexA4(c) {
    const docs = [...(c.courtDocs || []), ...importsFor(c).map(({ record, group: g }) => ({
            slot: g.slot, label: g.title + " · " + g.role + " · " + record.fileName, pageRange: g.start + "–" + g.end, fileName: record.fileName,
            mimeType: record.mime || "application/pdf", dataUrl: "", uploadedAt: record.uploadedAt
        }))];
    const rows = docs.map((d, i) => `<tr><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${i + 1}</td><td style="padding:6px;border:1px solid #cbd5e1"><strong>${esc(getSlotLabel(d))}</strong></td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${esc(d.exhibitTag || "-")}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${esc(d.pageRange || (d.pageNumber ? `प.${d.pageNumber}` : "-"))}</td><td style="padding:6px;border:1px solid #cbd5e1">${esc(fmtDateShort(d.uploadedAt.slice(0, 10)))}</td></tr>`).join("");
    printPureWhiteA4(`<style>@page { size: A4 portrait;margin: 12mm; }</style><div style="font-family:sans-serif;color:#0f172a"><h2 style="margin:0 0 4px;font-size:16px">LIST OF COURT DOCUMENTS / EXHIBIT INDEX</h2><div style="font-size:12px;color:#475569;margin-bottom:10px"><strong>${esc(c.borrowerName)}</strong> • ${esc(c.courtName || "-")} • ${esc(c.caseNo || c.cnr || "-")}</div><table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr style="background:#f1f5f9"><th style="padding:6px;border:1px solid #cbd5e1;width:40px">क्र.</th><th style="padding:6px;border:1px solid #cbd5e1;text-align:left">कागदपत्राचे नाव</th><th style="padding:6px;border:1px solid #cbd5e1">Exhibit</th><th style="padding:6px;border:1px solid #cbd5e1">पाने</th><th style="padding:6px;border:1px solid #cbd5e1">दिनांक</th></tr></thead><tbody>${rows}</tbody></table></div>`);
}
async function downloadOrShareMultiPagePdf(c, doc, dataUrls, mode) {
    if (!dataUrls.length)
        return;
    const safeName = `${c.borrowerName}_${getSlotLabel(doc)}`.replace(/[^A-Za-z0-9\u0900-\u097F_-]+/g, "_").slice(0, 55) + ".pdf";
    showToast("⏳ HD Multi-Page PDF तयार होत आहे...", "info", 2200);
    const pdfBlob = await buildMultiPagePdfBlob(dataUrls);
    if (mode === "share") {
        const title = `${c.borrowerName} - ${getSlotLabel(doc)}`;
        try {
            if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
                const file = new File([pdfBlob], safeName, { type: "application/pdf" });
                if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
                    await navigator.share({ title, text: title, files: [file] });
                    return;
                }
            }
        }
        catch { }
    }
    const url = URL.createObjectURL(pdfBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(`✅ HD PDF तयार झाले (${dataUrls.length} पाने)!`, "ok");
}
function openLegalDossierModal(c) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const lm = c.legalMeta || {};
    openModal("legalDossierModal", `
<div class="modal-head"><h3>📑 पूर्ण केस डॉसियर — ${esc(c.borrowerName)}</h3><button type="button" class="sm" id="ldClose">✕</button></div><div style="max-height:66vh;overflow-y:auto;padding-right:2px"><div class="field-group"><label for="ldResAddr">🏠 प्रतिवादी घरचा पत्ता</label><input type="text" id="ldResAddr" value="${esc(lm.defendantResidenceAddr || "")}" /></div><div class="field-group"><label for="ldOffAddr">🏢 प्रतिवादी ऑफिस पत्ता (Garnishee)</label><input type="text" id="ldOffAddr" value="${esc(lm.defendantOfficeAddr || c.garnisheeEmployer || "")}" /></div><div class="row" style="gap:6px"><div class="field-group" style="flex:1"><label for="ldEmpId">🪪 Employee / Govt ID</label><input type="text" id="ldEmpId" value="${esc(lm.defendantEmpId || "")}" /></div><div class="field-group" style="flex:1"><label for="ldLic">📜 परवाना क्र.</label><input type="text" id="ldLic" value="${esc(lm.licenseNo || "")}" /></div></div><div class="row" style="gap:6px"><div class="field-group" style="flex:1"><label for="ldPl">👤 वादी (Plaintiff)</label><input type="text" id="ldPl" value="${esc(lm.plaintiffName || getCachedMasterProfile().defaultPlaintiff || "")}" /></div><div class="field-group" style="flex:1"><label for="ldCa">✍️ कुलमुखत्यार (CA)</label><input type="text" id="ldCa" value="${esc(lm.constitutedAttorney || getCachedMasterProfile().defaultCa || "")}" /></div></div><div class="row" style="gap:6px"><div class="field-group" style="flex:1"><label for="ldBar">⚖️ वकील Bar Reg.</label><input type="text" id="ldBar" value="${esc(lm.advocateBarReg || getCachedMasterProfile().defaultAdvocateBarReg || "")}" /></div><div class="field-group" style="flex:1"><label for="ldAltM">📞 वकील दुसरा मोबाईल</label><input type="text" id="ldAltM" value="${esc(lm.advocateAltMobile || "")}" /></div></div><div class="field-group"><label for="ldEmail">✉️ वकील ईमेल</label><input type="email" id="ldEmail" value="${esc(lm.advocateEmail || "")}" /></div><div class="row" style="gap:6px"><div class="field-group" style="flex:1"><label for="ldFee">🧾 कोर्ट फी चलन (₹)</label><input type="number" id="ldFee" value="${esc(c.courtFeePaid || "")}" /></div><div class="field-group" style="flex:1"><label for="ldGrn">GRN क्रमांक</label><input type="text" id="ldGrn" value="${esc(c.challanGrn || "")}" /></div></div><div class="row" style="gap:6px"><div class="field-group" style="flex:1"><label for="ldCin">🏦 Bank CIN</label><input type="text" id="ldCin" value="${esc(lm.challanCin || "")}" /></div><div class="field-group" style="flex:1"><label for="ldRef">Ref No.</label><input type="text" id="ldRef" value="${esc(lm.challanRefNo || "")}" /></div></div><div class="row" style="gap:6px"><div class="field-group" style="flex:1"><label for="ldLodg">🏛️ Lodging / Filing No.</label><input type="text" id="ldLodg" value="${esc(lm.lodgingNo || "")}" /></div><div class="field-group" style="flex:1"><label for="ldRoom">Court Room No.</label><input type="text" id="ldRoom" value="${esc(lm.courtRoomNo || "")}" /></div></div><div class="row" style="gap:6px"><div class="field-group" style="flex:1"><label for="ldCust">🔐 मूळ कागदपत्रे कस्टडी</label><select id="ldCust"><option value="">-- निवडा --</option><option value="परत मिळाली (Original Seen & Returned)" ${lm.originalsCustody === "परत मिळाली (Original Seen & Returned)" ? "selected" : ""}>परत मिळाली (स्वतःकडे)</option><option value="कोर्टात जमा" ${lm.originalsCustody === "कोर्टात जमा" ? "selected" : ""}>कोर्टात जमा</option><option value="वकिलाकडे" ${lm.originalsCustody === "वकिलाकडे" ? "selected" : ""}>वकिलाकडे</option></select></div><div class="field-group" style="flex:1"><label for="ldPostOff">📮 ऑफिस Speed Post No.</label><input type="text" id="ldPostOff" value="${esc(lm.noticeRpadOffice || "")}" /></div></div><label style="display:flex;align-items:center;gap:6px;font-size:.74rem;margin-top:4px"><input type="checkbox" id="ldWaived" ${lm.preSuitInterestWaived ? "checked" : ""} /> दावा दाखल करण्यापूर्वीचे व्याज माफ (Pre-Suit Interest Waived)</label></div><div class="row" style="gap:8px;margin-top:10px"><button type="button" class="success" style="flex:1" id="ldSave">💾 डॉसियर सेव्ह करा</button><button type="button" id="ldCancel">रद्द</button></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#ldClose")?.addEventListener("click", () => closeModal("legalDossierModal"));
            card.querySelector("#ldCancel")?.addEventListener("click", () => closeModal("legalDossierModal"));
            card.querySelector("#ldSave")?.addEventListener("click", async () => {
                const val = (id) => (card.querySelector(`#${id}`)?.value || "").trim();
                const feeVal = Number(val("ldFee") || 0);
                const rawMeta = {
                    ...lm,
                    defendantResidenceAddr: val("ldResAddr"),
                    defendantOfficeAddr: val("ldOffAddr"),
                    defendantEmpId: val("ldEmpId").toUpperCase(),
                    licenseNo: val("ldLic").toUpperCase(),
                    plaintiffName: val("ldPl"),
                    constitutedAttorney: val("ldCa"),
                    advocateBarReg: val("ldBar").toUpperCase(),
                    advocateAltMobile: val("ldAltM"),
                    advocateEmail: val("ldEmail").toLowerCase(),
                    challanCin: val("ldCin"),
                    challanRefNo: val("ldRef").toUpperCase(),
                    lodgingNo: val("ldLodg"),
                    courtRoomNo: val("ldRoom"),
                    originalsCustody: val("ldCust"),
                    noticeRpadOffice: val("ldPostOff"),
                    preSuitInterestWaived: card.querySelector("#ldWaived")?.checked ? true : undefined
                };
                const cleanMeta = {};
                for (const [k, v] of Object.entries(rawMeta))
                    if (v !== undefined && v !== null && v !== "")
                        cleanMeta[k] = v;
                await saveCourtCase(uid, {
                    ...c,
                    courtFeePaid: feeVal > 0 ? feeVal : c.courtFeePaid,
                    challanGrn: val("ldGrn").toUpperCase() || c.challanGrn,
                    garnisheeEmployer: val("ldOffAddr").slice(0, 90) || c.garnisheeEmployer,
                    legalMeta: Object.keys(cleanMeta).length ? cleanMeta : undefined,
                    updatedAt: new Date().toISOString()
                });
                closeModal("legalDossierModal");
                showToast("✅ पूर्ण केस डॉसियर सेव्ह झाले!", "ok");
                await refreshWorkspace();
            });
        }
    });
}
function openAddCustomDocModal(c) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    openModal("addCustomCourtDocModal", `
<div class="modal-head"><h3>➕ नवीन कागदपत्र जोडा — ${esc(c.borrowerName)}</h3><button type="button" class="sm" id="acdClose">✕</button></div><div class="field-group"><label for="acdLabel">कागदपत्राचे नाव *</label><input type="text" id="acdLabel" placeholder="उदा. बँक स्टेटमेंट / पोस्ट पावती / जप्ती आदेश" /></div><div class="field-group"><label for="acdExh">Exhibit टॅग (ऐच्छिक)</label><input type="text" id="acdExh" placeholder="उदा. Exhibit-E" /></div><div class="field-group"><label for="acdFile">फाईल निवडा (फोटो किंवा PDF) *</label><input type="file" id="acdFile" accept="image/*,.pdf,application/pdf" /></div><div class="row" style="gap:8px;margin-top:10px"><button type="button" class="success" style="flex:1" id="acdSave">📤 अपलोड व सेव्ह</button><button type="button" id="acdCancel">रद्द</button></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#acdClose")?.addEventListener("click", () => closeModal("addCustomCourtDocModal"));
            card.querySelector("#acdCancel")?.addEventListener("click", () => closeModal("addCustomCourtDocModal"));
            card.querySelector("#acdSave")?.addEventListener("click", async () => {
                const label = (card.querySelector("#acdLabel")?.value || "").trim();
                const exhibitTag = (card.querySelector("#acdExh")?.value || "").trim();
                const file = card.querySelector("#acdFile")?.files?.[0];
                if (file && !label && /\.(?:pdf|jpe?g|png|webp)$/i.test(file.name)) {
                    closeModal("addCustomCourtDocModal");
                    await launchFiles(c, file);
                    return;
                }
                if (!label || !file) {
                    showToast("नाव व फाईल दोन्ही आवश्यक आहेत.", "err");
                    return;
                }
                try {
                    showToast("⏳ कागदपत्र प्रोसेस होत आहे...", "info");
                    const { dataUrl, mimeType } = await readCourtDocAsDataUrl(file);
                    const draft = { slot: `custom_${Date.now()}`, label, exhibitTag: exhibitTag || undefined, fileName: file.name, mimeType, dataUrl, uploadedAt: new Date().toISOString() };
                    const res = await persistHybridDoc(uid, c.id, c.courtDocs || [], draft);
                    if (!res.saved)
                        throw new Error("स्टोरेज मर्यादा पूर्ण झाली आहे.");
                    await saveCourtCase(uid, { ...c, courtDocs: res.docs, updatedAt: new Date().toISOString() });
                    closeModal("addCustomCourtDocModal");
                    showToast(`✅ "${label}" सेव्ह झाले.`, "ok");
                    await refreshWorkspace();
                }
                catch (e) {
                    showToast(e instanceof Error ? e.message : "अपलोड त्रुटी", "err", 4000);
                }
            });
        }
    });
}
function openRenameDocModal(c, doc) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    openModal("renameCourtDocModal", `
<div class="modal-head"><h3>✏️ कागदपत्राचे नाव बदला</h3><button type="button" class="sm" id="rcdClose">✕</button></div><div class="field-group"><label for="rcdLabel">नवीन नाव</label><input type="text" id="rcdLabel" value="${esc(getSlotLabel(doc))}" /></div><div class="field-group"><label for="rcdExh">Exhibit टॅग</label><input type="text" id="rcdExh" value="${esc(doc.exhibitTag || "")}" /></div><div class="row" style="gap:8px;margin-top:10px"><button type="button" class="success" style="flex:1" id="rcdSave">💾 सेव्ह</button><button type="button" id="rcdCancel">रद्द</button></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#rcdClose")?.addEventListener("click", () => closeModal("renameCourtDocModal"));
            card.querySelector("#rcdCancel")?.addEventListener("click", () => closeModal("renameCourtDocModal"));
            card.querySelector("#rcdSave")?.addEventListener("click", async () => {
                const label = (card.querySelector("#rcdLabel")?.value || "").trim();
                const exhibitTag = (card.querySelector("#rcdExh")?.value || "").trim();
                if (!label)
                    return;
                const nextDocs = (c.courtDocs || []).map((d) => (d.slot === doc.slot ? { ...d, label, exhibitTag: exhibitTag || undefined } : d));
                await saveCourtCase(uid, { ...c, courtDocs: nextDocs, updatedAt: new Date().toISOString() });
                closeModal("renameCourtDocModal");
                showToast("✅ नाव अपडेट झाले.", "ok");
                await refreshWorkspace();
            });
        }
    });
}
function openDarkhastGarnisheeModal(c) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const sOpts = ["Pending", "Served", "Refused", "Not Found"];
    openModal("caseDarkhastModal", `
<div class="modal-head"><h3>⚖️ Summons / Decree / Darkhast / Garnishee — ${esc(c.borrowerName)}</h3><button type="button" class="sm" id="cdgCloseBtn">✕</button></div><div class="grid-2"><div class="field-group"><label for="cdgSummons">Summons स्थिती</label><select id="cdgSummons">${sOpts.map((s) => `<option value="${s}" ${(c.summonsStatus || "Pending") === s ? "selected" : ""}>${s}</option>`).join("")}</select></div><div class="field-group"><label for="cdgDecreeDate">Decree तारीख</label><input type="date" id="cdgDecreeDate" value="${esc(c.decreeDate || "")}" /></div></div><div class="grid-2"><div class="field-group"><label for="cdgEmp">Garnishee / नोकरीचे ठिकाण</label><input type="text" id="cdgEmp" value="${esc(c.garnisheeEmployer || "")}" placeholder="उदा. BMC / Mantralaya" /></div><div class="field-group"><label for="cdgSal">निव्वळ पगार (₹ — CPC Sec 60)</label><input type="number" id="cdgSal" value="${esc(c.garnisheeNetSalary || "")}" placeholder="45000" /></div></div><div class="row" style="gap:8px;margin-top:10px"><button type="button" class="success" style="flex:1" id="cdgSaveBtn">💾 सेव्ह करा</button><button type="button" id="cdgCancelBtn">रद्द</button></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#cdgCloseBtn")?.addEventListener("click", () => closeModal("caseDarkhastModal"));
            card.querySelector("#cdgCancelBtn")?.addEventListener("click", () => closeModal("caseDarkhastModal"));
            card.querySelector("#cdgSaveBtn")?.addEventListener("click", async () => {
                const val = (id) => (card.querySelector(`#${id}`)?.value || "").trim();
                const sal = Number(val("cdgSal"));
                await saveCourtCase(uid, { ...c, summonsStatus: val("cdgSummons") || "Pending", decreeDate: val("cdgDecreeDate") || undefined, garnisheeEmployer: val("cdgEmp") || undefined, garnisheeNetSalary: Number.isFinite(sal) && sal > 0 ? sal : undefined, updatedAt: new Date().toISOString() });
                closeModal("caseDarkhastModal");
                showToast("✅ तपशील सेव्ह झाला.", "ok");
                await refreshWorkspace();
            });
        }
    });
}
function importsFor(c) {
    return (c.caseFiles || []).flatMap((record, index) => documentGroups(record).map(group => ({ record: record, index, group })));
}
function importedRows(c, items = importsFor(c)) {
    return items.map(({ record, index, group: g }) => {
        const key = esc(c.id) + "|" + index + "|" + g.start;
        const range = g.start === g.end ? String(g.start) : g.start + "–" + g.end;
        const fields = Object.entries(record.fields || {}).filter(([k]) => (record.source?.[k] || 1) >= g.start && (record.source?.[k] || 1) <= g.end);
        const facts = fields.map(([k, v]) => k + " · " + v + " (p. " + (record.source?.[k] || "-") + ")");
        for (const event of record.events || [])
            if (event.page >= g.start && event.page <= g.end)
                facts.push(...Object.entries(event.facts).map(([k, v]) => k + " · " + v + " (p. " + event.page + ")"));
        const label = maskSensitiveCaseView ? g.tag : g.title;
        const filename = maskSensitiveCaseView ? "File " + (index + 1) : record.fileName;
        const description = maskSensitiveCaseView ? [] : [...new Set(facts)];
        const ocrSlice = (record.pageTexts || []).slice(g.start - 1, g.end).join(" ");
        const search = [label, g.tag, g.role, filename, range, ocrSlice, ...description].join(" ").toLowerCase();
        return `<div data-stop-open="1" data-cdoc-item="${esc(search)}" class="meta-box" style="padding:9px;overflow-wrap:anywhere;font-size:.75rem"><strong>${esc(label)}</strong> · ${esc(g.role)} · प. ${range}
${g.suggested ? '<span class="badge partial">Suggested</span>' : ""}
<div class="muted">${esc(filename)}</div>
${description.length ? `<details open><summary>📋 PDF तपशील (${description.length})</summary>${description.map(x => `<div>• ${esc(x)}</div>`).join("")}</details>` : ""}
<div class="row" style="gap:6px;margin-top:5px;flex-wrap:wrap"><button type="button" class="primary xs" data-import-open="${key}">पाने पहा</button><button type="button" class="xs" data-import-edit="${key}">नाव / पक्ष</button></div></div>`;
    }).join("");
}
function editImport(c, index, start) {
    const record = c.caseFiles?.[index];
    const g = record && documentGroups(record).find(item => item.start === start);
    if (!g || !record)
        return;
    const uid = workspaceUid, owner = getState().user;
    openModal("importEdit", `<h3>कागदपत्र · प. ${start}–${g.end}</h3><label>नाव<input id="importTitle" maxlength="100" value="${esc(g.title)}"></label><label>पक्ष<select id="importRole">${roles.map(role => `<option ${role === g.role ? "selected" : ""}>${role}</option>`).join("")}</select></label><button id="importSave" class="success">सेव्ह</button> <button id="importCancel">रद्द</button>`, {
        onAfterRender: card => {
            if (!card)
                return;
            card.querySelector("#importCancel")?.addEventListener("click", () => closeModal("importEdit"));
            const save = card.querySelector("#importSave");
            save.onclick = async () => {
                const title = card.querySelector("#importTitle").value.trim().slice(0, 100);
                const role = roles.find(x => x === card.querySelector("#importRole").value);
                if (!title || !role) {
                    showToast("नाव व पक्ष तपासा", "err");
                    return;
                }
                if (!owner || getState().user !== owner || workspaceUid !== uid || isDemoSandboxActive())
                    return;
                save.disabled = true;
                try {
                    const caseFiles = [...(c.caseFiles || [])];
                    const updated = { ...record, edits: { ...record.edits, [start]: { title, role } } };
                    caseFiles[index] = updated;
                    await saveCourtCase(uid, { ...c, caseFiles });
                    closeModal("importEdit");
                    await refreshWorkspace();
                }
                catch (e) {
                    showToast(e instanceof Error ? e.message : "Save failed", "err");
                    save.disabled = false;
                }
            };
        }
    });
}
function renderCourtDocSlotsHtml(c) {
    const docs = c.courtDocs || [];
    const imported = importsFor(c), count = docs.length + (c.caseFiles?.length || 0);
    const uploadedSet = new Set([...docs.map(d => d.slot), ...imported.map(x => x.group.slot)]);
    const core = [{ k: "promissory_note", s: "वचनचिठ्ठी" }, { k: "form10", s: "नमुना १०" }, { k: "demand_notice", s: "नोटीस" }, { k: "court_fee_challan", s: "चलन" }, { k: "summons", s: "समन्स" }];
    const emptyStd = COURT_DOC_SLOTS.filter((s) => !uploadedSet.has(s.key));
    const _lmDoc = resolveCaseLicense(c);
    const _licDocHtml = _lmDoc.license?.hasImage ? `<div class="meta-box row-between" style="margin-bottom:6px;padding:6px 8px;border-left:3px solid #34d399;font-size:.71rem"><span>🪪 <b>परवाना प्रत (${esc(_lmDoc.license.licenseNo)})</b> तयार आहे</span><button type="button" class="xs primary" data-stop-open="1" data-c-lic-copy="${esc(_lmDoc.license.id)}">🖼️ पहा / प्रिंट</button></div>` : "";
    const auditHtml = c.auditWarnings?.length ? `<div class="meta-box" style="margin-bottom:6px;padding:6px 8px;border-left:3px solid var(--err);font-size:.68rem"><strong class="err">🚨 ऑडिट अलर्ट:</strong>${c.auditWarnings.map((w) => `<div>• ${esc(w)}</div>`).join("")}</div>` : "";
    const grnLine = (c.challanGrn || c.loanDate) ? `<div class="muted" style="font-size:.67rem;margin-bottom:5px">${c.challanGrn ? `🧾 GRN: <code>${esc(c.challanGrn)}</code>` : ""}${c.loanDate ? ` • 📅 कर्ज दिनांक: <strong>${esc(fmtDateShort(c.loanDate))}</strong>` : ""}</div>` : "";
    return `
${_licDocHtml}${auditHtml}${grnLine}
<div class="row-between" style="gap:6px;margin-bottom:5px;flex-wrap:wrap"><div style="font-size:.72rem;font-weight:800">📂 कागदपत्रे (${count} अपलोड · ${docs.length + imported.length} नोंदी)</div><div class="row" style="gap:4px;flex-wrap:wrap"><button type="button" class="primary xs" data-stop-open="1" data-import-add="${esc(c.id)}">PDF / Photo Auto Import</button><button type="button" class="success xs" data-stop-open="1" data-cdoc-add="${esc(c.id)}">➕ नवीन कागदपत्र</button>${c.legalMeta?.licenseNo ? `<button type="button" class="xs" data-stop-open="1" data-poa-case-view="${esc(c.legalMeta.licenseNo)}" style="background:rgba(56,189,248,.16);border-color:rgba(56,189,248,.45);color:#38bdf8">${getCachedPoaForLicense(c.legalMeta.licenseNo) ? "📜 POA PDF पहा" : "📜 POA जोडा"}</button>` : ""}
${count ? `<button type="button" class="primary xs" data-stop-open="1" data-cdoc-index="${esc(c.id)}">🖨️ Index PDF</button>` : ""}
</div></div><div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px">${core.map((ck) => `<span class="case-mini-pill" style="font-size:.63rem">${uploadedSet.has(ck.k) ? "✅" : "⬜"} ${ck.s}</span>`).join("")}</div>
${docs.length + imported.length >= 1 ? `<input type="search" data-stop-open="1" data-cdoc-search="${esc(c.id)}" placeholder="🔍 कागदपत्र किंवा आतील मजकूर शोधा (GRN, वचनचिठ्ठी, 10240)..." style="width:100%;margin-bottom:6px;padding:5px 8px;font-size:.7rem;border-radius:8px" />` : ""}
<div data-cdoc-list="${esc(c.id)}" style="display:flex;flex-direction:column;gap:5px">
${importedRows(c, imported)}
${docs.length ? docs.map((doc) => {
        const lbl = getSlotLabel(doc);
        const pCnt = doc.pageCount || doc.pageSubDocIds?.length || 1;
        const pBadge = doc.pageRange ? `${doc.pageRange}${pCnt > 1 ? ` • ${pCnt} पाने` : ""}` : (doc.pageNumber ? `प.${doc.pageNumber}` : "");
        const blob = `${lbl} ${doc.exhibitTag || ""} ${doc.fileName} ${doc.ocrSnippet || ""} ${(doc.pageOcrTexts || []).join(" ")}`.toLowerCase();
        return `<div class="row-between" data-cdoc-item="${esc(blob)}" data-cdoc-slot="${esc(doc.slot)}" style="padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:rgba(16,185,129,.05);gap:6px;font-size:.71rem"><div style="min-width:0;flex:1"><strong>✅ ${esc(lbl)}</strong>${doc.exhibitTag ? ` <span class="badge" style="font-size:.6rem">${esc(doc.exhibitTag)}</span>` : ""}${pBadge ? ` <span class="badge paid" style="font-size:.59rem">${esc(pBadge)}</span>` : ""}<div class="muted" style="font-size:.62rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(doc.fileName)} <span data-cdoc-hit="${esc(doc.slot)}" style="color:var(--accent);font-weight:700"></span></div></div><div class="row" style="gap:3px;flex-wrap:nowrap"><button type="button" class="primary xs" data-stop-open="1" data-cdoc-view="${esc(c.id)}|${esc(doc.slot)}">👁️</button><button type="button" class="success xs" data-stop-open="1" data-cdoc-print="${esc(c.id)}|${esc(doc.slot)}">🖨️</button><button type="button" class="xs" data-stop-open="1" data-cdoc-share="${esc(c.id)}|${esc(doc.slot)}">📲</button><button type="button" class="xs" data-stop-open="1" data-cdoc-rename="${esc(c.id)}|${esc(doc.slot)}">✏️</button><label class="pill-btn" data-stop-open="1" style="cursor:pointer;font-size:.64rem;padding:3px 5px;margin:0">📤<input type="file" accept="image/*,.pdf,application/pdf" data-cdoc-up="${esc(c.id)}|${esc(doc.slot)}" style="display:none" /></label><button type="button" class="danger xs" data-stop-open="1" data-cdoc-del="${esc(c.id)}|${esc(doc.slot)}">✕</button></div></div>`;
    }).join("") : count ? "" : `<div class="muted" style="font-size:.7rem;padding:5px 0">अजून कागदपत्र अपलोड नाही. Smart PDF Import वापरा किंवा ➕ नवीन कागदपत्र जोडा.</div>`}
</div>
${emptyStd.length ? `<details data-stop-open="1" style="margin-top:6px"><summary style="cursor:pointer;font-size:.69rem;color:var(--muted);font-weight:700">⬜ इतर रिकामे स्टँडर्ड कोर्ट स्लॉट्स (${emptyStd.length})</summary><div style="display:flex;flex-direction:column;gap:4px;margin-top:5px">${emptyStd.map((slot) => `<div class="row-between" style="padding:5px 8px;border:1px dashed var(--border);border-radius:8px;font-size:.7rem"><span>⬜ ${esc(slot.label)}</span><label class="pill-btn" data-stop-open="1" style="cursor:pointer;font-size:.65rem;padding:3px 7px;margin:0">📤 अपलोड<input type="file" accept="image/*,.pdf,application/pdf" data-cdoc-up="${esc(c.id)}|${esc(slot.key)}" style="display:none" /></label></div>`).join("")}</div></details>` : ""}
`;
}
function bindCourtVaultAndDarkhastEvents(shell) {
    const byId = (id) => casesCache.find((x) => x.id === id);
    shell.querySelectorAll("[data-ic-darkhast]").forEach((b) => b.addEventListener("click", () => { const c = byId(b.getAttribute("data-ic-darkhast")); if (c)
        openDarkhastGarnisheeModal(c); }));
    shell.querySelectorAll("[data-ic-dossier]").forEach((b) => b.addEventListener("click", () => { const c = byId(b.getAttribute("data-ic-dossier")); if (c)
        openLegalDossierModal(c); }));
    shell.querySelectorAll("[data-ic-more]").forEach((b) => b.addEventListener("click", () => { showMoreCaseTabs = !showMoreCaseTabs; renderWorkspaceDom(); }));
    shell.querySelectorAll("[data-ic-cmp]").forEach((b) => b.addEventListener("click", () => { const c = byId(b.getAttribute("data-ic-cmp")); if (c)
        void openCompareProofModal(c); }));
    shell.querySelectorAll("[data-ic-calc]").forEach((b) => b.addEventListener("click", () => { const c = byId(b.getAttribute("data-ic-calc")); if (c)
        void import("./cases-tools.js").then((m) => m.openInterestTillDateModal(c)); }));
    shell.querySelectorAll("[data-ic-remind]").forEach((b) => b.addEventListener("click", () => { const c = byId(b.getAttribute("data-ic-remind")); if (c)
        void import("./cases-tools.js").then((m) => m.openHearingReminderModal(c, workspaceUid, refreshWorkspace)); }));
    shell.querySelectorAll("[data-ic-draftgen]").forEach((b) => b.addEventListener("click", () => { const c = byId(b.getAttribute("data-ic-draftgen")); if (c)
        void import("./cases-tools.js").then((m) => m.openLegalDraftGeneratorModal(c)); }));
    shell.querySelectorAll("[data-ic-mask]").forEach((b) => b.addEventListener("click", () => { maskSensitiveCaseView = !maskSensitiveCaseView; showToast(maskSensitiveCaseView ? "🙈 संवेदनशील माहिती लपवली (Masked)" : "👁️ माहिती उघड केली", "ok"); renderWorkspaceDom(); }));
    shell.querySelectorAll("[data-ic-sha]").forEach((b) => b.addEventListener("click", async () => {
        const c = byId(b.getAttribute("data-ic-sha"));
        if (!c)
            return;
        const sha = await computeCaseSha256(c);
        await saveCourtCase(workspaceUid, { ...c, legalMeta: { ...(c.legalMeta || {}), sha256Hash: sha, lastVerifiedAt: new Date().toISOString() }, updatedAt: new Date().toISOString() });
        showToast(`🛡️ Web Crypto SHA-256 Verified: ${sha.slice(0, 14)}...`, "ok", 4000);
        await refreshWorkspace();
    }));
    shell.querySelectorAll("[data-ic-bkp]").forEach((b) => b.addEventListener("click", async () => {
        const c = byId(b.getAttribute("data-ic-bkp"));
        if (!c)
            return;
        const sha = await computeCaseSha256(c);
        const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), sha256: sha, caseData: c }, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `case-backup-${c.borrowerName.replace(/[^a-zA-Z0-9]+/g, "_")}.json`;
        a.click();
        showToast("💾 केस JSON बॅकअप डाउनलोड झाला!", "ok");
    }));
    shell.querySelectorAll("[data-ic-csv]").forEach((b) => b.addEventListener("click", () => {
        const c = byId(b.getAttribute("data-ic-csv"));
        if (!c)
            return;
        const rows = [["Date", "Type", "Amount", "Note"], ...(c.ledgerEntries || []).map((l) => [l.date, l.kind, String(l.amount), (l.note || "").replace(/,/g, " ")])];
        const blob = new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `case-ledger-${c.borrowerName.replace(/[^a-zA-Z0-9]+/g, "_")}.csv`;
        a.click();
        showToast("📊 CSV Export डाउनलोड झाले!", "ok");
    }));
    shell.querySelectorAll("[data-ev-fix]").forEach((b) => b.addEventListener("click", async () => {
        const [cid, evId] = (b.getAttribute("data-ev-fix") || "").split("|");
        const c = byId(cid);
        if (!c || !evId)
            return;
        const note = window.prompt("सुधारित मूल्य / पडताळणी टीप लिहा (History मध्ये सेव्ह होईल):", "");
        if (!note || !note.trim())
            return;
        const prev = c.legalMeta?.evidenceReviews || {};
        await saveCourtCase(workspaceUid, { ...c, legalMeta: { ...(c.legalMeta || {}), evidenceReviews: { ...prev, [evId]: { status: "Matched", note: `${note.trim()} (${new Date().toLocaleDateString("en-IN")})`, updatedAt: new Date().toISOString() } } }, updatedAt: new Date().toISOString() });
        showToast("✏️ सुधारणा व इतिहास सेव्ह झाला!", "ok");
        await refreshWorkspace();
    }));
    shell.querySelectorAll("[data-ic-closecase]").forEach((b) => b.addEventListener("click", async () => {
        const c = byId(b.getAttribute("data-ic-closecase"));
        if (!c)
            return;
        if (!await openConfirmDialog({ title: "केस निकाली (Close Case)", message: `"${c.borrowerName}" ही केस निकाली (Closed) करायची का? (कोणतीही ऑटो-वसुली पोस्ट होणार नाही.)`, confirmText: "हो, Close करा", danger: true }))
            return;
        await saveCourtCase(workspaceUid, { ...c, status: "closed", stage: "निकाली (Disposed)", updatedAt: new Date().toISOString() });
        showToast("✅ केस निकाली (Closed) म्हणून अपडेट झाली!", "ok");
        await refreshWorkspace();
    }));
    shell.querySelectorAll("[data-ic-restore]").forEach((inp) => inp.addEventListener("change", async () => {
        const f = inp.files?.[0];
        const c = byId(inp.getAttribute("data-ic-restore"));
        if (!f || !c)
            return;
        try {
            const parsed = JSON.parse(await f.text());
            if (!parsed.caseData)
                throw new Error("अवैध बॅकअप फाईल");
            const calcSha = await computeCaseSha256(parsed.caseData);
            const shaOk = !parsed.sha256 || parsed.sha256 === calcSha;
            if (!await openConfirmDialog({ title: "📂 Restore Preview (SHA-256)", message: `फाईल: ${f.name}\nपक्षकार: ${parsed.caseData.borrowerName}\nदावा: ₹${Number(parsed.caseData.claimAmount || 0).toLocaleString("en-IN")}\nSHA-256 तपासणी: ${shaOk ? "✅ जुळले (Authentic)" : "⚠️ हॅश बदलला आहे"}\n\nही केस रिस्टोअर करायची का?`, confirmText: "हो, Restore करा" }))
                return;
            await saveCourtCase(workspaceUid, { ...parsed.caseData, id: c.id, updatedAt: new Date().toISOString() });
            showToast("✅ केस बॅकअपमधून सुरक्षित रिस्टोअर झाली!", "ok");
            await refreshWorkspace();
        }
        catch (e) {
            showToast(e instanceof Error ? e.message : "Restore त्रुटी", "err");
        }
    }));
    shell.querySelectorAll("[data-ev-act]").forEach((b) => b.addEventListener("click", async () => {
        const [cid, evId, st] = (b.getAttribute("data-ev-act") || "").split("|");
        const c = byId(cid);
        if (!c || !evId || !st)
            return;
        const prev = c.legalMeta?.evidenceReviews || {};
        await saveCourtCase(workspaceUid, { ...c, legalMeta: { ...(c.legalMeta || {}), evidenceReviews: { ...prev, [evId]: { status: st, updatedAt: new Date().toISOString() } } }, updatedAt: new Date().toISOString() });
        showToast(`✅ पुरावा स्थिती अपडेट: ${st}`, "ok");
        await refreshWorkspace();
    }));
    shell.querySelectorAll("[data-tl-add]").forEach((b) => b.addEventListener("click", async () => {
        const c = byId(b.getAttribute("data-tl-add"));
        if (!c)
            return;
        const title = window.prompt("इव्हेंटचे नाव (उदा. Notice Delivered / Filing Verified):", "");
        if (!title || !title.trim())
            return;
        const dt = window.prompt("दिनांक (YYYY-MM-DD):", getIstTodayIso(0)) || getIstTodayIso(0);
        const list = [...(c.legalMeta?.timelineEvents || []), { id: crypto.randomUUID(), date: dt.trim(), type: "Event", title: title.trim() }];
        await saveCourtCase(workspaceUid, { ...c, legalMeta: { ...(c.legalMeta || {}), timelineEvents: list }, updatedAt: new Date().toISOString() });
        showToast("⏱️ Timeline इव्हेंट जोडला!", "ok");
        await refreshWorkspace();
    }));
    const runQa = (cid, q) => {
        const c = byId(cid);
        const ansEl = shell.querySelector(`#qaAns-${cid}`);
        if (!c || !ansEl)
            return;
        const res = answerCasePdfQuestion(c, q);
        ansEl.innerHTML = `<div class="meta-box" style="border-left:3px solid var(--accent);padding:6px"><div><strong>उत्तर:</strong> ${esc(res.answer)}</div>${res.pageHint ? `<div class="muted" style="font-size:.66rem">संदर्भ: ${esc(res.pageHint)}</div>` : ""}${res.extract ? `<div class="muted" style="font-size:.65rem;margin-top:3px">"${esc(res.extract)}"</div>` : ""}<div class="row" style="gap:4px;margin-top:4px">${res.docSlot ? `<button type="button" class="xs" data-stop-open="1" data-cdoc-view="${esc(c.id)}|${esc(res.docSlot)}">👁️ View Proof</button>` : ""}<button type="button" class="xs" data-stop-open="1" data-qa-copy="1">📋 Copy</button></div></div>`;
        ansEl.querySelector("[data-qa-copy]")?.addEventListener("click", async () => { await navigator.clipboard?.writeText(`${res.answer}\n${res.extract || ""}`).catch(() => { }); showToast("📋 उत्तर कॉपी झाले!", "ok"); });
        ansEl.querySelectorAll("[data-cdoc-view]").forEach((vb) => vb.addEventListener("click", () => { const target = shell.querySelector(`[data-cdoc-list] [data-cdoc-view="${vb.getAttribute("data-cdoc-view")}"]`); if (target)
            target.click();
        else {
            expandedCaseTab = "docs";
            renderWorkspaceDom();
        } }));
    };
    shell.querySelectorAll("[data-qa-q]").forEach((b) => b.addEventListener("click", () => {
        const [cid, q] = (b.getAttribute("data-qa-q") || "").split("|");
        const inp = shell.querySelector(`#qaInp-${cid}`);
        if (inp)
            inp.value = q || "";
        if (cid && q)
            runQa(cid, q);
    }));
    shell.querySelectorAll("[data-qa-ask]").forEach((b) => b.addEventListener("click", () => {
        const cid = b.getAttribute("data-qa-ask") || "";
        const inp = shell.querySelector(`#qaInp-${cid}`);
        if (cid)
            runQa(cid, inp?.value || "");
    }));
    shell.querySelectorAll("[data-import-add]").forEach(b => b.addEventListener("click", () => {
        const c = byId(b.getAttribute("data-import-add"));
        if (c)
            void launchFiles(c);
    }));
    shell.querySelectorAll("[data-import-open],[data-import-edit]").forEach(b => b.addEventListener("click", () => {
        const [id, i, n] = (b.getAttribute("data-import-open") || b.getAttribute("data-import-edit") || "").split("|");
        const c = byId(id);
        if (!c)
            return;
        if (b.hasAttribute("data-import-open"))
            void launchFiles(c, undefined, { index: Number(i), start: Number(n) });
        else
            editImport(c, Number(i), Number(n));
    }));
    shell.querySelectorAll("[data-cdoc-add]").forEach((b) => b.addEventListener("click", () => { const c = byId(b.getAttribute("data-cdoc-add")); if (c)
        openAddCustomDocModal(c); }));
    shell.querySelectorAll("[data-cdoc-index]").forEach((b) => b.addEventListener("click", () => { const c = byId(b.getAttribute("data-cdoc-index")); if (c)
        printExhibitIndexA4(c); }));
    shell.querySelectorAll("[data-cdoc-search]").forEach((inp) => inp.addEventListener("input", () => {
        const cid = inp.getAttribute("data-cdoc-search");
        const q = (inp.value || "").trim().toLowerCase();
        const c = byId(cid);
        shell.querySelector(`[data-cdoc-list="${cid}"]`)?.querySelectorAll("[data-cdoc-item]").forEach((row) => {
            const hay = row.getAttribute("data-cdoc-item") || "";
            row.style.display = (!q || hay.includes(q)) ? "" : "none";
            const slotKey = row.getAttribute("data-cdoc-slot") || "";
            const hitEl = row.querySelector(`[data-cdoc-hit="${slotKey}"]`);
            if (hitEl) {
                const doc = c?.courtDocs?.find((d) => d.slot === slotKey);
                if (q && doc?.pageOcrTexts?.length) {
                    const hitIdx = doc.pageOcrTexts.findIndex((t) => (t || "").toLowerCase().includes(q));
                    hitEl.textContent = hitIdx >= 0 ? `• 🔍 प.${doc.pageNumbers?.[hitIdx] || (hitIdx + 1)}` : "";
                }
                else {
                    hitEl.textContent = "";
                }
            }
        });
    }));
    shell.querySelectorAll("[data-cdoc-up]").forEach((inp) => inp.addEventListener("change", async () => {
        const file = inp.files?.[0];
        const [cid, slotKey] = (inp.getAttribute("data-cdoc-up") || "").split("|");
        const c = byId(cid);
        if (!file || !c || !slotKey)
            return;
        if (/\.pdf$/i.test(file.name) && !c.courtDocs?.some(d => d.slot === slotKey)) {
            await launchFiles(c, file);
            return;
        }
        try {
            showToast("⏳ कागदपत्र प्रोसेस होत आहे...", "info");
            const { dataUrl, mimeType } = await readCourtDocAsDataUrl(file);
            const prev = (c.courtDocs || []).find((d) => d.slot === slotKey);
            const draft = { slot: slotKey, label: prev?.label, exhibitTag: prev?.exhibitTag, subDocId: prev?.subDocId, fileName: file.name, mimeType, dataUrl, uploadedAt: new Date().toISOString() };
            const res = await persistHybridDoc(workspaceUid, c.id, c.courtDocs || [], draft);
            if (!res.saved)
                throw new Error("स्टोरेज मर्यादा पूर्ण झाली.");
            await saveCourtCase(workspaceUid, { ...c, courtDocs: res.docs, updatedAt: new Date().toISOString() });
            showToast("✅ कागदपत्र सेव्ह झाले.", "ok");
            await refreshWorkspace();
        }
        catch (e) {
            showToast(e instanceof Error ? e.message : "अपलोड त्रुटी", "err", 4000);
        }
    }));
    shell.querySelectorAll("[data-cdoc-view]").forEach((btn) => btn.addEventListener("click", async () => {
        const [cid, slotKey] = (btn.getAttribute("data-cdoc-view") || "").split("|");
        const c = byId(cid);
        const doc = c?.courtDocs?.find((d) => d.slot === slotKey);
        if (c && !doc) {
            const found = importsFor(c).find(x => x.group.slot === slotKey);
            if (found)
                return launchFiles(c, undefined, { index: found.index, start: found.group.start });
            showToast("कागदपत्र उपलब्ध नाही", "err");
            return;
        }
        if (!c || !doc)
            return;
        showToast("⏳ HD पाने लोड होत आहेत...", "info", 1600);
        const urls = await resolveAllDocPageUrls(workspaceUid, c.id, doc);
        if (!urls.length) {
            showToast("कागदपत्र लोड झाले नाही.", "err");
            return;
        }
        if (doc.mimeType === "application/pdf" && urls.length === 1 && urls[0].startsWith("data:application/pdf")) {
            window.open(urls[0], "_blank", "noopener");
            return;
        }
        let curIdx = 0;
        const otherDocs = (c.courtDocs || []).filter((d) => d.slot !== doc.slot);
        openModal("courtDocPreviewModal", `
<div class="modal-head"><h3>📄 ${esc(c.borrowerName)} — ${esc(getSlotLabel(doc))}</h3><button type="button" class="sm" id="cdpClose">✕</button></div>
${urls.length > 1 ? `<div class="row-between" style="gap:6px;margin-bottom:6px"><button type="button" class="xs" id="cdpPrev">◀ मागील</button><strong id="cdpCounter" style="font-size:.75rem">पान 1 / ${urls.length}</strong><button type="button" class="xs" id="cdpNext">पुढील ▶</button></div><div id="cdpStrip" style="display:flex;gap:4px;overflow-x:auto;padding-bottom:5px;margin-bottom:5px">${urls.map((_, i) => `<button type="button" class="xs" data-cdp-pg="${i}">प.${doc.pageNumbers?.[i] || (i + 1)}</button>`).join("")}</div>` : ""}
<div id="cdpWrap" style="text-align:center;background:#fff;border-radius:8px;padding:4px;overflow:auto;max-height:58vh"><img id="cdpImg" src="${esc(urls[0])}" alt="${esc(doc.fileName)}" style="max-width:100%;max-height:56vh;border-radius:6px;object-fit:contain;transition:width .15s" /></div><div class="row" style="gap:5px;margin-top:8px;flex-wrap:wrap"><button type="button" class="xs" id="cdpZoom">🔍 Zoom</button><button type="button" class="success xs" style="flex:1" id="cdpPrint">🖨️ A4 HD (${urls.length})</button><button type="button" class="primary xs" style="flex:1" id="cdpPrintBw">🖨️ गडद झेरॉक्स</button><button type="button" class="xs" style="flex:1" id="cdpPdfDl">📄 PDF डाउनलोड</button><button type="button" class="xs" id="cdpShare">📲 Share</button></div>
${urls.length > 1 && doc.pageSubDocIds?.length === urls.length ? `<div class="row" style="gap:5px;margin-top:6px;padding-top:6px;border-top:1px dashed var(--border)">
${otherDocs.length ? `<select id="cdpMoveTarget" style="flex:1;font-size:.68rem;padding:4px">${otherDocs.map((od) => `<option value="${esc(od.slot)}">↪️ ${esc(getSlotLabel(od))}</option>`).join("")}</select><button type="button" class="xs" id="cdpMoveBtn">पान हलवा</button>` : ""}
<button type="button" class="danger xs" id="cdpRemPgBtn">🗑️ हे पान काढा</button></div>` : ""}
`, {
            onAfterRender: (card) => {
                if (!card)
                    return;
                const imgEl = card.querySelector("#cdpImg");
                const cntEl = card.querySelector("#cdpCounter");
                const syncPage = () => {
                    if (imgEl)
                        imgEl.src = urls[curIdx] || urls[0];
                    const origP = doc.pageNumbers?.[curIdx];
                    if (cntEl)
                        cntEl.textContent = `पान ${curIdx + 1} / ${urls.length}${origP ? ` (मूळ प.${origP})` : ""}`;
                    card.querySelectorAll("[data-cdp-pg]").forEach((b) => {
                        b.classList.toggle("primary", Number(b.getAttribute("data-cdp-pg")) === curIdx);
                    });
                };
                syncPage();
                let zoomed = false;
                card.querySelector("#cdpZoom")?.addEventListener("click", () => {
                    zoomed = !zoomed;
                    if (imgEl) {
                        imgEl.style.maxWidth = zoomed ? "none" : "100%";
                        imgEl.style.width = zoomed ? "190%" : "auto";
                        imgEl.style.maxHeight = zoomed ? "none" : "56vh";
                    }
                });
                card.querySelector("#cdpClose")?.addEventListener("click", () => closeModal("courtDocPreviewModal"));
                card.querySelector("#cdpPrev")?.addEventListener("click", () => { if (curIdx > 0) {
                    curIdx--;
                    syncPage();
                } });
                card.querySelector("#cdpNext")?.addEventListener("click", () => { if (curIdx < urls.length - 1) {
                    curIdx++;
                    syncPage();
                } });
                card.querySelectorAll("[data-cdp-pg]").forEach((b) => b.addEventListener("click", () => { curIdx = Number(b.getAttribute("data-cdp-pg")) || 0; syncPage(); }));
                card.querySelector("#cdpPrint")?.addEventListener("click", () => printCourtDocPagesA4(c.borrowerName, urls, doc.mimeType, doc.fileName, false));
                card.querySelector("#cdpPrintBw")?.addEventListener("click", () => printCourtDocPagesA4(c.borrowerName, urls, doc.mimeType, doc.fileName, true));
                card.querySelector("#cdpPdfDl")?.addEventListener("click", () => { void downloadOrShareMultiPagePdf(c, doc, urls, "download"); });
                card.querySelector("#cdpShare")?.addEventListener("click", () => { void downloadOrShareMultiPagePdf(c, doc, urls, "share"); });
                card.querySelector("#cdpRemPgBtn")?.addEventListener("click", async () => {
                    if (!doc.pageSubDocIds || doc.pageSubDocIds.length <= 1)
                        return;
                    if (!await openConfirmDialog({ title: "पान काढा", message: `हे पान (${curIdx + 1}/${urls.length}) या कागदपत्रातून काढायचे का?`, confirmText: "काढा", danger: true }))
                        return;
                    const nextSids = doc.pageSubDocIds.filter((_, i) => i !== curIdx);
                    const nextNums = (doc.pageNumbers || []).filter((_, i) => i !== curIdx);
                    const nextOcrs = (doc.pageOcrTexts || []).filter((_, i) => i !== curIdx);
                    const nextRng = nextNums.length > 1 ? `प.${nextNums[0]}–${nextNums[nextNums.length - 1]}` : (nextNums[0] ? `प.${nextNums[0]}` : doc.pageRange);
                    const updatedDoc = { ...doc, subDocId: nextSids[0], pageSubDocIds: nextSids, pageNumbers: nextNums, pageOcrTexts: nextOcrs, pageCount: nextSids.length, pageRange: nextRng };
                    await saveCourtCase(workspaceUid, { ...c, courtDocs: (c.courtDocs || []).map((d) => d.slot === doc.slot ? updatedDoc : d), updatedAt: new Date().toISOString() });
                    closeModal("courtDocPreviewModal");
                    showToast("✅ पान काढले गेले.", "ok");
                    await refreshWorkspace();
                });
                card.querySelector("#cdpMoveBtn")?.addEventListener("click", async () => {
                    const targetSlot = card.querySelector("#cdpMoveTarget")?.value;
                    if (!targetSlot || !doc.pageSubDocIds || doc.pageSubDocIds.length <= 1)
                        return;
                    const moveSid = doc.pageSubDocIds[curIdx];
                    const moveNum = doc.pageNumbers?.[curIdx] || (curIdx + 1);
                    const moveOcr = doc.pageOcrTexts?.[curIdx] || "";
                    const nextSrcSids = doc.pageSubDocIds.filter((_, i) => i !== curIdx);
                    const nextSrcNums = (doc.pageNumbers || []).filter((_, i) => i !== curIdx);
                    const nextSrcOcrs = (doc.pageOcrTexts || []).filter((_, i) => i !== curIdx);
                    const nextDocs = (c.courtDocs || []).map((d) => {
                        if (d.slot === doc.slot) {
                            const r = nextSrcNums.length > 1 ? `प.${nextSrcNums[0]}–${nextSrcNums[nextSrcNums.length - 1]}` : (nextSrcNums[0] ? `प.${nextSrcNums[0]}` : d.pageRange);
                            return { ...d, subDocId: nextSrcSids[0], pageSubDocIds: nextSrcSids, pageNumbers: nextSrcNums, pageOcrTexts: nextSrcOcrs, pageCount: nextSrcSids.length, pageRange: r };
                        }
                        if (d.slot === targetSlot) {
                            const tSids = [...(d.pageSubDocIds || (d.subDocId ? [d.subDocId] : [])), moveSid];
                            const tNums = [...(d.pageNumbers || (d.pageNumber ? [d.pageNumber] : [])), moveNum];
                            const tOcrs = [...(d.pageOcrTexts || (d.ocrSnippet ? [d.ocrSnippet] : [])), moveOcr];
                            const r = tNums.length > 1 ? `प.${Math.min(...tNums)}–${Math.max(...tNums)}` : `प.${tNums[0]}`;
                            return { ...d, subDocId: tSids[0], pageSubDocIds: tSids, pageNumbers: tNums, pageOcrTexts: tOcrs, pageCount: tSids.length, pageRange: r };
                        }
                        return d;
                    });
                    await saveCourtCase(workspaceUid, { ...c, courtDocs: nextDocs, updatedAt: new Date().toISOString() });
                    closeModal("courtDocPreviewModal");
                    showToast("✅ पान निवडलेल्या कागदपत्रात हलवले!", "ok");
                    await refreshWorkspace();
                });
            }
        });
    }));
    shell.querySelectorAll("[data-cdoc-print]").forEach((btn) => btn.addEventListener("click", async () => {
        const [cid, slotKey] = (btn.getAttribute("data-cdoc-print") || "").split("|");
        const c = byId(cid);
        const doc = c?.courtDocs?.find((d) => d.slot === slotKey);
        if (!c || !doc)
            return;
        showToast("⏳ सर्व HD पाने प्रिंटसाठी तयार होत आहेत...", "info", 1800);
        const urls = await resolveAllDocPageUrls(workspaceUid, c.id, doc);
        if (urls.length)
            printCourtDocPagesA4(c.borrowerName, urls, doc.mimeType, doc.fileName, false);
    }));
    shell.querySelectorAll("[data-cdoc-share]").forEach((btn) => btn.addEventListener("click", async () => {
        const [cid, slotKey] = (btn.getAttribute("data-cdoc-share") || "").split("|");
        const c = byId(cid);
        const doc = c?.courtDocs?.find((d) => d.slot === slotKey);
        if (!c || !doc)
            return;
        const urls = await resolveAllDocPageUrls(workspaceUid, c.id, doc);
        if (urls.length)
            void downloadOrShareMultiPagePdf(c, doc, urls, "share");
    }));
    shell.querySelectorAll("[data-cdoc-rename]").forEach((btn) => btn.addEventListener("click", () => {
        const [cid, slotKey] = (btn.getAttribute("data-cdoc-rename") || "").split("|");
        const c = byId(cid);
        const doc = c?.courtDocs?.find((d) => d.slot === slotKey);
        if (c && doc)
            openRenameDocModal(c, doc);
    }));
    shell.querySelectorAll("[data-cdoc-del]").forEach((btn) => btn.addEventListener("click", async () => {
        const [cid, slotKey] = (btn.getAttribute("data-cdoc-del") || "").split("|");
        const c = byId(cid);
        const doc = c?.courtDocs?.find((d) => d.slot === slotKey);
        if (!c || !doc)
            return;
        if (!await openConfirmDialog({ title: "कागदपत्र डिलीट करा", message: "हे कागदपत्र आणि त्यातील सर्व पाने कायमची काढायची का?", confirmText: "डिलीट करा", danger: true }))
            return;
        await saveCourtCase(workspaceUid, { ...c, courtDocs: (c.courtDocs || []).filter((d) => d.slot !== slotKey), updatedAt: new Date().toISOString() });
        showToast("🗑️ कागदपत्र डिलीट झाले.", "ok");
        await refreshWorkspace();
    }));
}
function renderSmartUploadBoxHtml(prefix) {
    return `
<div class="meta-box" style="margin-bottom:8px;font-size:.75rem;line-height:1.45"><strong>📥 सुपर स्मार्ट अपलोड (eCourts myCases.txt + PDF/CSV/JSON/TXT)</strong><br />
सरकारी eCourts ॲपची <code>myCases.txt</code> किंवा कोणतीही फाईल अपलोड करा. नवीन केसेस आपोआप तयार होतील आणि जुन्या केसेसची पुढची तारीख व निकाल अचूक अपडेट होईल.
</div><div class="field-group"><label for="${prefix}File">फाईल निवडा (myCases.txt / PDF / CSV / JSON / HTML)</label><input type="file" id="${prefix}File" accept=".pdf,.txt,.csv,.json,.html,.htm,.md,.rtf,text/plain,application/pdf,application/json,text/csv" /></div><div class="field-group"><label for="${prefix}Text">किंवा eCourts वेबसाईट / SMS मजकूर थेट पेस्ट करा</label><textarea id="${prefix}Text" rows="3" placeholder="उदा. eCourts CNR स्टेटस किंवा तारीख SMS पेस्ट करा..."></textarea></div><div class="row" style="gap:8px;margin-bottom:8px"><button type="button" class="primary sm" style="flex:1" id="${prefix}AnalyzeBtn">🔍 डेटा तपासा (Auto-Detect)</button><button type="button" class="success sm hidden" style="flex:1" id="${prefix}ApplyBtn">✅ सर्व सेव्ह / अपडेट करा</button></div><div id="${prefix}Preview" style="max-height:42vh;overflow-y:auto"></div>
`;
}
function bindSmartUploadBox(root, prefix, onApplied) {
    const uid = getState().user?.uid;
    if (!uid)
        return;
    const borrowers = getState().borrowers || [];
    let currentPlans = [];
    const fileEl = root.querySelector(`#${prefix}File`);
    const textEl = root.querySelector(`#${prefix}Text`);
    const previewEl = root.querySelector(`#${prefix}Preview`);
    const applyBtn = root.querySelector(`#${prefix}ApplyBtn`);
    const renderPlans = (warning) => {
        if (!previewEl || !applyBtn)
            return;
        if (!currentPlans.length) {
            previewEl.innerHTML = `<div class="muted" style="text-align:center;padding:12px">${esc(warning || "डेटा सापडला नाही. कृपया योग्य फाईल निवडा किंवा मजकूर पेस्ट करा.")}</div>`;
            applyBtn.classList.add("hidden");
            return;
        }
        const newCnt = currentPlans.filter((p) => p.action === "create").length;
        const updCnt = currentPlans.filter((p) => p.action === "update").length;
        previewEl.innerHTML = `
${warning ? `<div class="warn-text" style="font-size:.74rem;margin-bottom:6px">⚠️ ${esc(warning)}</div>` : ""}
<div class="meta-box" style="margin-bottom:6px;font-size:.76rem">
एकूण ओळखलेल्या केसेस: <strong>${currentPlans.length}</strong> • <span class="ok">नवीन: ${newCnt}</span> • <span style="color:var(--accent)">अपडेट (मर्ज): ${updCnt}</span></div>
${currentPlans.map((p, idx) => `
<div class="meta-box" style="margin-bottom:6px;padding:7px 9px;border-left:3px solid ${p.action === "create" ? "var(--ok)" : "var(--accent)"};"><div class="row-between" style="gap:6px"><strong style="font-size:.8rem">${idx + 1}. ${esc(p.mergedCase.borrowerName)}</strong><span class="badge ${p.action === "create" ? "paid" : "partial"}">${p.action === "create" ? "✨ नवीन केस" : "🔄 जुनी अपडेट"}</span></div><div class="muted" style="font-size:.7rem;margin-top:2px">
${p.mergedCase.cnr ? `CNR: <strong>${esc(p.mergedCase.cnr)}</strong> • ` : ""}${p.mergedCase.caseNo ? `क्र.: ${esc(p.mergedCase.caseNo)} • ` : ""}${esc(p.mergedCase.stage)} • तारीख: <strong>${p.mergedCase.nextHearingDate ? esc(fmtDateShort(p.mergedCase.nextHearingDate)) : "-"}</strong></div><div style="font-size:.68rem;color:var(--accent);margin-top:2px">${esc((p.changes || []).join(" • "))}</div></div>
`).join("")}
`;
        applyBtn.textContent = `✅ सर्व ${currentPlans.length} केसेस सेव्ह / अपडेट करा`;
        applyBtn.classList.remove("hidden");
    };
    const runAnalyze = async () => {
        currentPlans = [];
        applyBtn?.classList.add("hidden");
        if (!previewEl)
            return;
        previewEl.innerHTML = `<div class="muted" style="text-align:center;padding:12px">⏳ फाईल वाचत आहे व जुन्या केसेसशी जुळवत आहे...</div>`;
        let drafts = [];
        let warning;
        const f = fileEl?.files?.[0];
        if (f) {
            if (/\.pdf$/i.test(f.name)) {
                await launchFiles(undefined, f);
                return;
            }
            const res = await parseUploadedCaseFile(f, borrowers);
            drafts = res.drafts;
            warning = res.warning;
        }
        else if (textEl && textEl.value.trim()) {
            drafts = parseRawCaseText(textEl.value, "Pasted_Case_Text", borrowers);
        }
        else {
            showToast("कृपया फाईल निवडा किंवा मजकूर पेस्ट करा.", "err");
            previewEl.innerHTML = "";
            return;
        }
        const workingList = [...casesCache];
        const planned = new Set();
        const isBulkEcourts = drafts.length > 5;
        currentPlans = [];
        for (const d of drafts) {
            try {
                const plan = isBulkEcourts ? buildCaseUpsertPlan(workingList, d) : planImport(workingList, d);
                if (planned.has(plan.mergedCase.id))
                    continue;
                planned.add(plan.mergedCase.id);
                const idx = workingList.findIndex((x) => x.id === plan.mergedCase.id);
                if (idx >= 0)
                    workingList[idx] = plan.mergedCase;
                else
                    workingList.push(plan.mergedCase);
                currentPlans.push(plan);
            }
            catch { }
        }
        renderPlans(warning);
    };
    fileEl?.addEventListener("change", () => { void runAnalyze().catch(e => showToast(e.message, "err")); });
    root.querySelector(`#${prefix}AnalyzeBtn`)?.addEventListener("click", () => { void runAnalyze().catch(e => showToast(e.message, "err")); });
    applyBtn?.addEventListener("click", async () => {
        if (!currentPlans.length)
            return;
        applyBtn.disabled = true;
        let created = 0;
        let updated = 0;
        let failed = 0;
        let lastErr = "";
        try {
            const batchSize = 4;
            for (let i = 0; i < currentPlans.length; i += batchSize) {
                const chunk = currentPlans.slice(i, i + batchSize);
                applyBtn.textContent = `⏳ सेव्ह होत आहे (${Math.min(i + chunk.length, currentPlans.length)}/${currentPlans.length})...`;
                await Promise.all(chunk.map(async (p) => {
                    try {
                        await saveCourtCase(uid, p.mergedCase);
                        if (p.action === "create")
                            created++;
                        else
                            updated++;
                    }
                    catch (err) {
                        failed++;
                        lastErr = err?.message || "Save error";
                    }
                }));
            }
            showToast(`✅ eCourts सिंक पूर्ण! नवीन: ${created} • अपडेट: ${updated}` + (failed ? ` • वगळले: ${failed} (${lastErr.slice(0, 40)})` : ""), failed && !created && !updated ? "err" : "ok", 5000);
            if (created > 0 || updated > 0)
                await onApplied();
        }
        finally {
            applyBtn.disabled = false;
            applyBtn.textContent = `✅ सर्व ${currentPlans.length} केसेस सेव्ह / अपडेट करा`;
        }
    });
}
function renderCaseDetailViewHtml(c) {
    const mob = cleanMobile(c.mobile);
    const advMob = cleanMobile(c.advocateMobile);
    const vcUrl = extractVcUrl(c);
    const netP = toPaise(c.claimAmount) + recoverableExpenses(c) - toPaise(c.recoveredTotal);
    const ni = c.caseType === "ni138" && (c.chequeBounceDate || c.noticeDate)
        ? computeNi138Deadlines(c.chequeBounceDate, c.noticeDate) : null;
    const hearings = c.hearings || [];
    const ledger = c.ledgerEntries || [];
    const breakdown = new Map();
    for (const entry of ledger) {
        if (entry.kind !== "expense")
            continue;
        const key = entry.category || "Earlier entries";
        breakdown.set(key, (breakdown.get(key) || 0n) + toPaise(entry.amount));
    }
    const linked = casesCache.filter(x => x.id === c.parentCaseId || x.parentCaseId === c.id);
    const visits = ledger.filter(x => x.kind === "expense" && x.category === "Bailiff visit");
    return `
<div class="row-between" style="margin-bottom:8px;gap:6px"><button type="button" class="sm" id="cdBackListBtn">← सर्व केसेस</button><div class="row" style="gap:5px"><button type="button" class="warn sm" id="cdEditBtn">✏️ एडिट</button><button type="button" class="success sm" id="cdPdfBtn">🖨️ केस PDF</button><button type="button" class="danger sm" id="cdDelBtn">🗑️</button></div></div><div class="meta-box" style="padding:10px 12px;margin-bottom:8px;border-left:4px solid ${c.status === "closed" ? "#64748b" : "var(--warn)"};"><div class="row-between" style="gap:8px;align-items:flex-start"><div><div style="font-weight:900;font-size:1rem">⚖️ ${esc(c.borrowerName)}</div><div style="margin-top:3px"><span class="badge ${c.status === "closed" ? "" : "partial"}">${esc(c.stage)}</span> <span class="badge">${esc(CASE_TYPE_LABELS[c.caseType] || c.caseType)}</span></div></div><div style="text-align:right;font-size:.78rem">${formatHearingBadge(c.nextHearingDate, c.status)}</div></div><div class="muted" style="font-size:.74rem;margin-top:6px;line-height:1.5">
${c.cnr ? `<div>CNR: <strong style="color:var(--text)">${esc(c.cnr)}</strong></div>` : ""}
${c.caseNo ? `<div>केस क्रमांक: <strong style="color:var(--text)">${esc(c.caseNo)}</strong></div>` : ""}
${c.courtName ? `<div>कोर्ट: <strong style="color:var(--text)">${esc(c.courtName)}</strong></div>` : ""}
${c.judgeName ? `<div>न्यायाधीश / रूम: ${esc(c.judgeName)}</div>` : ""}
${c.advocateName ? `<div>वकील: ${esc(c.advocateName)} ${advMob ? `(${esc(advMob)})` : ""}</div>` : ""}
</div><div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">
${vcUrl ? `<a href="${esc(vcUrl)}" target="_blank" rel="noopener" class="pill-btn active" style="text-decoration:none;background:#0ea5e9;color:#fff;border-color:#0ea5e9">🎥 VC जॉईन करा</a>` : ""}
${c.cnr ? `<button type="button" class="primary xs" id="cdLiveSyncBtn">🔄 Live Sync</button>` : ""}
${c.cnr ? `<a href="https://services.ecourts.gov.in/ecourtindia_v6/" target="_blank" rel="noopener" class="pill-btn" style="text-decoration:none">🌐 eCourts पोर्टल</a>` : ""}
${c.cnr ? `<a href="sms:9766899899?body=ECOURTS%20${encodeURIComponent(c.cnr)}" class="pill-btn" style="text-decoration:none">💬 eCourts SMS</a>` : ""}
${advMob.length >= 10 ? `<button type="button" class="teal xs" id="cdWaAdvBtn">WA वकील</button>` : ""}
${mob.length >= 10 ? `<button type="button" class="success xs" id="cdCallBtn">📞 कॉल</button>` : ""}
</div></div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-bottom:8px;text-align:center"><div class="meta-box" style="padding:6px 4px"><div class="muted" style="font-size:.62rem">दावा</div><strong class="gold-text" style="font-size:.78rem">${esc(formatPaiseInr(toPaise(c.claimAmount)))}</strong></div><div class="meta-box" style="padding:6px 4px"><div class="muted" style="font-size:.62rem">खर्च</div><strong class="warn-text" style="font-size:.78rem">${esc(formatPaiseInr(toPaise(c.expensesTotal)))}</strong></div><div class="meta-box" style="padding:6px 4px"><div class="muted" style="font-size:.62rem">वसुली</div><strong class="ok" style="font-size:.78rem">${esc(formatPaiseInr(toPaise(c.recoveredTotal)))}</strong></div><div class="meta-box" style="padding:6px 4px"><div class="muted" style="font-size:.62rem">बाकी</div><strong class="err" style="font-size:.78rem">${esc(formatPaiseInr(netP > 0n ? netP : 0n))}</strong></div></div>
${ni ? `<div class="meta-box" style="margin-bottom:8px;padding:7px 9px;border-left:3px solid var(--warn);font-size:.73rem">⏱️ <strong>NI Act 138 मुदती:</strong> ${ni.noticeDeadline ? `नोटीस शेवट ${esc(fmtDateShort(ni.noticeDeadline))}` : ""}${ni.filingDeadline ? ` • केस दाखल शेवट ${esc(fmtDateShort(ni.filingDeadline))}` : ""}</div>` : ""}
<div class="meta-box" style="padding:9px 10px;margin-bottom:8px"><div class="row-between" style="margin-bottom:6px"><strong style="font-size:.82rem">📅 सुनावणी इतिहास (${hearings.length} तारखा)</strong><button type="button" class="primary xs" id="cdAddHearBtn">➕ नवीन तारीख</button></div>
${hearings.length
        ? hearings.map((h) => `<div style="padding:5px 0;border-top:1px solid var(--border);font-size:.73rem"><strong>${esc(fmtDateShort(h.date))}</strong> • <span class="badge">${esc(h.stage)}</span>${h.nextDate ? ` → पुढची: <strong>${esc(fmtDateShort(h.nextDate))}</strong>` : ""}${h.orderNote ? `<div class="muted" style="margin-top:2px">${esc(h.orderNote)}</div>` : ""}</div>`).join("")
        : `<div class="muted" style="font-size:.72rem">अजून सुनावणी नोंदवलेली नाही.</div>`}
</div><div class="meta-box" style="padding:9px 10px;margin-bottom:8px"><div class="row-between" style="margin-bottom:6px"><strong style="font-size:.82rem">💰 वकील / कोर्ट खर्च व वसुली (${ledger.length})</strong>
${linked.map(x => `<button type="button" class="sm" data-open-related="${esc(x.id)}">Linked · ${esc(x.caseNo || x.cnr || x.borrowerName)}</button>`).join("")}
<button type="button" class="primary sm" id="cdFiles">📥 Case PDF / Photo Import</button><button type="button" class="teal xs" id="cdAddMoneyBtn">➕ खर्च / वसुली</button></div><details><summary>Expense breakdown</summary>${Array.from(breakdown, ([key, value]) => esc(key) + " · " + esc(formatPaiseInr(value))).join("<br>")}</details><div>Bailiff visits · ${visits.length} · ${esc(formatPaiseInr(visits.reduce((sum, x) => sum + toPaise(x.amount), 0n)))} | एकूण खर्च · ${esc(formatPaiseInr(toPaise(c.expensesTotal)))}</div>
${ledger.length
        ? ledger.map((l) => `<div class="row-between" style="padding:5px 0;border-top:1px solid var(--border);font-size:.73rem"><span>${esc(fmtDateShort(l.date))} • ${l.kind === "recovery" ? "🟢 वसुली" : "🟠 खर्च"} ${l.note ? `(${esc(l.note)})` : ""}</span><strong class="${l.kind === "recovery" ? "ok" : "warn-text"}">${esc(formatPaiseInr(toPaise(l.amount)))}</strong></div>`).join("")
        : `<div class="muted" style="font-size:.72rem">अजून खर्च किंवा वसुली नोंद नाही.</div>`}
</div>
${linkedCopies.filter(x => x.duplicateOf === c.id).map(x => `<div class="meta-box">Linked original · ${esc(x.borrowerName)} · ${esc(x.caseNo || x.id)}<button data-copy-open="${esc(x.id)}">View</button><button data-copy-undo="${esc(x.id)}">Undo</button></div>`).join("")}
${renderCaseProPanelsHtml(c)}
${c.notes ? `<div class="meta-box" style="padding:8px 10px;font-size:.74rem"><strong>📝 टिप:</strong><div class="muted" style="margin-top:3px;white-space:pre-wrap">${esc(c.notes)}</div></div>` : ""}
`;
}
function sendCaseWhatsAppBrief(c) {
    const ci = computeCourtInterestPaise(c.decreePrincipal || c.claimAmount || 0, c.courtInterestPct || 0, c.courtInterestStartDate);
    const grossRec = ci.totalPaise + recoverableExpenses(c);
    const recP = toPaise(c.recoveredTotal || 0);
    const netRec = grossRec > recP ? grossRec - recP : 0n;
    const msg = [
        `⚖️ *केस संक्षिप्त अहवाल (Case Brief)*`,
        `पक्षकार: *${c.borrowerName}*`,
        `प्रकार: ${CASE_TYPE_LABELS[c.caseType] || c.caseType} | क्र.: ${c.caseNo || "-"}`,
        `CNR: ${c.cnr || "-"}`,
        `कोर्ट: ${c.courtName || "-"}`,
        `स्टेज: ${c.stage} | पुढची तारीख: ${c.nextHearingDate ? fmtDateShort(c.nextHearingDate) : "-"}`,
        `दावा/डिक्री: ${formatPaiseInr(toPaise(c.decreePrincipal || c.claimAmount || 0))}`,
        c.courtInterestPct ? `कोर्ट व्याज (${c.courtInterestPct}%): ${formatPaiseInr(ci.interestPaise)}` : "",
        `एकूण वसूलपात्र बाकी: *${formatPaiseInr(netRec)}*`
    ].filter(Boolean).join("\n");
    openWhatsApp(c.advocateMobile || "", msg);
}
function maskVal(v) {
    const s = String(v || "").trim();
    if (!s)
        return "-";
    if (!maskSensitiveCaseView)
        return s;
    return s.length <= 4 ? "****" : `${s.slice(0, 2)}••••${s.slice(-2)}`;
}
async function openCompareProofModal(c, defaultLeft, defaultRight) {
    const docs = c.courtDocs || [];
    if (!docs.length) {
        showToast("तुलना करण्यासाठी किमान १ कागदपत्र अपलोड करा.", "err");
        return;
    }
    const leftSlot = defaultLeft || docs[0].slot;
    const rightSlot = defaultRight || (docs[1]?.slot || docs[0].slot);
    openModal("caseCompareModal", `
<div class="modal-head"><h3>⚖️ Side-by-Side पुरावा तुलना (Compare Pages)</h3><button type="button" class="sm" id="cmpClose">✕</button></div><div class="grid-2" style="gap:6px;margin-bottom:6px"><select id="cmpLeft">${docs.map((d) => `<option value="${esc(d.slot)}" ${d.slot === leftSlot ? "selected" : ""}>डावी बाजू: ${esc(d.label || d.slot)} (${esc(d.pageRange || `प.${d.pageNumber || 1}`)})</option>`).join("")}</select><select id="cmpRight">${docs.map((d) => `<option value="${esc(d.slot)}" ${d.slot === rightSlot ? "selected" : ""}>उजवी बाजू: ${esc(d.label || d.slot)} (${esc(d.pageRange || `प.${d.pageNumber || 1}`)})</option>`).join("")}</select></div><div class="grid-2" style="gap:6px"><div id="cmpImgL" class="meta-box" style="text-align:center;padding:4px;min-height:220px">⏳ लोड होत आहे...</div><div id="cmpImgR" class="meta-box" style="text-align:center;padding:4px;min-height:220px">⏳ लोड होत आहे...</div></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#cmpClose")?.addEventListener("click", () => closeModal("caseCompareModal"));
            const loadSide = async (slotKey, boxId) => {
                const box = card.querySelector(boxId);
                if (!box)
                    return;
                const d = docs.find((x) => x.slot === slotKey);
                if (!d) {
                    box.innerHTML = "<div class=\"muted\">कागदपत्र नाही</div>";
                    return;
                }
                box.innerHTML = "⏳ लोड होत आहे...";
                const subId = d.pageSubDocIds?.[0] || d.subDocId;
                const url = d.dataUrl || (subId ? await loadCourtCaseDocBlob(workspaceUid, c.id, subId) : "");
                box.innerHTML = url
                    ? `<div style="font-size:.66rem;font-weight:700;margin-bottom:3px">${esc(d.label || d.slot)} (${esc(d.pageRange || `प.${d.pageNumber || 1}`)})</div><img src="${esc(url)}" style="max-width:100%;max-height:46vh;object-fit:contain;border-radius:4px" /><div class="muted" style="font-size:.62rem;margin-top:4px;text-align:left">${esc((d.ocrSnippet || "").slice(0, 140))}</div>`
                    : "<div class=\"muted\">इमेज उपलब्ध नाही</div>";
            };
            const selL = card.querySelector("#cmpLeft");
            const selR = card.querySelector("#cmpRight");
            void loadSide(leftSlot, "#cmpImgL");
            void loadSide(rightSlot, "#cmpImgR");
            selL?.addEventListener("change", () => { void loadSide(selL.value, "#cmpImgL"); });
            selR?.addEventListener("change", () => { void loadSide(selR.value, "#cmpImgR"); });
        }
    });
}
function renderExpandedCasePaneHtml(c, tab) {
    const ci = computeCourtInterestPaise(c.decreePrincipal || c.claimAmount || 0, c.courtInterestPct || 0, c.courtInterestStartDate);
    const depP = toPaise(c.courtDepositedTotal || 0);
    const wdrP = toPaise(c.courtWithdrawnTotal || 0);
    const pendCourtP = depP > wdrP ? depP - wdrP : 0n;
    const advAgreeP = toPaise(c.advocateFeeAgreed || 0);
    const advPaidP = toPaise(c.advocateFeePaid || 0);
    const advPendP = advAgreeP > advPaidP ? advAgreeP - advPaidP : 0n;
    const recP = toPaise(c.recoveredTotal || 0);
    const expP = toPaise(c.expensesTotal || 0);
    const grossP = ci.totalPaise + recoverableExpenses(c);
    const netRecP = grossP > recP ? grossP - recP : 0n;
    const vcUrl = extractVcUrl(c);
    if (tab === "vasuli")
        return renderVasuliTabHtml(c);
    if (tab === "summary") {
        return `
<div class="case-kpi-8"><div class="case-kpi-box"><span>मूळ दावा / डिक्री</span><strong class="gold-text">${esc(formatPaiseInr(toPaise(c.decreePrincipal || c.claimAmount || 0)))}</strong></div><div class="case-kpi-box"><span>कोर्ट व्याज दर</span><strong>${c.courtInterestPct ? `${esc(c.courtInterestPct)}% p.a.` : "-"}</strong></div><div class="case-kpi-box"><span>बाकी कोर्ट व्याज</span><strong class="warn-text">${esc(formatPaiseInr(ci.interestPaise))}</strong></div><div class="case-kpi-box"><span>एकूण वसूलपात्र</span><strong class="err">${esc(formatPaiseInr(netRecP))}</strong></div><div class="case-kpi-box"><span>एकूण वसुली</span><strong class="ok">${esc(formatPaiseInr(recP))}</strong></div><div class="case-kpi-box"><span>कोर्टात शिल्लक</span><strong class="warn-text">${esc(formatPaiseInr(pendCourtP))}</strong></div><div class="case-kpi-box"><span>वकील फी बाकी</span><strong class="err">${esc(formatPaiseInr(advPendP))}</strong></div><div class="case-kpi-box"><span>वकील/कोर्ट खर्च</span><strong>${esc(formatPaiseInr(expP))}</strong></div></div><div class="muted" style="font-size:.7rem;margin:6px 0;line-height:1.45">
${c.cnr ? `<div>CNR: <strong style="color:var(--text)">${esc(c.cnr)}</strong> ${c.caseNo ? `• क्र.: ${esc(c.caseNo)}` : ""}</div>` : ""}
${c.courtName ? `<div>कोर्ट: ${esc(c.courtName)} ${c.judgeName ? `• ${esc(c.judgeName)}` : ""}</div>` : ""}
${c.advocateName ? `<div>वकील: ${esc(c.advocateName)} ${c.advocateMobile ? `(${esc(c.advocateMobile)})` : ""}${c.legalMeta?.advocateAltMobile ? ` / ${esc(c.legalMeta.advocateAltMobile)}` : ""}${c.legalMeta?.advocateBarReg ? ` • ${esc(c.legalMeta.advocateBarReg)}` : ""}</div>` : ""}
${(() => { const fl = getPdfSummaryFields(c); return fl.length ? `<div style="margin-top:4px;color:#93c5fd">📄 PDF (${c.caseFiles?.length || 0}): ${esc(fl.join(" • "))}</div>` : ""; })()}
${c.courtFeePaid ? `<div>🧾 कोर्ट फी चलन: <strong style="color:var(--text)">₹${Number(c.courtFeePaid).toLocaleString("en-IN")}</strong>${c.challanGrn ? ` • GRN: <code>${esc(c.challanGrn)}</code>` : ""}${c.legalMeta?.challanCin ? ` • CIN: <code>${esc(c.legalMeta.challanCin)}</code>` : ""}</div>` : ""}
</div>
${(() => {
            const lm = c.legalMeta;
            const hasMeta = Boolean(lm && Object.keys(lm).length);
            return `<details data-stop-open="1" style="margin:6px 0;border:1px solid var(--border);border-radius:8px;padding:5px 8px;background:rgba(59,130,246,.04)"><summary style="cursor:pointer;font-size:.7rem;font-weight:800;color:var(--accent)">📑 पूर्ण केस डॉसियर (पत्ते, Emp ID, वकील, चलन, कस्टडी)${hasMeta ? " ✅" : ""}</summary><div style="font-size:.69rem;line-height:1.5;margin-top:5px">
${lm?.defendantResidenceAddr ? `<div>🏠 <strong>घरचा पत्ता:</strong> ${esc(lm.defendantResidenceAddr)}</div>` : ""}
${lm?.defendantOfficeAddr ? `<div>🏢 <strong>ऑफिस पत्ता:</strong> ${esc(lm.defendantOfficeAddr)}</div>` : ""}
${lm?.defendantEmpId ? `<div>🪪 <strong>Employee ID:</strong> <code>${esc(lm.defendantEmpId)}</code></div>` : ""}
${lm?.plaintiffName || lm?.constitutedAttorney ? `<div>👤 <strong>वादी / CA:</strong> ${esc(lm?.plaintiffName || "-")}${lm?.constitutedAttorney ? ` (CA: ${esc(lm.constitutedAttorney)})` : ""}${lm?.licenseNo ? ` • परवाना: <strong>${esc(lm.licenseNo)}</strong>` : ""}</div>` : ""}
${lm?.advocateEmail ? `<div>✉️ <strong>वकील ईमेल:</strong> <a href="mailto:${esc(lm.advocateEmail)}" style="color:var(--accent)">${esc(lm.advocateEmail)}</a></div>` : ""}
${lm?.challanBank || lm?.challanRefNo || lm?.challanDate ? `<div>🏦 <strong>चलन बँक:</strong> ${esc(lm?.challanBank || "-")} ${lm?.challanRefNo ? `• Ref: <code>${esc(lm.challanRefNo)}</code>` : ""} ${lm?.challanDate ? `• ${esc(fmtDateShort(lm.challanDate))}` : ""}</div>` : ""}
${lm?.lodgingNo || lm?.courtRoomNo ? `<div>🏛️ <strong>Lodging / Room:</strong> ${esc(lm?.lodgingNo || "-")} / ${esc(lm?.courtRoomNo || "-")}</div>` : ""}
${lm?.originalsCustody ? `<div>🔐 <strong>मूळ कागदपत्रे:</strong> <strong>${esc(lm.originalsCustody)}</strong></div>` : ""}
${lm?.noticeDueDate || lm?.noticeRpadOffice ? `<div>📮 <strong>नोटीस मुदत / ऑफिस पोस्ट:</strong> ${lm?.noticeDueDate ? esc(fmtDateShort(lm.noticeDueDate)) : "-"}${lm?.noticeRpadOffice ? ` • Office Track: <code>${esc(lm.noticeRpadOffice)}</code>` : ""}</div>` : ""}
${lm?.preSuitInterestWaived ? `<div class="warn-text">ℹ️ <strong>Pre-Suit व्याज:</strong> दावा दाखल करण्यापूर्वीचे व्याज माफ (Waived)</div>` : ""}
<div style="margin-top:6px"><button type="button" class="primary xs" data-stop-open="1" data-ic-dossier="${esc(c.id)}">✏️ पूर्ण डॉसियर एडिट करा</button></div></div></details>`;
        })()}
${(() => { if (!c.courtInterestPct)
            return ""; const d = getCaseDecreeSummary(c); return `<div class="meta-box row-between" style="margin:5px 0;padding:5px 8px;border-left:3px solid #fbbf24;font-size:.69rem"><span>⚖️ <b>दरमहा व्याज: +₹${Math.round(d.monthlyInterest).toLocaleString("en-IN")}/म</b> (+₹${d.dailyInterest.toFixed(1)}/दि)</span><b style="color:#34d399">बाकी: ₹${Math.round(d.netBalance).toLocaleString("en-IN")}</b></div>`; })()}
<div class="row" style="gap:5px;flex-wrap:wrap;margin-top:6px">
${c.cnr ? `<button type="button" class="primary xs" data-stop-open="1" data-ic-sync="${esc(c.id)}">🔄 Sync eCourts</button>` : ""}
<button type="button" class="teal xs" data-stop-open="1" data-ic-brief="${esc(c.id)}">📤 WhatsApp Brief</button><button type="button" class="xs" data-stop-open="1" data-ic-decree="${esc(c.id)}" style="background:rgba(245,158,11,.18);border-color:rgba(251,191,36,.45);color:#fbbf24">⚖️ Judgment / व्याज हिशोब</button>
${vcUrl ? `<a href="${esc(vcUrl)}" target="_blank" rel="noopener" data-stop-open="1" class="pill-btn active" style="text-decoration:none;font-size:.68rem;padding:3px 7px">🎥 VC जॉईन</a>` : ""}
${c.cnr ? `<a href="https://services.ecourts.gov.in/ecourtindia_v6/" target="_blank" rel="noopener" data-stop-open="1" class="pill-btn" style="text-decoration:none;font-size:.68rem;padding:3px 7px">🌐 eCourts</a>` : ""}
<button type="button" class="warn xs" data-stop-open="1" data-ic-edit="${esc(c.id)}">✏️ एडिट</button><button type="button" class="success xs" data-stop-open="1" data-c-pdf="${esc(c.id)}">🖨️ PDF</button><button type="button" class="xs" data-stop-open="1" data-ic-full="${esc(c.id)}">🔍 पूर्ण पान</button><button type="button" class="danger xs" data-stop-open="1" data-ic-del="${esc(c.id)}">🗑️</button></div>
`;
    }
    if (tab === "stages") {
        const ni = c.caseType === "ni138" && (c.chequeBounceDate || c.noticeDate)
            ? computeNi138Deadlines(c.chequeBounceDate, c.noticeDate) : null;
        const ref = computeMaharashtraSec43RefundPaise(c.courtFeePaid || 0, c.settlementMode);
        return `
${importedRows(c, importsFor(c).filter(x => x.group.role === "Court"))}
<div style="font-size:.74rem;line-height:1.55"><div><strong>सध्याचा स्टेज:</strong> <span class="badge partial">${esc(c.stage)}</span> • <strong>Order 37 / Darkhast:</strong> ${esc(c.order37Stage || "सेट केलेले नाही")}</div>
${ni ? `<div class="warn-text" style="margin-top:4px">⏱️ NI 138: ${ni.noticeDeadline ? `नोटीस शेवट ${esc(fmtDateShort(ni.noticeDeadline))}` : ""}${ni.filingDeadline ? ` • दाखल शेवट ${esc(fmtDateShort(ni.filingDeadline))}` : ""}</div>` : ""}
${c.settlementMode ? `<div class="ok" style="margin-top:4px">🤝 तडजोड (${esc(c.settlementMode)}): ${esc(formatPaiseInr(toPaise(c.settlementAmount || 0)))} • Sec 43 रिफंड (${ref.pct}%): ${esc(formatPaiseInr(ref.refundPaise))}</div>` : ""}
${c.summonsStatus ? `<div style="margin-top:4px">📨 <strong>Summons:</strong> ${esc(c.summonsStatus)} ${c.decreeDate ? `• <strong>Decree:</strong> ${esc(fmtDateShort(c.decreeDate))}` : ""}</div>` : ""}
${(() => { const dk = computeDarkhastAlert(c.decreeDate || ""); return dk ? `<div class="${dk.requiresOrder21Rule22 ? "err" : "ok"}" style="margin-top:4px;font-weight:700">${dk.requiresOrder21Rule22 ? "⚠️ Order 21 Rule 22 अलर्ट: डिक्री होऊन २ वर्षांहून अधिक काळ झाला (Show Cause Notice आवश्यक)" : `✅ Darkhast मुदत (12 वर्षे): ${dk.daysRemaining12Yr} दिवस बाकी`}</div>` : ""; })()}
${(() => { const garnPaise = computeCpcSec60AttachablePaise((c.garnisheeNetSalary || 0)); return c.garnisheeEmployer || c.garnisheeNetSalary ? `<div style="margin-top:4px">💼 <strong>Garnishee:</strong> ${esc(c.garnisheeEmployer || "-")} ${garnPaise > 0n ? `• CPC Sec 60 जप्तपात्र: <strong class="ok">${esc(formatPaiseInr(garnPaise))}/महिना</strong>` : ""}</div>` : ""; })()}
${c.notes ? `<div class="muted" style="margin-top:4px">📝 ${esc(c.notes)}</div>` : ""}
</div><div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap"><button type="button" class="warn xs" data-stop-open="1" data-ic-profin="${esc(c.id)}">⚙️ Order 37 / डिक्री / तडजोड अपडेट</button><button type="button" class="primary xs" data-stop-open="1" data-ic-darkhast="${esc(c.id)}">⚖️ Summons / Decree / Darkhast / Garnishee</button><label class="pill-btn" data-stop-open="1" style="cursor:pointer;font-size:.66rem;padding:3px 7px;margin:0">📤 Upload Order<input type="file" accept="image/*,.pdf,application/pdf" data-cdoc-up="${esc(c.id)}|judgment" style="display:none" /></label>
${c.status === "active" ? `<button type="button" class="danger xs" data-stop-open="1" data-ic-closecase="${esc(c.id)}">✅ Close Case</button>` : ""}
${c.caseType === "notice" ? `<button type="button" class="success xs" data-stop-open="1" data-conv-notice="${esc(c.id)}">⚖️ कोर्ट केस बनवा</button>` : ""}
</div>
`;
    }
    if (tab === "finance") {
        const entries = c.ledgerEntries || [], lm = c.legalMeta || {};
        const prin = getEffectivePrincipal(c), fees = getCaseFees(c), rec = getCaseRecoveryAmt(c), due = Math.max(0, prin + fees.totalExp - rec);
        return `<div class="meta-box" style="margin-bottom:6px;padding:6px 8px;font-size:.7rem">मुद्दल: <strong>${esc(fmtInr(prin))}</strong> • व्याज: <strong>${lm.preSuitInterestWaived ? "₹0" : "-"}</strong> • दर: <strong>${esc(lm.claimedInterestPct || 18)}%</strong> • कोर्ट: <strong class="warn-text">${c.courtInterestPct ? `${esc(c.courtInterestPct)}%` : "Pending"}</strong></div>
<div class="meta-box" style="margin-bottom:6px;padding:6px 8px;font-size:.72rem;border-left:3px solid #60a5fa">
<div class="row-between"><span>👨‍⚖️ वकील फी (Advocate)</span><strong>${esc(fmtInr(fees.adv))}</strong></div>
<div class="row-between"><span>📨 बेलिफ — समन्स</span><strong>${esc(fmtInr(fees.bSum))}</strong></div>
<div class="row-between"><span>⚖️ बेलिफ — डिक्री</span><strong>${esc(fmtInr(fees.bDec))}</strong></div>
<div style="margin-top:4px;text-align:right"><button type="button" class="warn xs" data-stop-open="1" data-ic-fees="${esc(c.id)}">✏️ फी बदला</button></div></div>
<div class="row" style="gap:5px;margin-bottom:6px;flex-wrap:wrap"><button type="button" class="teal xs" data-stop-open="1" data-c-money="${esc(c.id)}">➕ खर्च / वसुली</button><button type="button" class="primary xs" data-stop-open="1" data-ic-calc="${esc(c.id)}">🧮 Calculate</button><button type="button" class="warn xs" data-stop-open="1" data-ic-profin="${esc(c.id)}">⚙️ दर/फी</button><button type="button" class="xs" data-stop-open="1" data-ic-rcpt="${esc(c.id)}">🧾 पावती/Bill</button><button type="button" class="xs" data-stop-open="1" data-ic-sp="${esc(c.id)}">📅 हप्ते</button></div>
<div class="meta-box" style="margin-bottom:6px;padding:6px 8px;font-size:.72rem;border-left:3px solid ${due > 0 ? "#f87171" : "#34d399"}">
<div class="row-between"><span>एकूण खर्च:</span><strong class="warn-text">${esc(fmtInr(fees.totalExp))}</strong></div>
<div class="row-between"><span>वसुली / तडजोड:</span><strong class="ok">${esc(fmtInr(rec))}</strong></div>
<div class="row-between" style="border-top:1px solid var(--border);margin-top:3px;padding-top:3px"><strong>💰 येणे बाकी:</strong><strong style="color:${due > 0 ? "#f87171" : "#34d399"}">${esc(fmtInr(due))}</strong></div></div>
${entries.length ? entries.slice(0, 6).map((l) => `<div class="row-between" style="padding:4px 0;border-top:1px solid var(--border);font-size:.72rem"><span>${esc(fmtDateShort(l.date))} • ${l.kind === "recovery" ? "🟢 वसुली" : "🟠 खर्च"} ${l.note ? `(${esc(l.note)})` : ""}</span><strong class="${l.kind === "recovery" ? "ok" : "warn-text"}">${esc(fmtInr(l.amount))}</strong></div>`).join("") : `<div class="muted" style="font-size:.72rem">अजून इतर खर्च/वसुली नोंद नाही.</div>`}`;
    }
    if (tab === "hearings") {
        const hearings = c.hearings || [];
        const tasks = c.tasks || [];
        return `
<div class="row" style="gap:5px;margin-bottom:7px;flex-wrap:wrap"><button type="button" class="primary xs" data-stop-open="1" data-c-hear="${esc(c.id)}">➕ तारीख / Reschedule</button><button type="button" class="warn xs" data-stop-open="1" data-ic-remind="${esc(c.id)}">🔔 Set Reminder</button><button type="button" class="success xs" data-stop-open="1" data-ic-task="${esc(c.id)}">➕ काम</button><label class="pill-btn" data-stop-open="1" style="cursor:pointer;font-size:.66rem;padding:3px 7px;margin:0">📤 Roznama<input type="file" accept="image/*,.pdf,application/pdf" data-cdoc-up="${esc(c.id)}|roznama" style="display:none" /></label></div><div style="font-size:.72rem;font-weight:800;margin-bottom:3px">📅 सुनावण्या (${hearings.length})</div>
${hearings.length
            ? hearings.slice(0, 5).map((h) => `<div style="padding:4px 0;border-top:1px solid var(--border);font-size:.71rem"><strong>${esc(fmtDateShort(h.date))}</strong> • ${esc(h.stage)}${h.nextDate ? ` → <strong>${esc(fmtDateShort(h.nextDate))}</strong>` : ""}${h.orderNote ? `<div class="muted">${esc(h.orderNote)}</div>` : ""}</div>`).join("")
            : `<div class="muted" style="font-size:.71rem;margin-bottom:6px">सुनावणी इतिहास रिकामा आहे.</div>`}
${tasks.length ? `<div style="font-size:.72rem;font-weight:800;margin:6px 0 3px">✅ कामे (${tasks.filter((t) => !t.done).length} प्रलंबित)</div>` + tasks.slice(0, 5).map((t) => `<div class="row-between" style="padding:3px 0;border-top:1px solid var(--border);font-size:.71rem"><span style="${t.done ? "text-decoration:line-through;opacity:0.6;" : ""}">${t.priority === "urgent" ? "🔴" : t.priority === "high" ? "🟠" : "🟢"} ${esc(t.title)}</span>${!t.done ? `<button type="button" class="success xs" data-stop-open="1" data-gtk-done="${esc(c.id)}|${esc(t.id)}">✓</button>` : `<span class="ok">✓</span>`}</div>`).join("") : ""}
`;
    }
    if (tab === "parties") {
        const lm = c.legalMeta || {};
        const mob = cleanMobile(c.mobile);
        const advMob = cleanMobile(c.advocateMobile);
        const mapAddr = encodeURIComponent(lm.defendantResidenceAddr || lm.defendantOfficeAddr || "");
        return `
${importedRows(c, importsFor(c).filter(x => ["Plaintiff", "Defendant"].includes(x.group.role)))}
<div class="meta-box" style="font-size:.71rem;line-height:1.55;margin-bottom:6px"><div>👤 <strong>वादी (Plaintiff):</strong> ${esc(lm.plaintiffName || c.caseFiles?.find(f => f.fields.plaintiff)?.fields.plaintiff || "-")} ${lm.constitutedAttorney ? `• <strong>CA/POA:</strong> ${esc(lm.constitutedAttorney)}` : ""}</div><div>⚖️ <strong>प्रतिवादी (Defendant):</strong> ${esc(c.borrowerName)} ${mob ? `• 📞 ${esc(maskVal(mob))}` : ""} ${lm.defendantEmpId ? `• ID: <code>${esc(maskVal(lm.defendantEmpId))}</code>` : ""}</div><div>🏠 <strong>घर:</strong> ${esc(maskVal(lm.defendantResidenceAddr))}</div><div>🏢 <strong>ऑफिस / Employer:</strong> ${esc(maskVal(lm.defendantOfficeAddr || c.garnisheeEmployer))}</div><div>👨‍⚖️ <strong>वकील:</strong> ${esc(c.advocateName || "-")} ${advMob ? `(${esc(advMob)})` : ""} ${lm.advocateBarReg ? `• ${esc(lm.advocateBarReg)}` : ""} ${lm.advocateEmail ? `• ${esc(lm.advocateEmail)}` : ""}</div>
${c.oppositeAdvocate ? `<div>🧑‍⚖️ <strong>विरुद्ध वकील:</strong> ${esc(c.oppositeAdvocate)}</div>` : ""}
${lm.licenseNo ? `<div>📜 <strong>परवाना क्र.:</strong> ${esc(lm.licenseNo)}</div>` : ""}
</div><div class="row" style="gap:5px;flex-wrap:wrap">
${mob.length >= 10 ? `<button type="button" class="success xs" data-stop-open="1" data-ic-call="${esc(mob)}">📞 Call</button>` : ""}
${advMob.length >= 10 ? `<button type="button" class="teal xs" data-stop-open="1" data-ic-brief="${esc(c.id)}">📲 WA वकील</button>` : ""}
${mapAddr ? `<a href="https://www.google.com/maps/search/?api=1&query=${mapAddr}" target="_blank" rel="noopener" data-stop-open="1" class="pill-btn" style="text-decoration:none;font-size:.68rem">📍 Map</a>` : ""}
<button type="button" class="primary xs" data-stop-open="1" data-ic-dossier="${esc(c.id)}">✏️ Edit Parties</button><button type="button" class="warn xs" data-stop-open="1" data-ic-edit="${esc(c.id)}">🔗 Link Borrower</button></div>
`;
    }
    if (tab === "evidence" || tab === "risk") {
        const checks = buildCaseEvidenceChecks(c);
        const list = tab === "risk" ? checks.filter((x) => x.status !== "Matched") : checks;
        const badgeCls = (s) => s === "Matched" ? "paid" : (s === "Mismatch" ? "err" : "partial");
        return `
${tab === "evidence" ? importedRows(c) : ""}
<div class="row-between" style="margin-bottom:6px;gap:5px"><strong style="font-size:.74rem">${tab === "risk" ? `🚨 Risk & Error Scanner (${list.length} प्रलंबित)` : `🔍 Evidence Verification (${checks.length})`}</strong><button type="button" class="primary xs" data-stop-open="1" data-ic-cmp="${esc(c.id)}">⚖️ Compare Pages</button></div>
${list.length ? list.map((ck) => `
<div class="meta-box" style="margin-bottom:5px;padding:6px 8px;font-size:0.7rem;border-left:3px solid ${ck.status === "Matched" ? "var(--ok)" : ck.status === "Mismatch" ? "var(--err)" : "var(--warn)"};"><div class="row-between" style="gap:5px"><strong>${esc(ck.title)}</strong><span class="badge ${badgeCls(ck.status)}">${esc(ck.status)}</span></div><div class="muted" style="margin-top:2px">${esc(ck.summary)} <span style="color:var(--accent)">(${esc(ck.pages)})</span></div><div class="row" style="gap:4px;margin-top:5px;flex-wrap:wrap">
${ck.docSlot ? `<button type="button" class="xs" data-stop-open="1" data-cdoc-view="${esc(c.id)}|${esc(ck.docSlot)}">👁️ View Proof</button>` : ""}
<button type="button" class="success xs" data-stop-open="1" data-ev-act="${esc(c.id)}|${esc(ck.id)}|Matched">✅ Verify</button><button type="button" class="warn xs" data-stop-open="1" data-ev-act="${esc(c.id)}|${esc(ck.id)}|Review Required">🚩 Flag</button><button type="button" class="primary xs" data-stop-open="1" data-ev-fix="${esc(c.id)}|${esc(ck.id)}">✏️ Correct Value</button></div></div>`).join("") : `<div class="ok" style="font-size:.74rem;padding:8px 0">✅ सर्व पुरावे तपासले आहेत — कोणतीही त्रुटी प्रलंबित नाही.</div>`}
`;
    }
    if (tab === "timeline") {
        const lm = c.legalMeta || {};
        const items = [];
        if (c.loanDate)
            items.push({ date: c.loanDate, title: "कर्ज / वचनचिठ्ठी दिनांक", page: "प.32–33", slot: "promissory_note" });
        if (c.noticeDate)
            items.push({ date: c.noticeDate, title: "कायदेशीर नोटीस दिनांक", page: "प.37", slot: "demand_notice" });
        if (lm.challanDate)
            items.push({ date: lm.challanDate, title: `कोर्ट फी चलन (₹${(c.courtFeePaid || 0).toLocaleString("en-IN")})`, page: "प.44", slot: "court_fee_challan" });
        if (c.filingDate)
            items.push({ date: c.filingDate, title: "केस दाखल दिनांक", page: "प.5, 45", slot: "plaint" });
        if (c.nextHearingDate)
            items.push({ date: c.nextHearingDate, title: `पुढील सुनावणी (${c.stage})`, page: "सुनावणी" });
        for (const te of lm.timelineEvents || [])
            items.push({ date: te.date, title: `${te.type}: ${te.title}`, page: te.pageHint });
        items.sort((a, b) => a.date.localeCompare(b.date));
        return `
<div class="row-between" style="margin-bottom:6px"><strong style="font-size:.74rem">⏱️ Date Timeline (${items.length})</strong><button type="button" class="primary xs" data-stop-open="1" data-tl-add="${esc(c.id)}">➕ Add Event</button></div>
${!c.filingDate ? `<div class="warn-text" style="font-size:.69rem;margin-bottom:4px">⚠️ दाखल दिनांक: Pending (पुरावा आल्यावरच नोंदवा)</div>` : ""}
${items.length ? items.map((it) => `<div class="row-between" style="padding:5px 0;border-top:1px solid var(--border);font-size:.71rem"><div><strong>${esc(fmtDateShort(it.date))}</strong> • ${esc(it.title)} ${it.page ? `<span class="muted">(${esc(it.page)})</span>` : ""}</div>${it.slot ? `<button type="button" class="xs" data-stop-open="1" data-cdoc-view="${esc(c.id)}|${esc(it.slot)}">👁️ Proof</button>` : ""}</div>`).join("") : `<div class="muted" style="font-size:.71rem">अजून तारखा नोंदवलेल्या नाहीत.</div>`}
`;
    }
    if (tab === "assistant") {
        return `
<div class="meta-box" style="padding:7px 8px;font-size:.7rem;margin-bottom:6px"><div style="font-weight:800;margin-bottom:4px">🤖 PDF Search Assistant (फक्त वाचन • Read-Only)</div><div class="row" style="gap:4px;margin-bottom:5px;flex-wrap:wrap"><button type="button" class="xs" data-stop-open="1" data-qa-q="${esc(c.id)}|Form 10 kuthe aahe?">Form 10?</button><button type="button" class="xs" data-stop-open="1" data-qa-q="${esc(c.id)}|Vyaj kadhipasun magitle?">व्याज?</button><button type="button" class="xs" data-stop-open="1" data-qa-q="${esc(c.id)}|Pudhil hearing?">पुढील तारीख?</button><button type="button" class="xs" data-stop-open="1" data-qa-q="${esc(c.id)}|Challan kiti aahe?">चलन?</button></div><div class="row" style="gap:5px"><input type="text" data-stop-open="1" id="qaInp-${esc(c.id)}" placeholder="Roman Marathi / मराठी प्रश्न विचारा..." style="flex:1;font-size:.72rem" /><button type="button" class="primary xs" data-stop-open="1" data-qa-ask="${esc(c.id)}">🔍 Ask</button></div><div id="qaAns-${esc(c.id)}" style="margin-top:6px;font-size:.71rem"></div></div>
`;
    }
    if (tab === "reports") {
        return `
<div class="meta-box" style="padding:8px;font-size:.71rem"><div style="font-weight:800;margin-bottom:6px">🖨️ Reports & 11 Legal Document Generator</div><div class="row" style="gap:5px;flex-wrap:wrap"><button type="button" class="primary xs" data-stop-open="1" data-ic-draftgen="${esc(c.id)}">📝 11 Legal Drafts (Preview/PDF)</button><button type="button" class="success xs" data-stop-open="1" data-c-pdf="${esc(c.id)}">🖨️ Case History PDF</button><button type="button" class="teal xs" data-stop-open="1" data-ic-csv="${esc(c.id)}">📊 Export CSV</button><button type="button" class="warn xs" data-stop-open="1" data-cdoc-index="${esc(c.id)}">📑 Exhibit Index A4</button></div></div>
`;
    }
    if (tab === "backup") {
        const lm = c.legalMeta || {};
        return `
<div class="meta-box" style="padding:8px;font-size:.7rem;line-height:1.5"><div style="font-weight:800;margin-bottom:4px">🔐 Security, Masking & Rust WASM SHA-256 Backup</div><div>🛡️ <strong>SHA-256:</strong> <code style="word-break:break-all">${esc((lm.sha256Hash || "अजून तपासले नाही").slice(0, 32))}${lm.sha256Hash ? "..." : ""}</code></div><div>🕒 <strong>Last Verified:</strong> ${esc(lm.lastVerifiedAt ? lm.lastVerifiedAt.slice(0, 19).replace("T", " ") : "Pending")}</div><div class="row" style="gap:5px;margin-top:6px;flex-wrap:wrap"><button type="button" class="warn xs" data-stop-open="1" data-ic-mask="${esc(c.id)}">${maskSensitiveCaseView ? "👁️ Unmask" : "🙈 Mask Sensitive"}</button><button type="button" class="primary xs" data-stop-open="1" data-ic-sha="${esc(c.id)}">🛡️ Verify SHA-256</button><button type="button" class="success xs" data-stop-open="1" data-ic-bkp="${esc(c.id)}">💾 Backup JSON</button><label class="pill-btn" data-stop-open="1" style="cursor:pointer;font-size:.66rem;padding:3px 7px;margin:0">📂 Restore Preview<input type="file" accept=".json,application/json" data-ic-restore="${esc(c.id)}" style="display:none" /></label>
${c.cnr ? `<button type="button" class="teal xs" data-stop-open="1" data-ic-sync="${esc(c.id)}">🔄 eCourts Sync</button>` : ""}
</div></div>
`;
    }
    return `
${c.borrowerId
        ? `<button type="button" class="primary sm" style="width:100%;margin-bottom:7px" data-stop-open="1" data-ic-docs="${esc(c.borrowerId)}">📄 लिंक केलेल्या ग्राहकाची कागदपत्रे उघडा (Promissory Note / Form 10 / Cheque)</button>`
        : `<div class="muted" style="font-size:.72rem;margin-bottom:7px">ग्राहकाची कागदपत्रे थेट पाहण्यासाठी <strong>✏️ एडिट</strong> मधून ग्राहक लिंक करा.</div>`}
${renderCourtDocSlotsHtml(c)}
<div class="row" style="gap:6px;margin-top:7px"><button type="button" class="success xs" style="flex:1" data-stop-open="1" data-c-pdf="${esc(c.id)}">🖨️ केस अहवाल PDF</button><button type="button" class="warn xs" style="flex:1" data-stop-open="1" data-ic-edit="${esc(c.id)}">🔗 ग्राहक लिंक / एडिट</button></div>
`;
}
function renderCasesTabHtml() {
    const openCases = casesCache.filter((c) => !c.userClosed);
    const userClosedCount = casesCache.length - openCases.length;
    const totals = computeCasesPortfolioTotals(openCases);
    const openClaimPaise = openCases.reduce((acc, c) => acc + toPaise(c.decreePrincipal || c.claimAmount || 0), 0n);
    const awaitingCount = openCases.filter(isAwaitingNextDate).length;
    const closedCount = openCases.filter((c) => c.status !== "active").length;
    const filtered = getFilteredCases();
    const visibleCases = filtered.slice(0, casesVisibleLimit);
    const remainingCases = Math.max(0, filtered.length - visibleCases.length);
    const cardsHtml = visibleCases.length
        ? visibleCases.map((c, idx) => {
            const isOpen = expandedCaseId === c.id;
            const tab = isOpen ? expandedCaseTab : "summary";
            const vcUrl = extractVcUrl(c);
            const callNum = cleanMobile(c.mobile) || cleanMobile(c.advocateMobile);
            const ci = computeCourtInterestPaise(c.decreePrincipal || c.claimAmount || 0, c.courtInterestPct || 0, c.courtInterestStartDate);
            const grossP = ci.totalPaise + recoverableExpenses(c);
            const recP = toPaise(c.recoveredTotal || 0);
            const netP = grossP > recP ? grossP - recP : 0n;
            const prioBadge = c.priority === "urgent"
                ? `<span class="badge" style="background:rgba(239,68,68,.18);color:#f87171">• Urgent</span>`
                : c.priority === "high"
                    ? `<span class="badge" style="background:rgba(245,158,11,.18);color:#fbbf24">• High</span>`
                    : "";
            return `
<div class="case-b-card ${isOpen ? "is-open" : ""}" style="border-left:3px solid ${c.status === "closed" ? "#64748b" : isAwaitingNextDate(c) ? "#f87171" : "#60a5fa"} !important;"><div class="case-b-front" data-c-toggle="${esc(c.id)}"><div style="display:flex;align-items:center;justify-content:space-between;gap:6px"><div style="display:flex;align-items:center;gap:6px;min-width:0;flex:1"><span class="case-rank-num">#${idx + 1}</span><span class="case-party-name">${esc(c.borrowerName)}</span></div><div style="display:flex;align-items:center;gap:6px;flex:0 0 auto">
${callNum.length >= 10 ? `<button type="button" class="case-date-btn" style="padding:2px 8px!important" data-stop-open="1" data-ic-call="${esc(callNum)}">📞</button>` : ""}
<span style="color:#64748b;font-size:.85rem;letter-spacing:1px">${isOpen ? "▴" : "⋯"}</span></div></div>
${(c.caseNo || c.courtName || c.cnr) ? `<div class="case-docket-sub" data-stop-open="1" data-c-copy="${esc(c.cnr || c.caseNo || "")}" title="कॉपी करण्यासाठी टॅप करा">${esc([c.caseNo || c.cnr, c.courtName].filter(Boolean).join(" • "))}</div>` : ""}
<div class="case-pills-row">
${prioBadge}
${(() => {
                const lm = resolveCaseLicense(c);
                if (lm.status === "exact")
                    return `<button type="button" class="case-mini-pill p-lic" data-stop-open="1" data-c-lic="${esc(c.id)}">🪪 ${esc(lm.resolved)}</button>${lm.sec13Alert ? `<button type="button" class="case-mini-pill" data-stop-open="1" data-c-lic="${esc(c.id)}" style="color:#fbbf24!important;border-color:rgba(251,191,36,.45)!important" title="${esc(lm.sec13Alert)}">⚠️ Sec 13</button>` : ""}`;
                if (lm.status === "autocorrect")
                    return `<button type="button" class="case-mini-pill p-lic" data-stop-open="1" data-c-lic="${esc(c.id)}" style="color:#34d399!important;border-color:rgba(52,211,153,.45)!important" title="ऑटो-करेक्ट (${esc(lm.raw)} → ${esc(lm.resolved)})">🪪 ${esc(lm.resolved)} ✨</button>${lm.sec13Alert ? `<button type="button" class="case-mini-pill" data-stop-open="1" data-c-lic="${esc(c.id)}" style="color:#fbbf24!important;border-color:rgba(251,191,36,.45)!important" title="${esc(lm.sec13Alert)}">⚠️ Sec 13</button>` : ""}`;
                if (lm.status === "alert")
                    return `<button type="button" class="case-mini-pill" data-stop-open="1" data-c-lic="${esc(c.id)}" style="color:#fca5a5!important;border-color:rgba(248,113,113,.55)!important;background:rgba(239,68,68,.15)!important" title="५०% पेक्षा जास्त फरक — तपासा">⚠️ ${esc(lm.raw)}?</button>`;
                return `<button type="button" class="case-mini-pill p-lic-empty" data-stop-open="1" data-c-lic="${esc(c.id)}">🪪 + परवाना क्र.</button>`;
            })()}
<span class="case-mini-pill p-type">${esc(CASE_TYPE_LABELS[c.caseType] || c.caseType)}</span>
${c.status === "closed" ? `<span class="case-mini-pill">निकाली</span>` : ""}${isCaseWithdrawn(c) ? `<span class="case-mini-pill" style="color:#fbbf24!important">🚫 मागे</span>` : ""}${getCaseRecoveryAmt(c) > 0 ? `<span class="case-mini-pill" style="color:#34d399!important">🟢 ${esc(fmtInr(getCaseRecoveryAmt(c)))}</span>` : ""}${casesFilter === "missing" ? getMissingCaseFields(c).map((m) => `<span class="case-mini-pill" style="color:#fca5a5!important">⚠ ${esc(m)}</span>`).join("") : ""}
${(() => { const dc = (c.courtDocs?.length || 0) + importsFor(c).length; return dc > 0 ? `<span class="case-mini-pill" style="color:#60a5fa!important;border-color:rgba(96,165,250,.32)!important">📄 ${dc}</span>` : ""; })()}
${c.borrowerId ? `<span class="case-mini-pill" style="color:#34d399!important;border-color:rgba(52,211,153,.3)!important">🤝 लिंक</span>` : ""}
${vcUrl ? `<a href="${esc(vcUrl)}" target="_blank" rel="noopener" data-stop-open="1" class="case-mini-pill" style="color:#60a5fa!important;border-color:rgba(96,165,250,.38)!important">VC</a>` : ""}
</div><div class="case-kpi-3"><div><div class="k3-lbl">दावा / डिक्री</div><span class="k3-val">${esc(formatPaiseInr(toPaise(c.decreePrincipal || c.claimAmount || 0)))}</span></div><div><div class="k3-lbl">${c.courtInterestPct ? "कोर्ट व्याज" : "सध्याची स्टेज"}</div><span class="k3-val" title="${esc(c.stage)}">${c.courtInterestPct ? `${esc(c.courtInterestPct)}% p.a.` : esc(c.stage || "-")}</span></div><div><div class="k3-lbl">एकूण बाकी</div><span class="k3-val" style="color:${netP > 0n ? "#f87171" : "#e2e8f0"}!important;">${esc(formatPaiseInr(netP))}</span></div></div><div class="case-foot-row"><div style="font-size:.68rem;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${formatHearingBadge(c.nextHearingDate, c.status)}</div><div style="display:flex;align-items:center;gap:5px;flex:0 0 auto">
${callNum.length >= 10 ? `<button type="button" class="case-wa-btn" data-stop-open="1" data-c-wa="${esc(c.id)}" title="WhatsApp सुनावणी रिमाइंडर">💬</button>` : ""}
<button type="button" class="case-date-btn" data-stop-open="1" data-c-userclose="${esc(c.id)}" style="${c.userClosed ? "color:#34d399!important;border-color:rgba(52,211,153,.45)!important" : "color:#f87171!important;border-color:rgba(248,113,113,.38)!important"}">${c.userClosed ? "🔓 उघडा" : "🔒 बंद"}</button><button type="button" class="case-date-btn" data-stop-open="1" data-c-hear="${esc(c.id)}">📅 तारीख</button></div></div>${renderCaseCardQuickActionsHtml(c)}</div>
${isOpen ? `
<div class="case-b-drawer"><div class="case-inner-tabs"><button type="button" class="case-itab ${tab === "summary" ? "is-active" : ""}" data-stop-open="1" data-ic-tab="summary"><span>📋</span><span>सारांश</span></button><button type="button" class="case-itab ${tab === "docs" ? "is-active" : ""}" data-stop-open="1" data-ic-tab="docs"><span>📄</span><span>कागदपत्रे</span></button><button type="button" class="case-itab ${tab === "vasuli" ? "is-active" : ""}" data-stop-open="1" data-ic-tab="vasuli"><span>💰</span><span>वसुली</span></button><button type="button" class="case-itab ${tab === "finance" ? "is-active" : ""}" data-stop-open="1" data-ic-tab="finance"><span>💰</span><span>हिशोब</span></button><button type="button" class="case-itab ${tab === "hearings" ? "is-active" : ""}" data-stop-open="1" data-ic-tab="hearings"><span>📅</span><span>तारखा</span></button><button type="button" class="case-itab ${showMoreCaseTabs || !["summary", "docs", "vasuli", "finance", "hearings"].includes(tab) ? "is-active" : ""}" data-stop-open="1" data-ic-more="1"><span>⋯</span><span>More ▾</span></button></div>
${showMoreCaseTabs || !["summary", "docs", "vasuli", "finance", "hearings"].includes(tab) ? `
<div class="pill-strip" data-stop-open="1" style="margin:4px 0 6px;padding:4px;background:rgba(148,163,184,.08);border-radius:8px"><button type="button" class="pill-btn ${tab === "parties" ? "active" : ""}" data-stop-open="1" data-ic-tab="parties">👥 02 Parties</button><button type="button" class="pill-btn ${tab === "evidence" ? "active" : ""}" data-stop-open="1" data-ic-tab="evidence">🔍 04 Evidence</button><button type="button" class="pill-btn ${tab === "timeline" ? "active" : ""}" data-stop-open="1" data-ic-tab="timeline">⏱️ 06 Timeline</button><button type="button" class="pill-btn ${tab === "stages" ? "active" : ""}" data-stop-open="1" data-ic-tab="stages">⚖️ 08-09 Orders/Recovery</button><button type="button" class="pill-btn ${tab === "risk" ? "active" : ""}" data-stop-open="1" data-ic-tab="risk">🚨 10 Risk Audit</button><button type="button" class="pill-btn ${tab === "assistant" ? "active" : ""}" data-stop-open="1" data-ic-tab="assistant">🤖 11 Assistant</button><button type="button" class="pill-btn ${tab === "reports" ? "active" : ""}" data-stop-open="1" data-ic-tab="reports">🖨️ 12 Reports</button><button type="button" class="pill-btn ${tab === "backup" ? "active" : ""}" data-stop-open="1" data-ic-tab="backup">🔐 13 Backup</button></div>
` : ""}
<div class="case-inner-pane">${renderExpandedCasePaneHtml(c, tab)}</div><div style="margin-top:8px;padding-top:6px;border-top:1px solid var(--border);display:flex;justify-content:space-between;gap:6px"><button type="button" class="xs" data-stop-open="1" data-c-collapse="${esc(c.id)}" style="flex:1">▴ कार्ड बंद करा</button><button type="button" class="xs" data-stop-open="1" data-c-top="1">⬆️ वर जा</button></div></div>
` : ""}
</div>
`;
        }).join("")
        : `<div class="muted" style="text-align:center;padding:24px">या फिल्टरमध्ये कोणतीही केस नाही. वरच्या <strong>➕ नवीन</strong> किंवा <strong>🔄 अपलोड/Sync</strong> टॅबमधून केसेस जोडा.</div>`;
    return `
${renderNextHearingStripHtml(casesCache)}<div class="lf-collapsible-dash">${(() => { const _allT = computeCasesPortfolioTotals(casesCache); const _fullClaimPaise = casesCache.filter((c) => !c.duplicateOf).reduce((s, c) => s + toPaise(getEffectivePrincipal(c)), 0n); return renderExecutiveKpiGridHtml({ totalCount: casesCache.filter((c) => !c.userClosed).length, activeCount: totals.activeCount, closedAccountsCount: casesCache.filter((c) => Boolean(c.userClosed)).length, claimText: formatPaiseInr(_fullClaimPaise), recoveredText: formatPaiseInr(_allT.recoveredPaise), claimPaise: _fullClaimPaise, recoveredPaise: _allT.recoveredPaise, activeFilter: casesFilter }); })()}${renderMonthlyAndCourtStripHtml(casesCache)}<div class="cases-action-row"><button type="button" class="cases-act-pdf" id="ccFiles">📄 Smart PDF</button><button type="button" class="cases-act-cause" id="ccPoaVaultBtn" style="border-color:rgba(56,189,248,.45)!important;color:#38bdf8!important;background:rgba(56,189,248,.14)!important">📜 POA</button><button type="button" class="cases-act-cause" id="ccBooksBtn" style="border-color:rgba(96,165,250,.45)!important;color:#93c5fd!important;background:rgba(59,130,246,.14)!important">📚 Books</button>${(() => { const u = getUrgentLicenseAlerts().length; return `<button type="button" class="cases-act-cause" id="ccLicVaultBtn" style="border-color:rgba(52,211,153,.45)!important;color:#34d399!important;background:rgba(16,185,129,.12)!important">🪪 परवाना${u ? ` <span style="color:#f87171">(${u})</span>` : ""}</button>`; })()}<button type="button" class="cases-act-cause" id="ccQuickCauseBtn">☰ कॉज</button><button type="button" class="cases-act-cause" id="ccProHubBtn">🚀 Pro</button></div>${(() => { const u = getUrgentLicenseAlerts(); if (!u.length)
        return ""; return `<div id="ccLicUrgentBar" style="cursor:pointer;margin:0 0 7px;padding:7px 10px;border-radius:10px;background:rgba(239,68,68,.12);border:1px solid rgba(248,113,113,.4);font-size:.71rem;display:flex;justify-content:space-between;align-items:center;gap:6px"><span style="color:#fca5a5;font-weight:700">🪪 ${esc(u[0].lic.licenseNo)}: ${esc(u[0].badge.text)}${u.length > 1 ? ` (+${u.length - 1})` : ""}</span><span style="color:#60a5fa;font-weight:800;white-space:nowrap">तपासा ›</span></div>`; })()}</div><div class="cases-sticky-bar"><div class="cases-search-pill"><span style="color:#64748b;font-size:.82rem;flex:0 0 auto">🔍</span><input type="text" id="ccSearchInp" value="${esc(casesSearch)}" placeholder="केस, नाव, CNR, कोर्ट किंवा वकील शोधा..." />
${casesSearch ? `<button type="button" id="ccSearchClr" class="cases-sort-inline" style="border-left:none!important;padding:0 6px!important">✕</button>` : ""}
<button type="button" id="ccSortBtn" class="cases-sort-inline ${casesSort !== "date" ? "active" : ""}">⇅ ${casesSort === "date" ? "तारीख" : casesSort === "claim" ? "दावा" : "नाव"}</button></div><div class="cases-filter-strip"><button type="button" class="cases-f-pill ${casesFilter === "all" ? "active" : ""}" data-cf="all">सर्व <span class="cases-f-cnt">${openCases.length}</span></button><button type="button" class="cases-f-pill ${casesFilter === "active" ? "active" : ""}" data-cf="active"><span class="cases-dot" style="background:#34d399"></span>चालू <span class="cases-f-cnt">${totals.activeCount}</span></button><button type="button" class="cases-f-pill ${casesFilter === "upcoming7" ? "active" : ""}" data-cf="upcoming7">७ दिवस <span class="cases-f-cnt">${totals.upcoming7Count}</span></button><button type="button" class="cases-f-pill ${casesFilter === "awaiting" ? "active" : ""}" data-cf="awaiting"><span class="cases-dot" style="background:#f87171"></span>प्रलंबित <span class="cases-f-cnt">${awaitingCount}</span></button><button type="button" class="cases-f-pill ${casesFilter === "ni138" ? "active" : ""}" data-cf="ni138">138 चेक</button><button type="button" class="cases-f-pill ${casesFilter === "closed" ? "active" : ""}" data-cf="closed">निकाली <span class="cases-f-cnt">${closedCount}</span></button>${(() => { const uc = casesCache.filter((x) => x.userClosed).length; return `<button type="button" class="cases-f-pill ${casesFilter === "userClosed" ? "active" : ""}" data-cf="userClosed" style="${casesFilter === "userClosed" ? "" : "border-color:rgba(248,113,113,.38)!important;color:#fca5a5!important"}">🔒 बंद खाते <span class="cases-f-cnt">${uc}</span></button>`; })()}</div></div>
${(() => {
        const miss = openCases.filter((x) => getMissingCaseFields(x).length > 0);
        const mBar = miss.length ? `<div class="meta-box" style="margin-bottom:6px;border-left:3px solid #f87171;font-size:.72rem"><div class="row-between"><span>⚠️ <strong>अपूर्ण तपशील:</strong> ${miss.length} केसेस</span><div class="row" style="gap:4px"><button type="button" class="warn xs" id="ccBulkMissBtn">⚡ बल्क भरा</button><button type="button" class="${casesFilter === "missing" ? "primary" : "danger"} xs" data-cf="${casesFilter === "missing" ? "all" : "missing"}">${casesFilter === "missing" ? "✕ सर्व" : "📋 यादी"}</button></div></div></div>` : "";
        const dg = getCachedDupGroups();
        const dBar = dg.length ? `<div class="meta-box" style="margin-bottom:6px;border-left:3px solid var(--warn);font-size:.72rem"><strong>👥 डुप्लिकेट नोंदी (${dg.length})</strong>${dg.map((g, gi) => `<div class="row-between" style="gap:4px;margin-top:4px;flex-wrap:wrap"><span>• <b>${esc(g[0].borrowerName)}</b> (${g.length})</span><div class="row" style="gap:4px"><button type="button" class="success xs" data-dup-ok="${gi}">✅ बरोबर</button><button type="button" class="danger xs" data-dup-wrong="${gi}">❌ चुकीचे</button><button type="button" class="primary xs" data-dup-merge="${gi}">🔗 मर्ज</button></div></div>`).join("")}</div>` : "";
        return mBar + dBar;
    })()}
<div id="ccCardsHost">${cardsHtml}${remainingCases > 0 ? `<button type="button" id="ccLoadMoreBtn" class="btn-outline" style="width:100%;margin:10px 0 18px;padding:10px;font-weight:700">⬇ आणखी केसेस दाखवा (${remainingCases} बाकी)</button>` : ""}</div>
`;
}
function renderCalendarTabHtml() {
    const activeCases = sortActiveCases(casesCache.filter((c) => c.status === "active"));
    const overdue = activeCases.filter((c) => { const d = diffDaysFromToday(c.nextHearingDate || ""); return d !== null && d < 0; });
    const upcoming = activeCases.filter((c) => { const d = diffDaysFromToday(c.nextHearingDate || ""); return d !== null && d >= 0; });
    const noDate = activeCases.filter((c) => !c.nextHearingDate);
    const rowHtml = (c) => {
        const vc = extractVcUrl(c);
        return `
<div class="meta-box" data-c-open="${esc(c.id)}" style="margin-bottom:6px;padding:8px 10px;cursor:pointer"><div class="row-between" style="gap:6px"><strong style="font-size:.84rem">⚖️ ${esc(c.borrowerName)}</strong><span style="font-size:.74rem">${formatHearingBadge(c.nextHearingDate, c.status)}</span></div><div class="muted" style="font-size:.7rem;margin-top:2px">${esc(c.caseNo || c.cnr || "-")} • ${esc(c.courtName || "-")} • ${esc(c.stage)}</div><div class="row" style="gap:6px;margin-top:5px"><button type="button" class="primary xs" data-stop-open="1" data-c-hear="${esc(c.id)}">📅 तारीख अपडेट</button>
${vc ? `<a href="${esc(vc)}" target="_blank" rel="noopener" data-stop-open="1" class="pill-btn active" style="text-decoration:none;font-size:.68rem;padding:3px 8px">🎥 VC जॉईन</a>` : ""}
</div></div>
`;
    };
    return `
<div class="row" style="gap:6px;margin-bottom:10px;flex-wrap:wrap"><button type="button" class="success sm" style="flex:1" id="calWaBtn">📤 WhatsApp कॉज लिस्ट</button><button type="button" class="primary sm" style="flex:1" id="calIcsBtn">📆 .ics कॅलेंडर Export</button></div>
${overdue.length ? `<h4 style="margin:6px 0;color:var(--danger);font-size:.82rem">⚠️ तारीख उलटली / अपडेट प्रलंबित (${overdue.length})</h4>${overdue.map(rowHtml).join("")}` : ""}
<h4 style="margin:8px 0 6px;color:var(--ok);font-size:.82rem">📅 आगामी सुनावण्या (${upcoming.length})</h4>
${upcoming.length ? upcoming.map(rowHtml).join("") : `<div class="muted" style="font-size:.76rem;padding:8px 0">आगामी सुनावण्या नोंदवलेल्या नाहीत.</div>`}
${noDate.length ? `<h4 style="margin:10px 0 6px;color:var(--warn);font-size:.82rem">⏳ तारीख नसलेल्या चालू केसेस (${noDate.length})</h4>${noDate.map(rowHtml).join("")}` : ""}
`;
}
function renderReportsTabHtml() {
    const actCount = casesCache.filter((c) => c.status === "active").length;
    const clsCount = casesCache.filter((c) => c.status !== "active").length;
    return `
<div class="meta-box" style="padding:11px;margin-bottom:8px;border-left:3px solid #60a5fa"><div style="font-weight:900;font-size:.88rem;margin-bottom:4px">📚 वैधानिक वह्या (Statutory Books)</div><div class="muted" style="font-size:.72rem;margin-bottom:8px">Cash Book • Ledger Book • Balance Book (Form No. 13) • Form No. 10 (Color / B&W) — ग्राहक निवडा व मॅन्युअल एडिट करा.</div><div class="grid-2" style="gap:6px"><button type="button" class="primary sm" data-open-book="cash">📒 Cash Book</button><button type="button" class="primary sm" data-open-book="ledger">📖 Ledger Book</button><button type="button" class="success sm" data-open-book="balance">⚖️ Balance Book (13)</button><button type="button" class="warn sm" data-open-book="form10">📄 Form No. 10</button></div></div><div class="meta-box" style="padding:11px;margin-bottom:8px"><div style="font-weight:900;font-size:.88rem;margin-bottom:4px">🖨️ दोन-विभाग संपूर्ण यादी PDF (तुमच्या सूचनेनुसार)</div><div class="muted" style="font-size:.74rem;margin-bottom:8px">एकाच A4 Landscape PDF मध्ये <strong>आधी सर्व चालू केसेस (${actCount})</strong> पुढच्या तारखेनुसार क्रमाने आणि खाली वेगळ्या विभागात <strong>निकाली / Judgment केसेस (${clsCount})</strong> निकालाच्या तारखेसह येतील.</div><button type="button" class="warn" style="width:100%" id="repPdfBothBtn">🖨️ संपूर्ण यादी PDF (चालू + निकाली)</button></div><div class="grid-2" style="gap:6px;margin-bottom:8px"><button type="button" class="primary sm" id="repPdfActiveBtn">🟢 फक्त चालू केसेस PDF (${actCount})</button><button type="button" class="sm" id="repPdfClosedBtn">⚖️ फक्त निकाली केसेस PDF (${clsCount})</button></div><div class="meta-box" style="padding:11px"><div style="font-weight:900;font-size:.86rem;margin-bottom:4px">📊 Excel / CSV बॅकअप</div><div class="muted" style="font-size:.73rem;margin-bottom:8px">सर्व केसेस (चालू आधी, नंतर निकाली) Excel मध्ये उघडण्यासाठी CSV फाईल डाऊनलोड करा.</div><button type="button" class="success sm" style="width:100%" id="repCsvBtn">📥 Excel / CSV डाऊनलोड करा</button></div>
`;
}
const CASES_OS_TITANIUM_CSS = `
~W.cases-os-shell{position:fixed~I;inset:0~I;z-index:60~I;background-~C0a0c10~I;background-image:radial-gradient(ellipse at 50% 0%,~G.11) 0%,#0a0c10 54%)~I;~Cf1f5f9~I;~X~I;~V~I;~O~I;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif~I;-webkit-font-smoothing:antialiased~I}
~W .cases-os-header{~X~I;~A~I;~Jspace-between~I;gap:8px~I;~P8px 12px~I;~B#0a0c10~I;border-bottom:1px solid ~R.07)~I;flex-shrink:0~I}
~W .cos-back-btn{width:32px~I;height:32px~I;~H32px~I;~P0~I;~D999px~I;~B~R.06)~I;~E~R.12)~I;~Ce2e8f0~I;~S1.05rem~I;line-height:1~I;display:inline-flex~I;~A~I;~Jcenter~I;flex:0 0 32px~I;~M0~I}
~W .cos-title-wrap{flex:1~I;min-width:0~I;text-align:center~I}
~W .cos-title{~S.92rem~I;~F800~I;~Cf8fafc~I;letter-spacing:-0.01em~I;~N~I;~O~I;~T~I}
~W .cos-new-btn{flex:0 0 auto~I;width:auto~I;~H30px~I;~P5px 12px~I;~M0~I;~D999px~I;~Blinear-gradient(135deg,#22c55e,#10b981)~I;~Ergba(110,231,183,.45)~I;~Cffffff~I;~S.73rem~I;~F800~I;box-shadow:0 3px 12px rgba(16,185,129,.28)~I;~N~I}
~W .cases-os-body{flex:1~I;overflow-y:auto~I;~P8px 10px 84px~I;max-width:760px~I;width:100%~I;~M0 auto~I;~K~I}
~W .cases-kpi-grid{display:grid~I;grid-template-columns:repeat(4,minmax(0,1fr))~I;gap:6px~I;~M0 0 7px~I}
~W .cases-kpi-tile{~Blinear-gradient(180deg,~R.055) 0%,rgba(20,24,33,.95) 100%)~I;~E~R.09)~I;~D11px~I;~P6px 4px~I;text-align:center~I;font-variant-numeric:tabular-nums~I;box-shadow:inset 0 1px 0 ~R.06)~I;min-width:0~I}
~W .cases-kpi-tile.k-claim{~L~G.34)~I;~Blinear-gradient(180deg,~G.12) 0%,rgba(17,22,34,.96) 100%)~I}
~W .cases-kpi-lbl{~S.58rem~I;~C94a3b8~I;~F600~I;~U2px~I;~N~I;~O~I;~T~I}
~W .cases-kpi-val{display:block~I;~S.88rem~I;~F800~I;line-height:1.15~I;~N~I;~O~I;~T~I}
~W .cases-kpi-val.v-green{~C34d399~I}
~W .cases-kpi-val.v-white{~Cf8fafc~I}
~W .cases-kpi-val.v-blue{~C60a5fa~I;~S.75rem~I}
~W .cases-kpi-val.v-muted{~Ccbd5e1~I;~S.75rem~I}
~W .cases-action-row{~X~I;gap:7px~I;~A~I;~M0 0 7px~I}
~W .cases-act-pdf{flex:1.5~I;min-width:0~I;width:auto~I;~H35px~I;~M0~I;~P6px 11px~I;~D999px~I;~Blinear-gradient(135deg,#10b981,#059669)~I;~Ergba(110,231,183,.4)~I;~Cffffff~I;~S.73rem~I;~F800~I;box-shadow:0 3px 12px rgba(16,185,129,.24)~I;~N~I;~O~I;~T~I}
~W .cases-act-cause{flex:.9~I;min-width:0~I;width:auto~I;~H35px~I;~M0~I;~P6px 10px~I;~D999px~I;~B~R.06)~I;~E~R.12)~I;~Ce2e8f0~I;~S.73rem~I;~F700~I;~N~I}
~W .cases-sticky-bar{position:sticky~I;top:-8px~I;z-index:12~I;~Brgba(10,12,16,.96)~I;~P4px 0 6px~I;~M0 0 6px~I}
~W .cases-search-pill{~X~I;~A~I;gap:6px~I;~Brgba(20,24,33,.95)~I;~E~R.1)~I;~D999px~I;~P2px 5px 2px 11px~I;height:36px~I;~M0 0 6px~I;~K~I}
~W .cases-search-pill input{flex:1 1 auto~I;min-width:0~I;width:auto~I;height:30px~I;~H30px~I;~M0~I;~P0 4px~I;~Btransparent~I;border:none~I;box-shadow:none~I;~Cf8fafc~I;~S.74rem~I;outline:none~I}
~W .cases-search-pill input::placeholder{~C64748b~I}
~W .cases-sort-inline{flex:0 0 auto~I;width:auto~I;~H26px~I;height:26px~I;~M0~I;~P0 8px~I;~D999px~I;~B~R.05)~I;border:none~I;border-left:1px solid ~R.12)~I;~Ccbd5e1~I;~S.66rem~I;~F700~I;~N~I}
~W .cases-sort-inline.active{~C60a5fa~I}
~W .cases-filter-strip{~X~I;flex-wrap:nowrap~I;overflow-x:auto~I;gap:5px~I;~P0~I;~M0~I;scrollbar-width:none~I;-webkit-overflow-scrolling:touch~I}
~W .cases-filter-strip::-webkit-scrollbar{display:none~I}
~W .cases-f-pill{flex:0 0 auto~I;width:auto~I;~H28px~I;~M0~I;~P3px 9px~I;~D999px~I;~B~R.05)~I;~E~R.1)~I;~Ccbd5e1~I;~S.68rem~I;~F700~I;~N~I;display:inline-flex~I;~A~I;gap:4px~I}
~W .cases-f-pill.active{~B#f8fafc~I;~C0a0c10~I;border-~Cf8fafc~I}
~W .cases-f-cnt{display:inline-flex~I;~A~I;~Jcenter~I;min-width:17px~I;height:16px~I;~P0 4px~I;~D999px~I;~S.6rem~I;~F800~I;~B~R.1)~I;~C94a3b8~I}
~W .cases-f-pill.active .cases-f-cnt{~B#e2e8f0~I;~C0f172a~I}
~W .cases-dot{width:6px~I;height:6px~I;~D999px~I;display:inline-block~I}
~W .case-b-card{~Blinear-gradient(180deg,rgba(26,31,44,.95) 0%,rgba(16,20,29,.98) 100%)~I;~E~R.09)~I;~D14px~I;~P9px 11px~I;~M0 0 8px~I;box-shadow:0 4px 14px rgba(0,0,0,.32),inset 0 1px 0 ~R.05)~I;position:relative~I;~O~I}
~W .case-b-card.is-open{~L~G.38)~I}
~W .case-b-front{~P0~I;~M0~I;~Y~I}
~W .case-rank-num{~S.72rem~I;~F700~I;~C64748b~I;flex:0 0 auto~I}
~W .case-party-name{~S.86rem~I;~F700~I;~Cf8fafc~I;~N~I;~O~I;~T~I}
~W .case-docket-sub{~S.64rem~I;~F500~I;~C94a3b8~I;~M2px 0 0~I;line-height:1.25~I;~N~I;~O~I;~T~I;~Y~I}
~W .case-pills-row{~X~I;flex-wrap:nowrap~I;overflow-x:auto~I;gap:4px~I;~M5px 0 0~I;scrollbar-width:none~I}
~W .case-pills-row::-webkit-scrollbar{display:none~I}
~W .case-mini-pill{flex:0 0 auto~I;~N~I;~S.6rem~I;~F700~I;~P2px 7px~I;~D999px~I;~B~R.05)~I;~E~R.1)~I;~Ccbd5e1~I;text-decoration:none~I;~H0~I;~M0~I;line-height:1.3~I}
~W .case-mini-pill.p-type{~Brgba(59,130,246,.14)~I;~L~G.38)~I;~C93c5fd~I}
~W .case-mini-pill.p-lic{~Brgba(245,158,11,.14)~I;~Lrgba(251,191,36,.42)~I;~Cfbbf24~I;~Y~I}
~W .case-mini-pill.p-lic-empty{~B~R.03)~I;border:1px dashed rgba(251,191,36,.35)~I;~Ccbd5e1~I;~Y~I}
~W .case-kpi-3{display:grid~I;grid-template-columns:minmax(0,.85fr) minmax(0,1.5fr) minmax(0,.85fr)~I;gap:0~I;~M6px 0 5px~I;~P5px 0~I;~Btransparent~I;border:none~I;border-top:1px solid ~R.07)~I;border-bottom:1px solid ~R.07)~I;~D0~I;font-variant-numeric:tabular-nums~I}
~W .case-kpi-3>div{~P0 5px~I;text-align:center~I;min-width:0~I}
~W .case-kpi-3>div:first-child{text-align:left~I;padding-left:0~I}
~W .case-kpi-3>div:last-child{text-align:right~I;padding-right:0~I}
~W .case-kpi-3>div+div{border-left:1px solid ~R.08)~I}
~W .case-kpi-3 .k3-lbl{~S.56rem~I;~C64748b~I;~F600~I;~U1px~I}
~W .case-kpi-3 .k3-val{display:block~I;~S.72rem~I;~F700~I;~Ce2e8f0~I;~N~I;~O~I;~T~I}
~W .case-foot-row{~X~I;~A~I;~Jspace-between~I;gap:6px~I;~M0~I}
~W .case-date-btn{flex:0 0 auto~I;width:auto~I;~H25px~I;~M0~I;~P2px 10px~I;~D999px~I;~Brgba(16,185,129,.14)~I;~Ergba(52,211,153,.42)~I;~C34d399~I;~S.66rem~I;~F700~I;~N~I}
~W .case-wa-btn{flex:0 0 auto~I;width:auto~I;~H25px~I;~M0~I;~P2px 8px~I;~D999px~I;~Brgba(34,197,94,.12)~I;~Ergba(74,222,128,.35)~I;~C4ade80~I;~S.66rem~I;~F700~I;~N~I}
~W .case-b-drawer{margin-top:8px~I;~P8px 0 0~I;~Btransparent~I;border-top:1px solid ~R.08)~I}
~W .case-inner-tabs{display:grid~I;grid-template-columns:repeat(5,1fr)~I;gap:4px~I;~Brgba(10,12,16,.75)~I;~P4px~I;~D11px~I;~E~R.08)~I;~U7px~I}
~W .case-itab{~P4px 2px~I;~H32px~I;~M0~I;~D8px~I;~Etransparent~I;~Btransparent~I;~C94a3b8~I;~S.62rem~I;~F700~I;~X~I;~V~I;~A~I;~Jcenter~I;gap:1px~I}
~W .case-itab.is-active{~B~G.18)~I;~C93c5fd~I;~L~G.35)~I}
~W .cases-os-dock{position:fixed~I;bottom:8px~I;left:50%~I;transform:translateX(-50%)~I;width:calc(100% - 20px)~I;max-width:460px~I;z-index:62~I;display:grid~I;grid-template-columns:repeat(5,1fr)~I;gap:2px~I;~P4px 5px~I;~D24px~I;~Brgba(16,20,30,.92)~I;~E~R.12)~I;box-shadow:0 10px 28px rgba(0,0,0,.6),inset 0 1px 0 ~R.08)~I}
~W .cases-dock-tab{~X~I;~V~I;~A~I;~Jcenter~I;gap:1px~I;~P5px 2px~I;~H42px~I;~M0~I;border:none~I;~D18px~I;~Btransparent~I;~C94a3b8~I;~S.6rem~I;~F700~I;~Y~I;~Zbackground .15s,color .15s~I}
~W .cases-dock-tab .dk-ico{~S.9rem~I;line-height:1~I}
@media print{~W,#bkW{display:none~I;visibility:hidden~I}}~W .case-b-card{contain:layout style paint~I}~W .cases-dock-tab.active{~B~G.18)~I;~C60a5fa~I;box-shadow:inset 0 1px 0 ~G.35)~I}
`.replace(/~([A-Z])/g, (_, k) => ({ W: "#courtCasesWorkspace", I: "!important", R: "rgba(255,255,255,", B: "background:", D: "border-radius:", F: "font-weight:", S: "font-size:", P: "padding:", E: "border:1px solid ", A: "align-items:center", X: "display:flex", J: "justify-content:", N: "white-space:nowrap", O: "overflow:hidden", T: "text-overflow:ellipsis", M: "margin:", C: "color:#", H: "min-height:", L: "border-color:", G: "rgba(96,165,250,", K: "box-sizing:border-box", V: "flex-direction:column", U: "margin-bottom:", Y: "cursor:pointer", Z: "transition:" }[k]));
let refreshTicket = 0;
function closeCourtCasesWorkspace() {
    refreshTicket++;
    const el = document.getElementById("courtCasesWorkspace");
    if (el)
        el.remove();
    workspaceUid = "";
    casesCache = [];
    linkedCopies = [];
    _dupCacheRef = _filtRef = _totRef = null;
    _dupCacheVal = [];
    _filtOut = [];
    _totOut = null;
    _filtKey = casesSearch = "";
    casesVisibleLimit = 40;
    if (casesSearchDebounceTimer)
        clearTimeout(casesSearchDebounceTimer);
    casesSearchDebounceTimer = null;
    selectedCaseId = null;
    expandedCaseId = null;
    expandedCaseTab = "summary";
    showMoreCaseTabs = false;
    savedCasesScrollY = 0;
    maskSensitiveCaseView = false;
    casesSort = "date";
}
let _licSyncedUid = "";
export function resetWorkspaceSession() {
    closeCourtCasesWorkspace();
    resetLicenseSession();
    sharedCaseSearchIndex.clear();
    _licSyncedUid = "";
}
async function refreshWorkspace(redraw = true, initial) {
    if (workspaceUid && _licSyncedUid !== workspaceUid) {
        _licSyncedUid = workspaceUid;
        const session = getState().user;
        void syncLicensesFromCloud(workspaceUid).then(() => { if (session === getState().user && workspaceUid && document.getElementById("courtCasesWorkspace"))
            renderWorkspaceDom(false); });
    }
    const ticket = ++refreshTicket;
    if (!workspaceUid)
        return;
    const owner = getState().user;
    const uid = workspaceUid;
    const current = () => ticket === refreshTicket && owner === getState().user && workspaceUid === uid && !isDemoSandboxActive();
    const cases = initial || await listCourtCases(uid);
    if (!current())
        return;
    if (!initial)
        window.dispatchEvent(new CustomEvent("cases-loaded", { detail: { rows: cases, user: owner } }));
    const visible = cases.filter(c => !c.duplicateOf);
    const groups = await reviewDuplicateGroups(visible, current);
    if (!groups || !current())
        return;
    linkedCopies = cases.filter(c => c.duplicateOf);
    casesCache = _dupCacheRef = visible;
    _dupCacheVal = groups;
    if (redraw)
        renderWorkspaceDom();
    void loadVaultLockConfig(workspaceUid);
    void loadPoaIndex(workspaceUid);
    void runAutoMonthlySalaryTick(workspaceUid, casesCache, async (u) => { await saveCourtCase(workspaceUid, u); }).then((n) => { if (n > 0)
        void refreshWorkspace(true); });
}
function renderWorkspaceDom(resetScroll = false, anchorCardId, anchorTop) {
    let shell = document.getElementById("courtCasesWorkspace");
    const prevBody = shell?.querySelector(".cases-os-body");
    const prevBodyScroll = prevBody ? prevBody.scrollTop : 0;
    const prevWinScroll = window.scrollY;
    if (!document.getElementById("cases-os-titanium-pro-css")) {
        const st = document.createElement("style");
        st.id = "cases-os-titanium-pro-css";
        st.textContent = CASES_OS_TITANIUM_CSS;
        document.head.appendChild(st);
    }
    injectLawFirmProCss();
    if (!shell) {
        shell = document.createElement("div");
        shell.id = "courtCasesWorkspace";
        shell.className = "cases-os-shell";
        shell.classList.toggle("vcp-court-compact", isCourtCompactMode());
        document.body.appendChild(shell);
    }
    const selectedCase = selectedCaseId ? casesCache.find((x) => x.id === selectedCaseId) || null : null;
    if (selectedCaseId && !selectedCase)
        selectedCaseId = null;
    let bodyHtml = "";
    if (selectedCase) {
        bodyHtml = renderCaseDetailViewHtml(selectedCase);
    }
    else if (activeOsTab === "cases") {
        bodyHtml = renderCasesTabHtml();
    }
    else if (activeOsTab === "calendar") {
        bodyHtml = renderCalendarTabHtml();
    }
    else if (activeOsTab === "tasks") {
        bodyHtml = renderTasksAndNoticesTabHtml();
    }
    else if (activeOsTab === "sync") {
        bodyHtml = renderLiveEcourtsPanelHtml() + renderSmartUploadBoxHtml("cosUp");
    }
    else {
        bodyHtml = renderReportsTabHtml();
    }
    shell.innerHTML = `
<div class="cases-os-header"><button type="button" class="cos-back-btn" id="cosExitBtn" aria-label="मुख्य मेन्यू" title="मुख्य मेन्यू">☰</button><div class="cos-title-wrap"><div class="cos-title"><span style="color:#60a5fa">⚖️</span> न्यायालयीन केसेस OS</div></div><div style="display:flex;align-items:center;gap:6px"><button type="button" id="cosVaultLockBtn" title="Super Ultra Vault Lock" style="height:34px;min-width:36px;padding:0 9px;border-radius:999px;border:1px solid rgba(251,191,36,.45);background:rgba(251,191,36,.14);color:#fbbf24;font-size:.95rem;cursor:pointer">🛡️</button><button type="button" class="cos-new-btn" id="cosNewBtn">+ नवीन</button></div></div><div class="cases-os-body">${bodyHtml}</div>
${!selectedCase ? `
<div class="cases-os-dock"><button type="button" class="cases-dock-tab ${activeOsTab === "cases" ? "active" : ""}" data-os-tab="cases"><span class="dk-ico">💼</span><span>केसेस</span></button><button type="button" class="cases-dock-tab ${activeOsTab === "calendar" ? "active" : ""}" data-os-tab="calendar"><span class="dk-ico">📅</span><span>कॅलेंडर</span></button><button type="button" class="cases-dock-tab ${activeOsTab === "sync" ? "active" : ""}" data-os-tab="sync"><span class="dk-ico">🔄</span><span>Sync</span></button><button type="button" class="cases-dock-tab ${activeOsTab === "tasks" ? "active" : ""}" data-os-tab="tasks"><span class="dk-ico">☑️</span><span>कामे</span></button><button type="button" class="cases-dock-tab ${activeOsTab === "reports" ? "active" : ""}" data-os-tab="reports"><span class="dk-ico">📄</span><span>PDF</span></button></div>
` : ""}
`;
    const nextBody = shell.querySelector(".cases-os-body");
    if (nextBody) {
        if (resetScroll) {
            nextBody.scrollTop = 0;
            window.scrollTo(0, 0);
        }
        else if (anchorCardId && typeof anchorTop === "number") {
            nextBody.scrollTop = prevBodyScroll;
            const cardEl = shell.querySelector(`[data-c-toggle="${CSS.escape(anchorCardId)}"]`);
            if (cardEl) {
                const delta = cardEl.getBoundingClientRect().top - anchorTop;
                nextBody.scrollTop = Math.max(0, nextBody.scrollTop + delta);
                const r = cardEl.getBoundingClientRect(), bTop = nextBody.getBoundingClientRect().top + 86;
                if (r.top < bTop)
                    nextBody.scrollTop = Math.max(0, nextBody.scrollTop + (r.top - bTop));
            }
        }
        else {
            nextBody.scrollTop = prevBodyScroll;
            if (prevWinScroll > 0)
                window.scrollTo(0, prevWinScroll);
        }
    }
    shell.querySelector("#cosExitBtn")?.addEventListener("click", closeCourtCasesWorkspace);
    applyVaultStealthUi();
    shell.querySelector("#cosVaultLockBtn")?.addEventListener("click", () => void openVaultSecuritySettingsModal(workspaceUid));
    if (shell.dataset.vcpVaultGuard !== "1") {
        shell.dataset.vcpVaultGuard = "1";
        shell.addEventListener("click", (ev) => {
            const t = ev.target;
            if (!t || isVaultUnlocked())
                return;
            const btnEl = t.closest("button");
            const btnTxt = btnEl?.textContent || "";
            const licBtn = t.closest("#ccLicVaultBtn, [data-open-lic-vault], [data-c-lic]") || (btnTxt.includes("परवाना") ? btnEl : null);
            if (licBtn) {
                ev.preventDefault();
                ev.stopPropagation();
                ev.stopImmediatePropagation();
                void requireVaultAccess(workspaceUid, "license", () => licBtn.click());
                return;
            }
            const vasTab = t.closest('[data-ic-tab="vasuli"], [data-ic-tab="finance"]');
            if (vasTab) {
                ev.preventDefault();
                ev.stopPropagation();
                ev.stopImmediatePropagation();
                void requireVaultAccess(workspaceUid, "vasuli", () => vasTab.click());
                return;
            }
            const docTab = t.closest('[data-ic-tab="docs"], [data-os-tab="reports"]');
            if (docTab) {
                ev.preventDefault();
                ev.stopPropagation();
                ev.stopImmediatePropagation();
                void requireVaultAccess(workspaceUid, "docs", () => docTab.click());
                return;
            }
            const decBtn = t.closest('[data-cf="closed"], [data-cf="withdrawn"], [data-cf="userClosed"], #ccClosedAccountsTile');
            if (decBtn) {
                ev.preventDefault();
                ev.stopPropagation();
                ev.stopImmediatePropagation();
                void requireVaultAccess(workspaceUid, "decree", () => decBtn.click());
                return;
            }
        }, true);
    }
    shell.querySelector("#cosNewBtn")?.addEventListener("click", () => openCaseFormModal());
    shell.querySelectorAll("[data-os-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
            activeOsTab = (btn.getAttribute("data-os-tab") || "cases");
            selectedCaseId = null;
            showMoreCaseTabs = false;
            renderWorkspaceDom(true);
        });
    });
    const byId = (id) => casesCache.find((x) => x.id === id);
    if (selectedCase) {
        shell.querySelector("#cdBackListBtn")?.addEventListener("click", () => { selectedCaseId = null; renderWorkspaceDom(false); const b = shell.querySelector(".cases-os-body"); if (b)
            b.scrollTop = savedCasesScrollY; setTimeout(() => { const b2 = shell.querySelector(".cases-os-body"); if (b2)
            b2.scrollTop = savedCasesScrollY; }, 20); });
        shell.querySelector("#cdLiveSyncBtn")?.addEventListener("click", async () => {
            const cfg = loadEcourtsLiveConfig();
            if (!cfg.proxyUrl) {
                activeOsTab = "sync";
                selectedCaseId = null;
                renderWorkspaceDom();
                showToast("आधी Cloudflare Worker Proxy URL सेट करा.", "info");
                return;
            }
            const btn = shell.querySelector("#cdLiveSyncBtn");
            if (btn) {
                btn.disabled = true;
                btn.textContent = "⏳ सिंक...";
            }
            try {
                const res = await syncSingleCaseLiveFromEcourts(selectedCase, cfg);
                if (res.changed) {
                    await saveCourtCase(workspaceUid, res.updated);
                    showToast(`✅ ${res.summary}`, "ok", 3500);
                    await refreshWorkspace();
                }
                else {
                    showToast("ℹ️ केसची तारीख आधीच अद्ययावत आहे.", "info");
                    if (btn) {
                        btn.disabled = false;
                        btn.textContent = "🔄 Live Sync";
                    }
                }
            }
            catch (e) {
                showToast(e instanceof Error ? e.message : "Live Sync अयशस्वी", "err", 4000);
                if (btn) {
                    btn.disabled = false;
                    btn.textContent = "🔄 Live Sync";
                }
            }
        });
        shell.querySelectorAll("[data-copy-open]").forEach(b => b.addEventListener("click", () => {
            const copy = linkedCopies.find(x => x.id === b.getAttribute("data-copy-open"));
            if (copy)
                printSingleCasePdf(copy);
        }));
        shell.querySelectorAll("[data-copy-undo]").forEach(b => b.addEventListener("click", async () => {
            const copy = linkedCopies.find(x => x.id === b.getAttribute("data-copy-undo"));
            if (copy && confirm("Restore separate case?"))
                try {
                    await setDuplicateLink(workspaceUid, selectedCase, copy, true);
                    await refreshWorkspace();
                }
                catch (e) {
                    showToast(e instanceof Error ? e.message : "Undo failed", "err");
                }
        }));
        shell.querySelector("#cdEditBtn")?.addEventListener("click", () => openCaseFormModal(selectedCase));
        shell.querySelector("#cdPdfBtn")?.addEventListener("click", () => printSingleCasePdf(selectedCase));
        shell.querySelector("#cdAddHearBtn")?.addEventListener("click", () => openAddHearingModal(selectedCase));
        shell.querySelectorAll("[data-open-related]").forEach(b => b.addEventListener("click", () => { selectedCaseId = b.getAttribute("data-open-related"); renderWorkspaceDom(); }));
        shell.querySelector("#cdFiles")?.addEventListener("click", () => void launchFiles(selectedCase));
        shell.querySelector("#cdAddMoneyBtn")?.addEventListener("click", () => openCaseMoneyModal(selectedCase));
        shell.querySelector("#cdCallBtn")?.addEventListener("click", () => triggerCall(selectedCase.mobile));
        shell.querySelector("#cdWaAdvBtn")?.addEventListener("click", () => {
            openWhatsApp(selectedCase.advocateMobile, `नमस्कार Adv. ${selectedCase.advocateName || ""},\nकेस अपडेट: *${selectedCase.borrowerName}*\nCNR: ${selectedCase.cnr || "-"} | केस क्र.: ${selectedCase.caseNo || "-"}\nस्टेज: ${selectedCase.stage} | पुढची तारीख: ${selectedCase.nextHearingDate ? fmtDateShort(selectedCase.nextHearingDate) : "-"}`);
        });
        bindCaseProPanels(shell, selectedCase);
        shell.querySelector("#cdDelBtn")?.addEventListener("click", async () => {
            if (!await openConfirmDialog({ title: "केस डिलीट करा", message: `'${selectedCase.borrowerName}' ची केस कायमची डिलीट करायची का?`, confirmText: "डिलीट करा", danger: true }))
                return;
            await deleteCourtCase(workspaceUid, selectedCase);
            selectedCaseId = null;
            showToast("🗑️ केस डिलीट झाली.", "ok");
            await refreshWorkspace();
        });
        return;
    }
    if (activeOsTab === "cases") {
        shell.querySelector("#ccTopNewBtn")?.addEventListener("click", () => openCaseFormModal());
        shell.querySelector("#ccFiles")?.addEventListener("click", () => void requireVaultAccess(workspaceUid, "docs", () => launchFiles()));
        shell.querySelector("#ccPoaVaultBtn")?.addEventListener("click", () => void requireVaultAccess(workspaceUid, "license", () => openPoaManagerModal(workspaceUid, casesCache)));
        shell.querySelector("#lfCompactToggleBtn")?.addEventListener("click", () => {
            const next = toggleCourtCompactMode();
            const btn = shell.querySelector("#lfCompactToggleBtn");
            if (btn)
                btn.textContent = next ? "▴ पूर्ण" : "▾ संक्षिप्त";
        });
        shell.querySelector("#lfNextHearingTap")?.addEventListener("click", () => { activeOsTab = "calendar"; selectedCaseId = null; renderWorkspaceDom(true); });
        shell.querySelectorAll("[data-lf-qact]").forEach((b) => b.addEventListener("click", (e) => {
            e.stopPropagation();
            const act = b.getAttribute("data-lf-qact") || "";
            const cid = b.getAttribute("data-lf-cid") || "";
            const c = casesCache.find((x) => x.id === cid);
            if (!c)
                return;
            if (act === "date") {
                const hearBtn = shell.querySelector(`[data-c-hear="${CSS.escape(cid)}"]`);
                if (hearBtn)
                    hearBtn.click();
            }
            else if (act === "vasuli") {
                void requireVaultAccess(workspaceUid, "vasuli", () => { expandedCaseId = cid; expandedCaseTab = "finance"; renderWorkspaceDom(false); });
            }
            else if (act === "decree") {
                void requireVaultAccess(workspaceUid, "decree", () => openDecreeCalculatorModal(c, async (u) => { await saveCourtCase(workspaceUid, u); }, async () => { await refreshWorkspace(); }));
            }
            else if (act === "adv") {
                const mob = (b.getAttribute("data-lf-mob") || "").replace(/\D/g, "");
                if (mob.length >= 10)
                    window.open(`tel:${mob}`, "_self");
                else
                    showToast("या केसमध्ये वकिलाचा मोबाईल नंबर नोंदवलेला नाही.", "info");
            }
        }));
        shell.querySelector("#ccBooksBtn")?.addEventListener("click", () => void requireVaultAccess(workspaceUid, "books", () => openStatutoryBooksWorkspace(casesCache, "balance")));
        shell.querySelector("#ccMonthlyCutTile")?.addEventListener("click", () => void requireVaultAccess(workspaceUid, "vasuli", () => openMonthlyCuttingHubModal(casesCache, "monthly", async (u) => { await saveCourtCase(workspaceUid, u); }, async () => { await refreshWorkspace(); })));
        shell.querySelector("#ccCourtJamaTile")?.addEventListener("click", () => void requireVaultAccess(workspaceUid, "vasuli", () => openMonthlyCuttingHubModal(casesCache, "court", async (u) => { await saveCourtCase(workspaceUid, u); }, async () => { await refreshWorkspace(); })));
        const openVault = () => openLicenseVaultModal(workspaceUid, casesCache, async (u) => { await saveCourtCase(workspaceUid, u); }, async () => { await refreshWorkspace(); });
        shell.querySelector("#ccLicVaultBtn")?.addEventListener("click", openVault);
        shell.querySelector("#ccLicUrgentBar")?.addEventListener("click", openVault);
        shell.querySelectorAll("[data-open-book]").forEach((btn) => btn.addEventListener("click", () => openStatutoryBooksWorkspace(casesCache, btn.getAttribute("data-open-book") || "balance")));
        shell.querySelector("#ccQuickCauseBtn")?.addEventListener("click", () => { activeOsTab = "calendar"; selectedCaseId = null; renderWorkspaceDom(true); });
        shell.querySelector("#ccTopSmartPdfBtn")?.addEventListener("click", () => openSmartLegalPdfModal());
        const sInp = shell.querySelector("#ccSearchInp");
        sInp?.addEventListener("input", () => {
            casesSearch = sInp.value;
            casesVisibleLimit = 40;
            const uid = workspaceUid;
            const pos = sInp.selectionStart ?? casesSearch.length;
            if (casesSearchDebounceTimer)
                clearTimeout(casesSearchDebounceTimer);
            casesSearchDebounceTimer = setTimeout(() => {
                casesSearchDebounceTimer = null;
                if (!sInp.isConnected || uid !== getState().user?.uid || uid !== workspaceUid)
                    return;
                renderWorkspaceDom();
                const next = document.getElementById("ccSearchInp");
                if (next) {
                    next.focus();
                    next.setSelectionRange(pos, pos);
                }
            }, 150);
        });
        const loadMoreBtn = shell.querySelector("#ccLoadMoreBtn");
        loadMoreBtn?.addEventListener("click", () => { casesVisibleLimit += 50; renderWorkspaceDom(false); });
        if (casesLoadMoreObserver) {
            casesLoadMoreObserver.disconnect();
            casesLoadMoreObserver = null;
        }
        if (loadMoreBtn && typeof IntersectionObserver === "function") {
            const io = new IntersectionObserver((entries) => {
                if (entries.some((e) => e.isIntersecting)) {
                    io.disconnect();
                    if (casesLoadMoreObserver === io)
                        casesLoadMoreObserver = null;
                    casesVisibleLimit += 50;
                    renderWorkspaceDom(false);
                }
            }, { rootMargin: "280px" });
            casesLoadMoreObserver = io;
            io.observe(loadMoreBtn);
        }
        shell.querySelector("#ccSearchClr")?.addEventListener("click", () => {
            casesSearch = "";
            casesVisibleLimit = 40;
            renderWorkspaceDom(true);
        });
        shell.querySelector("#ccSortBtn")?.addEventListener("click", () => {
            casesSort = casesSort === "date" ? "claim" : casesSort === "claim" ? "name" : "date";
            renderWorkspaceDom(true);
        });
        shell.querySelectorAll("[data-cf]").forEach((btn) => {
            btn.addEventListener("click", () => {
                casesFilter = (btn.getAttribute("data-cf") || "all");
                renderWorkspaceDom(true);
            });
        });
        shell.querySelector("#ccProHubBtn")?.addEventListener("click", () => openCasesProHub(workspaceUid, casesCache, refreshWorkspace, _dupCacheVal));
        shell.querySelector("#ccBulkMissBtn")?.addEventListener("click", () => openBulkMissingEditModal(workspaceUid, casesCache, refreshWorkspace));
        shell.querySelectorAll("[data-ic-fees]").forEach((b) => b.addEventListener("click", () => { const c = byId(b.getAttribute("data-ic-fees")); if (c)
            openQuickFeesModal(workspaceUid, c, refreshWorkspace); }));
        shell.querySelectorAll("[data-ic-rcpt]").forEach((b) => b.addEventListener("click", () => { const c = byId(b.getAttribute("data-ic-rcpt")); if (c)
            openCaseReceiptsAndBillModal(workspaceUid, c, refreshWorkspace); }));
        shell.querySelectorAll("[data-ic-sp]").forEach((b) => b.addEventListener("click", () => { const c = byId(b.getAttribute("data-ic-sp")); if (c)
            openSettlementPlanModal(workspaceUid, c, refreshWorkspace); }));
        shell.querySelectorAll("[data-dup-ok]").forEach((b) => b.addEventListener("click", () => {
            const g = getCachedDupGroups()[Number(b.getAttribute("data-dup-ok"))];
            if (!g)
                return;
            markDupGroupVerified(g);
            showToast(`✅ '${g[0].borrowerName}' नोंदी बरोबर जतन`, "ok");
            renderWorkspaceDom(false);
        }));
        shell.querySelectorAll("[data-dup-wrong]").forEach((b) => b.addEventListener("click", () => {
            const g = getCachedDupGroups()[Number(b.getAttribute("data-dup-wrong"))];
            if (g && g.length >= 2)
                openDupWrongModal(workspaceUid, g, refreshWorkspace);
        }));
        shell.querySelectorAll("[data-dup-merge]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const grp = getCachedDupGroups()[Number(btn.getAttribute("data-dup-merge"))];
                if (grp && grp.length >= 2)
                    openSmartMergeModal(workspaceUid, grp, refreshWorkspace);
            });
        });
    }
    else if (activeOsTab === "calendar") {
        shell.querySelector("#calWaBtn")?.addEventListener("click", () => shareCauseListWhatsApp(casesCache));
        shell.querySelector("#calIcsBtn")?.addEventListener("click", () => { void import("./cases-tools.js").then((m) => m.downloadHearingsIcs(casesCache)); });
    }
    else if (activeOsTab === "sync") {
        bindLiveEcourtsPanel(shell);
        bindSmartUploadBox(shell, "cosUp", async () => {
            activeOsTab = "cases";
            await refreshWorkspace();
        });
    }
    else if (activeOsTab === "tasks") {
        bindTasksAndNoticesTab(shell);
    }
    else if (activeOsTab === "reports") {
        shell.querySelector("#repPdfBothBtn")?.addEventListener("click", () => printAllCasesListPdf(casesCache, "both"));
        shell.querySelector("#repPdfActiveBtn")?.addEventListener("click", () => printAllCasesListPdf(casesCache, "active"));
        shell.querySelector("#repPdfClosedBtn")?.addEventListener("click", () => printAllCasesListPdf(casesCache, "closed"));
        shell.querySelector("#repCsvBtn")?.addEventListener("click", () => { void import("./cases-tools.js").then((m) => m.downloadCasesCsv(casesCache)); });
    }
    shell.querySelectorAll("[data-c-open]").forEach((cardEl) => {
        cardEl.addEventListener("click", (ev) => {
            if (ev.target?.closest("[data-stop-open]"))
                return;
            savedCasesScrollY = shell.querySelector(".cases-os-body")?.scrollTop || window.scrollY;
            selectedCaseId = cardEl.getAttribute("data-c-open");
            renderWorkspaceDom(true);
        });
    });
    shell.querySelectorAll("[data-c-copy]").forEach((el) => {
        el.addEventListener("click", (e) => {
            e.stopPropagation();
            const txt = el.getAttribute("data-c-copy") || "";
            if (!txt)
                return;
            navigator.clipboard?.writeText(txt).then(() => showToast(`📋 कॉपी केले: ${txt}`, "ok")).catch(() => { });
        });
    });
    shell.querySelectorAll("[data-c-lic]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const id = btn.getAttribute("data-c-lic") || "";
            const c = casesCache.find((x) => x.id === id);
            if (!c)
                return;
            openCaseLicensePickerModal(workspaceUid, c, async (u) => { await saveCourtCase(workspaceUid, u); }, async () => { await refreshWorkspace(); }, () => openLicenseVaultModal(workspaceUid, casesCache, async (u) => { await saveCourtCase(workspaceUid, u); }, async () => { await refreshWorkspace(); }));
        });
    });
    shell.querySelectorAll("[data-c-lic-copy]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const lid = btn.getAttribute("data-c-lic-copy") || "";
            const lic = getSavedLicenses().find((x) => x.id === lid);
            if (lic)
                void viewOrPrintLicenseCopy(workspaceUid, lic);
        });
    });
    shell.querySelectorAll("[data-c-wa]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const id = btn.getAttribute("data-c-wa") || "";
            const c = casesCache.find((x) => x.id === id);
            if (!c)
                return;
            const num = cleanMobile(c.mobile) || cleanMobile(c.advocateMobile);
            if (num.length < 10)
                return;
            const msg = `नमस्कार ${c.borrowerName},\nकेस: ${c.caseNo || c.cnr || c.caseType}${c.legalMeta?.licenseNo ? ` (परवाना: ${c.legalMeta.licenseNo})` : ""}\nकोर्ट: ${c.courtName || "-"}\nस्टेज: ${c.stage || "-"}\nपुढील सुनावणी तारीख: ${c.nextHearingDate || "अपडेट प्रलंबित"}`;
            window.open(`https://wa.me/91${num.slice(-10)}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
        });
    });
    shell.querySelectorAll("[data-c-hear]").forEach((btn) => btn.addEventListener("click", () => { const c = byId(btn.getAttribute("data-c-hear")); if (c)
        openAddHearingModal(c); }));
    shell.querySelectorAll("[data-c-money]").forEach((btn) => btn.addEventListener("click", () => { const c = byId(btn.getAttribute("data-c-money")); if (c)
        openCaseMoneyModal(c); }));
    shell.querySelectorAll("[data-c-toggle]").forEach((hdr) => {
        hdr.addEventListener("click", (ev) => {
            if (ev.target?.closest("[data-stop-open]"))
                return;
            const cid = hdr.getAttribute("data-c-toggle");
            const anchorTop = hdr.getBoundingClientRect().top;
            showMoreCaseTabs = false;
            if (expandedCaseId === cid) {
                expandedCaseId = null;
                expandedCaseTab = "summary";
            }
            else {
                expandedCaseId = cid;
                expandedCaseTab = "summary";
            }
            renderWorkspaceDom(false, cid, anchorTop);
        });
    });
    shell.querySelectorAll("[data-ic-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const nextTab = (btn.getAttribute("data-ic-tab") || "summary");
            if (["summary", "docs", "vasuli", "finance", "hearings"].includes(nextTab))
                showMoreCaseTabs = false;
            expandedCaseTab = nextTab;
            renderWorkspaceDom(false);
            if (expandedCaseId) {
                const hdr = shell.querySelector(`[data-c-toggle="${CSS.escape(expandedCaseId)}"]`);
                const body = shell.querySelector(".cases-os-body");
                if (hdr && body) {
                    const hRect = hdr.getBoundingClientRect(), bRect = body.getBoundingClientRect();
                    if (hRect.top < bRect.top + 86)
                        body.scrollTop = Math.max(0, body.scrollTop + (hRect.top - (bRect.top + 92)));
                }
            }
        });
    });
    shell.querySelectorAll("[data-c-collapse]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const cid = btn.getAttribute("data-c-collapse");
            expandedCaseId = null;
            expandedCaseTab = "summary";
            showMoreCaseTabs = false;
            renderWorkspaceDom(false);
            if (cid) {
                const hdr = shell.querySelector(`[data-c-toggle="${CSS.escape(cid)}"]`);
                const body = shell.querySelector(".cases-os-body");
                if (hdr && body) {
                    const hRect = hdr.getBoundingClientRect(), bTop = body.getBoundingClientRect().top + 92;
                    body.scrollTop = Math.max(0, body.scrollTop + (hRect.top - bTop));
                }
            }
        });
    });
    shell.querySelectorAll("[data-c-top]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const body = shell.querySelector(".cases-os-body");
            if (body)
                body.scrollTo({ top: 0, behavior: "smooth" });
        });
    });
    shell.querySelectorAll("[data-ic-call]").forEach((btn) => btn.addEventListener("click", () => triggerCall(btn.getAttribute("data-ic-call"))));
    shell.querySelectorAll("[data-poa-case-view]").forEach((b) => b.addEventListener("click", (e) => {
        e.stopPropagation();
        const lic = b.getAttribute("data-poa-case-view") || "";
        void requireVaultAccess(workspaceUid, "license", () => {
            if (getCachedPoaForLicense(lic))
                void viewPoaForLicense(workspaceUid, lic, "view");
            else
                void openPoaManagerModal(workspaceUid, casesCache, lic);
        });
    }));
    shell.querySelectorAll("[data-ic-decree]").forEach((b) => b.addEventListener("click", (e) => {
        e.stopPropagation();
        const c = casesCache.find((x) => x.id === b.getAttribute("data-ic-decree"));
        if (c)
            void requireVaultAccess(workspaceUid, "decree", () => openDecreeCalculatorModal(c, async (u) => { await saveCourtCase(workspaceUid, u); }, async () => { await refreshWorkspace(); }));
    }));
    shell.querySelectorAll("[data-ic-brief]").forEach((btn) => btn.addEventListener("click", () => { const c = byId(btn.getAttribute("data-ic-brief")); if (c)
        sendCaseWhatsAppBrief(c); }));
    shell.querySelectorAll("[data-ic-edit]").forEach((btn) => btn.addEventListener("click", () => { const c = byId(btn.getAttribute("data-ic-edit")); if (c)
        openCaseFormModal(c); }));
    shell.querySelectorAll("[data-ic-profin]").forEach((btn) => btn.addEventListener("click", () => { const c = byId(btn.getAttribute("data-ic-profin")); if (c)
        openCaseProFinanceModal(c); }));
    shell.querySelectorAll("[data-ic-task]").forEach((btn) => btn.addEventListener("click", () => { const c = byId(btn.getAttribute("data-ic-task")); if (c)
        openAddTaskModal(c); }));
    bindCourtVaultAndDarkhastEvents(shell);
    wireVasuliTabEvents(shell, casesCache, async (updated) => { await saveCourtCase(workspaceUid, updated); }, async () => { await refreshWorkspace(); }, showToast);
    shell.querySelectorAll("[data-ic-docs]").forEach((btn) => btn.addEventListener("click", () => { const bid = btn.getAttribute("data-ic-docs"); if (bid)
        openBorrowerDocsBridge(bid); }));
    shell.querySelectorAll("[data-ic-full]").forEach((btn) => btn.addEventListener("click", () => { savedCasesScrollY = shell.querySelector(".cases-os-body")?.scrollTop || window.scrollY; selectedCaseId = btn.getAttribute("data-ic-full"); renderWorkspaceDom(true); }));
    shell.querySelectorAll("[data-ic-del]").forEach((btn) => btn.addEventListener("click", async () => {
        const c = byId(btn.getAttribute("data-ic-del"));
        if (!c)
            return;
        if (!await openConfirmDialog({ title: "केस डिलीट करा", message: `'${c.borrowerName}' ची केस कायमची डिलीट करायची का?`, confirmText: "डिलीट करा", danger: true }))
            return;
        await deleteCourtCase(workspaceUid, c);
        if (expandedCaseId === c.id) {
            expandedCaseId = null;
            expandedCaseTab = "summary";
            showMoreCaseTabs = false;
        }
        showToast("🗑️ केस डिलीट झाली.", "ok");
        await refreshWorkspace();
    }));
    shell.querySelectorAll("[data-ic-sync]").forEach((btn) => btn.addEventListener("click", async () => {
        const c = byId(btn.getAttribute("data-ic-sync"));
        if (!c)
            return;
        const cfg = loadEcourtsLiveConfig();
        if (!cfg.proxyUrl) {
            activeOsTab = "sync";
            renderWorkspaceDom();
            showToast("आधी Cloudflare Worker Proxy URL सेट करा.", "info");
            return;
        }
        const bEl = btn;
        bEl.disabled = true;
        bEl.textContent = "⏳...";
        try {
            const res = await syncSingleCaseLiveFromEcourts(c, cfg);
            if (res.changed) {
                await saveCourtCase(workspaceUid, res.updated);
                showToast(`✅ ${res.summary}`, "ok", 3500);
                await refreshWorkspace();
            }
            else {
                showToast("ℹ️ केसची तारीख आधीच अद्ययावत आहे.", "info");
                bEl.disabled = false;
                bEl.textContent = "🔄 Sync eCourts";
            }
        }
        catch (e) {
            showToast(e instanceof Error ? e.message : "Live Sync अयशस्वी", "err", 3500);
            bEl.disabled = false;
            bEl.textContent = "🔄 Sync eCourts";
        }
    }));
    shell.querySelectorAll("[data-c-pdf]").forEach((btn) => btn.addEventListener("click", () => { const c = byId(btn.getAttribute("data-c-pdf")); if (c)
        printSingleCasePdf(c); }));
}
export async function openCourtCasesModal(initial, focusId) {
    const uid = getState().user?.uid;
    if (!uid) {
        showToast("कृपया आधी लॉगिन करा.", "err");
        return;
    }
    if (isDemoSandboxActive()) {
        showToast("Demo मध्ये न्यायालयीन नोंदी बंद आहेत.", "info");
        return;
    }
    workspaceUid = uid;
    selectedCaseId = null;
    activeOsTab = "cases";
    if (focusId) {
        casesSearch = "";
        casesFilter = "all";
        expandedCaseId = focusId;
        expandedCaseTab = "summary";
        casesVisibleLimit = 40;
    }
    await refreshWorkspace(true, initial);
    if (focusId && workspaceUid === uid) {
        const row = casesCache.find(c => c.id === focusId);
        if (row) {
            casesSearch = row.cnr || row.caseNo || row.borrowerName;
            renderWorkspaceDom(true);
        }
    }
}
