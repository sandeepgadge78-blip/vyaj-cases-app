// Vyaj Cases Pro — High-Performance Prefix-Bucketed Bilingual (Marathi + English) Search Index
import type { CourtCase } from "../data/cases-repo.js";

const TOKEN_SPLIT_RE = /[\s,.;:/\\|()[\]{}<>"'`~!@#$%^&*+=?\-—–]+/;
const DEV_DIGITS: Record<string, string> = { "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9" };
const normalizeText = (raw: string) => String(raw || "").normalize("NFKC").replace(/[०-९]/g, (d) => DEV_DIGITS[d] ?? d).toLowerCase().replace(/[\u200B-\u200D\uFEFF\u00A0]/g, " ").trim();
const normalizeCompact = (raw: string) => normalizeText(raw).replace(/[^a-z0-9\u0900-\u097F]/g, "");

function extractTokens(c: CourtCase) {
  const parts = [
    c.borrowerName, c.mobile, c.cnr, c.caseNo, c.courtName, c.judgeName,
    c.advocateName, c.oppositeAdvocate, c.stage, c.status, c.caseType, c.challanGrn, c.notes,
    c.legalMeta?.plaintiffName, c.legalMeta?.licenseNo, c.legalMeta?.defendantEmpId,
    c.legalMeta?.defendantOfficeAddr, c.legalMeta?.lodgingNo, c.legalMeta?.courtRoomNo,
    c.legalMeta?.challanCin, c.legalMeta?.challanRefNo
  ].filter(Boolean) as string[];
  const haystack = normalizeText(parts.join(" "));
  const tokens = new Set<string>(), exactKeys = new Set<string>();
  for (const part of parts) {
    const norm = normalizeText(part);
    if (!norm) continue;
    for (const tok of norm.split(TOKEN_SPLIT_RE)) if (tok.length >= 2) tokens.add(tok);
  }
  if (c.cnr) { const k = normalizeCompact(c.cnr); if (k.length >= 6) exactKeys.add(`cnr:${k}`); }
  if (c.caseNo) { const k = normalizeCompact(c.caseNo); if (k.length >= 2) exactKeys.add(`cno:${k}`); }
  if (c.mobile) { const d = normalizeText(String(c.mobile)).replace(/\D/g, ""); if (d.length >= 10) exactKeys.add(`mob:${d.slice(-10)}`); }
  return { tokens, exactKeys, haystack };
}

export class CaseSearchIndex {
  private readonly tokenToIds = new Map<string, Set<string>>();
  private readonly prefixToTokens = new Map<string, Set<string>>();
  private readonly idToTokens = new Map<string, Set<string>>();
  private readonly exactToIds = new Map<string, Set<string>>();
  private readonly idToExact = new Map<string, Set<string>>();
  private readonly idToHaystack = new Map<string, string>();
  private readonly idToCase = new Map<string, CourtCase>();
  private sourceRef: CourtCase[] | null = null;
  private sourceLen = -1;

  public get size(): number { return this.idToCase.size; }
  private addTokenPrefix(tok: string): void {
    const p2 = tok.slice(0, 2); let b2 = this.prefixToTokens.get(p2); if (!b2) { b2 = new Set(); this.prefixToTokens.set(p2, b2); } b2.add(tok);
    if (tok.length >= 3) { const p3 = tok.slice(0, 3); let b3 = this.prefixToTokens.get(p3); if (!b3) { b3 = new Set(); this.prefixToTokens.set(p3, b3); } b3.add(tok); }
  }
  private removeTokenPrefix(tok: string): void {
    const p2 = tok.slice(0, 2); const b2 = this.prefixToTokens.get(p2); if (b2) { b2.delete(tok); if (!b2.size) this.prefixToTokens.delete(p2); }
    if (tok.length >= 3) { const p3 = tok.slice(0, 3); const b3 = this.prefixToTokens.get(p3); if (b3) { b3.delete(tok); if (!b3.size) this.prefixToTokens.delete(p3); } }
  }
  public clear(): void {
    this.tokenToIds.clear(); this.prefixToTokens.clear(); this.idToTokens.clear();
    this.exactToIds.clear(); this.idToExact.clear(); this.idToHaystack.clear(); this.idToCase.clear();
    this.sourceRef = null; this.sourceLen = -1;
  }
  public rebuild(cases: CourtCase[]): void {
    this.clear();
    for (const c of cases) if (c && c.id) this.upsert(c);
    this.sourceRef = cases; this.sourceLen = cases.length;
  }
  public ensureBuilt(cases: CourtCase[]): void {
    if (this.sourceRef === cases && this.sourceLen === cases.length) return;
    this.rebuild(cases);
  }
  public syncDelta(changed: CourtCase[], deletedIds: string[] = []): void {
    for (const id of deletedIds) if (id) this.remove(id);
    for (const c of changed) { if (!c?.id) continue; if ((c as any).isDeleted || (c as any).deletedAt) this.remove(c.id); else this.upsert(c); }
    this.sourceRef = null; this.sourceLen = this.idToCase.size;
  }
  public upsert(c: CourtCase): void {
    if (!c || !c.id) return;
    if (this.idToCase.has(c.id)) this.remove(c.id);
    const { tokens, exactKeys, haystack } = extractTokens(c);
    this.idToCase.set(c.id, c); this.idToTokens.set(c.id, tokens);
    this.idToExact.set(c.id, exactKeys); this.idToHaystack.set(c.id, haystack);
    for (const tok of tokens) { let b = this.tokenToIds.get(tok); if (!b) { b = new Set(); this.tokenToIds.set(tok, b); this.addTokenPrefix(tok); } b.add(c.id); }
    for (const ek of exactKeys) { let b = this.exactToIds.get(ek); if (!b) { b = new Set(); this.exactToIds.set(ek, b); } b.add(c.id); }
  }
  public remove(id: string): void {
    const ot = this.idToTokens.get(id);
    if (ot) { for (const t of ot) { const b = this.tokenToIds.get(t); if (b) { b.delete(id); if (!b.size) { this.tokenToIds.delete(t); this.removeTokenPrefix(t); } } } this.idToTokens.delete(id); }
    const oe = this.idToExact.get(id);
    if (oe) { for (const ek of oe) { const b = this.exactToIds.get(ek); if (b) { b.delete(id); if (!b.size) this.exactToIds.delete(ek); } } this.idToExact.delete(id); }
    this.idToHaystack.delete(id); this.idToCase.delete(id);
  }
  public searchIds(rawQuery: string): Set<string> | null {
    const q = normalizeText(rawQuery);
    if (!q) return null;
    const compact = normalizeCompact(q);
    if (compact.length >= 6) { const h = this.exactToIds.get(`cnr:${compact}`); if (h && h.size) return new Set(h); }
    const digits = q.replace(/\D/g, "");
    if (digits.length >= 10 && digits.length <= 12) { const h = this.exactToIds.get(`mob:${digits.slice(-10)}`); if (h && h.size) return new Set(h); }
    const terms = q.split(TOKEN_SPLIT_RE).filter((t) => t.length > 0);
    if (!terms.length) return null;
    let cand: Set<string> | null = null;
    for (const term of terms) {
      const hits = new Set<string>();
      const eb = this.tokenToIds.get(term);
      if (eb) for (const id of eb) hits.add(id);
      if (term.length >= 2) {
        const toks = this.prefixToTokens.get(term.length >= 3 ? term.slice(0, 3) : term.slice(0, 2));
        if (toks) for (const tok of toks) if (tok !== term && tok.startsWith(term)) { const ids = this.tokenToIds.get(tok); if (ids) for (const id of ids) hits.add(id); }
      }
      if (!hits.size) for (const [id, hay] of this.idToHaystack) if (hay.includes(term)) hits.add(id);
      if (cand === null) cand = hits;
      else { const next = new Set<string>(); for (const id of cand) if (hits.has(id)) next.add(id); cand = next; }
      if (!cand.size) return cand;
    }
    return cand ?? new Set<string>();
  }
}
export const sharedCaseSearchIndex = new CaseSearchIndex();
