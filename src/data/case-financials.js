import { getIstTodayIso, toPaise, paiseToRupees } from "../core/ledger-v16.js";
export const DEFAULT_ADVOCATE_FEE = 6000;
export function recoverableExpenses(c) {
    const costs = (c.ledgerEntries || []).reduce((sum, e) => (e && e.kind === "expense" && e.internalCost ? sum + toPaise(e.amount || 0) : sum), 0n);
    const total = toPaise(c.expensesTotal || 0);
    return total > costs ? total - costs : 0n;
}
export function getEffectivePrincipal(c) {
    if (Number(c.decreePrincipal || 0) > 0)
        return Number(c.decreePrincipal);
    if (Number(c.claimAmount || 0) > 0)
        return Number(c.claimAmount);
    for (const f of c.caseFiles || []) {
        if (f.verified !== true)
            continue;
        const fl = (f.fields || {});
        const raw = fl.claimAmount || fl.principal || fl.amount || "";
        const n = Number(String(raw).replace(/[^\d.]/g, ""));
        if (n > 0)
            return n;
    }
    return 0;
}
export function getCaseFees(c) {
    const lm = (c.legalMeta || {});
    const advP = toPaise(typeof c.advocateFeeAgreed === "number" && c.advocateFeeAgreed > 0 ? c.advocateFeeAgreed : 0);
    const bSumP = toPaise(Math.max(0, Number(lm.bailiffSummonsFee || 0) || 0));
    const bDecP = toPaise(Math.max(0, Number(lm.bailiffDecreeFee || 0) || 0));
    const rawExpP = toPaise(Math.max(0, Number(c.expensesTotal || 0) || 0));
    let advLedgerP = 0n, bailiffLedgerP = 0n;
    for (const e of c.ledgerEntries || []) {
        if (!e || e.kind !== "expense")
            continue;
        const tag = `${String(e.category || "")} ${String(e.note || "")}`;
        if (/advocate|वकील/i.test(tag))
            advLedgerP += toPaise(Math.max(0, Number(e.amount || 0) || 0));
        else if (/bailiff|बेलिफ/i.test(tag))
            bailiffLedgerP += toPaise(Math.max(0, Number(e.amount || 0) || 0));
    }
    const bailiffTotalP = bSumP + bDecP;
    const overlapP = (advLedgerP < advP ? advLedgerP : advP) + (bailiffLedgerP < bailiffTotalP ? bailiffLedgerP : bailiffTotalP);
    const otherExpP = rawExpP > overlapP ? rawExpP - overlapP : 0n;
    const totalExpP = advP + bailiffTotalP + otherExpP;
    return { adv: paiseToRupees(advP), bSum: paiseToRupees(bSumP), bDec: paiseToRupees(bDecP), otherExp: paiseToRupees(otherExpP), totalExp: paiseToRupees(totalExpP) };
}
export function computeCourtInterestPaise(principalInr, annualPct, startIso, endIso) {
    const pPaise = toPaise(principalInr > 0 ? principalInr : 0);
    if (pPaise <= 0n || !Number.isFinite(annualPct) || annualPct <= 0 || !startIso)
        return { days: 0, interestPaise: 0n, totalPaise: pPaise };
    const sMs = Date.parse(`${startIso}T00:00:00Z`);
    const eMs = Date.parse(`${endIso || getIstTodayIso(0)}T00:00:00Z`);
    if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs)
        return { days: 0, interestPaise: 0n, totalPaise: pPaise };
    const days = Math.floor((eMs - sMs) / 86400000);
    const bps = BigInt(Math.round(annualPct * 100));
    const interestPaise = (pPaise * bps * BigInt(days) + 1825000n) / 3650000n;
    return { days, interestPaise, totalPaise: pPaise + interestPaise };
}
export function computeMaharashtraSec43RefundPaise(courtFeePaidInr, mode) {
    const feePaise = toPaise(courtFeePaidInr > 0 ? courtFeePaidInr : 0);
    if (feePaise <= 0n || !mode)
        return { pct: 0, refundPaise: 0n };
    if (/Lok Adalat|Mediation|Sec 21|Sec 89/i.test(mode))
        return { pct: 100, refundPaise: feePaise };
    if (/Consent|OTS|Compromise/i.test(mode))
        return { pct: 50, refundPaise: feePaise / 2n };
    return { pct: 0, refundPaise: 0n };
}
export function computeCpcSec60AttachablePaise(netSalaryInr) {
    const netP = toPaise(netSalaryInr > 0 ? netSalaryInr : 0);
    return netP <= 100000n ? 0n : (netP - 100000n) / 3n;
}
