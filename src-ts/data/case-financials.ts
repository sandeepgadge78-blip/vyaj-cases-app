// Vyaj Cases Pro — Pure BigInt Paise Financial Engine (Zero-Firebase Domain Module)
import { getIstTodayIso, toPaise, paiseToRupees } from "../core/ledger-v16.js";

export interface CaseFinancialLike {
  decreePrincipal?: number;
  claimAmount?: number;
  advocateFeeAgreed?: number;
  expensesTotal?: number;
  ledgerEntries?: Array<{ kind?: string; amount?: number; internalCost?: boolean; category?: string; note?: string }>;
  legalMeta?: unknown;
  caseFiles?: Array<{ verified?: boolean; fields?: unknown }>;
}

export const DEFAULT_ADVOCATE_FEE = 6000;

export function recoverableExpenses(c: CaseFinancialLike): bigint {
  const costs = (c.ledgerEntries || []).reduce((sum, e) => (e && e.kind === "expense" && e.internalCost ? sum + toPaise(e.amount || 0) : sum), 0n);
  const total = toPaise(c.expensesTotal || 0);
  return total > costs ? total - costs : 0n;
}

export function getEffectivePrincipal(c: CaseFinancialLike): number {
  if (Number(c.decreePrincipal || 0) > 0) return Number(c.decreePrincipal);
  if (Number(c.claimAmount || 0) > 0) return Number(c.claimAmount);
  for (const f of c.caseFiles || []) {
    if (f.verified !== true) continue;
    const fl = (f.fields || {}) as Record<string, unknown>;
    const raw = fl.claimAmount || fl.principal || fl.amount || "";
    const n = Number(String(raw).replace(/[^\d.]/g, ""));
    if (n > 0) return n;
  }
  return 0;
}

export function getCaseFees(c: CaseFinancialLike): { adv: number; bSum: number; bDec: number; otherExp: number; totalExp: number } {
  const lm = (c.legalMeta || {}) as Record<string, unknown>;
  const advP = toPaise(typeof c.advocateFeeAgreed === "number" && c.advocateFeeAgreed > 0 ? c.advocateFeeAgreed : 0);
  const bSumP = toPaise(Math.max(0, Number(lm.bailiffSummonsFee || 0) || 0));
  const bDecP = toPaise(Math.max(0, Number(lm.bailiffDecreeFee || 0) || 0));
  const rawExpP = toPaise(Math.max(0, Number(c.expensesTotal || 0) || 0));
  let advLedgerP = 0n, bailiffLedgerP = 0n;
  for (const e of c.ledgerEntries || []) {
    if (!e || e.kind !== "expense") continue;
    const tag = `${String(e.category || "")} ${String(e.note || "")}`;
    if (/advocate|वकील/i.test(tag)) advLedgerP += toPaise(Math.max(0, Number(e.amount || 0) || 0));
    else if (/bailiff|बेलिफ/i.test(tag)) bailiffLedgerP += toPaise(Math.max(0, Number(e.amount || 0) || 0));
  }
  const bailiffTotalP = bSumP + bDecP;
  const overlapP = (advLedgerP < advP ? advLedgerP : advP) + (bailiffLedgerP < bailiffTotalP ? bailiffLedgerP : bailiffTotalP);
  const otherExpP = rawExpP > overlapP ? rawExpP - overlapP : 0n;
  const totalExpP = advP + bailiffTotalP + otherExpP;
  return { adv: paiseToRupees(advP), bSum: paiseToRupees(bSumP), bDec: paiseToRupees(bDecP), otherExp: paiseToRupees(otherExpP), totalExp: paiseToRupees(totalExpP) };
}

export function computeCourtInterestPaise(principalInr: number, annualPct: number, startIso?: string, endIso?: string): { days: number; interestPaise: bigint; totalPaise: bigint } {
  const pPaise = toPaise(principalInr > 0 ? principalInr : 0);
  if (pPaise <= 0n || !Number.isFinite(annualPct) || annualPct <= 0 || !startIso) return { days: 0, interestPaise: 0n, totalPaise: pPaise };
  const sMs = Date.parse(`${startIso}T00:00:00Z`);
  const eMs = Date.parse(`${endIso || getIstTodayIso(0)}T00:00:00Z`);
  if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs) return { days: 0, interestPaise: 0n, totalPaise: pPaise };
  const days = Math.floor((eMs - sMs) / 86400000);
  const bps = BigInt(Math.round(annualPct * 100));
  const interestPaise = (pPaise * bps * BigInt(days) + 1825000n) / 3650000n;
  return { days, interestPaise, totalPaise: pPaise + interestPaise };
}

export function computeMaharashtraSec43RefundPaise(courtFeePaidInr: number, mode?: string): { pct: number; refundPaise: bigint } {
  const feePaise = toPaise(courtFeePaidInr > 0 ? courtFeePaidInr : 0);
  if (feePaise <= 0n || !mode) return { pct: 0, refundPaise: 0n };
  if (/Lok Adalat|Mediation|Sec 21|Sec 89/i.test(mode)) return { pct: 100, refundPaise: feePaise };
  if (/Consent|OTS|Compromise/i.test(mode)) return { pct: 50, refundPaise: feePaise / 2n };
  return { pct: 0, refundPaise: 0n };
}

export function computeCpcSec60AttachablePaise(netSalaryInr: number): bigint {
  const netP = toPaise(netSalaryInr > 0 ? netSalaryInr : 0);
  return netP <= 100000n ? 0n : (netP - 100000n) / 3n;
}
