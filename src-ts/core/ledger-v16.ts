// व्याज Infinity X - Banking-Grade BigInt Financial Engine (src-ts/core/ledger-v16.ts)
// वैशिष्ट्ये: BigInt पैसे गणित, Half-Up Rounding, Monthly/Daily/Yearly Actual/365, Reducing/Flat,
// IST (Asia/Kolkata) घड्याळ, Strict Date Validator, Smart Historical Locks & Fixed-Interest Clean Sync,
// Opt-in Compound, Advance Wallet, BigInt EMI आणि जुन्या app.js डेटाशी १००% सुसंगतता.

import type { Borrower, LedgerResult, PastPendingMonth, PrincipalEventItem, Ym } from "../types/domain.js";

const PCT_DENOM = 1000000n;
const YEAR_DENOM = 365000000n;
const FP_SCALE = 1000000000000000000n; // 10^18 Fixed-Point

export const MONTHS_MR = [
  "जानेवारी", "फेब्रुवारी", "मार्च", "एप्रिल", "मे", "जून",
  "जुलै", "ऑगस्ट", "सप्टेंबर", "ऑक्टोबर", "नोव्हेंबर", "डिसेंबर"
] as const;

export const MONTHS_SHORT_MR = [
  "जाने", "फेब्रु", "मार्च", "एप्रि", "मे", "जून",
  "जुलै", "ऑग", "सप्टें", "ऑक्टो", "नोव्हें", "डिसें"
] as const;

// =========================================================================
// १. BigInt पैसे व Half-Up Rounding (१ पैशाचीही चूक नाही)
// =========================================================================
export function divRoundHalfUp(num: bigint, den: bigint): bigint {
  if (den === 0n) return 0n;
  const neg = (num < 0n) !== (den < 0n);
  const a = num < 0n ? -num : num;
  const b = den < 0n ? -den : den;
  const q = (a * 2n + b) / (b * 2n);
  return neg ? -q : q;
}

function scaledDecimal(raw: string, places: number): bigint {
  const match = /^([+-]?)([0-9]*)(?:\.([0-9]*))?(?:e([+-]?[0-9]+))?$/i.exec(raw);
  if (!match || !(match[2] || match[3])) return 0n;
  const fraction = match[3] || "";
  const digits = (match[2] + fraction).replace(/^0+/, "");
  if (!digits) return 0n;
  const shift = Number(match[4] || 0) + places - fraction.length;
  if (shift < -digits.length) return 0n;
  if (digits.length + shift > 512) throw new RangeError("Financial value outside supported range");
  // Round once in decimal, including values written in scientific notation.
  const cut = digits.length + shift;
  const value = shift >= 0 ? BigInt(digits) * 10n ** BigInt(shift)
    : BigInt(digits.slice(0, cut) || "0") + (digits[cut] >= "5" ? 1n : 0n);
  return match[1] === "-" ? -value : value;
}

export function toPaise(val: unknown): bigint {
  return typeof val === "bigint" ? val : scaledDecimal(String(val ?? "").replace(/[,₹\s]/g, ""), 2);
}

export function rateToScaled(rateVal: unknown): bigint {
  return typeof rateVal === "bigint" ? rateVal : scaledDecimal(String(rateVal ?? "").replace(/[%\s,]/g, ""), 4);
}

export function paiseToRupees(paise: unknown): number {
  const minor = toPaise(paise);
  const rupees = Number(minor) / 100;
  if (!Number.isSafeInteger(Number(minor)) || toPaise(rupees) !== minor) {
    throw new RangeError("रक्कम सुरक्षित पैसे मर्यादेबाहेर आहे.");
  }
  return rupees;
}

// Privacy Mode (hideAmounts) सपोर्टसह INR फॉरमॅटिंग
export function formatPaiseInr(paise: unknown, forceDecimals = false, hideAmounts = false): string {
  if (hideAmounts) return "₹••••";
  const p = toPaise(paise);
  const neg = p < 0n;
  const absP = neg ? -p : p;
  const rup = absP / 100n;
  const rem = absP % 100n;
  const rupStr = rup.toLocaleString("en-IN");
  const sign = neg ? "-" : "";
  if (!forceDecimals && rem === 0n) return `${sign}₹${rupStr}`;
  return `${sign}₹${rupStr}.${String(rem).padStart(2, "0")}`;
}

export function formatRupeesInr(val: unknown, hideAmounts = false): string {
  if (hideAmounts) return "₹••••";
  return formatPaiseInr(toPaise(val || 0), false, false);
}

// =========================================================================
// २. IST (Asia/Kolkata) घड्याळ व Strict Calendar Validator
// =========================================================================
export function isLeapYear(year: number | string): boolean {
  const y = Number(year);
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(year: number | string, month: number | string): number {
  const m = Number(month);
  if (m === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(m)) return 30;
  return m >= 1 && m <= 12 ? 31 : 0;
}

export interface IstParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  isoDate: string;
  ym: Ym;
}

let istFormatter: Intl.DateTimeFormat | undefined;
export function getIstParts(dateObj?: Date): IstParts {
  const d = dateObj instanceof Date ? dateObj : new Date();
  try {
    const fmt = istFormatter ??= new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
    });
    const parts: Record<string, string> = {};
    fmt.formatToParts(d).forEach((p) => { parts[p.type] = p.value; });
    const year = parseInt(parts.year, 10);
    const month = parseInt(parts.month, 10);
    const day = parseInt(parts.day, 10);
    return {
      year, month, day,
      hour: parseInt(parts.hour, 10) % 24,
      minute: parseInt(parts.minute, 10),
      second: parseInt(parts.second, 10),
      isoDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      ym: `${year}-${String(month).padStart(2, "0")}`
    };
  } catch {
    const x = new Date(d.getTime() + 19800000);
    const year = x.getUTCFullYear();
    const month = x.getUTCMonth() + 1;
    const day = x.getUTCDate();
    return {
      year, month, day,
      hour: x.getUTCHours(), minute: x.getUTCMinutes(), second: x.getUTCSeconds(),
      isoDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      ym: `${year}-${String(month).padStart(2, "0")}`
    };
  }
}

export function getIstTodayIso(offsetDays = 0): string {
  const base = new Date(Date.now() + offsetDays * 86400000);
  return getIstParts(base).isoDate;
}

export function addMonthsIstClamped(isoDate: string, monthsToAdd: number): string {
  const m = String(isoDate || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return getIstTodayIso(0);
  const y0 = Number(m[1]);
  const mo0 = Number(m[2]) - 1;
  const d0 = Number(m[3]);
  const totalMo = y0 * 12 + mo0 + Math.trunc(Number(monthsToAdd) || 0);
  const y = Math.floor(totalMo / 12);
  const mo = ((totalMo % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  const d = Math.min(d0, maxDay);
  return `${String(y).padStart(4, "0")}-${String(mo + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function getIstCurrentYm(): Ym {
  return getIstParts().ym;
}

export function compareYm(a: unknown, b: unknown): number {
  return String(a || "").trim().slice(0, 7).localeCompare(String(b || "").trim().slice(0, 7));
}

export function nextYm(ym?: string): Ym {
  const [y, m] = String(ym || getIstCurrentYm()).split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

export function prevYm(ym?: string): Ym {
  const [y, m] = String(ym || getIstCurrentYm()).split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export function fmtYmMr(ym?: string): string {
  if (!ym || !String(ym).includes("-")) return String(ym || "");
  const [y, m] = String(ym).split("-");
  return `${MONTHS_MR[parseInt(m, 10) - 1] || m} ${y}`;
}

export function fmtYmShortMr(ym?: string): string {
  if (!ym || !String(ym).includes("-")) return String(ym || "");
  const [y, m] = String(ym).split("-");
  return `${MONTHS_SHORT_MR[parseInt(m, 10) - 1] || m} ${String(y).slice(-2)}`;
}

export function extractYm(val: unknown): string {
  if (!val) return "";
  if (typeof val === "object") {
    const obj = val as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === "function") return getIstParts(obj.toDate()).ym;
    if (typeof obj.seconds === "number") return getIstParts(new Date(obj.seconds * 1000)).ym;
  }
  if (typeof val === "number" && val > 100000000000) return getIstParts(new Date(val)).ym;
  const s = String(val).trim();
  const iso = s.match(/^(\d{4})[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${String(parseInt(iso[2], 10)).padStart(2, "0")}`;
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) return `${dmy[3]}-${String(parseInt(dmy[2], 10)).padStart(2, "0")}`;
  return "";
}

export type StrictDateResult =
  | { valid: true; year: number; month: number; day: number; iso: string; isLeap: boolean; utcMs: number }
  | { valid: false; error: string };

export function parseStrictDate(input: unknown): StrictDateResult {
  if (!input) return { valid: false, error: "कृपया तारीख टाका." };
  const s = String(input).trim();
  let y = 0, m = 0, d = 0;
  const isoM = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  const dmyM = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (isoM) { y = +isoM[1]; m = +isoM[2]; d = +isoM[3]; }
  else if (dmyM) { d = +dmyM[1]; m = +dmyM[2]; y = +dmyM[3]; }
  else return { valid: false, error: "तारीख अयोग्य फॉरमॅटमध्ये आहे (YYYY-MM-DD किंवा DD/MM/YYYY वापरा)." };

  if (y < 1900 || y > 2199) return { valid: false, error: `वर्ष (${y}) वैध नाही.` };
  if (m < 1 || m > 12) return { valid: false, error: `महिना (${m}) १ ते १२ दरम्यान असावा.` };
  const maxD = daysInMonth(y, m);
  if (d < 1 || d > maxD) {
    return { valid: false, error: `चुकीची तारीख: ${d}/${m}/${y} अस्तित्वात नाही (कमाल ${maxD} दिवस).` };
  }
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return { valid: true, year: y, month: m, day: d, iso, isLeap: isLeapYear(y), utcMs: Date.UTC(y, m - 1, d) };
}

export function diffDaysStrict(startInput: unknown, endInput: unknown) {
  const st = parseStrictDate(startInput);
  if (!st.valid) return { valid: false as const, error: `सुरू तारीख — ${st.error}` };
  const en = parseStrictDate(endInput);
  if (!en.valid) return { valid: false as const, error: `शेवट तारीख — ${en.error}` };
  if (en.utcMs < st.utcMs) return { valid: false as const, error: "शेवटची तारीख सुरू तारखेपेक्षा आधीची असू शकत नाही." };
  return { valid: true as const, days: Math.round((en.utcMs - st.utcMs) / 86400000), start: st, end: en };
}

// =========================================================================
// ३. मुख्य व्याज गणना (Monthly / Daily / Yearly Actual/365 + Historical Locks)
// =========================================================================
export function calcInterestPaise({
  principalPaise,
  rate,
  ratePeriod = "monthly",
  days = 1,
  months = 1
}: {
  principalPaise: unknown;
  rate: unknown;
  ratePeriod?: string;
  days?: number;
  months?: number | string | null;
}): bigint {
  const P = toPaise(principalPaise);
  const R = rateToScaled(rate);
  if (P <= 0n || R <= 0n) return 0n;
  const period = String(ratePeriod || "monthly").toLowerCase();
  if (period === "daily") {
    return divRoundHalfUp(P * R * BigInt(Math.max(0, Math.round(Number(days || 0)))), PCT_DENOM);
  }
  if (period === "yearly") {
    return divRoundHalfUp(P * R * BigInt(Math.max(0, Math.round(Number(days || 0)))), YEAR_DENOM);
  }
  const safeMonths = months === undefined || months === null || months === "" ? 1 : Number(months);
  return divRoundHalfUp(P * R * BigInt(Math.max(0, Math.round(Number.isFinite(safeMonths) ? safeMonths : 0))), PCT_DENOM);
}

export function getOpeningPrincipalPaise(b: Borrower | null | undefined): bigint {
  if (!b) return 0n;
  if (b.v17OpeningPrincipal !== undefined && b.v17OpeningPrincipal !== null && String(b.v17OpeningPrincipal) !== "") {
    return toPaise(b.v17OpeningPrincipal);
  }
  if (b.originalPrincipal !== undefined && b.originalPrincipal !== null && String(b.originalPrincipal) !== "") {
    return toPaise(b.originalPrincipal);
  }
  return toPaise(b.principal || 0);
}

function getBaseFixedInterestPaise(b: Record<string, any> | null | undefined): bigint {
  if (!b) return 0n;
  if (b.fixedMonthlyInterest !== undefined && b.fixedMonthlyInterest !== null && b.fixedMonthlyInterest !== "") {
    return toPaise(b.fixedMonthlyInterest);
  }
  return toPaise(b.fixedInterest || 0);
}

export interface ResolvedTerms {
  effectiveYm: string;
  flatPrincipalPaise?: bigint;
  principalPaise: bigint;
  rate: number;
  ratePeriod: string;
  interestType: string;
  fixedInterestPaise: bigint;
  hasMatchedTerm: boolean;
}

export function resolveTermsForMonth(b: Borrower | null | undefined, ym: string): ResolvedTerms {
  const targetYm = String(ym || "").trim().slice(0, 7);
  const defaults = (b?.v16TermDefaults || b || {}) as Record<string, any>;
  const base: ResolvedTerms = {
    effectiveYm: String(b?.startYm || "").trim().slice(0, 7) || "2000-01",
    principalPaise: toPaise(defaults?.principal || 0),
    rate: Number(defaults?.rate || 0),
    ratePeriod: String(defaults?.ratePeriod || "monthly").toLowerCase(),
    interestType: String(defaults?.interestType || "reducing").toLowerCase(),
    fixedInterestPaise: getBaseFixedInterestPaise(defaults),
    hasMatchedTerm: false
  };
  const terms = Array.isArray(b?.v16Terms) ? b.v16Terms : [];
  if (!terms.length || !targetYm) return base;

  // Stable sort previously chose the last entry on equal effective months.
  let matched: (typeof terms)[number] | undefined;
  let matchedYm = "";
  for (const term of terms) {
    if (!term?.effectiveYm) continue;
    const month = String(term.effectiveYm).trim().slice(0, 7);
    if (compareYm(month, targetYm) <= 0 && (!matched || compareYm(month, matchedYm) >= 0)) {
      matched = term;
      matchedYm = month;
    }
  }
  if (!matched) return { ...base, principalPaise: getOpeningPrincipalPaise(b), hasMatchedTerm: true };
  return {
    effectiveYm: matchedYm,
    flatPrincipalPaise: matched.flatPrincipal == null ? getOpeningPrincipalPaise(b) : toPaise(matched.flatPrincipal),
    principalPaise: matched.principal !== undefined ? toPaise(matched.principal) : base.principalPaise,
    rate: matched.rate !== undefined ? Number(matched.rate) : base.rate,
    ratePeriod: String(matched.ratePeriod || base.ratePeriod).toLowerCase(),
    interestType: String(matched.interestType || base.interestType).toLowerCase(),
    fixedInterestPaise: matched.fixedInterest !== undefined ? toPaise(matched.fixedInterest) : base.fixedInterestPaise,
    hasMatchedTerm: true
  };
}

export function hasInterestWaiver(b: Borrower, ym: Ym): boolean {
  const lock = b.v16InterestLocks?.[ym];
  return !!lock && typeof lock === "object" && Array.isArray(lock.waivers) && lock.waivers.length > 0;
}

// A waiver fixes the net charge for one open month. It never creates a payment.
export function projectInterestWaiver(b: Borrower, ym: Ym, amount: bigint, id: string, reason: string, at: string) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(ym) || ym > getIstCurrentYm() || !b.startYm || ym < b.startYm ||
      b.isDeleted || b.accountStatus === "closed" || !id || !reason.trim() || amount <= 0n) throw new Error("माफीसाठी खाते, महिना किंवा रक्कम अवैध आहे.");
  const old = b.v16InterestLocks?.[ym];
  if (old != null && !hasInterestWaiver(b, ym)) throw new Error("या महिन्याचे व्याज लॉक आहे.");
  const history = typeof old === "object" ? old?.waivers || [] : [];
  if (history.some(x => x.id === id)) throw new Error("ही माफी आधीच नोंदली आहे.");
  const before = computeBorrowerLedger(b, ym);
  if (amount > before.remainingThisMonthPaise) throw new Error("माफी त्या महिन्याच्या बाकी व्याजापेक्षा जास्त आहे.");
  const net = before.monthlyInterestPaise - amount;
  const lock = { interestPaise: net.toString(), interest: paiseToRupees(net), lockedAt: at,
    waivers: [...history, { id, amountPaise: amount.toString(), at, reason: reason.trim().slice(0, 180) }] };
  const projected = { ...b, v16InterestLocks: { ...b.v16InterestLocks, [ym]: lock } };
  const after = computeBorrowerLedger(projected, ym);
  const today = getIstCurrentYm();
  if (after.paidThisMonthPaise !== before.paidThisMonthPaise ||
      before.totalPayablePaise - after.totalPayablePaise !== amount ||
      (ym < today && computeBorrowerLedger(b, today).totalPayablePaise - computeBorrowerLedger(projected, today).totalPayablePaise !== amount))
    throw new Error("माफीमुळे इतर थकबाकी किंवा दंड बदलतो. खाते तपासा.");
  return { lock, after };
}

export function computeMonthInterestDetails(b: Borrower | null | undefined, ym?: string) {
  const targetYm = String(ym || getIstCurrentYm()).trim().slice(0, 7);
  const [yStr, mStr] = targetYm.split("-");
  const mDays = daysInMonth(parseInt(yStr, 10) || getIstParts().year, parseInt(mStr, 10) || getIstParts().month);
  const terms = resolveTermsForMonth(b, targetYm);
  const openingPaise = getOpeningPrincipalPaise(b);
  const locks = b && b.v16InterestLocks && typeof b.v16InterestLocks === "object" ? b.v16InterestLocks : null;
  const basePrincipalPaise = terms.interestType === "flat" ? (terms.flatPrincipalPaise ?? openingPaise) : terms.principalPaise;
  const isFixedInterest = terms.fixedInterestPaise > 0n;

  if (locks && locks[targetYm] !== undefined && locks[targetYm] !== null) {
    const entry = locks[targetYm];
    const lockedPaise = typeof entry === "object"
      ? (entry.interestPaise !== undefined ? BigInt(String(entry.interestPaise)) : toPaise(entry.interest || 0))
      : toPaise(entry);
    return {
      ym: targetYm, daysInMonth: mDays, isLocked: true,
      isFixedInterest,
      fixedInterestPaise: terms.fixedInterestPaise,
      fixedInterestRupees: paiseToRupees(terms.fixedInterestPaise),
      interestPaise: lockedPaise, interestRupees: paiseToRupees(lockedPaise),
      basePrincipalPaise, openingPrincipalPaise: openingPaise, terms
    };
  }

  const interestPaise = isFixedInterest
    ? terms.fixedInterestPaise
    : calcInterestPaise({ principalPaise: basePrincipalPaise, rate: terms.rate, ratePeriod: terms.ratePeriod, days: mDays, months: 1 });

  return {
    ym: targetYm, daysInMonth: mDays, isLocked: false,
    isFixedInterest,
    fixedInterestPaise: terms.fixedInterestPaise,
    fixedInterestRupees: paiseToRupees(terms.fixedInterestPaise),
    interestPaise, interestRupees: paiseToRupees(interestPaise),
    basePrincipalPaise, openingPrincipalPaise: openingPaise, terms
  };
}

// IST नुसार विलंब दंड (BigInt पैसे)
export function computeLateFeeIstPaise(
  b: Borrower | null | undefined,
  targetYm: string,
  isPaid = false,
  asOfIso = ""
): { daysLate: number; feePaise: bigint } {
  if (isPaid || b?.accountStatus === "closed") return { daysLate: 0, feePaise: 0n };
  const feePerDayPaise = toPaise(b?.lateFeePerDay ?? b?.lateFee ?? 0);
  const dueDay = parseInt(String(b?.interestDay || 0), 10);
  if (feePerDayPaise <= 0n || dueDay < 1 || dueDay > 31) return { daysLate: 0, feePaise: 0n };

  const parsedAsOf = asOfIso ? parseStrictDate(asOfIso) : null;
  const ist = getIstParts();
  const refIso = parsedAsOf?.valid ? parsedAsOf.iso : ist.isoDate;
  const [yStr, mStr] = String(targetYm || ist.ym).split("-");
  const y = parseInt(yStr, 10), m = parseInt(mStr, 10);
  if (!y || !m) return { daysLate: 0, feePaise: 0n };

  const dueIso = `${y}-${String(m).padStart(2, "0")}-${String(Math.min(dueDay, daysInMonth(y, m))).padStart(2, "0")}`;
  if (refIso <= dueIso) return { daysLate: 0, feePaise: 0n };
  const diff = diffDaysStrict(dueIso, refIso);
  if (!diff.valid || diff.days <= 0) return { daysLate: 0, feePaise: 0n };
  return { daysLate: diff.days, feePaise: feePerDayPaise * BigInt(diff.days) };
}

// =========================================================================
// ४. अतिरिक्त मुद्दल व मुद्दल कपात वाचन (जुने extraPrincipals / principalReductions + V16)
// =========================================================================
export function getPrincipalEventsInMonth(b: Borrower, targetYm: string) {
  let addedPaise = 0n;
  let reducedPaise = 0n;
  let compoundedPaise = 0n;
  const items: PrincipalEventItem[] = [];
  const seen = new Set<string>();

  (Array.isArray(b.extraPrincipals) ? b.extraPrincipals : []).forEach((ev, idx) => {
    if (!ev || extractYm(ev.date || ev.ym) !== targetYm) return;
    const amtP = toPaise(ev.amount || 0);
    if (amtP <= 0n) return;
    const isComp = Boolean(ev.isCompound || String(ev.note || "").includes("चक्रवाढ"));
    const sig = `ep|${ev.date}|${amtP}|${idx}`;
    if (seen.has(sig)) return;
    seen.add(sig);
    if (isComp) {
      compoundedPaise += amtP;
      items.push({ kind: "compound", amountPaise: amtP, amount: paiseToRupees(amtP), date: ev.date || targetYm, note: ev.note || "थकीत व्याज चक्रवाढ" });
    } else {
      addedPaise += amtP;
      items.push({ kind: "add", amountPaise: amtP, amount: paiseToRupees(amtP), date: ev.date || targetYm, note: ev.note || "अतिरिक्त मुद्दल" });
    }
  });

  (Array.isArray(b.principalReductions) ? b.principalReductions : []).forEach((ev, idx) => {
    if (!ev || extractYm(ev.date || ev.ym) !== targetYm) return;
    const amtP = toPaise(ev.amount || 0);
    if (amtP <= 0n) return;
    const sig = `pr|${ev.date}|${amtP}|${idx}`;
    if (seen.has(sig)) return;
    seen.add(sig);
    reducedPaise += amtP;
    items.push({ kind: "reduce", amountPaise: amtP, amount: paiseToRupees(amtP), date: ev.date || targetYm, note: ev.note || "मुद्दल परत" });
  });

  (Array.isArray(b.principalHistory) ? b.principalHistory : []).forEach((ev, idx) => {
    if (!ev || extractYm(ev.ym || ev.date || ev.ts) !== targetYm) return;
    const tStr = String(ev.type || "").toLowerCase();
    if (tStr === "initial" || tStr === "opening") return;
    const rawAmt = ev.delta !== undefined ? Number(ev.delta) : Number(ev.amount || 0);
    if (!rawAmt) return;
    const amtP = toPaise(Math.abs(rawAmt));
    const sig = `ph|${ev.date || ev.ym}|${amtP}|${tStr}|${idx}`;
    if (seen.has(sig)) return;
    seen.add(sig);
    if (tStr === "compound_capitalization" || ev.isCompound === true) {
      compoundedPaise += amtP;
      items.push({ kind: "compound", amountPaise: amtP, amount: paiseToRupees(amtP), date: ev.date || targetYm, note: ev.note || "चक्रवाढ व्याज मुद्दलात जोडले" });
    } else if (rawAmt < 0 || tStr.includes("reduce") || tStr.includes("return")) {
      reducedPaise += amtP;
      items.push({ kind: "reduce", amountPaise: amtP, amount: paiseToRupees(amtP), date: ev.date || targetYm, note: ev.note || "मुद्दल परत" });
    } else {
      addedPaise += amtP;
      items.push({ kind: "add", amountPaise: amtP, amount: paiseToRupees(amtP), date: ev.date || targetYm, note: ev.note || "अतिरिक्त मुद्दल" });
    }
  });

  return {
    addedPaise, reducedPaise, compoundedPaise,
    added: paiseToRupees(addedPaise),
    reduced: paiseToRupees(reducedPaise),
    compounded: paiseToRupees(compoundedPaise),
    items
  };
}

export function computeMonthCollectionBreakdown(borrower: Borrower | null | undefined, ym: string, monthlyIntPaise: bigint) {
  const paidMonths = borrower?.paidMonths || {};
  const partialPayments = borrower?.partialPayments || {};
  const customCashPaid = borrower?.customCashPaid || {};
  const manualDueCollected = borrower?.manualDueCollected || {};
  const extraOutMap = borrower?.extraOut || {};
  const extraInMap = borrower?.extraIn || {};

  const paidEntry = paidMonths[ym];
  const rawPaidP = paidEntry && typeof paidEntry === "object" && paidEntry.amount !== undefined && paidEntry.amount !== null && Number(paidEntry.amount) > 0
    ? toPaise(paidEntry.amount)
    : monthlyIntPaise;
  const paidThisMonthPaise = paidEntry
    ? (rawPaidP > monthlyIntPaise ? monthlyIntPaise : rawPaidP)
    : (toPaise(partialPayments[ym] || 0) > monthlyIntPaise ? monthlyIntPaise : toPaise(partialPayments[ym] || 0));

  const extraOutList = Array.isArray(extraOutMap[ym]) ? extraOutMap[ym] : [];
  const extraInList = Array.isArray(extraInMap[ym]) ? extraInMap[ym] : [];
  const extraOutNonCustomPaise = extraOutList
    .filter((x) => x && x.kind !== "past_custom")
    .reduce((s, x) => s + toPaise(x.amount || 0), 0n);

  const extraInPaise = extraInList.reduce((s, x) => s + toPaise(x?.amount || 0), 0n);
  let directCurPaidP = 0n;
  if (paidEntry && typeof paidEntry === "object" && paidEntry.fromCompound) {
    directCurPaidP = 0n;
  } else if (extraInPaise > 0n) {
    directCurPaidP = paidThisMonthPaise > extraInPaise ? paidThisMonthPaise - extraInPaise : 0n;
  } else if (paidEntry && typeof paidEntry === "object" && paidEntry.fromExtra && paidEntry.fromExtra !== ym) {
    directCurPaidP = 0n;
  } else {
    directCurPaidP = paidThisMonthPaise;
  }

  const pastPaidInMonthPaise = toPaise(customCashPaid[ym] || 0) + toPaise(manualDueCollected[ym] || 0);
  const collectedInMonthPaise = directCurPaidP + pastPaidInMonthPaise + extraOutNonCustomPaise;
  return {
    paidThisMonthPaise,
    collectedInMonthPaise,
    extraOutList,
    extraInList,
    directCurPaidPaise: directCurPaidP,
    pastPaidInMonthPaise,
    extraOutNonCustomPaise
  };
}

// =========================================================================
// ५. एकच केंद्रीय ग्राहक महिना हिशोब (Single Source of Truth — BigInt)
// =========================================================================
export function computeBorrowerLedger(
  borrower: Borrower | null | undefined,
  targetYm?: string,
  options: { asOfIso?: string } = {}
): LedgerResult {
  const ym = String(targetYm || getIstCurrentYm()).trim().slice(0, 7);
  const openingPaise = getOpeningPrincipalPaise(borrower);
  const walletPaise = getAdvanceWalletBalancePaise(borrower);
  const asOfIso = options?.asOfIso || "";

  const closedYm = extractYm(borrower?.settlement?.date || borrower?.settlement?.closedAt);
  if (!borrower || (borrower.accountStatus === "closed" && (!closedYm || closedYm <= ym))) {
    let closedColP = 0n;
    let closedPaidP = 0n;
    let closedExtraOut: NonNullable<Borrower["extraOut"]>[string] = [];
    let closedExtraIn: NonNullable<Borrower["extraIn"]>[string] = [];
    if (borrower && closedYm === ym) {
      const cDet = computeMonthInterestDetails(borrower, ym);
      const col = computeMonthCollectionBreakdown(borrower, ym, cDet.interestPaise);
      closedColP = col.collectedInMonthPaise;
      closedPaidP = col.paidThisMonthPaise;
      closedExtraOut = col.extraOutList;
      closedExtraIn = col.extraInList;
    }
    return {
      ym, isClosed: true, status: "closed", statusLabel: "बंद",
      principalPaise: 0n, principal: 0, openingPrincipalPaise: openingPaise,
      effectivePrincipalPaise: 0n, effectivePrincipal: 0, effectiveRate: Number(borrower?.rate || 0),
      isFixedInterest: false, fixedInterestPaise: 0n, fixedInterest: 0,
      monthlyInterestPaise: 0n, monthlyInterest: 0,
      paidThisMonthPaise: closedPaidP, paidThisMonth: paiseToRupees(closedPaidP),
      collectedInMonthPaise: closedColP, collectedInMonth: paiseToRupees(closedColP),
      remainingThisMonthPaise: 0n, remainingThisMonth: 0,
      pastDuePaise: 0n, pastDue: 0,
      lateDays: 0, lateFeePaise: 0n, lateFee: 0,
      totalPayablePaise: 0n, totalPayable: 0,
      walletBalancePaise: walletPaise, walletBalance: paiseToRupees(walletPaise),
      pastPendingMonths: [], pastBreakdownText: "-",
      extraOutList: closedExtraOut, extraInList: closedExtraIn,
      principalEvents: getPrincipalEventsInMonth(borrower || {}, ym),
      isLocked: false, ratePeriod: String(borrower?.ratePeriod || "monthly"),
      interestType: String(borrower?.interestType || "reducing")
    };
  }

  const paidMonths = borrower.paidMonths || {};
  const partialPayments = borrower.partialPayments || {};
  const customPastDues = borrower.customPastDues || {};
  const customCashPaid = borrower.customCashPaid || {};

  const curDet = computeMonthInterestDetails(borrower, ym);
  const principalPaise = curDet.terms.principalPaise;
  const monthlyIntPaise = curDet.interestPaise;

  // १. targetYm पर्यंतची सर्व customCashPaid रक्कम + Opt-in चक्रवाढ झालेली मागील बाकी
  let remainingCashPool = 0n;
  Object.entries(customCashPaid).forEach(([k, v]) => {
    if (compareYm(k, ym) <= 0) remainingCashPool += toPaise(v || 0);
  });
  (Array.isArray(borrower?.v18Compound?.history) ? borrower.v18Compound.history : []).forEach((h) => {
    const hYm = extractYm(h?.ym || h?.date);
    if (hYm && compareYm(hYm, ym) <= 0 && toPaise(h?.addedInterest || 0) > 0n) {
      remainingCashPool += toPaise(h.addedInterest);
    }
  });

  // २. सर्व वर्षांचे customPastDues (startYm आधीचेही अचूक मोजा)
  const manualByYm = new Map<string, PastPendingMonth>();
  Object.keys(customPastDues)
    .filter((k) => /^\d{4}-\d{2}$/.test(k) && compareYm(k, ym) <= 0 && toPaise(customPastDues[k] || 0) > 0n)
    .sort(compareYm)
    .forEach((mKey) => {
      const origP = toPaise(customPastDues[mKey] || 0);
      const cutP = origP < remainingCashPool ? origP : remainingCashPool;
      remainingCashPool -= cutP;
      const remP = origP - cutP;
      if (remP > 0n) {
        manualByYm.set(mKey, { ym: mKey, remainingPaise: remP, remaining: paiseToRupees(remP), isManual: true });
      }
    });

  // ३. startYm पासून targetYm आधीपर्यंतच्या नियमित महिन्यांची बाकी
  const combinedMap = new Map<string, PastPendingMonth>();
  let cursor = extractYm(borrower.startYm || borrower.loanDate) || ym;
  let guard = 0;
  while (compareYm(cursor, ym) < 0 && guard < 240) {
    guard++;
    const cDet = computeMonthInterestDetails(borrower, cursor);
    const cIntP = cDet.interestPaise;
    const cPaidEntry = paidMonths[cursor];
    const cRawPaidP = cPaidEntry && typeof cPaidEntry === "object" && cPaidEntry.amount !== undefined && cPaidEntry.amount !== null && Number(cPaidEntry.amount) > 0
      ? toPaise(cPaidEntry.amount)
      : cIntP;
    const cPaidP = cPaidEntry
      ? (cRawPaidP > cIntP ? cIntP : cRawPaidP)
      : (toPaise(partialPayments[cursor] || 0) > cIntP ? cIntP : toPaise(partialPayments[cursor] || 0));
    let cRemP = cIntP > cPaidP ? cIntP - cPaidP : 0n;
    if (cRemP > 0n && remainingCashPool > 0n) {
      const cutP = cRemP < remainingCashPool ? cRemP : remainingCashPool;
      cRemP -= cutP;
      remainingCashPool -= cutP;
    }
    if (cRemP > 0n) {
      combinedMap.set(cursor, { ym: cursor, remainingPaise: cRemP, remaining: paiseToRupees(cRemP), isManual: false });
    }
    cursor = nextYm(cursor);
  }

  manualByYm.forEach((mItem, mKey) => {
    if (combinedMap.has(mKey)) {
      const ex = combinedMap.get(mKey)!;
      ex.remainingPaise += mItem.remainingPaise;
      ex.remaining = paiseToRupees(ex.remainingPaise);
      ex.hasManual = true;
    } else {
      combinedMap.set(mKey, { ...mItem, hasManual: true });
    }
  });

  const pastPendingMonths = Array.from(combinedMap.values()).sort((a, b) => compareYm(a.ym, b.ym));
  const pastDuePaise = pastPendingMonths.reduce((s, x) => s + x.remainingPaise, 0n);

  let pastBreakdownText = "-";
  if (pastDuePaise > 0n) {
    const last3 = pastPendingMonths.slice(-3);
    const olderSumP = pastPendingMonths.slice(0, -3).reduce((s, x) => s + x.remainingPaise, 0n);
    const parts = last3.map((pm) => `${fmtYmShortMr(pm.ym)}: ${formatPaiseInr(pm.remainingPaise)}`);
    if (olderSumP > 0n) parts.push(`त्याआधीची बाकी: ${formatPaiseInr(olderSumP)}`);
    pastBreakdownText = parts.join(" | ");
  }

  // ४. चालू महिन्याची जमा रक्कम (Cash-basis double-count मुक्त)
  const {
    paidThisMonthPaise,
    collectedInMonthPaise,
    extraOutList,
    extraInList
  } = computeMonthCollectionBreakdown(borrower, ym, monthlyIntPaise);
  const remainingThisMonthPaise = monthlyIntPaise > paidThisMonthPaise ? monthlyIntPaise - paidThisMonthPaise : 0n;

  let status: LedgerResult["status"] = "pending";
  let statusLabel = "बाकी";
  if (remainingThisMonthPaise === 0n && monthlyIntPaise > 0n) { status = "paid"; statusLabel = "पूर्ण जमा"; }
  else if (paidThisMonthPaise > 0n && remainingThisMonthPaise > 0n) { status = "partial"; statusLabel = "अर्धवट"; }

  const isSettledForLateFee = status === "paid" || (monthlyIntPaise === 0n && pastDuePaise === 0n);
  const late = computeLateFeeIstPaise(borrower, ym, isSettledForLateFee, asOfIso);
  const totalPayablePaise = pastDuePaise + remainingThisMonthPaise + late.feePaise;

  return {
    ym, isClosed: false, status, statusLabel,
    principalPaise, principal: paiseToRupees(principalPaise),
    openingPrincipalPaise: openingPaise,
    effectivePrincipalPaise: curDet.basePrincipalPaise,
    effectivePrincipal: paiseToRupees(curDet.basePrincipalPaise),
    effectiveRate: curDet.terms.rate,
    isFixedInterest: curDet.isFixedInterest,
    fixedInterestPaise: curDet.fixedInterestPaise,
    fixedInterest: curDet.fixedInterestRupees,
    monthlyInterestPaise: monthlyIntPaise, monthlyInterest: paiseToRupees(monthlyIntPaise),
    paidThisMonthPaise, paidThisMonth: paiseToRupees(paidThisMonthPaise),
    collectedInMonthPaise, collectedInMonth: paiseToRupees(collectedInMonthPaise),
    remainingThisMonthPaise, remainingThisMonth: paiseToRupees(remainingThisMonthPaise),
    pastDuePaise, pastDue: paiseToRupees(pastDuePaise),
    lateDays: late.daysLate, lateFeePaise: late.feePaise, lateFee: paiseToRupees(late.feePaise),
    totalPayablePaise, totalPayable: paiseToRupees(totalPayablePaise),
    walletBalancePaise: walletPaise, walletBalance: paiseToRupees(walletPaise),
    pastPendingMonths, pastBreakdownText,
    extraOutList, extraInList,
    principalEvents: getPrincipalEventsInMonth(borrower, ym),
    isLocked: curDet.isLocked,
    ratePeriod: curDet.terms.ratePeriod,
    interestType: curDet.terms.interestType
  };
}

// =========================================================================
// ६. Historical Term Update, Principal/Edit Lock Sync, Opt-in Compound, Advance Wallet व BigInt EMI
// =========================================================================
export function buildHistoricalTermUpdate(b: Borrower, newTerms: Record<string, any>, currentYm?: string) {
  const curYm = String(currentYm || getIstCurrentYm()).trim().slice(0, 7);
  const effectiveYm = String(newTerms.effectiveYm || nextYm(curYm)).trim().slice(0, 7);
  const openingPaise = getOpeningPrincipalPaise(b);
  const curDet = computeMonthInterestDetails(b, curYm);
  const baseFixedRupees = paiseToRupees(getBaseFixedInterestPaise(b));

  const nextLocks: Record<string, any> = {};
  Object.entries(b.v16InterestLocks || {}).forEach(([k, v]) => {
    const cleanK = String(k || "").trim().slice(0, 7);
    if (cleanK && (compareYm(cleanK, effectiveYm) < 0 || hasInterestWaiver(b, cleanK))) nextLocks[cleanK] = v;
  });

  if (compareYm(effectiveYm, curYm) > 0 && !nextLocks[curYm]) {
    nextLocks[curYm] = {
      interestPaise: curDet.interestPaise.toString(),
      interest: curDet.interestRupees,
      lockedAt: new Date().toISOString()
    };
  }

  const existingTerms = Array.isArray(b.v16Terms)
    ? b.v16Terms
        .filter((t) => t && t.effectiveYm)
        .map((t) => ({ ...t, effectiveYm: String(t.effectiveYm).trim().slice(0, 7) }))
    : [];

  if (!existingTerms.length) {
    const hasPrincipalMoves =
      (Array.isArray(b.extraPrincipals) && b.extraPrincipals.length > 0) ||
      (Array.isArray(b.principalReductions) && b.principalReductions.length > 0);
    existingTerms.push({
      effectiveYm: String(b.startYm || curYm).trim().slice(0, 7),
      principal: hasPrincipalMoves ? paiseToRupees(openingPaise) : Number(b.principal || 0),
      rate: Number(b.rate || 0),
      ratePeriod: String(b.ratePeriod || "monthly").toLowerCase(),
      interestType: String(b.interestType || "reducing").toLowerCase(),
      fixedInterest: baseFixedRupees
    });
  }

  const nextTerms = existingTerms.filter((t) => t.effectiveYm !== effectiveYm);
  nextTerms.push({
    effectiveYm,
    principal: newTerms.principal !== undefined ? Number(newTerms.principal) : Number(b.principal || 0),
    rate: newTerms.rate !== undefined ? Number(newTerms.rate) : Number(b.rate || 0),
    ratePeriod: String(newTerms.ratePeriod || b.ratePeriod || "monthly").toLowerCase(),
    interestType: String(newTerms.interestType || b.interestType || "reducing").toLowerCase(),
    fixedInterest: newTerms.fixedInterest !== undefined ? Math.max(0, Number(newTerms.fixedInterest)) : baseFixedRupees,
    updatedAt: new Date().toISOString()
  });
  nextTerms.sort((a, c) => compareYm(a.effectiveYm, c.effectiveYm));

  return {
    v17OpeningPrincipal: paiseToRupees(openingPaise),
    v16Terms: nextTerms,
    v16InterestLocks: nextLocks,
    ratePeriod: String(newTerms.ratePeriod || b.ratePeriod || "monthly").toLowerCase(),
    updatedAt: new Date().toISOString()
  };
}

export function syncTermsAfterPrincipalOrEdit(
  b: Borrower,
  {
    effectiveYm,
    nextPrincipal,
    principalDelta = 0,
    nextRate,
    nextFixedInterest,
    nextInterestType,
    nextRatePeriod,
    propagateTermsToFuture = false
  }: {
    effectiveYm?: string;
    nextPrincipal?: number;
    principalDelta?: number;
    nextRate?: number;
    nextFixedInterest?: number;
    nextInterestType?: string;
    nextRatePeriod?: string;
    propagateTermsToFuture?: boolean;
  } = {}
) {
  const ym = String(effectiveYm || getIstCurrentYm()).trim().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || (b.startYm && ym < b.startYm))
    throw new Error("बदलाचा महिना कर्जाच्या कालावधीत निवडा.");
  const existing = b.v16Terms ?? [];
  if (!Array.isArray(existing) || existing.some((t) => !t || !/^\d{4}-(0[1-9]|1[0-2])$/.test(t.effectiveYm)))
    throw new Error("जुन्या व्याज अटी तपासा.");

  const snapshot = (month: string) => {
    const term = resolveTermsForMonth(b, month);
    return {
      effectiveYm: month,
      principal: paiseToRupees(term.principalPaise),
      rate: term.rate,
      interestType: term.interestType,
      ratePeriod: term.ratePeriod,
      fixedInterest: paiseToRupees(term.fixedInterestPaise),
      flatPrincipal: paiseToRupees(term.flatPrincipalPaise ?? getOpeningPrincipalPaise(b))
    };
  };

  const out: Record<string, any> = {};
  const terms: any[] = [...existing];
  if (!b.v16TermDefaults) {
    out.v16TermDefaults = {
      principal: b.principal ?? 0,
      rate: b.rate ?? 0,
      interestType: b.interestType || "reducing",
      ratePeriod: b.ratePeriod || "monthly",
      fixedMonthlyInterest: paiseToRupees(getBaseFixedInterestPaise(b))
    };
  }
  const start = b.startYm || "0001-01";
  if (start < ym && !terms.some((t) => t.effectiveYm <= start)) terms.push(snapshot(start));

  const exact = { ...snapshot(ym), ...terms.find((t) => t.effectiveYm === ym) };
  if (nextPrincipal !== undefined) {
    exact.principal = paiseToRupees(toPaise(nextPrincipal));
    if (principalDelta === 0) exact.flatPrincipal = exact.principal;
  }
  if (nextRate !== undefined) exact.rate = Number(nextRate);
  if (nextFixedInterest !== undefined) exact.fixedInterest = Math.max(0, Number(nextFixedInterest));
  if (nextInterestType !== undefined) exact.interestType = String(nextInterestType).toLowerCase();
  if (nextRatePeriod !== undefined) exact.ratePeriod = String(nextRatePeriod).toLowerCase();
  exact.updatedAt = new Date().toISOString();

  const pastAndCur = terms.filter((t) => compareYm(t.effectiveYm, ym) < 0);
  const updatedFuture = terms
    .filter((t) => compareYm(t.effectiveYm, ym) > 0)
    .map((ft) => {
      const copy = { ...ft };
      if (principalDelta !== 0) {
        const curFtP = toPaise(copy.principal ?? nextPrincipal ?? b.principal ?? 0);
        const nextFtP = curFtP + toPaise(principalDelta);
        copy.principal = paiseToRupees(nextFtP > 0n ? nextFtP : 0n);
      } else if (propagateTermsToFuture && nextPrincipal !== undefined) {
        copy.principal = paiseToRupees(toPaise(nextPrincipal));
      }
      if (propagateTermsToFuture) {
        if (nextRate !== undefined) copy.rate = Number(nextRate);
        if (nextFixedInterest !== undefined) copy.fixedInterest = Math.max(0, Number(nextFixedInterest));
        if (nextInterestType !== undefined) copy.interestType = String(nextInterestType).toLowerCase();
        if (nextRatePeriod !== undefined) copy.ratePeriod = String(nextRatePeriod).toLowerCase();
      }
      return copy;
    });

  out.v16Terms = [...pastAndCur, exact, ...updatedFuture].sort((a, c) => compareYm(a.effectiveYm, c.effectiveYm));

  if (Object.hasOwn(b.v16InterestLocks || {}, ym) && !hasInterestWaiver(b, ym)) {
    out.v16InterestLocks = { ...b.v16InterestLocks };
    delete out.v16InterestLocks[ym];
  }
  if (b.v17OpeningPrincipal == null) out.v17OpeningPrincipal = paiseToRupees(getOpeningPrincipalPaise(b));

  return out;
}

export function evaluateCompound(b: Borrower, activeYm: string, pastDuePaise: unknown) {
  const cfg = b && b.v18Compound && typeof b.v18Compound === "object" ? b.v18Compound : null;
  if (!cfg || cfg.enabled !== true) return { eligible: false as const, reason: "disabled" };
  const ym = String(activeYm || getIstCurrentYm()).trim().slice(0, 7);
  const hist = Array.isArray(cfg.history) ? cfg.history : [];
  if ((cfg.lastCompoundedYm && compareYm(cfg.lastCompoundedYm, ym) >= 0) || hist.some((h) => h && h.ym === ym)) {
    return { eligible: false as const, reason: "already_compounded_this_month" };
  }
  const addP = toPaise(pastDuePaise || 0n);
  if (addP <= 0n) return { eligible: false as const, reason: "no_past_due" };
  const curP = toPaise(b.principal || 0);
  return {
    eligible: true as const, ym,
    addedInterestPaise: addP, addedInterestRupees: paiseToRupees(addP),
    oldPrincipalPaise: curP, newPrincipalPaise: curP + addP, newPrincipalRupees: paiseToRupees(curP + addP),
    entryType: "compound_capitalization" as const
  };
}

export function getAdvanceWalletBalancePaise(b: Borrower | null | undefined): bigint {
  const w = b && b.v16AdvanceWallet && typeof b.v16AdvanceWallet === "object" ? b.v16AdvanceWallet : null;
  if (!w) return 0n;
  if (w.balancePaise !== undefined && w.balancePaise !== null) {
    try { return BigInt(String(w.balancePaise)); } catch {}
  }
  return toPaise(w.balance || 0);
}

export function buildWalletTransaction(
  b: Borrower | null | undefined,
  type: "credit" | "apply",
  amountRupees: number | string,
  ym?: string,
  note?: string
) {
  const curBal = getAdvanceWalletBalancePaise(b);
  const amtP = toPaise(amountRupees || 0);
  if (amtP <= 0n) return { error: "रक्कम शून्यापेक्षा जास्त असावी." };
  if (type === "apply" && amtP > curBal) return { error: "अ‍ॅडव्हान्स वॉलेटमध्ये पुरेशी शिल्लक नाही." };
  const nextBal = type === "credit" ? curBal + amtP : curBal - amtP;
  const prevTx = Array.isArray(b?.v16AdvanceWallet?.transactions) ? b.v16AdvanceWallet.transactions.slice() : [];
  const randSuffix = typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  const tx = {
    id: `wtx_${Date.now()}_${randSuffix}`, type,
    amountPaise: amtP.toString(), amount: paiseToRupees(amtP),
    ym: String(ym || getIstCurrentYm()).slice(0, 7),
    date: getIstTodayIso(), note: String(note || ""), ts: new Date().toISOString()
  };
  return {
    v16AdvanceWallet: {
      balancePaise: nextBal.toString(), balance: paiseToRupees(nextBal),
      updatedAt: new Date().toISOString(), transactions: [...prevTx, tx]
    },
    tx
  };
}

function mulFp(a: bigint, b: bigint): bigint { return divRoundHalfUp(a * b, FP_SCALE); }
function powFp(base: bigint, exp: number): bigint {
  let res = FP_SCALE, b = base, e = BigInt(exp);
  while (e > 0n) { if (e & 1n) res = mulFp(res, b); b = mulFp(b, b); e >>= 1n; }
  return res;
}

export interface EmiScheduleRow {
  month: number;
  emiPaise: bigint;
  interestPaise: bigint;
  principalPaise: bigint;
  balancePaise: bigint;
}

export function calculateEmiBigInt({
  principal,
  monthlyRate,
  months,
  type = "reducing"
}: {
  principal: unknown;
  monthlyRate: unknown;
  months: number;
  type?: string;
}) {
  const P = toPaise(principal);
  const n = Number(months);
  const rScaled = rateToScaled(monthlyRate);
  if (P <= 0n || rScaled < 0n || !Number.isInteger(n) || n < 1 || n > 360)
    return { valid: false as const, error: "मुद्दल, व्याजदर आणि १ ते ३६० महिने तपासा." };
  const nBig = BigInt(n);

  if (rScaled === 0n || String(type).toLowerCase() === "flat") {
    const totalInterestPaise = divRoundHalfUp(P * rScaled * nBig, PCT_DENOM);
    const totalPayablePaise = P + totalInterestPaise;
    const emiPaise = divRoundHalfUp(totalPayablePaise, nBig);
    const schedule: EmiScheduleRow[] = [];
    let paid = 0n, principalPaid = 0n;
    for (let month = 1; month <= n; month++) {
      const cumulative = divRoundHalfUp(totalPayablePaise * BigInt(month), nBig);
      const principalToDate = divRoundHalfUp(cumulative * P, totalPayablePaise);
      const payment = cumulative - paid, principalPart = principalToDate - principalPaid;
      schedule.push({
        month,
        emiPaise: payment,
        interestPaise: payment - principalPart,
        principalPaise: principalPart,
        balancePaise: P - principalToDate
      });
      paid = cumulative;
      principalPaid = principalToDate;
    }
    return {
      valid: true as const,
      type,
      principalPaise: P,
      months: n,
      emiPaise,
      lastEmiPaise: schedule.at(-1)!.emiPaise,
      totalInterestPaise,
      totalPayablePaise,
      schedule
    };
  }

  const rFp = rScaled * 1000000000000n;
  const powN = powFp(FP_SCALE + rFp, n);
  const emiPaise = divRoundHalfUp(P * rFp * powN, (powN - FP_SCALE) * FP_SCALE);
  const schedule: EmiScheduleRow[] = [];
  let bal = P, totalInterestPaise = 0n, totalPayablePaise = 0n, lastEmiPaise = emiPaise;
  for (let i = 1; i <= n; i++) {
    const intPart = divRoundHalfUp(bal * rScaled, PCT_DENOM);
    let prinPart = emiPaise - intPart;
    let pay = emiPaise;
    if (i === n || prinPart >= bal) { prinPart = bal; pay = prinPart + intPart; lastEmiPaise = pay; }
    bal -= prinPart;
    totalInterestPaise += intPart;
    totalPayablePaise += pay;
    schedule.push({ month: i, emiPaise: pay, interestPaise: intPart, principalPaise: prinPart, balancePaise: bal });
    if (bal <= 0n) break;
  }
  return { valid: true as const, type: "reducing", principalPaise: P, months: schedule.length, emiPaise, lastEmiPaise, totalInterestPaise, totalPayablePaise, schedule };
}

export function computeProRataForeclosurePaise(b: Borrower | null | undefined, targetDateIso = getIstTodayIso()) {
  const chk = parseStrictDate(targetDateIso);
  const iso = chk.valid ? chk.iso : getIstTodayIso();
  const ym = iso.slice(0, 7);
  const ledger = computeBorrowerLedger(b, ym, { asOfIso: iso });
  if (ledger.isClosed) {
    return {
      iso, ym, isClosed: true, daysElapsed: 0, totalDaysInMonth: 30,
      principalPaise: 0n, proRataInterestPaise: 0n, currentMonthInterestPaise: 0n,
      alreadyPaidThisMonthPaise: 0n, excessPaidThisMonthPaise: 0n, currentPendingProRataPaise: 0n,
      pastDuePaise: 0n, lateFeePaise: 0n, walletPaise: ledger.walletBalancePaise,
      netSettlementPaise: 0n, fullMonthSettlementPaise: 0n
    };
  }

  const [yNum, mNum, dNum] = iso.split("-").map(Number);
  const mDays = daysInMonth(yNum, mNum) || 30;
  const loanChk = b?.loanDate ? parseStrictDate(b.loanDate) : null;
  const startDay = loanChk?.valid && loanChk.iso.slice(0, 7) === ym ? loanChk.day : 1;
  const elapsedDays = Math.max(1, Math.min(mDays, dNum) - startDay + 1);
  const startYmClean = extractYm(b?.startYm || b?.loanDate);
  const beforeStart = Boolean((startYmClean && ym < startYmClean) || (loanChk?.valid && iso < loanChk.iso));

  let proRataIntP = 0n;
  if (!beforeStart && ledger.monthlyInterestPaise > 0n) {
    if (ledger.isFixedInterest) {
      proRataIntP = divRoundHalfUp(ledger.monthlyInterestPaise * BigInt(elapsedDays), BigInt(mDays));
    } else if (ledger.ratePeriod === "daily") {
      proRataIntP = calcInterestPaise({
        principalPaise: ledger.effectivePrincipalPaise,
        rate: ledger.effectiveRate,
        ratePeriod: "daily",
        days: elapsedDays
      });
    } else if (ledger.ratePeriod === "yearly") {
      proRataIntP = calcInterestPaise({
        principalPaise: ledger.effectivePrincipalPaise,
        rate: ledger.effectiveRate,
        ratePeriod: "yearly",
        days: elapsedDays
      });
    } else {
      proRataIntP = divRoundHalfUp(ledger.monthlyInterestPaise * BigInt(elapsedDays), BigInt(mDays));
    }
  }

  const curPendingProRataP = proRataIntP > ledger.paidThisMonthPaise
    ? proRataIntP - ledger.paidThisMonthPaise
    : 0n;
  const excessPaidThisMonthP = ledger.paidThisMonthPaise > proRataIntP
    ? ledger.paidThisMonthPaise - proRataIntP
    : 0n;
  const grossProRataP = ledger.principalPaise + ledger.pastDuePaise + ledger.lateFeePaise + curPendingProRataP;
  const totalCreditsP = ledger.walletBalancePaise + excessPaidThisMonthP;
  const netProRataP = grossProRataP > totalCreditsP ? grossProRataP - totalCreditsP : 0n;

  const grossFullP = ledger.principalPaise + ledger.totalPayablePaise;
  const netFullP = grossFullP > ledger.walletBalancePaise ? grossFullP - ledger.walletBalancePaise : 0n;

  return {
    iso,
    ym,
    isClosed: false,
    daysElapsed: elapsedDays,
    totalDaysInMonth: mDays,
    principalPaise: ledger.principalPaise,
    currentMonthInterestPaise: ledger.monthlyInterestPaise,
    proRataInterestPaise: proRataIntP,
    alreadyPaidThisMonthPaise: ledger.paidThisMonthPaise,
    excessPaidThisMonthPaise: excessPaidThisMonthP,
    currentPendingProRataPaise: curPendingProRataP,
    pastDuePaise: ledger.pastDuePaise,
    lateFeePaise: ledger.lateFeePaise,
    walletPaise: ledger.walletBalancePaise,
    netSettlementPaise: netProRataP,
    fullMonthSettlementPaise: netFullP
  };
}
