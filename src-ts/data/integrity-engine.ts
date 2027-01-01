// Vyaj Cases Pro — Data Integrity Audit & Versioned Schema Migration Engine (Zero-Firebase)
export const CURRENT_CASE_SCHEMA_VERSION = 2;

export type IntegritySeverity = "error" | "warn";
export interface IntegrityFinding {
  code: "DUPLICATE_CNR" | "NEGATIVE_AMOUNT" | "WITHDRAWN_EXCEEDS_DEPOSITED" | "INVALID_DATE" | "ORPHAN_DUPLICATE_LINK";
  severity: IntegritySeverity;
  caseId: string;
  borrowerName: string;
  detail: string;
}
export interface IntegrityAuditReport { checkedCount: number; errorCount: number; warnCount: number; findings: IntegrityFinding[]; }

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isValidIsoDate = (v?: string): boolean => {
  if (!v) return true;
  if (!ISO_DATE_RE.test(v)) return false;
  const ms = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === v;
};

export function auditCasesIntegrity(cases: Array<Record<string, any>>): IntegrityAuditReport {
  const findings: IntegrityFinding[] = [];
  const idSet = new Set(cases.map((c) => String(c?.id || "")).filter(Boolean));
  const cnrMap = new Map<string, string>();
  for (const c of cases) {
    if (!c || !c.id) continue;
    const id = String(c.id), name = String(c.borrowerName || "Unknown"), isLinked = Boolean(c.duplicateOf);
    if (isLinked && !idSet.has(String(c.duplicateOf))) findings.push({ code: "ORPHAN_DUPLICATE_LINK", severity: "warn", caseId: id, borrowerName: name, detail: `duplicateOf=${c.duplicateOf} not found` });
    if (!isLinked && c.cnr) {
      const normCnr = String(c.cnr).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
      if (normCnr.length >= 10) {
        const prev = cnrMap.get(normCnr);
        if (prev && prev !== id) findings.push({ code: "DUPLICATE_CNR", severity: "error", caseId: id, borrowerName: name, detail: `CNR ${normCnr} also on case ${prev}` });
        else cnrMap.set(normCnr, id);
      }
    }
    for (const field of ["claimAmount", "decreePrincipal", "expensesTotal", "recoveredTotal", "courtDepositedTotal", "courtWithdrawnTotal"]) {
      const val = c[field];
      if (val !== undefined && val !== null && val !== "" && (!Number.isFinite(Number(val)) || Number(val) < 0)) findings.push({ code: "NEGATIVE_AMOUNT", severity: "error", caseId: id, borrowerName: name, detail: `${field}=${String(val)}` });
    }
    const dep = Number(c.courtDepositedTotal || 0), wdr = Number(c.courtWithdrawnTotal || 0);
    if (Number.isFinite(dep) && Number.isFinite(wdr) && wdr > dep + 0.01) findings.push({ code: "WITHDRAWN_EXCEEDS_DEPOSITED", severity: "error", caseId: id, borrowerName: name, detail: `withdrawn ${wdr} > deposited ${dep}` });
    for (const df of ["nextHearingDate", "filingDate", "decreeDate"]) {
      const dv = c[df];
      if (dv && !isValidIsoDate(String(dv))) findings.push({ code: "INVALID_DATE", severity: "warn", caseId: id, borrowerName: name, detail: `${df}=${String(dv)}` });
    }
  }
  const errorCount = findings.filter((f) => f.severity === "error").length;
  return { checkedCount: cases.length, errorCount, warnCount: findings.length - errorCount, findings };
}

export function migrateCaseSchema<T extends Record<string, any>>(raw: T): T & { schemaVersion: number } {
  const curVer = Number(raw?.schemaVersion || 1);
  if (curVer >= CURRENT_CASE_SCHEMA_VERSION) return raw as T & { schemaVersion: number };
  const next: Record<string, any> = { ...raw, schemaVersion: CURRENT_CASE_SCHEMA_VERSION };
  if (next.cnr && typeof next.cnr === "string") next.cnr = next.cnr.trim().toUpperCase();
  if (!Array.isArray(next.ledgerEntries)) next.ledgerEntries = [];
  if (!Array.isArray(next.tasks)) next.tasks = [];
  if (!next.legalMeta || typeof next.legalMeta !== "object") next.legalMeta = {};
  return next as T & { schemaVersion: number };
}
