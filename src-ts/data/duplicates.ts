import type {CourtCase} from "./cases-repo.js";
export function isCompleteCaseNo(raw?: string): boolean {
  const s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s || s.length < 3) return false;
  if (/\bNO\.?\s*OF\s*\d{4}\b/i.test(s)) return false;
  const withoutOfYear = s.replace(/\bOF\s*\d{4}\b/gi, "");
  return /\d/.test(withoutOfYear);
}

export function normStr(s: string): string {
  return String(s || "").toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, " ").trim();
}

export function normPartyName(s: string): string {
  return normStr(
    String(s || "").replace(/^(?:(?:mr|mrs|ms|miss|smt|shri|shree|dr|adv|sau|late|prop|m\/s)\.?\s+)+/i, "")
  );
}

function ocrEditDist(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  if (a === b) return 0;
  // A distance <= 2 cannot leave the band |i-j| <= 2.
  let prev = new Int32Array(b.length + 1), cur = new Int32Array(b.length + 1);
  for(let j=0;j<=b.length;j++) prev[j]=j;
  for (let i = 1; i <= a.length; i++) {
    const lo=Math.max(1,i-2), hi=Math.min(b.length,i+2);
    cur[0]=i;
    if(lo>1) cur[lo-1]=3;
    if(hi<b.length) cur[hi+1]=3;
    let best=i;
    for(let j=lo;j<=hi;j++){
      cur[j]=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+Number(a[i-1]!==b[j-1]));
      best=Math.min(best,cur[j]);
    }
    if(best>2)return 3;
    const tmp=prev;prev=cur;cur=tmp;
  }
  return prev[b.length];
}
function cleanOcrPersonKey(raw: string): string {
  return normPartyName(String(raw || "").replace(/[lI1|][{<]/g, "k").replace(/[{}\[\]~`]/g, ""));
}
export function isFuzzySameParty(aRaw: string, bRaw: string): boolean {
  return samePartyKeys(partyKey(aRaw), partyKey(bRaw));
}
const unknownParty = normPartyName("अज्ञात ग्राहक");
function partyKey(raw: string) {
  const name = cleanOcrPersonKey(raw);
  return { name, compact: name.replace(/\s+/g, ""), tokens: name.split(/\s+/).filter(t => t.length >= 2) };
}
function samePartyKeys(left: ReturnType<typeof partyKey>, right: ReturnType<typeof partyKey>): boolean {
  const { name: a, compact: ac, tokens: ta } = left;
  const { name: b, compact: bc, tokens: tb } = right;
  if (!a || !b || a === unknownParty || b === unknownParty) return false;
  if (a === b) return true;
  if (ac.length >= 10 && bc.length >= 10 && Math.abs(ac.length-bc.length)<=2) {
    // At least one of three disjoint pieces survives two edits unchanged.
    const n=Math.floor(ac.length/3);
    if ((bc.includes(ac.slice(0,n)) || bc.includes(ac.slice(n,2*n)) || bc.includes(ac.slice(2*n))) && ocrEditDist(ac,bc)<=2) return true;
  }

  if (ta.length >= 2 && tb.length >= 2) {
    const firstOk = ta[0] === tb[0] || (ta[0].length >= 5 && tb[0].length >= 5 && ocrEditDist(ta[0], tb[0]) <= 2);
    const lastA = ta[ta.length - 1], lastB = tb[tb.length - 1];
    const lastOk = lastA === lastB || (lastA.length >= 5 && lastB.length >= 5 && ocrEditDist(lastA, lastB) <= 2);
    if (firstOk && lastOk) return true;
  }
  return false;
}
export function* duplicateScan(cases: CourtCase[]): Generator<void, CourtCase[][]> {
  let comparisons = 0;
  let started = performance.now();
  const groups: CourtCase[][]=[];
  type Candidate = { item: CourtCase; cnr?: string; number: string | null; party: ReturnType<typeof partyKey> };
  const seen: Candidate[] = [];
  const withoutCnr: Candidate[] = [];
  const byCnr = new Map<string,CourtCase[]>();
  const pairSeen = new Set<string>();
  for(const c of cases){
    if(c.duplicateOf)continue;
    const cnr=c.cnr?.replace(/[\s-]/g,"").toUpperCase();
    const repeated = cnr && byCnr.has(cnr);
    if(cnr){
      const prior=byCnr.get(cnr)||[];
      if(prior.length){
        const pk=[prior[0].id,c.id].sort().join("|");
        if(!pairSeen.has(pk)){pairSeen.add(pk);groups.push([prior[0],c]);}
      }
      prior.push(c);byCnr.set(cnr,prior);
    }
    const current = { item: c, cnr, number: isCompleteCaseNo(c.caseNo) ? normStr(c.caseNo || "") : null, party: partyKey(c.borrowerName) };
    // A new CNR can only match unnumbered records. Keep input order for review.
    for (const candidate of cnr && !repeated ? withoutCnr : seen) {
      if (++comparisons % 128 === 0 && performance.now() - started >= 8) {
        yield;
        started = performance.now();
      }
      const other = candidate.item;
      if ((candidate.cnr && cnr && candidate.cnr !== cnr) || other.caseType !== c.caseType ||
          other.parentCaseId === c.id || c.parentCaseId === other.id) continue;
      if (current.number !== null && candidate.number !== null && current.number !== candidate.number) continue;
      if (!samePartyKeys(candidate.party, current.party)) continue;
      const pk=[other.id,c.id].sort().join("|");
      if(!pairSeen.has(pk)){pairSeen.add(pk);groups.push([other,c]);}
    }
    seen.push(current);
    if (!cnr) withoutCnr.push(current);
  }
  return groups;
}

export function findDuplicateActiveCaseGroups(cases: CourtCase[]): CourtCase[][] {
  const scan = duplicateScan(cases);
  let step = scan.next();
  while (!step.done) step = scan.next();
  return step.value;
}
