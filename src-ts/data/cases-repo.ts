import {normStr,normPartyName,isFuzzySameParty,isCompleteCaseNo,findDuplicateActiveCaseGroups,duplicateScan} from "./duplicates.js";
export {normPartyName,isCompleteCaseNo,findDuplicateActiveCaseGroups};
// व्याज Infinity X - न्यायालयीन केसेस (Court Cases) Repository & Multi-Format Smart Parser (src-ts/data/cases-repo.ts)

import type { Borrower } from "../types/domain.js";
import { getState, assertNotDemoSandbox } from "../core/store.js";
import { requireAccount, stableJson, writeAtomicAuditLog } from "./account-image.js";
import { db, getUserPaths } from "../core/firebase.js";
import { getIstTodayIso, toPaise, paiseToRupees } from "../core/ledger-v16.js";
import { sha256HexFast, getWebCrypto } from "../core/wasm-engine.js";
import { saveCasesSnapshotToIdb, loadCasesFromIdb, upsertCaseInIdb, upsertCasesBatchInIdb, deleteCaseFromIdb, getLastSyncMeta, mergeDeltaCases } from "./offline-store.js";

export type CaseTypeCode = "ni138" | "summary37" | "civil" | "execution" | "notice";

export const CASE_TYPE_LABELS: Record<CaseTypeCode, string> = {
  ni138: "चेक बाऊन्स (NI Act 138)",
  summary37: "Summary Suit (Order 37)",
  civil: "दिवाणी वसुली दावा (Civil Suit)",
  execution: "दरखास्त (Execution)",
  notice: "कायदेशीर नोटीस / लोक अदालत"
};

export const CASE_STAGES: string[] = [
  "नोटीस पाठवली",
  "केस दाखल",
  "समन्स / वॉरंट",
  "हजेरी (Appearance)",
  "जबाब / Plea",
  "पुरावा (Evidence)",
  "उलटतपासणी (Cross)",
  "युक्तिवाद (Arguments)",
  "निकाल / हुकूमनामा",
  "दरखास्त (Execution)",
  "निकाली / तडजोड"
];

export interface CaseHearing {
  date: string;
  stage: string;
  orderNote: string;
  nextDate?: string;
}

export interface CaseLedgerEntry {
  proofHash?: string;
  category?: string;
  visitResult?: string;
  receiptRef?: string;
  internalCost?: boolean;
  id?: string;
  date: string;
  kind: "expense" | "recovery";
  amount: number;
  note: string;
}

export interface SalaryReceiptEntry {
  id: string;
  month: string;
  amount: number;
  status: "court_deposited" | "withdrawn";
  depositedAt?: string;
  withdrawnAt?: string;
  refNo?: string;
  note?: string;
}
export interface FullSettlementRecord {
  amount: number;
  waiverAmount?: number;
  date: string;
  mode: string;
  refNo?: string;
  note?: string;
}
export interface CourtCase {
  parentCaseId?: string;
  duplicateOf?: string;
  caseFiles?: Array<{verified?:boolean; sha256:string; fileName:string; pageSubDocIds:string[]; fields:Record<string,string>; source:Record<string,number>; tags:string[]; pageTexts?:string[]; uploadedAt:string}>;
  caseRevision?: number;
  caseAuditId?: string;
  legacyBase?: string;
  id: string;
  borrowerId?: string;
  borrowerName: string;
  mobile?: string;
  caseType: CaseTypeCode;
  cnr?: string;
  caseNo?: string;
  courtName?: string;
  judgeName?: string;
  filingDate?: string;
  stage: string;
  status: "active" | "closed";
  nextHearingDate?: string;
  advocateName?: string;
  advocateMobile?: string;
  oppositeAdvocate?: string;
  claimAmount: number;
  expensesTotal: number;
  recoveredTotal: number;
  chequeBounceDate?: string;
  noticeDate?: string;
  notes?: string;
  hearings: CaseHearing[];
  ledgerEntries: CaseLedgerEntry[];
  priority?: CasePriority;
  tasks?: CaseTask[];
  noticeRpadNo?: string;
  order37Stage?: string;
  decreePrincipal?: number;
  courtInterestPct?: number;
  courtInterestStartDate?: string;
  courtDepositedTotal?: number;
  courtWithdrawnTotal?: number;
  advocateFeeAgreed?: number;
  advocateFeePaid?: number;
  settlementAmount?: number;
  settlementMode?: string;
  courtFeePaid?: number;
  courtFeeRefundStatus?: string;
  decreeDate?: string;
  summonsStatus?: string;
  garnisheeEmployer?: string;
  garnisheeNetSalary?: number;
  courtDocs?: CourtCaseDoc[];
  challanGrn?: string;
  loanDate?: string;
  auditWarnings?: string[];
  legalMeta?: CourtCaseLegalMeta;
  sourceFileName?: string;
  createdAt: string;
  userClosed?: boolean;
  userClosedAt?: string;
  userCloseReason?: string;
  monthlySalaryAmount?: number;
  salaryReceipts?: SalaryReceiptEntry[];
  fullSettlement?: FullSettlementRecord;
  updatedAt: string;
}

export interface ParsedCaseDraft {
  borrowerId?: string;
  borrowerName: string;
  mobile?: string;
  caseType: CaseTypeCode;
  cnr?: string;
  caseNo?: string;
  courtName?: string;
  judgeName?: string;
  filingDate?: string;
  stage?: string;
  nextHearingDate?: string;
  advocateName?: string;
  advocateMobile?: string;
  oppositeAdvocate?: string;
  claimAmount?: number;
  expensesTotal?: number;
  recoveredTotal?: number;
  chequeBounceDate?: string;
  noticeDate?: string;
  notes?: string;
  orderNote?: string;
  status?: "active" | "closed";
  lastHearingDate?: string;
  sourceFileName?: string;
}

export interface CaseUpsertPlan {
  action: "create" | "update";
  matchReason: string;
  existingCase?: CourtCase;
  mergedCase: CourtCase;
  changes: string[];
  needsManualLink?: boolean;
  candidateMatches?: CourtCase[];
}

export function sanitizeJudgeName(raw?: string): string {
  const s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s || s.length < 3) return "";
  if (/city\s*civil|mazgaon|greater\s*mumbai|summary\s*suit|order\s*xxxvii|in\s+the\s+(?:hon|court)|bombay\s*high|small\s*causes|sessions\s*court|plaintiff|defendant|\bto\s+get\b|\bour\b/i.test(s)) {
    return "";
  }
  if (/[A-Z]{2}[a-z]{2,}/.test(s) && !/\b(?:Hon|Shri|Smt|Justice|Judge|C\.?R\.?)\b/i.test(s)) return "";
  return s.slice(0, 80);
}

function caseCollection(uid: string) {
  requireAccount(uid);
  if (getState().user?.uid !== uid) throw new Error("खाते बदलले आहे.");
  return db.collection("users").doc(uid).collection("courtCases");
}

function segment(id: string) {
  if (!id || id.includes("/") || id === "." || id === "..") throw new Error("अवैध केस ID");
  return id;
}

export function attachmentIds(docs: CourtCaseDoc[] = []): Set<string> {
  const ids = new Set<string>();
  for (const doc of docs) {
    for (const id of doc.pageSubDocIds || []) ids.add(segment(id));
    if (doc.subDocId) ids.add(segment(doc.subDocId));
  }
  return ids;
}

function checkRevision(snapshot: any, item: CourtCase) {
  const live = snapshot.data();
  const matches = snapshot.exists
    ? (item.caseRevision ? live.caseRevision === item.caseRevision && live.caseAuditId === item.caseAuditId : item.legacyBase === stableJson(live))
    : !item.caseRevision && !item.legacyBase;
  if (!matches) throw new Error("केस बदलली आहे. पुन्हा उघडून तपासा.");
}

function normalizeCaseRecord(raw: Record<string, any>, id: string): CourtCase {
  const stage = String(raw.stage || "केस दाखल");
  const status: "active" | "closed" =
    raw.status === "closed" || stage.startsWith("निकाली") ? "closed" : "active";
  const out: Record<string, any> = {
    ...raw,
    id: String(raw.id || id),
    borrowerId: raw.borrowerId ? String(raw.borrowerId) : "",
    borrowerName: String(raw.borrowerName || "ग्राहक").trim(),
    mobile: String(raw.mobile || "").trim(),
    caseType: (CASE_TYPE_LABELS[raw.caseType as CaseTypeCode] ? raw.caseType : "ni138") as CaseTypeCode,
    cnr: String(raw.cnr || "").trim().toUpperCase(),
    caseNo: String(raw.caseNo || "").trim(),
    courtName: String(raw.courtName || "").trim(),
    judgeName: String(raw.judgeName || "").trim(),
    filingDate: String(raw.filingDate || "").trim(),
    stage,
    status,
    nextHearingDate: String(raw.nextHearingDate || "").trim(),
    advocateName: String(raw.advocateName || "").trim(),
    advocateMobile: String(raw.advocateMobile || "").trim(),
    oppositeAdvocate: String(raw.oppositeAdvocate || "").trim(),
    claimAmount: Math.max(0, Number(raw.claimAmount || 0) || 0),
    expensesTotal: Math.max(0, Number(raw.expensesTotal || 0) || 0),
    recoveredTotal: Math.max(0, Number(raw.recoveredTotal || 0) || 0),
    chequeBounceDate: String(raw.chequeBounceDate || "").trim(),
    noticeDate: String(raw.noticeDate || "").trim(),
    notes: String(raw.notes || "").trim(),
    hearings: Array.isArray(raw.hearings) ? raw.hearings : [],
    ledgerEntries: Array.isArray(raw.ledgerEntries) ? raw.ledgerEntries : [],
    sourceFileName: String(raw.sourceFileName || "").trim(),
    createdAt: String(raw.createdAt || new Date().toISOString()),
    updatedAt: String(raw.updatedAt || new Date().toISOString())
  };
  Object.keys(out).forEach((k) => { if (out[k] === undefined) delete out[k]; });
  return out as CourtCase;
}

let casesInFlight: { uid: string; promise: Promise<CourtCase[]> } | null = null;

export async function readCachedCases(uid:string):Promise<CourtCase[]>{
  const user=getState().user;
  const snap=await caseCollection(uid).get({source:"cache"});
  if(getState().user!==user || snap.empty)throw Error("Offline cache unavailable");
  return snap.docs.map((d:any)=>normalizeCaseRecord({...d.data(),id:d.id},d.id));
}
export async function listCourtCases(uid: string): Promise<CourtCase[]> {
  if (casesInFlight && casesInFlight.uid === uid) return casesInFlight.promise;
  const run = (async () => {
    const owner = getState().user;
    const col = caseCollection(uid);
    const rows: CourtCase[] = [];
    const size = 64;
    let cursor: unknown;
    try {
      do {
        caseCollection(uid);
        if (getState().user !== owner) throw new Error("खाते बदलले आहे.");
        const query = cursor ? col.startAfter(cursor) : col;
        const page = await query.limit(size).get({ source: "server" });
        caseCollection(uid);
        if (getState().user !== owner || page.metadata?.fromCache) throw new Error("केस पुन्हा उघडा.");
        for (const doc of page.docs) {
          const raw = doc.data();
          const item = normalizeCaseRecord({ ...raw, id: doc.id }, doc.id);
          if (!raw.caseRevision) item.legacyBase = stableJson(raw);
          rows.push(item);
        }
        cursor = page.docs.length === size ? page.docs[size - 1] : null;
        if (cursor) await new Promise(resolve => setTimeout(resolve, 0));
      } while (cursor);
    } catch (serverErr) {
      if (getState().user !== owner) throw serverErr;
      try {
        const cached = await readCachedCases(uid);
        return cached.sort((a: CourtCase, b: CourtCase) => a.status !== b.status ? (a.status === "active" ? -1 : 1) : (a.nextHearingDate || "9999-12-31").localeCompare(b.nextHearingDate || "9999-12-31"));
      } catch { const idbRows = await loadCasesFromIdb(uid); if (idbRows.length > 0 && getState().user === owner) return idbRows.sort((a: CourtCase, b: CourtCase) => a.status !== b.status ? (a.status === "active" ? -1 : 1) : (a.nextHearingDate || "9999-12-31").localeCompare(b.nextHearingDate || "9999-12-31")); throw serverErr; }
    }
    try { localStorage.removeItem("vyaj_court_cases_v1_" + uid); } catch { /* storage unavailable */ }
    const sorted = rows.sort((a: CourtCase, b: CourtCase) => a.status !== b.status ? (a.status === "active" ? -1 : 1) : (a.nextHearingDate || "9999-12-31").localeCompare(b.nextHearingDate || "9999-12-31"));
    void saveCasesSnapshotToIdb(uid, sorted);
    return sorted;
  })();
  casesInFlight = { uid, promise: run };
  try { return await run; } finally { if (casesInFlight?.promise === run) casesInFlight = null; }
}

export async function listCourtCasesDelta(uid: string, existing?: CourtCase[]): Promise<{ cases: CourtCase[]; deltaCount: number; usedDelta: boolean }> {
  const owner = getState().user, meta = await getLastSyncMeta(uid), base = existing && existing.length ? existing : await loadCasesFromIdb(uid);
  if (!meta?.lastSyncIso || !base.length) { const full = await listCourtCases(uid); return { cases: full, deltaCount: full.length, usedDelta: false }; }
  try {
    const snap = await caseCollection(uid).where("updatedAt", ">", meta.lastSyncIso).get({ source: "server" });
    if (getState().user !== owner) throw new Error("खाते बदलले आहे.");
    const deletedIds: string[] = [];
    const changed: CourtCase[] = [];
    let maxIso = "";
    for (const doc of snap.docs) {
      const raw = doc.data() || {};
      const u = String(raw.updatedAt || "");
      if (u && u > maxIso) maxIso = u;
      if (raw.isDeleted || raw.deletedAt) deletedIds.push(doc.id);
      else changed.push(normalizeCaseRecord({ ...raw, id: doc.id }, doc.id));
    }
    if (!changed.length && !deletedIds.length) return { cases: base, deltaCount: 0, usedDelta: true };
    const merged = mergeDeltaCases(base, changed, deletedIds);
    void upsertCasesBatchInIdb(uid, changed, deletedIds, maxIso || undefined, merged.length);
    return { cases: merged, deltaCount: changed.length + deletedIds.length, usedDelta: true };
  } catch { const full = await listCourtCases(uid); return { cases: full, deltaCount: full.length, usedDelta: false }; }
}

export async function saveCourtCase(uid: string, item: CourtCase, opts?: { allowFileRemoval?: boolean }): Promise<CourtCase> {
  const col = caseCollection(uid);
  const ref = item.id ? col.doc(segment(item.id)) : col.doc();
  const now = new Date().toISOString();
  const wc = await getWebCrypto();
  const clean = normalizeCaseRecord({
    ...item, id: ref.id, caseAuditId: wc.randomUUID(), caseRevision: (item.caseRevision || 0) + 1,
    createdAt: item.createdAt || now, updatedAt: now
  }, ref.id);
  delete clean.legacyBase;
  const keep = attachmentIds(clean.courtDocs);
  if(clean.cnr)clean.cnr=clean.cnr.replace(/[\s-]/g,"").toUpperCase();
  if(clean.cnr&&!/^[A-Z0-9]{16}$/.test(clean.cnr))throw new Error("Invalid CNR");
  if(clean.parentCaseId===ref.id)throw new Error("A case cannot be its own parent");
  if(new TextEncoder().encode(JSON.stringify(clean)).length>950000)throw new Error("Case metadata size limit. No changes saved.");
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    caseCollection(uid);
    checkRevision(snap, item);
    if (!snap.exists && (await tx.get(getUserPaths(uid).root.collection("meta").doc("trash_"+ref.id))).exists)
      throw Error("Restore the deleted case first");
    const prior=snap.data()||{};
    if(prior.duplicateOf)throw new Error("Open the original case");
    if(clean.cnr && clean.cnr!==prior.cnr && ref.id!=="cnr_"+clean.cnr){
      const concurrent=await tx.get(col.doc("cnr_"+clean.cnr));
      if(concurrent.exists)throw new Error("CNR already filed");
    }
    if(clean.parentCaseId){
      const parent=await tx.get(col.doc(segment(clean.parentCaseId)));
      if(!parent.exists||parent.data().caseType==="execution"||parent.data().duplicateOf)throw new Error("Invalid original case");
    }
    const removedFiles=(prior.caseFiles||[]).filter((f:{sha256:string})=>!clean.caseFiles?.some(x=>x.sha256===f.sha256));
    if(removedFiles.length&&!opts?.allowFileRemoval)throw new Error("Missing original PDF");
    for(const rf of removedFiles)for(const sid of rf.pageSubDocIds||[])tx.delete(ref.collection("docs").doc(sid));
    const old = attachmentIds(snap.data()?.courtDocs);
    for (const id of old) if (!keep.has(id)) tx.delete(ref.collection("docs").doc(id));
    // Full replacement also clears optional fields explicitly removed by the editor.
    const clonedClean = typeof structuredClone === "function" ? structuredClone(clean) : JSON.parse(JSON.stringify(clean));
    tx.set(ref, clonedClean);
    writeAtomicAuditLog(tx, uid, snap.exists ? "CASE_UPDATED" : "CASE_CREATED", ref.id + " v" + clean.caseRevision, "", clean.caseAuditId);
  });
  caseCollection(uid);
  void upsertCaseInIdb(uid, clean);
  return clean;
}

export async function deleteCourtCase(uid: string, item: CourtCase): Promise<void> {
  const ref = caseCollection(uid).doc(segment(item.id));
  for (const key of ["parentCaseId","duplicateOf"]) {
    if (!(await caseCollection(uid).where(key,"==",item.id).limit(1).get({source:"server"})).empty) throw new Error("Unlink related cases first");
  }
  // Keep document chunks in their original subcollection. Reserve the ID until restore or purge.
  const trashRef = getUserPaths(uid).root.collection("meta").doc("trash_" + ref.id);
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    caseCollection(uid);
    if (!snap.exists) return;
    checkRevision(snap, item);
    if ((await tx.get(trashRef)).exists) throw Error("Recycle Bin conflict");
    tx.set(trashRef, {
      kind: "trash_case", retained: true, deletedAt: new Date().toISOString(),
      expiresAt: Date.now() + 30 * 86400000,
      caseData: { ...snap.data(), id: ref.id }
    });
    tx.delete(ref);
    writeAtomicAuditLog(tx, uid, "CASE_DELETED", ref.id);
  });
  void deleteCaseFromIdb(uid, ref.id);
}

export async function saveCourtCaseDocBlob(uid: string, caseId: string, docId: string, dataUrl: string, mimeType: string): Promise<boolean> {
  const ref = caseCollection(uid).doc(segment(caseId)).collection("docs").doc(segment(docId));
  try {
    await ref.set({ dataUrl, mimeType, updatedAt: new Date().toISOString() });
    const page = await ref.get({ source: "server" });
    caseCollection(uid);
    return page.data()?.dataUrl === dataUrl;
  } catch { return false; }
}

export async function loadCourtCaseDocBlob(uid: string, caseId: string, docId: string): Promise<string> {
  const snap = await caseCollection(uid).doc(segment(caseId)).collection("docs").doc(segment(docId)).get();
  caseCollection(uid);
  if (!snap.exists || !snap.data()?.dataUrl) throw new Error("पान उपलब्ध नाही. पुन्हा प्रयत्न करा.");
  return String(snap.data().dataUrl);
}

export async function discardStagedPages(uid: string, caseId: string, ids: string[]) {
  const ref = caseCollection(uid).doc(segment(caseId));
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    caseCollection(uid);
    const keep = attachmentIds(snap.data()?.courtDocs);
    for (const f of snap.data()?.caseFiles || []) for (const key of f.pageSubDocIds) keep.add(key);
    for (const id of ids) if (!keep.has(id)) tx.delete(ref.collection("docs").doc(segment(id)));
  });
}

function addDaysIso(iso: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
  if (!m) return "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return dt.toISOString().slice(0, 10);
}

export function diffDaysFromToday(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
  if (!m) return null;
  const today = getIstTodayIso(0);
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
  if (!t) return null;
  const targetMs = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const todayMs = Date.UTC(Number(t[1]), Number(t[2]) - 1, Number(t[3]));
  return Math.round((targetMs - todayMs) / 86400000);
}

export function computeNi138Deadlines(bounceDateIso?: string, noticeDateIso?: string): {
  noticeDeadline: string;
  noticeDaysLeft: number | null;
  waitEndDate: string;
  filingDeadline: string;
  filingDaysLeft: number | null;
} {
  const noticeDeadline = bounceDateIso ? addDaysIso(bounceDateIso, 30) : "";
  const waitEndDate = noticeDateIso ? addDaysIso(noticeDateIso, 15) : "";
  const filingDeadline = noticeDateIso ? addDaysIso(noticeDateIso, 45) : "";
  return {
    noticeDeadline,
    noticeDaysLeft: noticeDeadline ? diffDaysFromToday(noticeDeadline) : null,
    waitEndDate,
    filingDeadline,
    filingDaysLeft: filingDeadline ? diffDaysFromToday(filingDeadline) : null
  };
}

const MONTH_MAP: Record<string, string> = {
  jan: "01", january: "01", feb: "02", february: "02", mar: "03", march: "03",
  apr: "04", april: "04", may: "05", jun: "06", june: "06", jul: "07", july: "07",
  aug: "08", august: "08", sep: "09", sept: "09", september: "09",
  oct: "10", october: "10", nov: "11", november: "11", dec: "12", december: "12"
};

export function parseFlexibleDateIso(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  let m = /\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})[.,]?\s+(\d{4})\b/i.exec(s);
  if (m) {
    const mm = MONTH_MAP[m[2].toLowerCase()];
    if (mm) return `${m[3]}-${mm}-${m[1].padStart(2, "0")}`;
  }
  return "";
}

function parseAmountNum(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.max(0, raw);
  const cleaned = String(raw || "").replace(/[₹,\s]/g, "").replace(/^(?:rs\.?|inr)/i, "");
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function detectCaseType(text: string): CaseTypeCode {
  const t = text.toLowerCase();
  if (/summary\s*(?:civil\s*)?suit|order\s*xxxvii|u\/[o0]\.?\s*xxxvii|order\s*37|सारांश\s*दावा/i.test(t)) return "summary37";
  if (/\b(?:sec(?:tion)?\.?\s*138|u\/s\.?\s*138|n\.?i\.?\s*act|negotiable\s*instruments|cheque\s*bounce|चेक\s*बाऊन्स)\b/i.test(t)) return "ni138";
  if (/\b(?:execution\s*application|darkhast|दरखास्त|exe\.?\s*no)\b/i.test(t)) return "execution";
  if (/\b(?:legal\s*notice|lok\s*adalat|कायदेशीर\s*नोटीस|लोक\s*अदालत)\b/i.test(t)) return "notice";
  return "civil";
}

function detectStage(text: string): string {
  const t = text.toLowerCase();
  if (/disposed|settled|compromise|withdrawn|निकाली|तडजोड/i.test(t)) return "निकाली / तडजोड";
  if (/execution|darkhast|दरखास्त/i.test(t)) return "दरखास्त (Execution)";
  if (/judgment|order\s*pronounced|decree|निकाल|हुकूमनामा/i.test(t)) return "निकाल / हुकूमनामा";
  if (/argument|final\s*hearing|युक्तिवाद/i.test(t)) return "युक्तिवाद (Arguments)";
  if (/cross[-\s]?exam|उलटतपासणी/i.test(t)) return "उलटतपासणी (Cross)";
  if (/evidence|affidavit|पुरावा/i.test(t)) return "पुरावा (Evidence)";
  if (/plea|written\s*statement|जबाब/i.test(t)) return "जबाब / Plea";
  if (/appearance|हजेरी/i.test(t)) return "हजेरी (Appearance)";
  if (/summons|warrant|bailable|nbw|समन्स|वॉरंट/i.test(t)) return "समन्स / वॉरंट";
  if (/notice|नोटीस/i.test(t)) return "नोटीस पाठवली";
  return "केस दाखल";
}

async function decompressBytes(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === "undefined") return null;
  let trimmed = bytes;
  while (trimmed.length > 2 && (trimmed[trimmed.length - 1] === 0x0A || trimmed[trimmed.length - 1] === 0x0D)) {
    trimmed = trimmed.subarray(0, trimmed.length - 1);
  }
  const candidates = trimmed.length !== bytes.length ? [trimmed, bytes] : [bytes];
  for (const cand of candidates) {
    for (const algo of ["deflate", "deflate-raw"] as const) {
      try {
        const input = algo === "deflate-raw" && cand.length > 2 ? cand.subarray(2) : cand;
        const stream = new Blob([input as any]).stream().pipeThrough(new DecompressionStream(algo));
        const out = await new Response(stream).arrayBuffer();
        if (out.byteLength > 0) return new Uint8Array(out);
      } catch {
        // silent fallback, zero unhandled promise rejections
      }
    }
  }
  return null;
}

function decodePdfHexString(hex: string): string {
  const clean = hex.replace(/[^0-9A-Fa-f]/g, "");
  if (!clean) return "";
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const bytes: number[] = [];
  for (let i = 0; i < padded.length; i += 2) bytes.push(parseInt(padded.slice(i, i + 2), 16));
  if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
    let out = "";
    for (let i = 2; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return out;
  }
  if (bytes.length >= 4 && bytes.length % 2 === 0) {
    let z = 0;
    for (let i = 0; i < bytes.length; i += 2) if (bytes[i] === 0) z++;
    if (z >= bytes.length / 4) {
      let out = "";
      for (let i = 0; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      return out;
    }
  }
  return bytes.map((b) => ((b >= 32 && b <= 126) || b === 9 || b === 10 || b === 13 ? String.fromCharCode(b) : " ")).join("");
}

function extractPdfOperatorsText(streamText: string): string {
  const outLines: string[] = [];
  const blocks = streamText.match(/BT[\s\S]*?ET/g) || [streamText];
  const opRe = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+T[dD]\b|(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+Tm\b|\bT\*|\(((?:\\.|[^\\()])*)\)\s*(Tj|'|")|<([0-9A-Fa-f\s]+)>\s*(Tj|'|")|\[((?:\\.|[^\]])*)\]\s*TJ/g;
  for (const blk of blocks) {
    let cur = "";
    let prevTmY: number | null = null;
    const flushLine = () => {
      const s = cur.replace(/[ \t]+/g, " ").trim();
      if (s) outLines.push(s);
      cur = "";
    };
    let m: RegExpExecArray | null;
    opRe.lastIndex = 0;
    while ((m = opRe.exec(blk)) !== null) {
      if (m[1] !== undefined && m[2] !== undefined) {
        const dy = Number(m[2]);
        const dx = Number(m[1]);
        if (Math.abs(dy) > 2.5) flushLine();
        else if (cur && !cur.endsWith(" ") && Math.abs(dx) > 1.2) cur += " ";
      } else if (m[8] !== undefined) {
        const ty = Number(m[8]);
        if (prevTmY !== null && Math.abs(ty - prevTmY) > 2.5) flushLine();
        else if (cur && !cur.endsWith(" ")) cur += " ";
        prevTmY = ty;
      } else if (m[0] === "T*") {
        flushLine();
      } else if (m[9] !== undefined) {
        if (m[10] === "'" || m[10] === '"') flushLine();
        cur += m[9].replace(/\\([()\\])/g, "$1").replace(/\\[nr]/g, " ");
      } else if (m[11] !== undefined) {
        if (m[12] === "'" || m[12] === '"') flushLine();
        cur += decodePdfHexString(m[11]);
      } else if (m[13] !== undefined) {
        const subRe = /\(((?:\\.|[^\\()])*)\)|<([0-9A-Fa-f\s]+)>|(-?\d+(?:\.\d+)?)/g;
        let sm: RegExpExecArray | null;
        while ((sm = subRe.exec(m[13])) !== null) {
          if (sm[1] !== undefined) cur += sm[1].replace(/\\([()\\])/g, "$1");
          else if (sm[2] !== undefined) cur += decodePdfHexString(sm[2]);
          else if (sm[3] !== undefined && Number(sm[3]) < -180 && cur && !cur.endsWith(" ")) cur += " ";
        }
      }
    }
    flushLine();
  }
  return outLines.join("\n");
}

interface PdfExtractedPage {
  pageNumber: number;
  text: string;
  jpegBytes?: Uint8Array;
}

async function extractPdfPagesWithImages(buf: ArrayBuffer): Promise<{ text: string; isScannedPdf: boolean; pages: PdfExtractedPage[] }> {
  const bytes = new Uint8Array(buf);
  const latin1 = new TextDecoder("latin1").decode(bytes);
  const objs = new Map<number, { header: string; streamStart: number; streamEnd: number }>();
  const objRe = /(?:^|[\r\n])(\d+)\s+0\s+obj\b/g;
  let om: RegExpExecArray | null;
  while ((om = objRe.exec(latin1)) !== null) {
    const id = Number(om[1]);
    const bodyStart = om.index + om[0].length;
    const endObj = latin1.indexOf("endobj", bodyStart);
    if (endObj < 0) continue;
    const sIdx = latin1.indexOf("stream", bodyStart);
    let streamStart = -1;
    let streamEnd = -1;
    let headerEnd = endObj;
    if (sIdx >= 0 && sIdx < endObj) {
      headerEnd = sIdx;
      streamStart = sIdx + 6;
      if (latin1[streamStart] === "\r" && latin1[streamStart + 1] === "\n") streamStart += 2;
      else if (latin1[streamStart] === "\n" || latin1[streamStart] === "\r") streamStart += 1;
      const eIdx = latin1.indexOf("endstream", streamStart);
      if (eIdx >= 0 && eIdx < endObj) streamEnd = eIdx;
    }
    objs.set(id, { header: latin1.slice(bodyStart, headerEnd), streamStart, streamEnd });
  }

  const resolveStreamEnd = (o: { header: string; streamStart: number; streamEnd: number }): number => {
    const indM = /\/Length\s+(\d+)\s+0\s+R/.exec(o.header);
    if (indM) {
      const lo = objs.get(Number(indM[1]));
      if (lo) {
        const n = parseInt(lo.header.trim(), 10);
        if (Number.isFinite(n) && n > 0 && o.streamStart + n <= o.streamEnd) return o.streamStart + n;
      }
    } else {
      const dirM = /\/Length\s+(\d+)\b/.exec(o.header);
      if (dirM) {
        const n = parseInt(dirM[1], 10);
        if (Number.isFinite(n) && n > 0 && o.streamStart + n <= o.streamEnd) return o.streamStart + n;
      }
    }
    let end = o.streamEnd;
    if (end - 2 >= o.streamStart && bytes[end - 2] === 13 && bytes[end - 1] === 10) end -= 2;
    else if (end - 1 >= o.streamStart && (bytes[end - 1] === 10 || bytes[end - 1] === 13)) end -= 1;
    return end;
  };

  const readStreamText = async (objId: number): Promise<string> => {
    const o = objs.get(objId);
    if (!o || o.streamStart < 0 || o.streamEnd <= o.streamStart) return "";
    if (/DCTDecode|JPXDecode|\/Image\b/i.test(o.header)) return "";
    const slice = bytes.slice(o.streamStart, resolveStreamEnd(o));
    let dec = "";
    if (/FlateDecode/i.test(o.header)) {
      const d = await decompressBytes(slice);
      if (d) dec = new TextDecoder("latin1").decode(d);
    } else {
      dec = new TextDecoder("latin1").decode(slice);
    }
    if (!dec || (!dec.includes("Tj") && !dec.includes("TJ"))) return "";
    return extractPdfOperatorsText(dec);
  };

  const findLargestJpegInDict = (dictStr: string, depth: number): Uint8Array | undefined => {
    if (depth > 3 || !dictStr) return undefined;
    let best: Uint8Array | undefined;
    const refRe = /(\d+)\s+0\s+R/g;
    let rm: RegExpExecArray | null;
    while ((rm = refRe.exec(dictStr)) !== null) {
      const refObj = objs.get(Number(rm[1]));
      if (!refObj) continue;
      if (refObj.streamStart >= 0 && refObj.streamEnd > refObj.streamStart && /DCTDecode/i.test(refObj.header)) {
        const sl = bytes.slice(refObj.streamStart, resolveStreamEnd(refObj));
        if (sl.length > 2000 && sl[0] === 0xFF && sl[1] === 0xD8 && (!best || sl.length > best.length)) best = sl;
      } else if (refObj.streamStart < 0 && /\/XObject\b|\/[A-Za-z0-9]+\s+\d+\s+0\s+R/.test(refObj.header)) {
        const sub = findLargestJpegInDict(refObj.header, depth + 1);
        if (sub && (!best || sub.length > best.length)) best = sub;
      }
    }
    return best;
  };

  const orderedPageIds: number[] = [];
  const visitedNodes = new Set<number>();
  const collectKids = (nodeId: number) => {
    if (visitedNodes.has(nodeId)) return;
    visitedNodes.add(nodeId);
    const node = objs.get(nodeId);
    if (!node) return;
    if (/\/Type\s*\/Page\b(?!s)/.test(node.header)) {
      orderedPageIds.push(nodeId);
      return;
    }
    const km = /\/Kids\s*\[([\s\S]*?)\]/.exec(node.header);
    if (km) {
      const kr = /(\d+)\s+0\s+R/g;
      let k: RegExpExecArray | null;
      while ((k = kr.exec(km[1])) !== null) collectKids(Number(k[1]));
    }
  };
  for (const [, o] of objs.entries()) {
    if (/\/Type\s*\/Catalog\b/.test(o.header)) {
      const pm = /\/Pages\s+(\d+)\s+0\s+R/.exec(o.header);
      if (pm) collectKids(Number(pm[1]));
    }
  }
  if (!orderedPageIds.length) {
    for (const [id, o] of objs.entries()) {
      if (/\/Type\s*\/Page\b(?!s)/.test(o.header)) orderedPageIds.push(id);
    }
  }

  const pages: PdfExtractedPage[] = [];
  if (orderedPageIds.length) {
    for (let idx = 0; idx < orderedPageIds.length && idx < 220; idx++) {
      const pObj = objs.get(orderedPageIds[idx]);
      if (!pObj) continue;
      const contentIds: number[] = [];
      const arrM = /\/Contents\s*\[([\s\S]*?)\]/.exec(pObj.header);
      if (arrM) {
        const rr = /(\d+)\s+0\s+R/g;
        let r: RegExpExecArray | null;
        while ((r = rr.exec(arrM[1])) !== null) contentIds.push(Number(r[1]));
      } else {
        const singleM = /\/Contents\s+(\d+)\s+0\s+R/.exec(pObj.header);
        if (singleM) contentIds.push(Number(singleM[1]));
      }
      const chunks: string[] = [];
      for (const cid of contentIds) {
        const txt = await readStreamText(cid);
        if (txt.trim()) chunks.push(txt);
      }
      const resIdx = pObj.header.indexOf("/Resources");
      const resSlice = resIdx >= 0 ? pObj.header.slice(resIdx) : pObj.header;
      const jpegBytes = findLargestJpegInDict(resSlice, 0);
      pages.push({ pageNumber: idx + 1, text: chunks.join("\n"), jpegBytes });
    }
  } else {
    let pos = 0; let checked = 0; let pgNo = 0;
    while (pos < latin1.length && checked < 260) {
      const sIdx = latin1.indexOf("stream", pos);
      if (sIdx < 0) break;
      let start = sIdx + 6;
      if (latin1[start] === "\r" && latin1[start + 1] === "\n") start += 2;
      else if (latin1[start] === "\n" || latin1[start] === "\r") start += 1;
      const eIdx = latin1.indexOf("endstream", start);
      if (eIdx < 0) break;
      checked++;
      const hdr = latin1.slice(Math.max(0, sIdx - 240), sIdx);
      const slice = bytes.slice(start, eIdx);
      if (!/DCTDecode|JPXDecode|\/Image\b/i.test(hdr)) {
        let dec = "";
        if (/FlateDecode/i.test(hdr)) { const d = await decompressBytes(slice); if (d) dec = new TextDecoder("latin1").decode(d); }
        else dec = new TextDecoder("latin1").decode(slice);
        if (dec && (dec.includes("Tj") || dec.includes("TJ"))) {
          const t = extractPdfOperatorsText(dec);
          if (t.trim()) pages.push({ pageNumber: ++pgNo, text: t });
        }
      }
      pos = eIdx + 9;
    }
  }

  const combined = pages.map((pg) => pg.text).filter((t) => t.trim()).join("\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return { text: combined.length >= 20 ? combined : "", isScannedPdf: combined.length < 20, pages };
}

export async function extractTextFromPdfBuffer(buf: ArrayBuffer): Promise<{ text: string; isScannedPdf: boolean }> {
  const r = await extractPdfPagesWithImages(buf);
  return { text: r.text, isScannedPdf: r.isScannedPdf };
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cell += ch;
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ",") {
      row.push(cell.trim()); cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = []; cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

function linkBorrowerIfFound(draft: ParsedCaseDraft, borrowers: Borrower[]): ParsedCaseDraft {
  if (!borrowers.length) return draft;
  const dName = normPartyName(draft.borrowerName);
  const dMob = String(draft.mobile || "").replace(/\D/g, "").slice(-10);
  const matched = borrowers.find((b) => {
    const bMob = String(b.mobile || "").replace(/\D/g, "").slice(-10);
    if (dMob.length === 10 && bMob === dMob) return true;
    const bName = normPartyName(b.name || "");
    return Boolean(dName && bName && (bName === dName || bName.includes(dName) || dName.includes(bName)));
  });
  if (matched) {
    draft.borrowerId = matched.id || "";
    if (!draft.borrowerName || draft.borrowerName === "अज्ञात ग्राहक") draft.borrowerName = String(matched.name || "");
    if (!draft.mobile && matched.mobile) draft.mobile = String(matched.mobile);
    // A borrower balance is not evidence of the amount claimed in court.
  }
  return draft;
}

export function parseRawCaseText(rawText: string, fileName: string, borrowers: Borrower[]): ParsedCaseDraft[] {
  const clean = String(rawText || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .trim();
  if (!clean) return [];

  if (/^["\[{]/.test(clean)) {
    try {
      let parsed: any = JSON.parse(clean);
      for (let depth = 0; depth < 3 && typeof parsed === "string"; depth++) {
        const inner = parsed.trim();
        if (/^["\[{]/.test(inner)) parsed = JSON.parse(inner);
        else break;
      }
      const rawArr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.cases) ? parsed.cases : [parsed]);
      const objs = rawArr
        .map((item: any) => {
          if (typeof item === "string") {
            try { return JSON.parse(item); } catch { return null; }
          }
          return item;
        })
        .filter((x: any) => x && typeof x === "object");

      if (objs.length > 0) {
        return objs.map((x: any) => {
          const isEcourts = Boolean(x.cino || x.resparty_name || x.petparty_name || x.date_next_list);
          const rawRes = String(x.resparty_name || x.borrowerName || x.respondent || x.accused || x.partyName || x.name || "अज्ञात ग्राहक").trim();
          const rawType = String(x.type_name || x.caseType || "");
          const regNoStr = x.reg_no && x.reg_year ? `${rawType ? rawType + " " : ""}${x.reg_no}/${x.reg_year}` : "";
          const decisionDate = parseFlexibleDateIso(String(x.date_of_decision || ""));
          const dispName = String(x.disp_name || "").trim();
          const isDisposed = Boolean(decisionDate || dispName || x.status === "closed");
          const purpose = String(x.purpose_name || x.stage || x.caseStage || "").trim();
          const stage = isDisposed
            ? (dispName ? `निकाली (${dispName})` : "निकाली / तडजोड")
            : (purpose || detectStage([x.stage, x.caseStage, x.purpose_name, x.disp_name, x.notes, x.note].filter(Boolean).join(" ")));

          const noteParts: string[] = [];
          if (x.petparty_name) noteParts.push(`वादी: ${String(x.petparty_name).trim()}`);
          const marathiRes = String(x.lresparty_name || "").trim();
          if (marathiRes.length >= 4) noteParts.push(`मराठी नाव: ${marathiRes}`);
          if (decisionDate) noteParts.push(`निर्णय दिनांक: ${decisionDate}`);
          if (x.note && String(x.note).trim()) noteParts.push(String(x.note).trim());
          if (!isEcourts && x.notes) noteParts.push(String(x.notes).trim());

          return linkBorrowerIfFound({
            borrowerName: rawRes,
            mobile: String(x.mobile || x.phone || "").trim(),
            caseType: (CASE_TYPE_LABELS[x.caseType as CaseTypeCode] ? x.caseType : detectCaseType(rawType || [x.type_name, x.case_type, x.caseNo, x.case_no, x.notes].filter(Boolean).join(" "))) as CaseTypeCode,
            cnr: String(x.cino || x.cnr || x.cnrNumber || x.CNR || "").trim().toUpperCase(),
            caseNo: (regNoStr || String(x.case_no || x.caseNo || x.caseNumber || x.registrationNo || "")).trim(),
            courtName: String(x.establishment_name || x.courtName || x.court || x.district_name || "").trim(),
            judgeName: String(x.court_no_desg_name || x.judgeName || x.judge || "").trim(),
            filingDate: parseFlexibleDateIso(String(x.filingDate || "")),
            stage,
            status: isDisposed ? "closed" : "active",
            nextHearingDate: isDisposed ? "" : parseFlexibleDateIso(String(x.date_next_list || x.nextHearingDate || x.nextDate || "")),
            lastHearingDate: parseFlexibleDateIso(String(x.date_last_list || "")),
            advocateName: String(x.advocateName || x.advocate || "").trim(),
            advocateMobile: String(x.advocateMobile || "").trim(),
            oppositeAdvocate: String(x.oppositeAdvocate || "").trim(),
            claimAmount: parseAmountNum(x.claimAmount || x.amount || 0),
            expensesTotal: parseAmountNum(x.expensesTotal || x.expenses || 0),
            recoveredTotal: parseAmountNum(x.recoveredTotal || x.recovered || 0),
            chequeBounceDate: parseFlexibleDateIso(String(x.chequeBounceDate || "")),
            noticeDate: parseFlexibleDateIso(String(x.noticeDate || "")),
            notes: noteParts.join(" • "),
            orderNote: isDisposed ? `निर्णय: ${dispName || "निकाली"}` : (purpose ? `eCourts: ${purpose}` : `eCourts सिंक: ${fileName}`),
            sourceFileName: fileName
          }, borrowers);
        });
      }
    } catch {
      // fall through to CSV / free text
    }
  }

  const firstLine = clean.split(/\r?\n/)[0] || "";
  if (fileName.toLowerCase().endsWith(".csv") || (firstLine.split(",").length >= 4 && clean.includes("\n"))) {
    const rows = parseCsvRows(clean);
    if (rows.length >= 2) {
      const hdr = rows[0].map((h) => h.toLowerCase());
      const col = (...keys: string[]) => hdr.findIndex((h) => keys.some((k) => h.includes(k)));
      const iName = col("name", "borrower", "respondent", "accused", "party", "ग्राहक");
      const iCnr = col("cnr");
      const iNo = col("case no", "case_no", "caseno", "reg");
      const iCourt = col("court", "कोर्ट");
      const iJudge = col("judge", "bench", "न्यायाधीश");
      const iStage = col("stage", "status", "purpose", "स्टेज");
      const iNext = col("next", "hearing", "tarikh", "पुढची");
      const iFile = col("filing", "filed", "दाखल");
      const iClaim = col("claim", "amount", "दावा", "रक्कम");
      const iExp = col("expense", "fee", "खर्च");
      const iRec = col("recover", "paid", "वसुली");
      const iAdv = col("advocate", "lawyer", "वकील");
      const iMob = col("mobile", "phone", "मोबाईल");
      const iNote = col("note", "order", "remark", "टीप");
      if (iName >= 0 || iCnr >= 0 || iNo >= 0) {
        return rows.slice(1).map((r) => {
          const joined = r.join(" ");
          return linkBorrowerIfFound({
            borrowerName: (iName >= 0 ? r[iName] : "") || "अज्ञात ग्राहक",
            mobile: iMob >= 0 ? r[iMob] : "",
            caseType: detectCaseType(joined),
            cnr: (iCnr >= 0 ? r[iCnr] : "").toUpperCase(),
            caseNo: iNo >= 0 ? r[iNo] : "",
            courtName: iCourt >= 0 ? r[iCourt] : "",
            judgeName: iJudge >= 0 ? r[iJudge] : "",
            filingDate: iFile >= 0 ? parseFlexibleDateIso(r[iFile]) : "",
            stage: (iStage >= 0 && r[iStage]) ? r[iStage] : detectStage(joined),
            nextHearingDate: iNext >= 0 ? parseFlexibleDateIso(r[iNext]) : "",
            advocateName: iAdv >= 0 ? r[iAdv] : "",
            claimAmount: iClaim >= 0 ? parseAmountNum(r[iClaim]) : 0,
            expensesTotal: iExp >= 0 ? parseAmountNum(r[iExp]) : 0,
            recoveredTotal: iRec >= 0 ? parseAmountNum(r[iRec]) : 0,
            notes: iNote >= 0 ? r[iNote] : "",
            sourceFileName: fileName
          }, borrowers);
        }).filter((d) => d.borrowerName !== "अज्ञात ग्राहक" || d.cnr || d.caseNo);
      }
    }
  }

  const cnrMatch = /\b([A-Z]{4}\d{12})\b/i.exec(clean);
  const caseNoMatch = /(?:SCC|RCC|RCS|Spl\.?\s*C\.?\s*S\.?|Summary\s*Suit|Cri\.?\s*M\.?\s*A\.?|Reg\.?\s*C\.?\s*S\.?|Exe\.?|Darkhast|Case\s*No\.?)[:\s#-]*([A-Z0-9\/\-]{2,26})/i.exec(clean);
  const nextDateMatch = /(?:Next\s*Hearing\s*Date|Next\s*Date|Next\s*Purpose\s*Date|पुढची\s*तारीख|सुनावणी\s*दिनांक)[:\s-]*([^\n,;]{6,26})/i.exec(clean);
  const filingDateMatch = /(?:Filing\s*Date|Date\s*of\s*Filing|Registration\s*Date|दाखल\s*दिनांक)[:\s-]*([^\n,;]{6,26})/i.exec(clean);
  const bounceDateMatch = /(?:Bounce\s*Date|Cheque\s*Return\s*Date|Dishonour\s*Date|चेक\s*बाऊन्स\s*दिनांक)[:\s-]*([^\n,;]{6,26})/i.exec(clean);
  const noticeDateMatch = /(?:Notice\s*Date|Legal\s*Notice\s*Date|नोटीस\s*दिनांक)[:\s-]*([^\n,;]{6,26})/i.exec(clean);
  const courtMatch = /(?:Court\s*Name|Court\s*Number\s*and\s*Judge|In\s*the\s*Court\s*of|कोर्टाचे\s*नाव|न्यायालय)[:\s-]*([^\n]{3,90})/i.exec(clean);
  const judgeMatch = /(?:Judge|Bench|Coram|Hon'?ble|न्यायाधीश)[:\s-]*([^\n]{3,70})/i.exec(clean);
  const stageMatch = /(?:Case\s*Stage|Purpose|Stage|स्टेज)[:\s-]*([^\n]{3,60})/i.exec(clean);
  const advMatch = /(?:Advocate|Counsel|वकील)[:\s-]*([^\n,;]{3,55})/i.exec(clean);
  const amtMatch = /(?:Claim\s*Amount|Cheque\s*Amount|Suit\s*Amount|Amount|दावा\s*रक्कम|रक्कम)[:\s-]*(?:₹|Rs\.?|INR)?\s*([0-9,]+(?:\.\d{1,2})?)/i.exec(clean)
    || /(?:₹|Rs\.?|INR)\s*([0-9,]{3,14}(?:\.\d{1,2})?)/i.exec(clean);
  const mobMatch = /\b([6-9]\d{9})\b/.exec(clean);

  let partyName = "";
  const partyPatterns = [
    /(?:Respondent|Accused|Defendant|Opposite\s*Party|प्रतिवादी|आरोपी|ग्राहक)\s*(?:and\s*Advocate)?[:\s-]*\n?\s*(?:1\)?\s*)?([^\n]{3,65})/i,
    /(?:Versus|V\/s\.?|Vs\.?)\s*\n?\s*(?:1\)?\s*)?([^\n]{3,65})/i
  ];
  for (const re of partyPatterns) {
    const pm = re.exec(clean);
    if (pm?.[1]) {
      const cand = pm[1].replace(/Advocate.*$/i, "").replace(/[.,;:\-]+$/, "").trim();
      if (cand.length >= 3) { partyName = cand; break; }
    }
  }
  if (!partyName) {
    const low = normStr(clean);
    const hit = borrowers.find((b) => {
      const bn = normStr(b.name || "");
      return bn.length >= 4 && low.includes(bn);
    });
    if (hit) partyName = String(hit.name || "");
  }
  if (!partyName) {
    partyName = fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || "अज्ञात ग्राहक";
  }

  return [linkBorrowerIfFound({
    borrowerName: partyName.slice(0, 120),
    mobile: mobMatch?.[1] || "",
    caseType: detectCaseType(clean),
    cnr: cnrMatch?.[1]?.toUpperCase() || "",
    caseNo: caseNoMatch ? caseNoMatch[0].replace(/\s+/g, " ").trim().slice(0, 40) : "",
    courtName: courtMatch?.[1]?.trim().slice(0, 90) || "",
    judgeName: judgeMatch?.[1]?.trim().slice(0, 70) || "",
    filingDate: filingDateMatch ? parseFlexibleDateIso(filingDateMatch[1]) : "",
    stage: stageMatch?.[1] ? detectStage(stageMatch[1]) : detectStage(clean),
    nextHearingDate: nextDateMatch ? parseFlexibleDateIso(nextDateMatch[1]) : "",
    advocateName: advMatch?.[1]?.trim().slice(0, 55) || "",
    claimAmount: amtMatch ? parseAmountNum(amtMatch[1]) : 0,
    chequeBounceDate: bounceDateMatch ? parseFlexibleDateIso(bounceDateMatch[1]) : "",
    noticeDate: noticeDateMatch ? parseFlexibleDateIso(noticeDateMatch[1]) : "",
    orderNote: `फाईल अपलोड: ${fileName}`,
    notes: clean.slice(0, 260),
    sourceFileName: fileName
  }, borrowers)];
}

export async function parseUploadedCaseFile(file: File, borrowers: Borrower[]): Promise<{ drafts: ParsedCaseDraft[]; warning?: string }> {
  const name = file.name || "case_file";
  const isPdf = file.type === "application/pdf" || name.toLowerCase().endsWith(".pdf");
  if (isPdf) {
    const buf = await file.arrayBuffer();
    const { text, isScannedPdf } = await extractTextFromPdfBuffer(buf);
    if (!text || isScannedPdf) {
      return {
        drafts: [],
        warning: "ही PDF स्कॅन केलेली इमेज PDF आहे (यात मजकूर लेयर नाही). कृपया eCourts मधील मजकूर खालील बॉक्समध्ये पेस्ट करा किंवा .txt/.csv/.json फाईल अपलोड करा."
      };
    }
    return { drafts: parseRawCaseText(text, name, borrowers) };
  }
  const text = await file.text();
  return { drafts: parseRawCaseText(text, name, borrowers) };
}

export function buildCaseUpsertPlan(existingCases: CourtCase[], draft: ParsedCaseDraft): CaseUpsertPlan {
  const dCnr = String(draft.cnr || "").replace(/[\s-]/g, "").toUpperCase();
  const dNo = normStr(draft.caseNo || "");
  const dName = normPartyName(draft.borrowerName || "");

  let match: CourtCase | undefined;
  let matchReason = "";
  const validCaseNo = isCompleteCaseNo(draft.caseNo) ? String(draft.caseNo || "").trim() : "";
  const safeJudge = sanitizeJudgeName(draft.judgeName);
  const candidateMatches: CourtCase[] = [];

  if (dCnr) {
    if (!/^[A-Z0-9]{16}$/.test(dCnr)) throw new Error("Review invalid CNR");
    const hits = existingCases.filter(c => c.cnr?.replace(/[\s-]/g, "").toUpperCase() === dCnr);
    if (hits.length > 1) throw new Error("Multiple cases share a CNR. Review before importing.");
    match = hits[0];
    if (match) matchReason = "CNR matched";
  }
  if (!match) {
    const dToks = dName.split(/\s+/).filter(t => t.length >= 2);
    for (const c of existingCases) {
      const sameBorrower = Boolean(draft.borrowerId && c.borrowerId && c.borrowerId === draft.borrowerId);
      const cName = normPartyName(c.borrowerName);
      const cToks = cName.split(/\s+/).filter(t => t.length >= 2);
      const sameName = Boolean(dName && dName !== normPartyName("अज्ञात ग्राहक") && (cName === dName || isFuzzySameParty(c.borrowerName, draft.borrowerName || "") || (dToks.length >= 2 && cToks.length >= 2 && dToks[0] === cToks[0] && dToks[dToks.length - 1] === cToks[cToks.length - 1])));
      if (dCnr && c.cnr) continue;
      if (sameBorrower || sameName || (validCaseNo && dNo === normStr(c.caseNo || ""))) candidateMatches.push(c);
    }
    if (candidateMatches.length === 1) {
      const only = candidateMatches[0];
      const cNo = normStr(only.caseNo || "");
      if (!validCaseNo || !cNo || dNo === cNo) {
        match = only;
        matchReason = "Matched existing case (anti-duplicate)";
      }
    }
  }

  const nowIso = new Date().toISOString();

  if (!match) {
    const hearings: CaseHearing[] = [];
    if (draft.nextHearingDate) {
      hearings.push({
        date: draft.lastHearingDate || draft.filingDate || "",
        stage: draft.stage || "केस दाखल",
        orderNote: draft.orderNote || "",
        nextDate: draft.nextHearingDate
      });
    }
    const created = normalizeCaseRecord({
      id: dCnr ? "cnr_"+dCnr : crypto.randomUUID(),
      borrowerId: draft.borrowerId || "",
      borrowerName: draft.borrowerName || "अज्ञात ग्राहक",
      mobile: draft.mobile || "",
      caseType: draft.caseType || "ni138",
      cnr: dCnr,
      caseNo: validCaseNo,
      courtName: draft.courtName || "",
      judgeName: safeJudge,
      filingDate: draft.filingDate || "",
      stage: draft.stage || "केस दाखल",
      status: (draft.status === "closed" || String(draft.stage || "").startsWith("निकाली")) ? "closed" : "active",
      nextHearingDate: draft.nextHearingDate || "",
      advocateName: draft.advocateName || "",
      advocateMobile: draft.advocateMobile || "",
      oppositeAdvocate: draft.oppositeAdvocate || "",
      claimAmount: draft.claimAmount || 0,
      expensesTotal: draft.expensesTotal || 0,
      recoveredTotal: draft.recoveredTotal || 0,
      chequeBounceDate: draft.chequeBounceDate || "",
      noticeDate: draft.noticeDate || "",
      notes: draft.notes || "",
      hearings,
      ledgerEntries: [],
      sourceFileName: draft.sourceFileName || "",
      createdAt: nowIso,
      updatedAt: nowIso
    }, "");
    return { action: "create", matchReason: candidateMatches.length ? "जुळणारे नाव आढळले — रिव्ह्यू करून निवडा" : "नवीन केस तयार होईल", mergedCase: created, changes: ["नवीन केस फाईल तयार"], needsManualLink: candidateMatches.length > 0, candidateMatches: candidateMatches.length ? candidateMatches : undefined };
  }

  const changes: string[] = [];
  const merged: CourtCase = {
    ...match,
    hearings: [...(match.hearings || [])],
    ledgerEntries: [...(match.ledgerEntries || [])],
    updatedAt: nowIso
  };

  const applyStr = (key: keyof CourtCase, val: string | undefined, label: string) => {
    const cleanVal = String(val || "").trim();
    if (cleanVal && cleanVal !== String(merged[key] || "").trim()) {
      (merged as any)[key] = cleanVal;
      changes.push(`${label}: ${cleanVal}`);
    }
  };

  if (draft.borrowerName && draft.borrowerName.trim().length >= 3 && draft.borrowerName !== "अज्ञात ग्राहक" && /summary\s*suit|\.pdf|civil\s*suit|plaint/i.test(merged.borrowerName || "")) {
    merged.borrowerName = draft.borrowerName.trim();
    changes.push(`प्रतिवादी नाव सुधारले: ${merged.borrowerName}`);
  }
  applyStr("cnr", dCnr, "CNR");
  if (!merged.caseNo) applyStr("caseNo", validCaseNo, "केस क्र.");
  applyStr("courtName", draft.courtName, "कोर्ट");
  applyStr("judgeName", safeJudge, "न्यायाधीश");
  if (draft.filingDate && !(draft.filingDate.endsWith("-01-01") && merged.filingDate && !merged.filingDate.endsWith("-01-01"))) {
    applyStr("filingDate", draft.filingDate, "दाखल दिनांक");
  }
  applyStr("advocateName", draft.advocateName, "वकील");
  applyStr("advocateMobile", draft.advocateMobile, "वकील मोबाईल");
  applyStr("mobile", draft.mobile, "मोबाईल");
  applyStr("chequeBounceDate", draft.chequeBounceDate, "बाऊन्स दिनांक");
  applyStr("noticeDate", draft.noticeDate, "नोटीस दिनांक");
  if (draft.caseType && draft.caseType !== "civil" && merged.caseType === "civil") {
    merged.caseType = draft.caseType;
    changes.push(`प्रकार: ${CASE_TYPE_LABELS[draft.caseType] || draft.caseType}`);
  }
  if (draft.borrowerId && !merged.borrowerId) merged.borrowerId = draft.borrowerId;
  if (draft.claimAmount && draft.claimAmount > 0 && !merged.claimAmount) {
    merged.claimAmount = draft.claimAmount;
    changes.push(`दावा रक्कम: ₹${draft.claimAmount.toLocaleString("en-IN")}`);
  }
  if (draft.notes && draft.notes.trim() && !(merged.notes || "").includes(draft.notes.trim().slice(0, 24))) {
    merged.notes = [merged.notes, draft.notes.trim()].filter(Boolean).join(" • ").slice(0, 600);
  }

  const nextChanged = Boolean(draft.nextHearingDate && draft.nextHearingDate !== merged.nextHearingDate);
  const stageChanged = Boolean(draft.stage && draft.stage !== merged.stage);
  if (nextChanged || stageChanged) {
    if (merged.nextHearingDate) {
      merged.hearings.unshift({
        date: merged.nextHearingDate,
        stage: merged.stage,
        orderNote: draft.orderNote || `स्मार्ट अपलोड अपडेट (${draft.sourceFileName || "फाईल"})`,
        nextDate: draft.nextHearingDate || ""
      });
    }
    if (draft.stage) {
      merged.stage = draft.stage;
      if (draft.status === "closed" || draft.stage.startsWith("निकाली")) merged.status = "closed";
      changes.push(`स्टेज: ${draft.stage}`);
    }
    if (draft.nextHearingDate) {
      merged.nextHearingDate = draft.nextHearingDate;
      changes.push(`पुढची तारीख: ${draft.nextHearingDate}`);
    }
  }
  if (draft.status === "closed") { merged.status = "closed"; merged.nextHearingDate = ""; }
    if (!changes.length) changes.push("फाईलमधील माहिती आधीच अद्ययावत आहे (तारीख सिंक)");
  return { action: "update", matchReason, existingCase: match, mergedCase: merged, changes };
}

function totalDocPagesCount(c: CourtCase): number {
  const cf = (c.caseFiles || []).reduce((acc, d) => acc + Math.max(1, d.tags?.length || d.pageSubDocIds?.length || 1), 0);
  const cd = (c.courtDocs || []).reduce((acc, d) => acc + Math.max(1, d.pageSubDocIds?.length || d.pageCount || 1), 0);
  return cf + cd;
}

export async function reviewDuplicateGroups(cases: CourtCase[], current: () => boolean) {
  if(cases.length>=120 && typeof Worker!=="undefined" && current()){
    let worker:Worker|undefined;
    let timer:ReturnType<typeof setInterval>|undefined;
    try{
      worker=new Worker(new URL("./duplicate-worker.js",import.meta.url),{type:"module"});
      const rows=cases.map(({id,caseType,caseNo,cnr,borrowerName,parentCaseId,duplicateOf})=>({id,caseType,caseNo,cnr,borrowerName,parentCaseId,duplicateOf}));
      const pairs=await new Promise<string[][]|null>((resolve,reject)=>{
        const started=Date.now();
        timer=setInterval(()=>{if(!current())resolve(null);else if(Date.now()-started>60000)reject(Error("Worker timeout"));},200);
        worker!.onmessage=e=>resolve(e.data);
        worker!.onerror=reject;
        worker!.postMessage(rows);
      });
      if(!pairs || !current())return null;
      const byId=new Map(cases.map(c=>[c.id,c]));
      return pairs.map(group=>group.map(id=>byId.get(id)!));
    }catch{ /* cooperative fallback */ }
    finally{clearInterval(timer);worker?.terminate();}
  }
  const scan = duplicateScan(cases);
  while (current()) {
    const step = scan.next();
    if (step.done) return step.value;
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return null;
}

// Group a reviewed duplicate without moving or destroying the evidence.
export async function setDuplicateLink(uid:string, primary:CourtCase, copy:CourtCase, undo=false){
  const col=caseCollection(uid);
  if(primary.id===copy.id||primary.duplicateOf||(!undo&&copy.duplicateOf)||(undo&&copy.duplicateOf!==primary.id))throw new Error("Invalid link");
  if(!undo){
    if(copy.cnr&&copy.cnr!==primary.cnr)throw new Error("Select the CNR case as primary");
    if(copy.caseType!==primary.caseType||copy.parentCaseId||primary.parentCaseId===copy.id)throw new Error("Different proceedings");
    if(copy.ledgerEntries.length||copy.recoveredTotal||copy.expensesTotal||copy.nextHearingDate||copy.tasks?.some(t=>!t.done)||copy.claimAmount&&toPaise(copy.claimAmount)!==toPaise(primary.claimAmount))throw new Error("Review money, hearing and tasks before grouping");
    for(const key of ["parentCaseId","duplicateOf"])if(!(await col.where(key,"==",copy.id).limit(1).get({source:"server"})).empty)throw new Error("Case already has linked records");
  }
  const a=col.doc(segment(primary.id)),b=col.doc(segment(copy.id));
  await db.runTransaction(async(tx:any)=>{
    const [left,right]=await Promise.all([tx.get(a),tx.get(b)]);
    caseCollection(uid);
    if(!left.exists||!right.exists)throw new Error("Case is missing");
    checkRevision(left,primary);checkRevision(right,copy);
    for(const [ref,snap] of [[a,left],[b,right]]){
      const caseAuditId=crypto.randomUUID();
      const row={...snap.data(),id:ref.id,caseAuditId,caseRevision:(snap.data().caseRevision||0)+1,updatedAt:new Date().toISOString()};
      if(ref===b){if(undo)delete row.duplicateOf;else row.duplicateOf=primary.id}
      tx.set(ref,row);
      writeAtomicAuditLog(tx,uid,"CASE_UPDATED",(undo?"Unlink ":"Group ")+copy.id+" / "+primary.id,"",caseAuditId);
    }
  });
}

const VALID_ECOURT_STATES = new Set(["AN","AP","AR","AS","BR","CG","CH","DD","DL","DN","GA","GJ","HP","HR","JH","JK","KA","KL","LA","LD","MH","ML","MN","MP","MZ","NL","OD","OR","PB","PY","RJ","SK","TG","TN","TR","TS","UK","UP","UT","WB"]);
export function isRealEcourtsCnr(raw?: string): boolean {
  const c = String(raw || "").trim().toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]{2}\d{12}$/.test(c) && VALID_ECOURT_STATES.has(c.slice(0, 2));
}

export async function copyCaseDocBlobs(uid: string, fromCaseId: string, toCaseId: string): Promise<number> {
  if (!fromCaseId || !toCaseId || fromCaseId === toCaseId) return 0;
  const fromRef = caseCollection(uid).doc(segment(fromCaseId)).collection("docs");
  const toRef = caseCollection(uid).doc(segment(toCaseId)).collection("docs");
  const snap = await fromRef.get({ source: "server" });
  let copied = 0;
  for (const d of snap.docs) {
    const data = d.data();
    if (data && data.dataUrl) {
      await toRef.doc(segment(d.id)).set({ ...data, updatedAt: new Date().toISOString() });
      copied++;
    }
  }
  return copied;
}

export function pickMasterAndSecondaryCase(a: CourtCase, b: CourtCase): [CourtCase, CourtCase] {
  const pa = totalDocPagesCount(a);
  const pb = totalDocPagesCount(b);
  if (pa !== pb) return pa > pb ? [a, b] : [b, a];
  const ra = isRealEcourtsCnr(a.cnr);
  const rb = isRealEcourtsCnr(b.cnr);
  if (ra !== rb) return ra ? [a, b] : [b, a];
  if (Boolean(a.cnr) !== Boolean(b.cnr)) return a.cnr ? [a, b] : [b, a];
  return (a.createdAt || "") <= (b.createdAt || "") ? [a, b] : [b, a];
}

export function mergeCourtCasePair(master: CourtCase, sec: CourtCase, opts?: { allowManual?: boolean }): CourtCase {
  const allowManual = Boolean(opts?.allowManual);
  const mCnr = String(master.cnr || "").trim().toUpperCase();
  const sCnr = String(sec.cnr || "").trim().toUpperCase();
  const mReal = isRealEcourtsCnr(mCnr);
  const sReal = isRealEcourtsCnr(sCnr);
  if (!allowManual && mCnr && sCnr && mCnr !== sCnr && mReal && sReal) throw new Error("CNR conflict");
  if (!allowManual && sec.caseFiles?.length && master.id !== sec.id) throw new Error("दुसऱ्या केसमध्येही PDF फाईल्स आहेत; आधी त्या तपासा.");
  const resolvedCnr = mReal ? mCnr : (sReal ? sCnr : (mCnr || sCnr || ""));
  const cfKey = (f: NonNullable<CourtCase["caseFiles"]>[number]) => f.sha256 || `${f.fileName}|${f.uploadedAt}`;
  const cfSeen = new Set((master.caseFiles || []).map(cfKey));
  const mergedCaseFiles = [...(master.caseFiles || [])];
  for (const f of sec.caseFiles || []) { const k = cfKey(f); if (!cfSeen.has(k)) { cfSeen.add(k); mergedCaseFiles.push(f); } }
  const cdKey = (d: CourtCaseDoc) => `${d.slot}|${d.label || ""}|${d.exhibitTag || ""}|${d.pageNumber || ""}`;
  const cdSeen = new Set((master.courtDocs || []).map(cdKey));
  const mergedCourtDocs = [...(master.courtDocs || [])];
  for (const d of sec.courtDocs || []) { const k = cdKey(d); if (!cdSeen.has(k)) { cdSeen.add(k); mergedCourtDocs.push(d); } }
  const srSeen = new Set((master.salaryReceipts || []).map((r) => `${r.month}|${r.amount}|${r.status}`));
  const mergedSalaryReceipts = [...(master.salaryReceipts || [])];
  for (const r of sec.salaryReceipts || []) {
    const k = `${r.month}|${r.amount}|${r.status}`;
    if (!srSeen.has(k)) { srSeen.add(k); mergedSalaryReceipts.push(r); }
  }
  const pickDate = (d1?: string, d2?: string) => {
    if (d1 && !d1.endsWith("-01-01")) return d1;
    if (d2 && !d2.endsWith("-01-01")) return d2;
    return d1 || d2 || "";
  };
  const pickNext = (d1?: string, d2?: string) => (d1 && d2 ? (d1 >= d2 ? d1 : d2) : (d1 || d2 || ""));
  const hMap = new Map<string, CaseHearing>();
  for (const h of [...(master.hearings || []), ...(sec.hearings || [])]) {
    const k = `${h.date || ""}|${h.nextDate || ""}|${h.stage || ""}`;
    if (!hMap.has(k)) hMap.set(k, h);
  }
  const lSeen = new Set((master.ledgerEntries || []).map((x) => `${x.date}|${x.kind}|${x.amount}|${x.note}`));
  const mergedLedger = [...(master.ledgerEntries || [])];
  for (const le of sec.ledgerEntries || []) {
    const k = `${le.date}|${le.kind}|${le.amount}|${le.note}`;
    if (!lSeen.has(k)) { lSeen.add(k); mergedLedger.push(le); }
  }
  const mergedNotes = [master.notes, sec.notes]
    .map((x) => String(x || "").trim())
    .filter((v, i, arr) => v && (i === 0 || !arr[0].includes(v.slice(0, 24))))
    .join(" • ")
    .slice(0, 600);
  const mergedType: CaseTypeCode = master.caseType !== "civil" ? master.caseType : (sec.caseType || master.caseType);
  const mergedStage = master.stage && master.stage !== "केस दाखल" ? master.stage : (sec.stage || master.stage);
  return {
    ...sec,
    ...master,
    id: master.id,
    borrowerId: master.borrowerId || sec.borrowerId || "",
    borrowerName: (/[{}\[\]~|]/.test(master.borrowerName) && !/[{}\[\]~|]/.test(sec.borrowerName)) ? sec.borrowerName : (!/[{}\[\]~|]/.test(master.borrowerName) && /[{}\[\]~|]/.test(sec.borrowerName)) ? master.borrowerName : (master.borrowerName.length >= sec.borrowerName.length ? master.borrowerName : sec.borrowerName),
    mobile: master.mobile || sec.mobile || "",
    caseType: mergedType,
    cnr: resolvedCnr,
    caseNo: isCompleteCaseNo(master.caseNo) ? master.caseNo : (isCompleteCaseNo(sec.caseNo) ? sec.caseNo : (master.caseNo || sec.caseNo || "")),
    courtName: master.courtName || sec.courtName || "",
    judgeName: master.judgeName || sec.judgeName || "",
    filingDate: pickDate(master.filingDate, sec.filingDate),
    stage: mergedStage,
    status: (master.status === "closed" || sec.status === "closed") ? "closed" : "active",
    nextHearingDate: pickNext(master.nextHearingDate, sec.nextHearingDate),
    advocateName: master.advocateName || sec.advocateName || "",
    advocateMobile: master.advocateMobile || sec.advocateMobile || "",
    oppositeAdvocate: master.oppositeAdvocate || sec.oppositeAdvocate || "",
    claimAmount: Math.max(Number(master.claimAmount || 0), Number(sec.claimAmount || 0)),
    courtFeePaid: Math.max(Number(master.courtFeePaid || 0), Number(sec.courtFeePaid || 0)),
    expensesTotal: (() => { const es = mergedLedger.filter((e: any) => e && (e.kind || e.type) === "expense"); return es.length ? paiseToRupees(es.reduce((a: bigint, e: any) => a + toPaise(e.amount || 0), 0n)) : Math.max(Number(master.expensesTotal || 0), Number(sec.expensesTotal || 0)); })(),
    recoveredTotal: (() => { const rs = mergedLedger.filter((e: any) => e && (e.kind || e.type) === "recovery"); return rs.length ? paiseToRupees(rs.reduce((a: bigint, e: any) => a + toPaise(e.amount || 0), 0n)) : Math.max(Number(master.recoveredTotal || 0), Number(sec.recoveredTotal || 0)); })(),
    challanGrn: master.challanGrn || sec.challanGrn || "",
    loanDate: master.loanDate || sec.loanDate || "",
    chequeBounceDate: master.chequeBounceDate || sec.chequeBounceDate || "",
    noticeDate: master.noticeDate || sec.noticeDate || "",
    notes: mergedNotes,
    hearings: Array.from(hMap.values()),
    ledgerEntries: mergedLedger,
    caseFiles: mergedCaseFiles,
    courtDocs: mergedCourtDocs,
    salaryReceipts: mergedSalaryReceipts,
    monthlySalaryAmount: Math.max(Number(master.monthlySalaryAmount || 0), Number(sec.monthlySalaryAmount || 0)),
    ...(master.fullSettlement || sec.fullSettlement ? { fullSettlement: master.fullSettlement || sec.fullSettlement } : {}),
    userClosed: Boolean(master.userClosed && sec.userClosed),
    legalMeta: { ...(sec.legalMeta || {}), ...(master.legalMeta || {}), isDraft: false },
    updatedAt: new Date().toISOString()
  };
}

export function recoverableExpenses(c: CourtCase) {
  const costs = (c.ledgerEntries || []).reduce((sum, e) => e.kind === "expense" && e.internalCost ? sum + toPaise(e.amount) : sum, 0n);
  const total = toPaise(c.expensesTotal || 0);
  return total > costs ? total - costs : 0n;
}

export const DEFAULT_ADVOCATE_FEE = 6000;
const K_DUP_VERIFIED = "vyaj_cases_dup_verified_v1";
export function getVerifiedDupSet(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(K_DUP_VERIFIED+":"+getState().user?.uid) || "[]") as string[]); } catch { return new Set(); }
}
export function markDupGroupVerified(group: CourtCase[]): void {
  const s = getVerifiedDupSet();
  s.add(group.map((x) => x.id).sort().join("|"));
  try { localStorage.setItem(K_DUP_VERIFIED+":"+getState().user?.uid, JSON.stringify([...s])); } catch { /* ignore */ }
}
export function isCaseClosedOrWithdrawn(c: CourtCase): boolean {
  return Boolean(c.userClosed) || c.status !== "active" || /withdraw|मागे|तडजोड बंद|disposed|closed|dismissed/i.test(c.stage || "");
}
export function isCaseWithdrawn(c: CourtCase): boolean {
  return /withdraw|मागे/i.test(c.stage || "") || /withdraw|मागे/i.test(c.settlementMode || "");
}
export function getCaseRecoveryAmt(c: CourtCase): number {
  return Number(c.recoveredTotal || 0) || (isCaseClosedOrWithdrawn(c) && Number(c.settlementAmount || 0) > 0 ? Number(c.settlementAmount) : 0);
}
export function getEffectivePrincipal(c: CourtCase): number {
  if (Number(c.decreePrincipal || 0) > 0) return Number(c.decreePrincipal);
  if (Number(c.claimAmount || 0) > 0) return Number(c.claimAmount);
  for (const f of c.caseFiles || []) {
    if(f.verified!==true)continue;
    const fl = (f.fields || {}) as Record<string, unknown>;
    const raw = fl.claimAmount || fl.principal || fl.amount || "";
    const n = Number(String(raw).replace(/[^\d.]/g, ""));
    if (n > 0) return n;
  }
  return 0;
}
export function getCaseFees(c: CourtCase): { adv: number; bSum: number; bDec: number; otherExp: number; totalExp: number } {
  const lm = (c.legalMeta || {}) as Record<string, unknown>;
  const advP = toPaise(typeof c.advocateFeeAgreed === "number" && c.advocateFeeAgreed > 0 ? c.advocateFeeAgreed : 0);
  const bSumP = toPaise(Math.max(0, Number(lm.bailiffSummonsFee || 0) || 0));
  const bDecP = toPaise(Math.max(0, Number(lm.bailiffDecreeFee || 0) || 0));
  const rawExpP = toPaise(Math.max(0, Number(c.expensesTotal || 0) || 0));
  let advLedgerP = 0n, bailiffLedgerP = 0n;
  for (const e of c.ledgerEntries || []) {
    if (!e || e.kind !== "expense") continue;
    const tag = `${String((e as any).category || "")} ${String(e.note || "")}`;
    if (/advocate|वकील/i.test(tag)) advLedgerP += toPaise(Math.max(0, Number(e.amount || 0) || 0));
    else if (/bailiff|बेलिफ/i.test(tag)) bailiffLedgerP += toPaise(Math.max(0, Number(e.amount || 0) || 0));
  }
  const bailiffTotalP = bSumP + bDecP;
  const overlapP = (advLedgerP < advP ? advLedgerP : advP) + (bailiffLedgerP < bailiffTotalP ? bailiffLedgerP : bailiffTotalP);
  const otherExpP = rawExpP > overlapP ? rawExpP - overlapP : 0n;
  const totalExpP = advP + bailiffTotalP + otherExpP;
  return { adv: paiseToRupees(advP), bSum: paiseToRupees(bSumP), bDec: paiseToRupees(bDecP), otherExp: paiseToRupees(otherExpP), totalExp: paiseToRupees(totalExpP) };
}
export function getMissingCaseFields(c: CourtCase): string[] {
  if (isCaseClosedOrWithdrawn(c)) return [];
  const miss: string[] = [];
  if (!getEffectivePrincipal(c)) miss.push("दावा रक्कम");
  if (!c.caseNo && !c.cnr) miss.push("केस क्र./CNR");
  if (!c.courtName) miss.push("कोर्ट नाव");
  if (!c.nextHearingDate) miss.push("पुढील तारीख");
  if (!c.advocateName) miss.push("वकील नाव");
  if (!c.mobile) miss.push("मोबाईल");
  return miss;
}
export function getPdfSummaryFields(c: CourtCase): string[] {
  return (c.caseFiles || []).flatMap((f) => Object.entries(f.fields || {}).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`)).slice(0, 8);
}

export function computeCasesPortfolioTotals(cases: CourtCase[]): {
  totalCount: number;
  activeCount: number;
  upcoming7Count: number;
  claimPaise: bigint;
  expensesPaise: bigint;
  recoveredPaise: bigint;
  netPendingPaise: bigint;
} {
  let activeCount = 0;
  let upcoming7Count = 0;
  let claimPaise = 0n;
  let expensesPaise = 0n;
  let netPendingPaise = 0n;
  let recoveredPaise = 0n;
  for (const c of cases) {
    if (c.duplicateOf) continue;
    const isClosedOrWdr = c.userClosed || isCaseClosedOrWithdrawn(c);
    if (!isClosedOrWdr) {
      activeCount++;
      const d = diffDaysFromToday(c.nextHearingDate || "");
      if (d !== null && d >= 0 && d <= 7) upcoming7Count++;
      claimPaise += toPaise(getEffectivePrincipal(c));
      const due = toPaise(getEffectivePrincipal(c)) + recoverableExpenses(c) - toPaise(getCaseRecoveryAmt(c));
      if (due > 0n) netPendingPaise += due;
    }
    expensesPaise += toPaise(c.expensesTotal || 0);
    recoveredPaise += toPaise(getCaseRecoveryAmt(c));
  }
  return { totalCount: cases.filter(c => !c.duplicateOf).length, activeCount, upcoming7Count, claimPaise, expensesPaise, recoveredPaise, netPendingPaise };
}

// VYAJ_LIVE_ECOURTS_SYNC_V1: Cloudflare Worker Live eCourts Auto-Sync
export type EcourtsLiveProvider = "ecourtsindia" | "kleopatra" | "custom";

export interface EcourtsLiveConfig {
  provider: EcourtsLiveProvider;
  proxyUrl: string;
  proxyAuthToken?: string;
  apiKey?: string;
}

const ECOURTS_LIVE_CFG_KEY = "vyaj_aap_ecourts_live_cfg_v1";

let proxySession: { owner: ReturnType<typeof getState>["user"]; config: EcourtsLiveConfig } | undefined;

export function loadEcourtsLiveConfig(): EcourtsLiveConfig {
  const owner = getState().user;
  if (owner && proxySession?.owner === owner) return { ...proxySession.config };
  proxySession = undefined;
  const empty: EcourtsLiveConfig = { provider: "ecourtsindia", proxyUrl: "" };
  try {
    // Never carry a previous user's unscoped secrets to another login.
    localStorage.removeItem(ECOURTS_LIVE_CFG_KEY);
    const saved = JSON.parse(localStorage.getItem(ECOURTS_LIVE_CFG_KEY + ":" + owner?.uid) || "{}");
    return { provider: saved.provider || empty.provider, proxyUrl: String(saved.proxyUrl || "") };
  } catch { return empty; }
}

export function saveEcourtsLiveConfig(cfg: EcourtsLiveConfig): void {
  const owner = getState().user;
  requireAccount(owner?.uid || "");
  const proxyUrl = cfg.proxyUrl.trim().replace(/\/+$/, "");
  if (proxyUrl && !/^https:\/\//i.test(proxyUrl)) throw new Error("HTTPS Proxy URL आवश्यक आहे.");
  proxySession = { owner, config: { ...cfg, proxyUrl } };
  localStorage.setItem(ECOURTS_LIVE_CFG_KEY + ":" + owner?.uid, JSON.stringify({ provider: cfg.provider, proxyUrl }));
}

function buildEcourtsHeaders(cfg: EcourtsLiveConfig): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (cfg.proxyAuthToken?.trim()) h["X-Proxy-Token"] = cfg.proxyAuthToken.trim();
  if (cfg.apiKey?.trim()) h["X-Ecourts-Api-Key"] = cfg.apiKey.trim();
  return h;
}

export async function testEcourtsLiveProxy(cfg: EcourtsLiveConfig): Promise<{ ok: boolean; message: string }> {
  const base = cfg.proxyUrl.trim().replace(/\/+$/, "");
  assertNotDemoSandbox("Live Sync");
  if (!/^https:\/\/.+/i.test(base)) return { ok: false, message: "कृपया https:// ने सुरू होणारी वैध Proxy URL टाका." };
  try {
    const res = await fetch(`${base}/health`, { method: "GET", signal: AbortSignal.timeout(15000), redirect: "error", headers: buildEcourtsHeaders(cfg) });
    if (!res.ok) return { ok: false, message: `Proxy HTTP ${res.status}` };
    const body = await res.json().catch(() => ({})) as Record<string, unknown>;
    return { ok: true, message: body.hasServerApiKey === true ? "कनेक्ट झाले (Server API Key सक्रिय)" : "कनेक्ट झाले (Client API Key मोड)" };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? `नेटवर्क/CORS त्रुटी: ${e.message}` : "कनेक्शन अयशस्वी" };
  }
}

function pickLiveStr(obj: Record<string, unknown> | null, keys: string[]): string {
  if (!obj) return "";
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

export async function syncSingleCaseLiveFromEcourts(
  existing: CourtCase,
  cfg: EcourtsLiveConfig
): Promise<{ updated: CourtCase; changed: boolean; summary: string }> {
  const cnr = String(existing.cnr || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z]{4}\d{12}$/.test(cnr)) throw new Error("या केससाठी वैध १६-अक्षरी CNR नंबर नाही.");
  const base = cfg.proxyUrl.trim().replace(/\/+$/, "");
  assertNotDemoSandbox("Live Sync");
  if (!/^https:\/\/.+/i.test(base)) throw new Error("आधी अपलोड/Sync टॅबमध्ये Proxy URL सेव्ह करा.");

  const res = await fetch(`${base}/api/ecourts/case`, {
    method: "POST", signal: AbortSignal.timeout(20000), redirect: "error",
    headers: buildEcourtsHeaders(cfg),
    body: JSON.stringify({ cnr, provider: cfg.provider, refresh: true })
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`eCourts त्रुटी (HTTP ${res.status}): ${txt.slice(0, 120)}`);
  }
  const raw = await res.json() as Record<string, unknown>;
  const data = (raw.data && typeof raw.data === "object" ? raw.data : raw) as Record<string, unknown>;
  const ccd = (data.courtCaseData && typeof data.courtCaseData === "object" ? data.courtCaseData : data) as Record<string, unknown>;
  const statusObj = (ccd.caseStatus && typeof ccd.caseStatus === "object" ? ccd.caseStatus : ccd) as Record<string, unknown>;

  const nextIso = parseFlexibleDateIso(
    pickLiveStr(statusObj, ["nextHearingDate", "next_hearing_date", "date_next_list", "nextDate"]) ||
    pickLiveStr(ccd, ["nextHearingDate", "next_hearing_date", "date_next_list"])
  );
  const decisionIso = parseFlexibleDateIso(
    pickLiveStr(statusObj, ["decisionDate", "date_of_decision", "disposalDate"]) ||
    pickLiveStr(ccd, ["decisionDate", "date_of_decision"])
  );
  const dispNature = pickLiveStr(statusObj, ["natureOfDisposal", "disp_name", "disposalNature"]);
  const rawStage = pickLiveStr(statusObj, ["caseStage", "stageOfCase", "purpose_name", "stage", "status"]);
  const courtName = pickLiveStr(ccd, ["courtName", "establishment_name", "court"]);
  const judgeName = pickLiveStr(statusObj, ["courtNumberAndJudge", "court_no_desg_name", "judgeName", "judge"]);

  const changes: string[] = [];
  const merged: CourtCase = { ...existing, hearings: [...(existing.hearings || [])], updatedAt: new Date().toISOString() };

  if (nextIso && (!merged.nextHearingDate || nextIso > merged.nextHearingDate)) {
    if (merged.nextHearingDate && merged.nextHearingDate !== nextIso) {
      merged.hearings.unshift({
        date: merged.nextHearingDate,
        stage: merged.stage,
        orderNote: "eCourts Live Sync द्वारे नवीन तारीख अपडेट",
        nextDate: nextIso
      });
    }
    merged.nextHearingDate = nextIso;
    changes.push(`पुढची तारीख: ${nextIso}`);
  }
  if (dispNature || /disposed|decided|dismissed|decreed/i.test(rawStage)) {
    merged.status = "closed";
    merged.stage = dispNature ? `निकाली (${dispNature})` : "निकाली (Disposed)";
    if (decisionIso) merged.nextHearingDate = decisionIso;
    changes.push(`स्थिती: ${merged.stage}`);
  } else if (rawStage && rawStage !== merged.stage) {
    merged.stage = rawStage;
    changes.push(`स्टेज: ${rawStage}`);
  }
  if (courtName && !merged.courtName) { merged.courtName = courtName; changes.push("कोर्ट अपडेट"); }
  if (judgeName && judgeName !== merged.judgeName) { merged.judgeName = judgeName; changes.push("न्यायाधीश/रूम अपडेट"); }

  return {
    updated: merged,
    changed: changes.length > 0,
    summary: changes.length ? changes.join(" • ") : "माहिती आधीच अद्ययावत आहे"
  };
}

// VYAJ_CASES_PRO_P3_V1: Pro Litigation Types & BigInt Calculators
export type CasePriority = "urgent" | "high" | "normal";

export interface CaseTask {
  id: string;
  title: string;
  dueDate?: string;
  done: boolean;
  priority: CasePriority;
}

export function computeCourtInterestPaise(
  principalInr: number,
  annualPct: number,
  startIso?: string,
  endIso?: string
): { days: number; interestPaise: bigint; totalPaise: bigint } {
  const pPaise = toPaise(principalInr > 0 ? principalInr : 0);
  if (pPaise <= 0n || !Number.isFinite(annualPct) || annualPct <= 0 || !startIso) {
    return { days: 0, interestPaise: 0n, totalPaise: pPaise };
  }
  const sMs = Date.parse(`${startIso}T00:00:00Z`);
  const eMs = Date.parse(`${endIso || getIstTodayIso(0)}T00:00:00Z`);
  if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs) {
    return { days: 0, interestPaise: 0n, totalPaise: pPaise };
  }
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

// VYAJ_SMART_PDF_PRO_B_V1: Smart Legal PDF Extractor (Plaint/Judgment/Decree/Salary Slip + CNR Decoder + Words-to-Rupees + CPC Sec 60)
export type LegalPdfDocKind = "Plaint" | "Judgment" | "Decree" | "SalarySlip" | "eCourts" | "General";

export interface ExtractedPdfDocPage {
  pageNumber: number;
  jpegBytes: Uint8Array;
  ocrText: string;
}

export interface ExtractedPdfDocCandidate {
  slot: string;
  label: string;
  exhibitTag?: string;
  pageNumber: number;
  endPageNumber?: number;
  pageCount?: number;
  ocrSnippet: string;
  jpegBytes: Uint8Array;
  pages?: ExtractedPdfDocPage[];
}

export interface SmartPdfAnalysis {
  docKind: LegalPdfDocKind;
  drafts: ParsedCaseDraft[];
  decodedCourt?: string;
  courtInterestPct?: number;
  decreePrincipal?: number;
  courtFeePaid?: number;
  challanGrn?: string;
  loanDate?: string;
  netSalaryInr?: number;
  attachableSalaryPaise?: bigint;
  auditWarnings: string[];
  legalMeta?: CourtCaseLegalMeta;
  extractedDocs: ExtractedPdfDocCandidate[];
  warning?: string;
}

const CNR_COURT_PREFIX_MAP: Record<string, string> = {
  MHCC: "City Civil & Sessions Court, Mumbai", MHMM: "Metropolitan Magistrate Court, Mumbai",
  MHSC: "Small Causes Court, Mumbai", MHHC: "Bombay High Court",
  MHTH: "District & Sessions Court, Thane", MHPL: "District & Sessions Court, Palghar",
  MHPU: "District & Sessions Court, Pune", MHNG: "District & Sessions Court, Nagpur",
  MHNS: "District & Sessions Court, Nashik", MHAU: "District & Sessions Court, Aurangabad",
  MHRG: "District & Sessions Court, Raigad", MHKO: "District & Sessions Court, Kolhapur"
};

export function decodeIndianCnr(rawCnr: string): string | undefined {
  const clean = String(rawCnr || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z]{4}\d{12}$/.test(clean)) return undefined;
  return CNR_COURT_PREFIX_MAP[clean.slice(0, 4)] || `District Court (${clean.slice(0, 4)})`;
}

export function computeCpcSec60AttachablePaise(netSalaryInr: number): bigint {
  const netP = toPaise(netSalaryInr > 0 ? netSalaryInr : 0);
  return netP <= 100000n ? 0n : (netP - 100000n) / 3n;
}

function parseIndianWordsToRupees(text: string): number {
  const m = text.match(/(?:rupees|rs\.?)\s+([a-z\s-]+?)(?:\s+only|\.|,|\n|$)/i);
  if (!m || !m[1]) return 0;
  const small: Record<string, number> = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
    ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
    twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90
  };
  let total = 0; let cur = 0;
  for (const w of m[1].toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean)) {
    if (w === "and") continue;
    if (w in small) cur += small[w];
    else if (w === "hundred") cur = (cur || 1) * 100;
    else if (w === "thousand") { total += (cur || 1) * 1000; cur = 0; }
    else if (w === "lakh" || w === "lakhs" || w === "lac" || w === "lacs") { total += (cur || 1) * 100000; cur = 0; }
    else if (w === "crore" || w === "crores") { total += (cur || 1) * 10000000; cur = 0; }
  }
  return total + cur;
}

function identifyLegalPdfKind(text: string, fileName: string): LegalPdfDocKind {
  const low = `${fileName} ${text.slice(0, 8000)}`.toLowerCase();
  if (/mycases|cino|resparty_name/.test(low)) return "eCourts";
  if (/salary\s*slip|pay\s*slip|net\s*pay|basic\s*pay|gross\s*salary/.test(low)) return "SalarySlip";
  if (/pronounced\s*in\s*open\s*court|suit\s*is\s*(?:hereby\s*)?(?:partly\s*)?decreed|suit\s*is\s*dismissed/.test(low)) return "Judgment";
  if (/decree\s*in\s*original|decreed\s*with\s*costs|drawn\s*up\s*decree/.test(low)) return "Decree";
  if (/plaint|gist\s*of\s*prayer|plaintiff\s*therefore\s*pray|summary\s*suit|order\s*xxxvii|u\/[o0]\.?\s*xxxvii|order\s*37|versus/.test(low)) return "Plaint";
  return "General";
}

function extractLegalClaimAmount(text: string, wordsAmt: number): number {
  const pats = [
    /Grand\s*total[^\d\n]{0,25}(?:Rs\.?|₹)?\s*([0-9,]+(?:\.\d{1,2})?)/i,
    /(?:principal\s*sum\s*of|sum\s*of\s*(?:to\s*)?|claim\s*(?:in\s*the\s*suit|amount)[^\d\n]{0,45}|promissory\s*note\s*(?:of|for)\s*)(?:Rs\.?|₹)\s*([0-9,]+(?:\.\d{1,2})?)/i,
    /(?:Rs\.?|₹)\s*([0-9,]{4,14}(?:\.\d{1,2})?)\s*\/-/i
  ];
  for (const re of pats) {
    const m = re.exec(text);
    if (m && m[1]) { const n = Number(m[1].replace(/,/g, "")); if (Number.isFinite(n) && n >= 1000) return n; }
  }
  return wordsAmt >= 1000 ? wordsAmt : 0;
}

function normDevanagariDigits(s: string): string {
  return String(s || "").replace(/[०-९]/g, (ch) => String(ch.charCodeAt(0) - 0x0966));
}

function classifyLegalPage(text: string, pageNumber = 0): { slot: string; label: string; exhibitTag?: string; singlePage?: boolean } | null {
  const t = normDevanagariDigits(text).toLowerCase();
  if (t.length < 12) return null;
  if (/gist\s*[o0]f\s*prayer/i.test(t)) return { slot: "plaint", label: "दावा अर्ज — सारांश (Gist of Prayer)", exhibitTag: "Plaint", singlePage: true };
  const idxNumHits = (t.match(/(?:^|\n|\s)\d{1,2}\.\s*(?:gist|index|case\s*filing|scrutiny|roznama|plaint|vakalat|memorandum|list\s*of\s*doc|exhibit|affidavit|court\s*fee|docket)/gi) || []).length;
  if (/sr\.?\s*no\.?\s*particulars|i\s*n\s*d\s*[ei]\s*x/i.test(t) || (pageNumber > 0 && pageNumber <= 6 && idxNumHits >= 2)) {
    return { slot: "auto_index", label: "अनुक्रमणिका (Index)", exhibitTag: "Index" };
  }
  if (/case\s*[-–]?\s*filing\s*form/i.test(t)) return { slot: "auto_filing_form", label: "केस फाईलिंग फॉर्म (Filing Form)", exhibitTag: "Filing", singlePage: true };
  if (/scrutiny\s*sh\s*eet|registration\s*of\s*plaints\s*scrutiny/i.test(t)) return { slot: "auto_scrutiny", label: "स्क्रुटिनी शीट (Scrutiny Sheet)", exhibitTag: "Scrutiny", singlePage: true };
  if (/\bchallan\b[\s\S]{0,120}(?:grn|mtr\s*form|court\s*fees?\s*stamps?)/i.test(t)) return { slot: "court_fee_challan", label: "कोर्ट फी चलन (GRN Challan)", exhibitTag: "Challan", singlePage: true };
  if (/on\s*demand[\s\S]{0,30}promise\s*to\s*pay|jointly\s*and\s*severally\s*promise/i.test(t)) return { slot: "promissory_note", label: "वचनचिठ्ठी (Promissory Note)", exhibitTag: "Exhibit-B", singlePage: true };
  if (/^[\s\S]{0,140}form\s*[i1]?no\.?\s*10\b/i.test(t) && !/on\s*behalf\s*of\s*the\s*plaintiff/i.test(t)) return { slot: "form10", label: "नमुना १० (Form No. 10)", exhibitTag: "Exhibit-B", singlePage: true };
  if (/vakalatnama|vakalatanama/i.test(t) && /welfare\s*fund|appoint/i.test(t)) return { slot: "auto_vakalatnama", label: "वकीलपत्र (Vakalatnama)", exhibitTag: "Vakalatnama" };
  if (/memo\s*[o0]f\s*registered\s*address/i.test(t)) return { slot: "auto_memo_addr", label: "पत्ता मेमो (Memo of Address)", exhibitTag: "Memo", singlePage: true };
  if (/list\s*[o0]f\s*original\s*documents/i.test(t)) return { slot: "auto_doc_list", label: "कागदपत्रे यादी (List of Docs)", exhibitTag: "Index", singlePage: true };
  if (/true\s*and\s*lawful\s*attorney|send\s*greetings|general\s*power\s*of\s*attorney|to\s*all\s*to\s*w[ih1]om/i.test(t)) return { slot: "auto_poa", label: "कुलमुखत्यारपत्र (Power of Attorney)", exhibitTag: "Exhibit-A" };
  if (/under\s*instruction\s*and\s*on\s*behalf\s*of\s*my\s*client|by\s*speed\s*post\s*with/i.test(t)) return { slot: "demand_notice", label: "कायदेशीर नोटीस (Demand Notice)", exhibitTag: "Exhibit-C" };
  if (/department\s*of\s*posts|indiapost|consignment\/mo\s*tracking|sp_inland_doc|\b[a-z]{2}\d{9}in\b|net\s*amount\s*:\s*\d+/i.test(t)) return { slot: "auto_postal_track", label: "पोस्ट पावती / ट्रॅकिंग (India Post Proof)", exhibitTag: "Postal" };
  if (/amount\s*of\s*dishonored|particulars\s*of\s*claim|grand\s*total[\s\S]{0,90}rs/i.test(t)) return { slot: "auto_particulars", label: "दावा तपशील (Particulars of Claim)", exhibitTag: "Exhibit-D", singlePage: true };
  if (/af[fi1r\]]{2,3}davit\s*(?:through|in\s*su)|solemn\s*affirmation\s*as\s*under/i.test(t)) return { slot: "auto_affidavit", label: "प्रतिज्ञापत्र (Affidavit)", exhibitTag: "Affidavit" };
  if (/summary\s*suit\s*no\.[\s\S]{0,180}an\s*adult\s*indian/i.test(t)) return { slot: "auto_plaint_body", label: "मुख्य दावा अर्ज (Plaint & Verification)", exhibitTag: "Plaint" };
  if (!/vakalat|summary\s*suit\s*no|on\s*behalf\s*of\s*the\s*plaintiff/i.test(t) && /unique\s*identification|aadhaar|आधार|aam\s*admi\s*ka\s*adhikar|blood\s*group|o\+ve|\bdob\s*:\s*\d{2}\/\d{2}|\b\d{4}\s+\d{4}\s+\d{4}\b/i.test(t)) return { slot: "auto_id_cards", label: "ओळखपत्रे (ID Cards • Default Mask)", exhibitTag: "KYC-Mask" };
  if (/licence\s*for\s*carrying|money[\s-]*lending\s*licence|form\s*no\.?\s*2|qtai\]trfe/i.test(t)) return { slot: "auto_license", label: "परवाना प्रत (Licence Copy)", exhibitTag: "Licence", singlePage: true };
  if (!/on\s*behalf\s*of\s*the\s*plaintiff/i.test(t) && /दो\s*लाख|पन्नास\s*हजार|खाते\s*उतारा|हस्तलिखित|cash\s*book|dayat`q4/i.test(t)) return { slot: "auto_handwritten_ledger", label: "हस्तलिखित खाते (Handwritten Ledger)", exhibitTag: "Ledger" };
  if (/salary\s*slip|pay\s*slip|net\s*pay|basic\s*pay/i.test(t)) return { slot: "auto_salary_slip", label: "पगार स्लिप (Salary Slip)", exhibitTag: "Salary" };
  if (/summons\s*to\s*defendant|bailiff\s*report/i.test(t)) return { slot: "summons", label: "समन्स / बेलीफ रिपोर्ट", exhibitTag: "Summons" };
  if (/written\s*statement\s*(?:of\s*the\s*defendant|on\s*behalf)|leave\s*to\s*defend/i.test(t)) return { slot: "ws", label: "जबाब (Written Statement)", exhibitTag: "WS" };
  if (/pronounced\s*in\s*open\s*court|suit\s*is\s*(?:hereby\s*)?(?:partly\s*)?decreed/i.test(t)) return { slot: "judgment", label: "न्यायनिर्णय (Judgment)", exhibitTag: "Judgment" };
  if (/drawn\s*up\s*decree|decree\s*in\s*original/i.test(t)) return { slot: "decree", label: "हुकूमनामा (Decree)", exhibitTag: "Decree" };
  if (/cheque\s*return\s*memo|return\s*memo|funds\s*insufficient|insufficient\s*funds|exceeds\s*arrangement|account\s*closed|payment\s*stopped\s*by\s*drawer|dishonour\s*memo/i.test(t) && !/summary\s*suit\s*no|on\s*behalf\s*of\s*the\s*plaintiff/i.test(t)) return { slot: "cheque_return_memo", label: "चेक रिटर्न मेमो (Bank Return Memo)", exhibitTag: "Return-Memo", singlePage: true };
  if (/pay\s*[a-z.\s]{2,40}or\s*bearer|a\/c\s*payee\s*only|valid\s*for\s*3\s*months|cheque\s*no\.?\s*\d{5,8}/i.test(t) && !/on\s*behalf\s*of\s*the\s*plaintiff|under\s*instruction/i.test(t)) return { slot: "cheque_copy", label: "चेक प्रत (Dishonoured Cheque)", exhibitTag: "Cheque", singlePage: true };
  if (/section\s*138\s*(?:of\s*(?:the\s*)?)?n\.?i\.?\s*act|negotiable\s*instruments\s*act[\s\S]{0,120}(?:complaint|accused|complainant)/i.test(t)) return { slot: "complaint_138", label: "१३८ तक्रार अर्ज (NI 138 Complaint)", exhibitTag: "NI-138" };
  if (/show\s*cause\s*notice|order\s*(?:xxi|21)\s*rule\s*22/i.test(t)) return { slot: "show_cause", label: "Show Cause Notice (O21 R22)", exhibitTag: "O21-R22" };
  if (/garnishee|salary\s*attachment|order\s*(?:xxi|21)\s*rule\s*48/i.test(t)) return { slot: "garnishee", label: "पगार जप्ती / Garnishee", exhibitTag: "Garnishee" };
  if (/consent\s*terms|lok\s*adalat|compromise\s*pursis|settlement\s*deed/i.test(t)) return { slot: "settlement", label: "तडजोड / Consent Terms", exhibitTag: "Settlement" };
  if (/roznama|rozanama|interim\s*order|order\s*below\s*exh/i.test(t) && t.length > 40 && !/sr\.?\s*no\.?\s*particulars/i.test(t)) return { slot: "roznama_order", label: "रोज़नामा / कोर्ट ऑर्डर (Roznama)", exhibitTag: "Order" };
  if (/execution\s*application|darkhast/i.test(t)) return { slot: "darkhast", label: "दरखास्त (Darkhast)", exhibitTag: "Darkhast" };
  return null;
}

function runLegalPdfAudit(rawText: string, challanFee?: number): { warnings: string[]; loanDate?: string } {
  const warnings: string[] = [];
  const pnYears = new Set<string>();
  const pnDates: string[] = [];
  const rePn = /promissory\s*note[\s\S]{0,65}?dated\s*([0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}[,.]?\s*\d{4}|\d{1,2}[/-]\d{1,2}[/-]\d{4})/gi;
  let m: RegExpExecArray | null;
  while ((m = rePn.exec(rawText)) !== null) {
    const iso = parseFlexibleDateIso(m[1].replace(/,/g, " "));
    if (iso) { pnDates.push(iso); pnYears.add(iso.slice(0, 4)); }
  }
  const loanDate = pnDates.length ? pnDates.slice().sort()[0] : undefined;
  if (pnYears.size > 1) warnings.push(`तारीख विसंगती (Mismatch): वचनचिठ्ठीची तारीख वेगवेगळ्या वर्षांत दिसते (${[...pnYears].sort().join(", ")}) — कृपया तपासा.`);
  const pfM = /paid\s*(?:Rs\.?|₹)\s*([0-9,]+)(?:\s*\/-)?[\s\S]{0,18}ourt\s*fee/i.exec(rawText);
  if (pfM && pfM[1] && challanFee) {
    const pf = Number(pfM[1].replace(/,/g, ""));
    if (Number.isFinite(pf) && pf > 0 && Math.abs(pf - challanFee) >= 1) warnings.push(`कोर्ट फी विसंगती: दाव्यात ₹${pf.toLocaleString("en-IN")}, पण चलनवर ₹${challanFee.toLocaleString("en-IN")} भरले आहे.`);
  }
  if (loanDate) {
    const limEnd = `${Number(loanDate.slice(0, 4)) + 3}${loanDate.slice(4)}`;
    const dl = diffDaysFromToday(limEnd);
    if (dl !== null && dl < 0) warnings.push(`Limitation अलर्ट: कर्ज दिनांक ${loanDate} पासून ३ वर्षांची मुदत (${limEnd}) पूर्ण झाली.`);
  }
  return { warnings, loanDate };
}

export async function parseAdvancedCourtPdfFile(file: File, borrowers: Borrower[]): Promise<SmartPdfAnalysis> {
  const lower = file.name.toLowerCase();
  let rawText = ""; let warning: string | undefined;
  const extractedDocs: ExtractedPdfDocCandidate[] = [];
  if (lower.endsWith(".pdf") || file.type === "application/pdf") {
    const res = await extractPdfPagesWithImages(await file.arrayBuffer());
    rawText = res.text;
    if (res.isScannedPdf) warning = "ही स्कॅन इमेज PDF आहे (मजकूर लेयर नाही). OCR PDF किंवा myCases.txt अपलोड करा.";
    else if (res.pages.length) {
      const seen = new Set<string>();
      let activeSingle = false;
      for (const pg of res.pages) {
        if (!pg.jpegBytes) continue;
        const cleanOcr = pg.text.replace(/\s+/g, " ").trim().slice(0, 220);
        const prevSlot = extractedDocs[extractedDocs.length - 1]?.slot || "";
        const isLast = pg.pageNumber === res.pages.length;
        const isSecondLast = pg.pageNumber === res.pages.length - 1;
        let cls = classifyLegalPage(pg.text, pg.pageNumber);
        if (pg.pageNumber <= 5 && prevSlot === "auto_index" && cls && !["auto_index", "auto_filing_form", "auto_scrutiny", "auto_plaint_body"].includes(cls.slot)) {
          cls = { slot: "auto_index", label: "अनुक्रमणिका (Index)", exhibitTag: "Index" };
        }
        if (!cls && pg.pageNumber === 2 && prevSlot === "plaint" && !seen.has("auto_index") && cleanOcr.length < 360) {
          cls = { slot: "auto_index", label: "अनुक्रमणिका (Index)", exhibitTag: "Index" };
        }
        if (cls && cls.slot === "auto_id_cards" && seen.has("auto_id_cards") && !seen.has("auto_defendant_kyc") && (prevSlot === "auto_postal_track" || prevSlot === "demand_notice")) {
          cls = { slot: "auto_defendant_kyc", label: "प्रतिवादी ओळखपत्रे (Defendant KYC • Mask)", exhibitTag: "KYC-Mask" };
        }
        if (!cls && isSecondLast && !seen.has("court_fee_challan") && prevSlot === "auto_affidavit") {
          cls = { slot: "court_fee_challan", label: "कोर्ट फी चलन (GRN Challan • Rotated)", exhibitTag: "Challan", singlePage: true };
        }
        if (!cls && isLast && !seen.has("auto_docket") && extractedDocs.length >= 3) {
          cls = { slot: "auto_docket", label: "दावा कव्हर / Docket", exhibitTag: "Docket", singlePage: true };
        }
        if (!cls && prevSlot === "auto_poa" && cleanOcr.length <= 15 && !seen.has("auto_id_cards")) {
          cls = { slot: "auto_id_cards", label: "ओळखपत्रे / परवाना (ID Cards • Default Mask)", exhibitTag: "KYC-Mask" };
        }
        if (cls && !seen.has(cls.slot)) {
          seen.add(cls.slot);
          activeSingle = Boolean(cls.singlePage);
          extractedDocs.push({
            slot: cls.slot, label: cls.label, exhibitTag: cls.exhibitTag,
            pageNumber: pg.pageNumber, endPageNumber: pg.pageNumber, pageCount: 1,
            ocrSnippet: cleanOcr, jpegBytes: pg.jpegBytes,
            pages: [{ pageNumber: pg.pageNumber, jpegBytes: pg.jpegBytes, ocrText: cleanOcr }]
          });
        } else if (cls && cls.slot === prevSlot && !activeSingle && extractedDocs.length) {
          const cur = extractedDocs[extractedDocs.length - 1];
          cur.endPageNumber = pg.pageNumber;
          cur.pages = cur.pages || [{ pageNumber: cur.pageNumber, jpegBytes: cur.jpegBytes, ocrText: cur.ocrSnippet }];
          cur.pages.push({ pageNumber: pg.pageNumber, jpegBytes: pg.jpegBytes, ocrText: cleanOcr });
          cur.pageCount = cur.pages.length;
        } else if (extractedDocs.length && !activeSingle) {
          const cur = extractedDocs[extractedDocs.length - 1];
          cur.endPageNumber = pg.pageNumber;
          cur.pages = cur.pages || [{ pageNumber: cur.pageNumber, jpegBytes: cur.jpegBytes, ocrText: cur.ocrSnippet }];
          cur.pages.push({ pageNumber: pg.pageNumber, jpegBytes: pg.jpegBytes, ocrText: cleanOcr });
          cur.pageCount = cur.pages.length;
        } else if (activeSingle) {
          activeSingle = false;
          const fSlot = isLast ? "auto_docket" : (prevSlot === "auto_scrutiny" ? "auto_review_blank" : (prevSlot === "form10" ? "auto_handwritten_ledger" : (prevSlot === "auto_poa" ? "auto_license" : `auto_extra_${pg.pageNumber}`)));
          const fLabel = isLast ? "दावा कव्हर / Docket" : (prevSlot === "auto_scrutiny" ? "अस्पष्ट / रिकामी पाने / रोज़नामा (Review)" : (prevSlot === "form10" ? "हस्तलिखित खाते / परवाना (Review)" : "इतर संलग्न पाने"));
          const fTag = isLast ? "Docket" : (prevSlot === "auto_scrutiny" ? "Review" : "Annex");
          if (!seen.has(fSlot)) {
            seen.add(fSlot);
            extractedDocs.push({
              slot: fSlot, label: fLabel, exhibitTag: fTag,
              pageNumber: pg.pageNumber, endPageNumber: pg.pageNumber, pageCount: 1,
              ocrSnippet: cleanOcr, jpegBytes: pg.jpegBytes,
              pages: [{ pageNumber: pg.pageNumber, jpegBytes: pg.jpegBytes, ocrText: cleanOcr }]
            });
          } else if (extractedDocs.length) {
            const cur = extractedDocs[extractedDocs.length - 1];
            cur.endPageNumber = pg.pageNumber;
            cur.pages = cur.pages || [{ pageNumber: cur.pageNumber, jpegBytes: cur.jpegBytes, ocrText: cur.ocrSnippet }];
            cur.pages.push({ pageNumber: pg.pageNumber, jpegBytes: pg.jpegBytes, ocrText: cleanOcr });
            cur.pageCount = cur.pages.length;
          }
        } else if (extractedDocs.length) {
          const cur = extractedDocs[extractedDocs.length - 1];
          cur.endPageNumber = pg.pageNumber;
          cur.pages = cur.pages || [{ pageNumber: cur.pageNumber, jpegBytes: cur.jpegBytes, ocrText: cur.ocrSnippet }];
          cur.pages.push({ pageNumber: pg.pageNumber, jpegBytes: pg.jpegBytes, ocrText: cleanOcr });
          cur.pageCount = cur.pages.length;
        } else {
          const initSlot = pg.pageNumber === 1 ? "plaint" : `auto_extra_${pg.pageNumber}`;
          seen.add(initSlot);
          extractedDocs.push({
            slot: initSlot, label: pg.pageNumber === 1 ? "दावा अर्ज — सारांश (Gist of Prayer)" : "इतर संलग्न पाने",
            exhibitTag: pg.pageNumber === 1 ? "Plaint" : "Annex",
            pageNumber: pg.pageNumber, endPageNumber: pg.pageNumber, pageCount: 1,
            ocrSnippet: cleanOcr, jpegBytes: pg.jpegBytes,
            pages: [{ pageNumber: pg.pageNumber, jpegBytes: pg.jpegBytes, ocrText: cleanOcr }]
          });
        }
      }
    }
  } else {
    rawText = await file.text();
  }
  const docKind = identifyLegalPdfKind(rawText, file.name);
  const baseDrafts = parseRawCaseText(rawText, file.name, borrowers);
  const cnrMatch = rawText.toUpperCase().match(/\b([A-Z]{4}\d{12})\b/);
  const decodedCourt = cnrMatch ? decodeIndianCnr(cnrMatch[1]) : undefined;
  const wordsAmt = parseIndianWordsToRupees(rawText);
  const legalClaimAmt = extractLegalClaimAmount(rawText, wordsAmt);
  const rateMatch = rawText.match(/(?:interest[\s\S]{0,60}?(?:@|at\s*(?:the\s*)?rate\s*(?:of\s*)?)|@\s*)(\d{1,2}(?:\.\d{1,2})?)\s*%\s*(?:p\.?a\.?|per\s*annum)?/i);
  const courtInterestPct = rateMatch ? Number(rateMatch[1]) : undefined;
  let courtFeePaid: number | undefined;
  const feeCandidates = [
    /Court\s*Fees?\s*Stamps?[^\d\n]{0,20}(?:Rs\.?|₹)?\s*([1-9][0-9,]{1,7}(?:\.\d{1,2})?)/i.exec(rawText),
    /CHALLAN[\s\S]{0,900}?Total[^\d]{0,15}([1-9][0-9,]{2,7})(?:[.\s]\d{2})?/i.exec(rawText),
    /paid\s*(?:Rs\.?|₹)\s*([1-9][0-9,]{1,7})(?:\s*\/-)?[\s\S]{0,22}ourt\s*fee/i.exec(rawText)
  ];
  for (const fm of feeCandidates) {
    if (fm && fm[1]) {
      const fn = Number(fm[1].replace(/,/g, ""));
      if (Number.isFinite(fn) && fn >= 50 && fn <= 500000) { courtFeePaid = Math.round(fn); break; }
    }
  }
  const grnM = /\bGRN\s*[:#-]?\s*([A-Z0-9]{10,24})\b/i.exec(rawText);
  const challanGrn = grnM ? grnM[1].toUpperCase() : undefined;
  const audit = runLegalPdfAudit(rawText, courtFeePaid);
  const legalMeta = extractLegalMetaFromPdfText(rawText);
  let netSalaryInr: number | undefined; let attachableSalaryPaise: bigint | undefined;
  if (docKind === "SalarySlip") {
    const nm = rawText.match(/(?:net\s*(?:pay|salary|payable)|take\s*home)[^\d]{0,20}(?:rs\.?|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i);
    if (nm && nm[1]) { const n = Number(nm[1].replace(/,/g, "")); if (Number.isFinite(n) && n > 0) { netSalaryInr = n; attachableSalaryPaise = computeCpcSec60AttachablePaise(n); } }
  }
  if (baseDrafts.length === 1 && docKind !== "eCourts") {
    const d = baseDrafts[0];
    const vsM = /(?:Versus|V\/s\.?|Vs\.?)\s*(?:\n\s*(?:Plaintiff|Complainant|Petitioner|Decree\s*Holder|Applicant)\s*)?\n+\s*(?:1\)?\s*)?(?:Mr\.?|Mrs\.?|Ms\.?|Smt\.?|Shri\.?|M\/s\.?)?\s*([A-Z][A-Za-z. ]{3,55})/i.exec(rawText);
    if (vsM && vsM[1]) {
      const c = vsM[1]
        .replace(/\b(?:Defendant|Respondent|Accused|Plaintiff|Complainant|Judgment\s*Debtor|Opposite\s*Party|of\s*Mumbai|ofMumbai|an\s*adult|Indian\s*Inhabitant)\b.*$/i, "")
        .replace(/\s+/g, " ").trim();
      if (c.length >= 3) d.borrowerName = c;
    }
    const ctM = /(?:IN\s+THE\s+COURT\s+OF\s+([^\n]{5,80})|IN\s+THE\s+([A-Z][A-Z ,&.-]{5,70}COURT[^\n]{0,40}))(?:\n\s*(FOR\s+[^\n]{4,60}|AT\s+[^\n]{4,60}))?/i.exec(rawText);
    if (ctM) {
      const cHead = ctM[1] ? `COURT OF ${ctM[1]}` : (ctM[2] || "");
      d.courtName = `${cHead} ${ctM[3] || ""}`
        .replace(/\bMUMBA\s*Y\b|\bMUMHA\s*Y\b|\bMUMHAI\b|MUMBAY(?=CITY)|l\\?1IJMBAI/gi, "MUMBAI")
        .replace(/MUMBAICITY/gi, "MUMBAI CITY")
        .replace(/\b(?:SUMMARY\s+SUIT|CRIMINAL\s+CASE|REGULAR\s+CIVIL\s+SUIT|SPECIAL\s+CIVIL\s+SUIT|DARKHAST)\b.*$/i, "")
        .replace(/\s+/g, " ").trim().slice(0, 95);
    }
    else if (!d.courtName && decodedCourt) d.courtName = decodedCourt;
    if (legalClaimAmt > 0) d.claimAmount = legalClaimAmt;
    else if ((!d.claimAmount || d.claimAmount <= 0) && wordsAmt > 0) d.claimAmount = wordsAmt;
    if (/summary\s*suit|order\s*xxxvii|u\/[o0]\.?\s*xxxvii|order\s*37/i.test(rawText)) d.caseType = "summary37";
    const cnoM = /((?:SUMMARY\s+SUIT|S\.?C\.?C\.?|R\.?C\.?C\.?|R\.?C\.?S\.?|SPL\.?\s*C\.?S\.?|C\.?C\.?|CRI\.?\s*M\.?A\.?|DARKHAST|EXECUTION)\s*(?:NO\.?)?\s*[0-9]{1,6}\s*(?:OF|\/)\s*\d{4})/i.exec(rawText);
    d.caseNo = cnoM && isCompleteCaseNo(cnoM[1]) ? cnoM[1].replace(/\s+/g, " ").trim() : "";
    if (!d.chequeBounceDate) {
      const cbM = /(?:return\s*memo|dishonour(?:ed)?|bounce(?:d)?)[\s\S]{0,35}?(?:dated|dt\.?|on)\s*[:.-]?\s*([0-9]{1,2}[/.-][0-9]{1,2}[/.-]\d{4}|[0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}[,.]?\s*\d{4})/i.exec(rawText);
      if (cbM?.[1]) d.chequeBounceDate = parseFlexibleDateIso(cbM[1].replace(/,/g, " "));
    }
    d.judgeName = sanitizeJudgeName(d.judgeName);
    const advM = /(?:do\s*hereby\s*appoint\s*(?:Mr\.?|Adv\.?)\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})|Advocates?\s*registered\s*address\s*\n+\s*(?:Mr\.?|Adv\.?)\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})|Advocate\s*High\s*[Cc]ourt\s*\n+\s*(?:Mr\.?|Adv\.?)\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})|(?:Mr\.?|Adv\.?)\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})[.,]?\s*\n+\s*Advocate)/i.exec(rawText);
    const advFound = advM ? (advM[1] || advM[2] || advM[3] || advM[4] || "").replace(/\bAdvocate\b.*$/i, "").trim() : "";
    if (advFound) d.advocateName = advFound;
    else if (d.advocateName && /for\s+plaintiff|\bdt\.|\d{2}\/\d{2}/i.test(d.advocateName)) d.advocateName = "";
    const advMobM = /(?:Advocate[\s\S]{0,220}?)(?:Mob(?:ile)?\.?\s*(?:No\.?)?[:\s.;-]*)(?:\+91[\s-]?)?([6-9]\d{4}\s*\d{5})/i.exec(rawText);
    if (advMobM && advMobM[1]) d.advocateMobile = advMobM[1].replace(/\s+/g, "");
    if (d.mobile && (d.mobile === d.advocateMobile || d.mobile === legalMeta?.advocateAltMobile)) d.mobile = "";
    const notM = /(?:notice\s*of\s*demand\s*dated|demand\s*notice\s*dated|speed\s*post[^\n]{0,25}|st\s*with)[\s\n:-]*([0-9]{1,2}[/.-][0-9]{1,2}[/.-]\d{4}|[0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}[,.]?\s*\d{4})/i.exec(rawText);
    if (notM && notM[1]) { const iso = parseFlexibleDateIso(notM[1].replace(/\b[0O]?1st\b/i, "01").replace(/,/g, " ")); if (iso) { d.noticeDate = iso; if (legalMeta && !legalMeta.noticeDueDate) legalMeta.noticeDueDate = addDaysToIso(iso, 15); } }
    if (legalMeta) {
      if (courtInterestPct && courtInterestPct > 0 && courtInterestPct <= 36) {
        legalMeta.claimedInterestPct = courtInterestPct;
        if (docKind !== "Judgment" && docKind !== "Decree") legalMeta.courtAwardedStatus = "pending";
        else legalMeta.courtAwardedStatus = "awarded";
      }
      const pfM = /paid\s*(?:Rs\.?|₹)\s*([0-9,]+)(?:\s*\/-)?[\s\S]{0,18}ourt\s*fee/i.exec(rawText);
      if (pfM && pfM[1]) { const pf = Number(pfM[1].replace(/,/g, "")); if (Number.isFinite(pf) && pf >= 50) legalMeta.plaintStatedFee = pf; }
    }
    if (docKind === "Judgment" || docKind === "Decree") { d.stage = `निकाली (${docKind.toUpperCase()})`; d.status = "closed"; }
    else if (docKind === "Plaint") { d.stage = "केस दाखल"; d.status = "active"; }
    const savedClaim = d.claimAmount; d.borrowerId = ""; linkBorrowerIfFound(d, borrowers);
    if (savedClaim && savedClaim > 0) d.claimAmount = savedClaim;
  }
  return {
    docKind, drafts: baseDrafts, decodedCourt,
    courtInterestPct: (docKind === "Judgment" || docKind === "Decree") && courtInterestPct && courtInterestPct > 0 && courtInterestPct <= 36 ? courtInterestPct : undefined,
    decreePrincipal: legalClaimAmt > 0 ? legalClaimAmt : (wordsAmt > 0 ? wordsAmt : baseDrafts[0]?.claimAmount),
    courtFeePaid, challanGrn, loanDate: audit.loanDate, netSalaryInr, attachableSalaryPaise,
    auditWarnings: audit.warnings, legalMeta, extractedDocs, warning
  };
}

export interface CourtCaseLegalMeta {
  defendantResidenceAddr?: string;
  defendantOfficeAddr?: string;
  defendantEmpId?: string;
  plaintiffName?: string;
  constitutedAttorney?: string;
  licenseNo?: string;
  poaDate?: string;
  advocateBarReg?: string;
  advocateEmail?: string;
  advocateAltMobile?: string;
  challanCin?: string;
  challanRefNo?: string;
  challanBank?: string;
  challanDate?: string;
  lodgingNo?: string;
  courtRoomNo?: string;
  verificationDate?: string;
  originalsCustody?: string;
  preSuitInterestWaived?: boolean;
  noticeDueDate?: string;
  noticeRpadOffice?: string;
  claimedInterestPct?: number;
  courtAwardedStatus?: "pending" | "awarded";
  plaintStatedFee?: number;
  licenseValidFrom?: string;
  bailiffSummonsFee?: number;
  bailiffDecreeFee?: number;
  expenseReceipts?: Array<{ id: string; category: string; date: string; amount: number; note: string; docId?: string; mimeType?: string }>;
  settlementPlan?: Array<{ id: string; dueDate: string; amount: number; paid?: boolean; paidDate?: string; note?: string }>;
  licenseValidTo?: string;
  isDraft?: boolean;
  maskedMode?: boolean;
  sha256Hash?: string;
  lastVerifiedAt?: string;
  evidenceReviews?: Record<string, { status: string; note?: string; updatedAt: string }>;
  timelineEvents?: Array<{ id: string; date: string; type: string; title: string; pageHint?: string; note?: string }>;
  reminderSlots?: { prev10am?: boolean; prev4pm?: boolean; prev6pm?: boolean; days7?: boolean; days3?: boolean; sameDay?: boolean };
  extraParties?: Array<{ role: string; name: string; mobile?: string; email?: string; address?: string }>;
  sourceFileHash?: string;
}

export type CaseEvidenceStatus = "Matched" | "Mismatch" | "Missing" | "Review Required";

export interface CaseEvidenceCheck {
  id: string;
  title: string;
  status: CaseEvidenceStatus;
  summary: string;
  pages: string;
  docSlot?: string;
  leftValue?: string;
  rightValue?: string;
}

export function computeCaseInterestTillDatePaise(
  principalInr: number,
  annualRatePct: number,
  startIso: string,
  tillIso: string,
  waived = false
): { days: number; interestPaise: bigint; totalPaise: bigint } {
  const pPaise = toPaise(principalInr || 0);
  if (waived || pPaise <= 0n || !annualRatePct || annualRatePct <= 0 || !startIso || !tillIso) {
    return { days: 0, interestPaise: 0n, totalPaise: pPaise };
  }
  const sMs = Date.parse(`${startIso}T00:00:00Z`);
  const eMs = Date.parse(`${tillIso}T00:00:00Z`);
  if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs) {
    return { days: 0, interestPaise: 0n, totalPaise: pPaise };
  }
  const days = Math.floor((eMs - sMs) / 86400000);
  const rateScaled = BigInt(Math.round(annualRatePct * 100));
  const interestPaise = (pPaise * rateScaled * BigInt(days) + 1825000n) / 3650000n;
  return { days, interestPaise, totalPaise: pPaise + interestPaise };
}

export function buildCaseEvidenceChecks(c: CourtCase): CaseEvidenceCheck[] {
  const checks: CaseEvidenceCheck[] = [];
  const lm = c.legalMeta || {};
  const docs = c.courtDocs || [];
  const cfTagSlot: Record<string, string> = {
    "Promissory note": "promissory_note", "Form 10": "form10", "Demand notice": "demand_notice",
    "Court fee challan": "court_fee_challan", "Plaint": "plaint", "Prayer": "plaint",
    "Summons": "summons", "Bailiff report": "summons", "Licence": "auto_license",
    "Claim statement": "auto_particulars", "Judgment": "judgment", "Decree": "decree"
  };
  const cfSlots = new Set<string>();
  for (const f of c.caseFiles || []) for (const t of f.tags || []) if (cfTagSlot[t]) cfSlots.add(cfTagSlot[t]);
  const hasSlot = (s: string) => docs.some((d) => d.slot === s) || cfSlots.has(s);

  if (lm.plaintStatedFee && c.courtFeePaid) {
    const diff = Math.abs(lm.plaintStatedFee - c.courtFeePaid);
    checks.push({
      id: "fee_vs_challan",
      title: "कोर्ट फी (Plaint vs Challan)",
      status: diff >= 1 ? "Mismatch" : "Matched",
      summary: diff >= 1
        ? `दाव्यात ₹${lm.plaintStatedFee.toLocaleString("en-IN")} पण चलनवर ₹${c.courtFeePaid.toLocaleString("en-IN")} (फरक ₹${diff}). GRN: ${c.challanGrn || "-"}`
        : `दावा आणि चलन दोन्ही ₹${c.courtFeePaid.toLocaleString("en-IN")} जुळतात.`,
      pages: "प.15, 44",
      docSlot: "court_fee_challan",
      leftValue: `₹${lm.plaintStatedFee.toLocaleString("en-IN")}`,
      rightValue: `₹${c.courtFeePaid.toLocaleString("en-IN")}`
    });
  } else {
    checks.push({
      id: "fee_vs_challan",
      title: "कोर्ट फी चलन पडताळणी",
      status: c.courtFeePaid ? "Matched" : "Missing",
      summary: c.courtFeePaid ? `चलन ₹${c.courtFeePaid.toLocaleString("en-IN")} (${c.challanGrn || "GRN तपासा"})` : "कोर्ट फी चलन रक्कम किंवा GRN अपलोड केलेले नाही.",
      pages: "प.44",
      docSlot: "court_fee_challan"
    });
  }

  const dateWarn = (c.auditWarnings || []).find((w) => /तारीख विसंगती|वचनचिठ्ठी/i.test(w));
  checks.push({
    id: "loan_date_consistency",
    title: "कर्ज दिनांक व वचनचिठ्ठी पडताळणी",
    status: dateWarn ? "Mismatch" : (c.loanDate ? "Matched" : "Missing"),
    summary: dateWarn || (c.loanDate ? `कर्ज दिनांक ${c.loanDate} नोंदवलेला आहे.` : "वचनचिठ्ठीची तारीख नोंदवलेली नाही."),
    pages: "प.12, 32–33, 42",
    docSlot: "promissory_note",
    leftValue: c.loanDate || "रिक्त",
    rightValue: dateWarn ? "वेगवेगळी वर्षे" : (c.loanDate || "रिक्त")
  });

  checks.push({
    id: "filing_and_case_no",
    title: "केस क्रमांक व दाखल दिनांक",
    status: isCompleteCaseNo(c.caseNo) && Boolean(c.filingDate) ? "Matched" : "Review Required",
    summary: isCompleteCaseNo(c.caseNo) && c.filingDate
      ? `क्र. ${c.caseNo} • दाखल ${c.filingDate}`
      : "अधिकृत केस क्र. किंवा दाखल दिनांक प्रलंबित (Pending) — कोर्ट स्टॅम्प पाहूनच भरा.",
    pages: "प.5, 45",
    docSlot: "plaint"
  });

  checks.push({
    id: "interest_claimed_vs_awarded",
    title: "व्याज मागणी vs कोर्ट मंजूर दर",
    status: c.courtInterestPct && c.courtInterestPct > 0 ? "Matched" : "Review Required",
    summary: c.courtInterestPct
      ? `कोर्ट मंजूर दर: ${c.courtInterestPct}% p.a.`
      : `मागणी दर: ${lm.claimedInterestPct || 18}% p.a. • कोर्ट मंजूर दर: Pending (हुकूमनामा येईपर्यंत रिक्त ठेवा).${lm.preSuitInterestWaived ? " दाखलपूर्वीचे व्याज माफ (₹0)." : ""}`,
    pages: "प.1, 16, 40",
    docSlot: "auto_particulars"
  });

  checks.push({
    id: "notice_and_postal",
    title: "नोटीस दिनांक व पोस्टल पुरावा",
    status: c.noticeDate ? (lm.noticeRpadOffice ? "Matched" : "Review Required") : "Missing",
    summary: c.noticeDate
      ? `नोटीस ${c.noticeDate}${lm.noticeDueDate ? ` (15 दिवस: ${lm.noticeDueDate})` : ""} — स्पीड पोस्ट रसीद / ट्रॅकिंग तपासा.`
      : "कायदेशीर नोटीस दिनांक आढळली नाही.",
    pages: "प.37–39",
    docSlot: "demand_notice"
  });

  const missingEx: string[] = [];
  if (!hasSlot("promissory_note")) missingEx.push("वचनचिठ्ठी");
  if (!hasSlot("form10")) missingEx.push("Form 10");
  if (!hasSlot("demand_notice")) missingEx.push("नोटीस");
  if (!hasSlot("court_fee_challan")) missingEx.push("चलन");
  checks.push({
    id: "exhibits_completeness",
    title: "मुख्य पुरावे व कागदपत्रे (Exhibits)",
    status: missingEx.length === 0 ? "Matched" : "Missing",
    summary: missingEx.length === 0 ? `सर्व मुख्य पुरावे अपलोड आहेत (${docs.length + cfSlots.size} स्लॉट्स).` : `गहाळ कागदपत्रे: ${missingEx.join(", ")}`,
    pages: "प.22"
  });

  if (lm.licenseNo) {
    checks.push({
      id: "license_vs_loan",
      title: "परवाना वैधता (Licence vs Loan Date)",
      status: lm.licenseValidTo ? "Matched" : "Review Required",
      summary: `परवाना क्र. ${lm.licenseNo}${lm.licenseValidFrom || lm.licenseValidTo ? ` (${lm.licenseValidFrom || "?"} ते ${lm.licenseValidTo || "?"})` : " — नूतनीकरण (Renewal) प्रत तपासा."}`,
      pages: "प.31, 34",
      docSlot: "auto_license"
    });
  }

  const rev = lm.evidenceReviews || {};
  return checks.map((ck) => {
    const r = rev[ck.id];
    if (!r) return ck;
    return { ...ck, status: (r.status as CaseEvidenceStatus) || ck.status, summary: r.note ? `${ck.summary} [नोट: ${r.note}]` : ck.summary };
  });
}

export function answerCasePdfQuestion(
  c: CourtCase,
  rawQuery: string
): { answer: string; pageHint?: string; docSlot?: string; extract?: string } {
  const q = String(rawQuery || "").trim().toLowerCase();
  if (!q) return { answer: "कृपया प्रश्न लिहा (उदा. Form 10 kuthe aahe?, Vyaj kadhipasun magitle?, Pudhil hearing?)." };
  const docs = c.courtDocs || [];
  const lm = c.legalMeta || {};

  if (/hearing|tarikh|तारीख|पुढील|pudhil|next\s*date/.test(q)) {
    if (c.nextHearingDate) {
      return { answer: `पुढील सुनावणी दिनांक: ${c.nextHearingDate} (${c.stage || "चालू"}).`, pageHint: "सुनावणी नोंद" };
    }
    return { answer: "माहिती उपलब्ध नाही — या केससाठी अधिकृत पुढील सुनावणी तारीख नोंदवलेली नाही." };
  }
  const findCaseFileTag = (tagName: string): { page: number; extract?: string } | null => {
    for (const f of c.caseFiles || []) {
      const idx = (f.tags || []).findIndex((t) => t === tagName);
      if (idx >= 0) return { page: idx + 1, extract: f.pageTexts?.[idx]?.slice(0, 220) };
    }
    return null;
  };
  if (/form\s*10|नमुना\s*10|नमूना\s*10/.test(q)) {
    const f10 = docs.find((d) => d.slot === "form10");
    if (f10) return { answer: `Form No. 10 सापडला (${f10.pageRange || `प.${f10.pageNumber || 33}`}).`, pageHint: f10.pageRange || `प.${f10.pageNumber || 33}`, docSlot: f10.slot, extract: f10.ocrSnippet };
    const cf10 = findCaseFileTag("Form 10");
    if (cf10) return { answer: `Form No. 10 सापडला (प.${cf10.page}).`, pageHint: `प.${cf10.page}`, docSlot: "form10", extract: cf10.extract };
    return { answer: "माहिती उपलब्ध नाही — Form 10 कागदपत्र अपलोड केलेले नाही." };
  }
  if (/vyaj|व्याज|interest|rate|दर/.test(q)) {
    const part = docs.find((d) => d.slot === "auto_particulars");
    const claimed = lm.claimedInterestPct ? `${lm.claimedInterestPct}% वार्षिक` : "नोंद नाही";
    const awarded = c.courtInterestPct ? `${c.courtInterestPct}% वार्षिक` : "Pending (अजून मंजूर नाही)";
    return {
      answer: `${lm.preSuitInterestWaived ? "दावा दाखल करण्यापूर्वीचे व्याज माफ (₹0). " : ""}दाखल्यापासून मागणी दर: ${claimed}. कोर्ट मंजूर दर: ${awarded}.`,
      pageHint: part?.pageRange || "प.40",
      docSlot: part?.slot,
      extract: part?.ocrSnippet
    };
  }
  if (/challan|चलन|court\s*fee|फी|grn/.test(q)) {
    const ch = docs.find((d) => d.slot === "court_fee_challan");
    if (c.courtFeePaid || ch) {
      return {
        answer: `कोर्ट फी चलन: ₹${(c.courtFeePaid || 0).toLocaleString("en-IN")}${c.challanGrn ? ` • GRN: ${c.challanGrn}` : ""}${lm.challanDate ? ` • दिनांक: ${lm.challanDate}` : ""}.`,
        pageHint: ch?.pageRange || "प.44",
        docSlot: ch?.slot,
        extract: ch?.ocrSnippet
      };
    }
    return { answer: "माहिती उपलब्ध नाही — कोर्ट फी चलन आढळले नाही." };
  }
  if (/notice|नोटीस/.test(q)) {
    const nd = docs.find((d) => d.slot === "demand_notice");
    if (c.noticeDate || nd) {
      return { answer: `कायदेशीर नोटीस दिनांक: ${c.noticeDate || "दस्तऐवजात तपासा"}${lm.noticeDueDate ? ` (15 दिवस मुदत: ${lm.noticeDueDate})` : ""}.`, pageHint: nd?.pageRange || "प.37", docSlot: nd?.slot, extract: nd?.ocrSnippet };
    }
    return { answer: "माहिती उपलब्ध नाही — नोटीस पुरावा आढळला नाही." };
  }

  const words = q.split(/\s+/).filter((w) => w.length >= 2);
  for (const d of docs) {
    const texts = d.pageOcrTexts && d.pageOcrTexts.length ? d.pageOcrTexts : [d.ocrSnippet || ""];
    for (let i = 0; i < texts.length; i++) {
      const low = `${d.label || ""} ${texts[i]}`.toLowerCase();
      if (words.some((w) => low.includes(w))) {
        const pg = d.pageNumbers?.[i] || d.pageNumber || i + 1;
        return { answer: `"${d.label || d.slot}" मध्ये संदर्भ सापडला (प.${pg}).`, pageHint: `प.${pg}`, docSlot: d.slot, extract: texts[i].slice(0, 220) };
      }
    }
  }
  for (const f of c.caseFiles || []) {
    const pts = f.pageTexts || [];
    for (let i = 0; i < (f.tags || []).length; i++) {
      const low = `${f.tags[i] || ""} ${pts[i] || ""}`.toLowerCase();
      if (words.some((w) => low.includes(w))) {
        return { answer: `"${f.tags[i] || f.fileName}" मध्ये संदर्भ सापडला (प.${i + 1}).`, pageHint: `प.${i + 1}`, extract: (pts[i] || "").slice(0, 220) };
      }
    }
  }
  return { answer: "माहिती उपलब्ध नाही — अपलोड केलेल्या पानांमध्ये याचा पुरावा सापडला नाही." };
}

export async function computeCaseSha256(c: CourtCase): Promise<string> {
  const payload = stableJson({
    id: c.id, borrowerName: c.borrowerName, cnr: c.cnr, caseNo: c.caseNo,
    claimAmount: c.claimAmount, courtFeePaid: c.courtFeePaid, challanGrn: c.challanGrn,
    loanDate: c.loanDate, noticeDate: c.noticeDate, filingDate: c.filingDate,
    docs: (c.courtDocs || []).map((d) => ({ slot: d.slot, pages: d.pageCount || 1, fileName: d.fileName }))
  });
  return sha256HexFast(payload);
}

function addDaysToIso(iso: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return dt.toISOString().slice(0, 10);
}

function cleanLegalMetaObj(obj: CourtCaseLegalMeta): CourtCaseLegalMeta | undefined {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null && v !== "") out[k] = v;
  }
  return Object.keys(out).length ? (out as CourtCaseLegalMeta) : undefined;
}

function extractLegalMetaFromPdfText(rawText: string): CourtCaseLegalMeta | undefined {
  const flat = rawText.replace(/\s+/g, " ");
  const fixOcrName = (v: string) => v.replace(/\bCadge\b/g, "Gadge").replace(/\bRadbabai\b/gi, "Radhabai").replace(/\bSan\s+deep\b/gi, "Sandeep").replace(/\s+/g, " ").trim();
  const fixOcrAddr = (v: string) => v.replace(/\b8-2\//g, "B-2/").replace(/([A-Z]-\d)I(\d{2,4})/g, "$1/$2").replace(/2nt!/gi, "2nd").replace(/\s+/g, " ").trim().slice(0, 140);

  const resAddrM = /Defendant\s+is\s+having\s+his\s+residence\s+address\s+at\s+([^.]{10,120})/i.exec(flat)
    || /residence\s*address\s*at\s*([^.]{10,120}?(?:Mumbai[-\s]*\d{2,6}(?:\s*\d{3})?|Maharashtra[-\s]*\d{6}))/i.exec(flat);
  const offAddrM = /of[frt][il]ce\s*address\s*at\s*([^.]{10,130}?(?:Mumbai[-\s]*\d{2,6}(?:\s*\d{3})?|Maharashtra[-\s]*\d{6}))/i.exec(flat);
  const empIdM = /(?:\(\s*Id\.?|\bId\s*No\.?|\bEmp(?:loyee)?\s*Id\s*(?:No\.?)?)\s*[:#-]?\s*([A-Z]{2,8}\d[A-Z0-9]{2,12})\b/i.exec(rawText);
  const plM = /(?:Mrs\.?|Mr\.?|Ms\.?|Smt\.?|Shri\.?)\s+([A-Z][A-Za-z. ]{4,42})\s+(?:of\s+Mumbai|Through\s+her\s+constituted)/i.exec(flat);
  const caM = /constituted\s*attorney\s+(?:Mr\.?|Mrs\.?|Ms\.?|Shri\.?)?\s*([A-Z][A-Za-z. ]{4,42}?)(?:\s+of\s+Mumbai|\s+Plaintiff|\s+Versus)/i.exec(flat);
  const licM = /License\s*No\.?\s*[:#-]?\s*([A-Z]{2,5}[-\s]?\d{2,8})/i.exec(rawText);
  const barM = /Reg\.?\s*No\.?\s*[:#-]?\s*([A-Z]{2,5}\/\d{2,6}\/\d{4})/i.exec(rawText);
  const emailM = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/.exec(rawText.replace(/\s+@/g, "@"));
  const altMobM = /Mobile\s*No\.?[^\d]{0,15}[6-9]\d{9}\s*[\/|1]\s*([6-9]\d{9})/i.exec(rawText);
  const rpadMatches = [...new Set((rawText.match(/\b[A-Z]{2}\d{9}IN\b/g) || []))];
  const cinM = /Bank\s*CIN[\s\S]{0,30}?(\d{16,24})\s+([A-Z0-9]{8,16})/i.exec(rawText);
  const chDateM = /Date\s+(\d{2}\/\d{2}\/\d{4})[-\s]+\d{2}[:\s]?\d{2}/i.exec(rawText);
  const chBankM = /Payment\s*Details\s+([A-Z][A-Z ]{4,35}BANK[A-Z ]{0,20})/i.exec(rawText);
  const waived = /plaintiff\s*waived[\s\S]{0,45}filing|waived\s*interest/i.test(rawText);
  const origRet = /original\s*seen\s*verified|original\s*seen\s*&?\s*returned/i.test(rawText);

  const meta: CourtCaseLegalMeta = {
    defendantResidenceAddr: resAddrM?.[1] ? fixOcrAddr(resAddrM[1]) : undefined,
    defendantOfficeAddr: offAddrM?.[1] ? fixOcrAddr(offAddrM[1]) : undefined,
    defendantEmpId: empIdM?.[1] ? empIdM[1].trim().toUpperCase().replace(/(\d)S(\d)/g, "$15$2") : undefined,
    plaintiffName: plM?.[1] ? fixOcrName(plM[1]) : undefined,
    constitutedAttorney: caM?.[1] ? fixOcrName(caM[1]) : undefined,
    licenseNo: licM?.[1] ? licM[1].replace(/\s+/g, "").toUpperCase() : undefined,
    advocateBarReg: barM?.[1] ? barM[1].trim().toUpperCase() : undefined,
    advocateEmail: emailM?.[1] ? emailM[1].trim().toLowerCase() : undefined,
    advocateAltMobile: altMobM?.[1] ? altMobM[1].trim() : undefined,
    challanCin: cinM?.[1] ? cinM[1].trim() : undefined,
    challanRefNo: cinM?.[2] ? cinM[2].trim().toUpperCase() : undefined,
    challanBank: chBankM?.[1] ? chBankM[1].replace(/\s+/g, " ").trim() : undefined,
    challanDate: chDateM?.[1] ? parseFlexibleDateIso(chDateM[1]) : undefined,
    originalsCustody: origRet ? "परत मिळाली (Original Seen & Returned)" : undefined,
    preSuitInterestWaived: waived ? true : undefined,
    noticeRpadOffice: rpadMatches.length ? rpadMatches.join(", ") : undefined
  };
  return cleanLegalMetaObj(meta);
}

export interface CourtCaseDoc {
  slot: string;
  label?: string;
  exhibitTag?: string;
  pageNumber?: number;
  pageCount?: number;
  pageRange?: string;
  pageNumbers?: number[];
  pageSubDocIds?: string[];
  pageOcrTexts?: string[];
  ocrSnippet?: string;
  subDocId?: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  uploadedAt: string;
}

export const COURT_DOC_SLOTS: Array<{ key: string; label: string }> = [
  { key: "promissory_note", label: "वचनचिठ्ठी (Promissory Note)" },
  { key: "form10", label: "नमुना १० (Form No. 10)" },
  { key: "demand_notice", label: "कायदेशीर नोटीस (Demand Notice)" },
  { key: "court_fee_challan", label: "कोर्ट फी चलन (GRN Challan)" },
  { key: "plaint", label: "दावा अर्ज (Plaint / Gist)" },
  { key: "summons", label: "समन्स / बेलीफ रिपोर्ट" },
  { key: "ws", label: "जबाब / Leave to Defend" },
  { key: "judgment", label: "न्यायनिर्णय (Judgment)" },
  { key: "decree", label: "हुकूमनामा (Decree)" },
  { key: "darkhast", label: "दरखास्त (Execution)" },
  { key: "show_cause", label: "Show Cause Notice (O21 R22)" },
  { key: "garnishee", label: "Garnishee / पगार जप्ती" },
  { key: "settlement", label: "तडजोड / Consent Terms" },
  { key: "cheque_copy", label: "चेक प्रत (Dishonoured Cheque)" },
  { key: "cheque_return_memo", label: "बँक रिटर्न मेमो (Cheque Return Memo)" },
  { key: "complaint_138", label: "१३८ तक्रार अर्ज (NI 138 Complaint)" },
  { key: "roznama_order", label: "रोज़नामा / कोर्ट ऑर्डर (Roznama)" },
  { key: "auto_index", label: "अनुक्रमणिका (Index)" },
  { key: "auto_filing_form", label: "केस फाईलिंग फॉर्म (Filing Form)" },
  { key: "auto_scrutiny", label: "स्क्रुटिनी शीट (Scrutiny Sheet)" },
  { key: "auto_plaint_body", label: "मुख्य दावा अर्ज (Plaint & Verification)" },
  { key: "auto_vakalatnama", label: "वकीलपत्र (Vakalatnama)" },
  { key: "auto_memo_addr", label: "पत्ता मेमो (Memo of Address)" },
  { key: "auto_doc_list", label: "कागदपत्रे यादी (List of Docs)" },
  { key: "auto_poa", label: "कुलमुखत्यारपत्र (Power of Attorney)" },
  { key: "auto_id_cards", label: "ओळखपत्रे (ID Cards • Mask)" },
  { key: "auto_defendant_kyc", label: "प्रतिवादी ओळखपत्रे (Defendant KYC • Mask)" },
  { key: "auto_license", label: "परवाना प्रत (Licence Copy)" },
  { key: "auto_handwritten_ledger", label: "हस्तलिखित खाते (Handwritten Ledger)" },
  { key: "auto_postal_track", label: "पोस्ट पावती / ट्रॅकिंग (India Post Proof)" },
  { key: "auto_particulars", label: "दावा तपशील (Particulars of Claim)" },
  { key: "auto_affidavit", label: "प्रतिज्ञापत्र (Affidavit)" },
  { key: "auto_docket", label: "दावा कव्हर / Docket" },
  { key: "auto_salary_slip", label: "पगार स्लिप (Salary Slip)" },
  { key: "auto_review_blank", label: "अस्पष्ट / रिकामी पाने (Review)" }
];

export function computeDarkhastAlert(decreeDateIso?: string): {
  daysSinceDecree: number;
  daysRemaining12Yr: number;
  requiresOrder21Rule22: boolean;
} | null {
  if (!decreeDateIso) return null;
  const dMs = Date.parse(`${decreeDateIso}T00:00:00Z`);
  const tMs = Date.parse(`${getIstTodayIso(0)}T00:00:00Z`);
  if (!Number.isFinite(dMs) || !Number.isFinite(tMs) || tMs < dMs) return null;
  const daysSinceDecree = Math.floor((tMs - dMs) / 86400000);
  const total12YrDays = 4383;
  return {
    daysSinceDecree,
    daysRemaining12Yr: Math.max(0, total12YrDays - daysSinceDecree),
    requiresOrder21Rule22: daysSinceDecree > 730
  };
}
