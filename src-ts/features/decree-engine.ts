import { renderProfileLetterheadHtml, getCachedMasterProfile } from "./master-profile.js";
import type { CourtCase } from "../data/cases-repo.js";
import { esc, openModal, closeModal, showToast } from "../ui/dom-utils.js";
import { getIstTodayIso, toPaise, paiseToRupees } from "../core/ledger-v16.js";

export type InterestCalcMode = "simple" | "compound_yearly";

export interface DecreeCalcInput {
  principal: number;
  courtCosts: number;
  ratePct: number;
  startDate: string;
  asOfDate: string;
  recovered: number;
  mode: InterestCalcMode;
}

export interface DecreeCalcResult {
  days: number;
  years: number;
  months: number;
  remDays: number;
  principal: number;
  courtCosts: number;
  interestTotal: number;
  dailyInterest: number;
  monthlyInterest: number;
  yearlyInterest: number;
  grossTotal: number;
  recovered: number;
  netBalance: number;
}

export interface MonthlyProjectionRow {
  monthNo: number;
  monthLabel: string;
  openingBalance: number;
  monthlyInterest: number;
  payment: number;
  closingBalance: number;
}

const fmtInr = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;
const fmtInr2 = (n: number) => `₹${(Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export function getTodayIso(): string { return getIstTodayIso(); }

export function fmtDmy(iso?: string): string {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso || "-";
}

export function computeDecreeBreakdown(inp: DecreeCalcInput): DecreeCalcResult {
  const principal = Math.max(0, Number(inp.principal) || 0);
  const courtCosts = Math.max(0, Number(inp.courtCosts) || 0);
  const ratePct = Math.max(0, Number(inp.ratePct) || 0);
  const recovered = Math.max(0, Number(inp.recovered) || 0);
  const sMs = inp.startDate ? Date.parse(`${inp.startDate}T00:00:00Z`) : NaN;
  const eMs = inp.asOfDate ? Date.parse(`${inp.asOfDate}T00:00:00Z`) : Date.now();
  const days = Number.isFinite(sMs) && Number.isFinite(eMs) && eMs > sMs ? Math.floor((eMs - sMs) / 86400000) : 0;
  const years = Math.floor(days / 365), remAfterY = days % 365, months = Math.floor(remAfterY / 30), remDays = remAfterY % 30;

  const pPaise = toPaise(principal), cPaise = toPaise(courtCosts), recPaise = toPaise(recovered);
  const rBps = BigInt(Math.round(ratePct * 100));
  let interestPaise = 0n;
  if (pPaise > 0n && rBps > 0n && days > 0) {
    if (inp.mode === "compound_yearly") {
      const fullYears = Math.floor(days / 365), remD = BigInt(days % 365);
      let balP = pPaise;
      for (let y = 0; y < fullYears; y++) balP = (balP * (10000n + rBps) + 5000n) / 10000n;
      if (remD > 0n) balP += (balP * rBps * remD + 1825000n) / 3650000n;
      interestPaise = balP > pPaise ? balP - pPaise : 0n;
    } else {
      interestPaise = (pPaise * rBps * BigInt(days) + 1825000n) / 3650000n;
    }
  }
  const interestTotal = paiseToRupees(interestPaise);
  const yearlyInterest = paiseToRupees((pPaise * rBps + 5000n) / 10000n);
  const monthlyInterest = paiseToRupees((pPaise * rBps + 60000n) / 120000n);
  const dailyInterest = paiseToRupees((pPaise * rBps + 1825000n) / 3650000n);
  const grossPaise = pPaise + cPaise + interestPaise;
  const grossTotal = paiseToRupees(grossPaise);
  const netBalance = paiseToRupees(grossPaise > recPaise ? grossPaise - recPaise : 0n);
  return { days, years, months, remDays, principal, courtCosts, interestTotal, dailyInterest, monthlyInterest, yearlyInterest, grossTotal, recovered, netBalance };
}

export interface Order21Payment { date: string; amount: number; note?: string; }
export interface Order21Row { date: string; days: number; accruedInterest: number; payment: number; towardInterest: number; towardPrincipal: number; closingInterestDue: number; closingPrincipal: number; note: string; }
export function computeOrder21Rule1Schedule(params: { principal: number; courtCosts?: number; ratePct: number; startDate: string; asOfDate: string; payments: Order21Payment[]; }) {
  let prinP = toPaise(Math.max(0, Number(params.principal) || 0)), intDueP = 0n, totalIntP = 0n, totalPaidP = 0n;
  const costsP = toPaise(Math.max(0, Number(params.courtCosts) || 0)), rBps = BigInt(Math.round(Math.max(0, Number(params.ratePct) || 0) * 100));
  const rows: Order21Row[] = [];
  const parseUtc = (iso: string) => { const ms = Date.parse(`${String(iso || "").slice(0, 10)}T00:00:00Z`); return Number.isFinite(ms) ? ms : NaN; };
  let cursorMs = parseUtc(params.startDate);
  const endDate = String(params.asOfDate || getTodayIso()).slice(0, 10), endMs = parseUtc(endDate);
  const accrue = (toMs: number) => {
    if (!Number.isFinite(cursorMs) || !Number.isFinite(toMs) || toMs <= cursorMs) return { days: 0, accruedP: 0n };
    const days = Math.floor((toMs - cursorMs) / 86400000);
    const accruedP = (prinP > 0n && rBps > 0n && days > 0) ? (prinP * rBps * BigInt(days) + 1825000n) / 3650000n : 0n;
    intDueP += accruedP; totalIntP += accruedP; cursorMs = toMs; return { days, accruedP };
  };
  for (const p of [...(params.payments || [])].filter((x) => x && Number(x.amount) > 0 && /^\d{4}-\d{2}-\d{2}/.test(String(x.date || ""))).sort((a, b) => a.date.localeCompare(b.date))) {
    const pIso = p.date.slice(0, 10), pMs = parseUtc(pIso);
    if (Number.isFinite(endMs) && Number.isFinite(pMs) && pMs > endMs) break;
    const { days, accruedP } = accrue(pMs);
    const payP = toPaise(p.amount); totalPaidP += payP;
    const toIntP = payP <= intDueP ? payP : intDueP; intDueP -= toIntP;
    const remP = payP - toIntP, toPrinP = remP <= prinP ? remP : prinP; prinP -= toPrinP;
    rows.push({ date: pIso, days, accruedInterest: paiseToRupees(accruedP), payment: paiseToRupees(payP), towardInterest: paiseToRupees(toIntP), towardPrincipal: paiseToRupees(toPrinP), closingInterestDue: paiseToRupees(intDueP), closingPrincipal: paiseToRupees(prinP), note: String(p.note || "Recovery") });
  }
  if (Number.isFinite(endMs) && Number.isFinite(cursorMs) && endMs > cursorMs) {
    const { days, accruedP } = accrue(endMs);
    rows.push({ date: endDate, days, accruedInterest: paiseToRupees(accruedP), payment: 0, towardInterest: 0, towardPrincipal: 0, closingInterestDue: paiseToRupees(intDueP), closingPrincipal: paiseToRupees(prinP), note: "As-of-date accrual" });
  }
  return { rows, totalInterestAccrued: paiseToRupees(totalIntP), totalPaid: paiseToRupees(totalPaidP), remainingInterest: paiseToRupees(intDueP), remainingPrincipal: paiseToRupees(prinP), courtCosts: paiseToRupees(costsP), netBalance: paiseToRupees(prinP + intDueP + costsP) };
}
export function buildMonthlyPayoffSchedule(openingBalance: number, principalForSimple: number, ratePct: number, monthlyPayment: number, startIso: string, maxMonths = 24, mode: InterestCalcMode = "simple"): { rows: MonthlyProjectionRow[]; monthsToClear: number | null; neverClears: boolean; totalFutureInterest: number } {
  const rows: MonthlyProjectionRow[] = [];
  let balP = toPaise(Math.max(0, openingBalance));
  const payP = toPaise(Math.max(0, monthlyPayment));
  const prinSimpleP = toPaise(Math.max(0, principalForSimple));
  const rateBps = BigInt(Math.round(Math.max(0, ratePct) * 100));
  const baseDate = startIso && /^\d{4}-\d{2}-\d{2}$/.test(startIso) ? new Date(`${startIso}T00:00:00Z`) : new Date();
  const monthlySimpleP = rateBps > 0n ? (prinSimpleP * rateBps + 60000n) / 120000n : 0n;
  const monthlyCompRate = ratePct > 0 ? Math.pow(1 + ratePct / 100, 1 / 12) - 1 : 0;
  const calcMonthIntP = (curBalP: bigint): bigint => {
    if (rateBps <= 0n || curBalP <= 0n) return 0n;
    if (mode === "compound_yearly") return BigInt(Math.round(Number(curBalP) * monthlyCompRate));
    const balIntP = (curBalP * rateBps + 60000n) / 120000n;
    return monthlySimpleP < balIntP ? monthlySimpleP : balIntP;
  };
  const firstMonthIntP = calcMonthIntP(balP);
  const neverClears = payP > 0n && rateBps > 0n && payP <= firstMonthIntP && balP > payP;
  let totalFutureIntP = 0n, monthsToClear: number | null = balP <= 0n ? 0 : null;
  const limit = payP > 0n ? Math.min(120, Math.max(maxMonths, 60)) : maxMonths;
  for (let i = 1; i <= limit && balP > 50n; i++) {
    const dt = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth() + i, 1));
    const label = dt.toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
    const mIntP = calcMonthIntP(balP);
    totalFutureIntP += mIntP;
    const dueP = balP + mIntP;
    const actualPayP = payP > 0n ? (dueP < payP ? dueP : payP) : 0n;
    const closingP = dueP > actualPayP ? dueP - actualPayP : 0n;
    if (rows.length < maxMonths) rows.push({ monthNo: i, monthLabel: label, openingBalance: paiseToRupees(balP), monthlyInterest: paiseToRupees(mIntP), payment: paiseToRupees(actualPayP), closingBalance: paiseToRupees(closingP) });
    balP = closingP;
    if (balP <= 50n && monthsToClear === null) { monthsToClear = i; break; }
    if (neverClears && i >= 12) break;
  }
  return { rows, monthsToClear, neverClears, totalFutureInterest: paiseToRupees(totalFutureIntP) };
}

export function getCaseDecreeSummary(c: CourtCase, asOfDate = getTodayIso()): DecreeCalcResult {
  const lm = (c.legalMeta || {}) as Record<string, any>;
  return computeDecreeBreakdown({
    principal: Number(c.decreePrincipal || c.claimAmount || 0),
    courtCosts: Number(lm.decreeCosts || c.courtFeePaid || 0),
    ratePct: Number(c.courtInterestPct || 0),
    startDate: c.courtInterestStartDate || c.filingDate || c.decreeDate || "",
    asOfDate,
    recovered: Number(c.recoveredTotal || 0),
    mode: lm.interestCalcMode === "compound_yearly" ? "compound_yearly" : "simple"
  });
}

export function renderEditFormDecreeSectionHtml(existing?: CourtCase): string {
  const lm = (existing?.legalMeta || {}) as Record<string, any>;
  const prin = existing?.decreePrincipal || existing?.claimAmount || "";
  const cost = lm.decreeCosts ?? (existing?.courtFeePaid || "");
  const rate = existing?.courtInterestPct || "";
  const dDate = existing?.decreeDate || "";
  const iStart = existing?.courtInterestStartDate || existing?.filingDate || "";
  const mode: InterestCalcMode = lm.interestCalcMode === "compound_yearly" ? "compound_yearly" : "simple";
  return `<div class="meta-box" style="margin:8px 0;border:1px solid rgba(251,191,36,.42);background:rgba(245,158,11,.06)">
    <div style="font-weight:800;font-size:.78rem;color:#fbbf24;margin-bottom:6px">⚖️ Judgment / Decree व कोर्ट व्याज कॅल्क्युलेटर</div>
    <div class="grid-2"><div class="field-group"><label for="cfDecreePrin">Judgment / डिक्री रक्कम (₹)</label><input type="number" id="cfDecreePrin" value="${esc(prin)}" placeholder="मंजूर रक्कम" /></div><div class="field-group"><label for="cfDecreeDate">Judgment / निकाल तारीख</label><input type="date" id="cfDecreeDate" value="${esc(dDate)}" /></div></div>
    <div class="grid-2" style="margin-top:5px">
      <div class="field-group"><label for="cfDecreeRate">कोर्ट व्याज दर (% वार्षिक)</label><input type="number" step="0.25" id="cfDecreeRate" value="${esc(rate)}" placeholder="उदा. 6, 9, 12, 18" /><div class="row" style="gap:4px;margin-top:4px"><button type="button" class="xs" data-cf-rate="6">6%</button><button type="button" class="xs" data-cf-rate="9">9%</button><button type="button" class="xs" data-cf-rate="12">12%</button><button type="button" class="xs" data-cf-rate="18">18%</button></div></div>
      <div class="field-group"><label for="cfIntStart">व्याज कोणत्या तारखेपासून?</label><input type="date" id="cfIntStart" value="${esc(iStart)}" /><div class="row" style="gap:4px;margin-top:4px"><button type="button" class="xs" id="cfStartFiling">दाखल तारीख</button><button type="button" class="xs" id="cfStartDecree">निकाल तारीख</button></div></div>
    </div>
    <div class="grid-2" style="margin-top:5px"><div class="field-group"><label for="cfDecreeCost">कोर्ट मंजूर खर्च / Cost (₹)</label><input type="number" id="cfDecreeCost" value="${esc(cost)}" placeholder="कोर्ट फी + खर्च" /></div><div class="field-group"><label for="cfIntMode">व्याज पद्धत</label><select id="cfIntMode"><option value="simple" ${mode === "simple" ? "selected" : ""}>सरळ व्याज (Simple)</option><option value="compound_yearly" ${mode === "compound_yearly" ? "selected" : ""}>चक्रवाढ (Yearly)</option></select></div></div>
    <div id="cfDecreeLiveBox" class="meta-box" style="margin-top:7px;font-size:.72rem;background:#0c111b;border-left:3px solid #34d399;line-height:1.5"></div>
  </div>`;
}

export function bindEditFormDecreeLiveCalc(card: HTMLElement, existing?: CourtCase): void {
  const prinEl = card.querySelector("#cfDecreePrin") as HTMLInputElement | null, claimEl = card.querySelector("#cfClaim") as HTMLInputElement | null;
  const rateEl = card.querySelector("#cfDecreeRate") as HTMLInputElement | null, startEl = card.querySelector("#cfIntStart") as HTMLInputElement | null;
  const decDateEl = card.querySelector("#cfDecreeDate") as HTMLInputElement | null, filingEl = card.querySelector("#cfFiling") as HTMLInputElement | null;
  const costEl = card.querySelector("#cfDecreeCost") as HTMLInputElement | null, modeEl = card.querySelector("#cfIntMode") as HTMLSelectElement | null;
  const box = card.querySelector("#cfDecreeLiveBox") as HTMLElement | null;
  if (!box) return;
  const update = () => {
    const p = Number(prinEl?.value || claimEl?.value || 0), r = Number(rateEl?.value || 0), c = Number(costEl?.value || 0);
    const st = startEl?.value || filingEl?.value || "", md = (modeEl?.value === "compound_yearly" ? "compound_yearly" : "simple") as InterestCalcMode;
    const res = computeDecreeBreakdown({ principal: p, courtCosts: c, ratePct: r, startDate: st, asOfDate: getTodayIso(), recovered: Number(existing?.recoveredTotal || 0), mode: md });
    if (!p && !r) { box.innerHTML = `<span class="muted">Judgment रक्कम, व्याज दर व सुरू तारीख टाकताच आजपर्यंतची एकूण रक्कम व दरमहा व्याज येथे दिसेल.</span>`; return; }
    box.innerHTML = `<div class="row-between"><span>📅 कालावधी (${esc(fmtDmy(st))} → आज):</span><b>${res.years}व ${res.months}म ${res.remDays}दि (${res.days} दि.)</b></div>
      <div class="row-between"><span>📈 आजपर्यंतचे व्याज (${r}% p.a.):</span><b style="color:#fbbf24">+${esc(fmtInr(res.interestTotal))}</b></div>
      <div class="row-between"><span>📆 दरमहा व्याज / दररोज:</span><b style="color:#60a5fa">+${esc(fmtInr(res.monthlyInterest))}/महिना <span class="muted">(+${esc(fmtInr2(res.dailyInterest))}/दि)</span></b></div>
      <div class="row-between" style="margin-top:4px;padding-top:4px;border-top:1px dashed var(--border)"><span>💰 Judgment नंतर एकूण रक्कम:</span><b style="color:#34d399;font-size:.82rem">${esc(fmtInr(res.grossTotal))}</b></div>
      ${res.recovered > 0 ? `<div class="row-between"><span>✅ वसुली वजा करून निव्वळ बाकी:</span><b style="color:#f87171">${esc(fmtInr(res.netBalance))}</b></div>` : ""}`;
  };
  card.querySelectorAll("[data-cf-rate]").forEach((b) => b.addEventListener("click", () => { if (rateEl) { rateEl.value = b.getAttribute("data-cf-rate") || ""; update(); } }));
  card.querySelector("#cfStartFiling")?.addEventListener("click", () => { if (startEl && filingEl?.value) { startEl.value = filingEl.value; update(); } else showToast("आधी दाखल तारीख भरा", "err"); });
  card.querySelector("#cfStartDecree")?.addEventListener("click", () => { if (startEl && decDateEl?.value) { startEl.value = decDateEl.value; update(); } else showToast("आधी Judgment तारीख भरा", "err"); });
  [prinEl, claimEl, rateEl, startEl, decDateEl, filingEl, costEl, modeEl].forEach((el) => { el?.addEventListener("input", update); el?.addEventListener("change", update); });
  update();
}

export function openDecreeCalculatorModal(c: CourtCase, onSaveCase: (u: CourtCase) => Promise<void>, onDone: () => Promise<void>): void {
  const lm = (c.legalMeta || {}) as Record<string, any>;
  let principal = Number(c.decreePrincipal || c.claimAmount || 0), courtCosts = Number(lm.decreeCosts || c.courtFeePaid || 0);
  let ratePct = Number(c.courtInterestPct || 9), startDate = c.courtInterestStartDate || c.filingDate || c.decreeDate || "";
  let decreeDate = c.decreeDate || "", asOfDate = getTodayIso();
  let mode: InterestCalcMode = lm.interestCalcMode === "compound_yearly" ? "compound_yearly" : "simple";
  let monthlyCut = Number((c as any).monthlySalaryAmount || 0);
  const recovered = Number(c.recoveredTotal || 0);

  const render = () => {
    const res = computeDecreeBreakdown({ principal, courtCosts, ratePct, startDate, asOfDate, recovered, mode });
    const proj = buildMonthlyPayoffSchedule(res.netBalance, principal, ratePct, monthlyCut, asOfDate, 24, mode);
    openModal("decreeCalcModal", `
      <div class="modal-head"><h3>⚖️ Judgment व कोर्ट व्याज हिशोब — ${esc(c.borrowerName)}</h3><button type="button" class="sm" id="dcX">✕</button></div>
      <div class="grid-2" style="margin-bottom:6px"><div class="field-group"><label>Judgment / डिक्री मुद्दल (₹)</label><input type="number" id="dcPrin" value="${principal}" /></div><div class="field-group"><label>कोर्ट मंजूर खर्च / Cost (₹)</label><input type="number" id="dcCost" value="${courtCosts}" /></div></div>
      <div class="grid-3" style="margin-bottom:6px"><div class="field-group"><label>व्याज दर (% p.a.)</label><input type="number" step="0.25" id="dcRate" value="${ratePct}" /></div><div class="field-group"><label>व्याज सुरू तारीख</label><input type="date" id="dcStart" value="${esc(startDate)}" /></div><div class="field-group"><label>हिशोब तारीख</label><input type="date" id="dcAsOf" value="${esc(asOfDate)}" /></div></div>
      <div class="grid-2" style="margin-bottom:8px"><div class="field-group"><label>Judgment / निकाल तारीख</label><input type="date" id="dcDecDate" value="${esc(decreeDate)}" /></div><div class="field-group"><label>पद्धत</label><select id="dcMode"><option value="simple" ${mode === "simple" ? "selected" : ""}>सरळ व्याज (Simple)</option><option value="compound_yearly" ${mode === "compound_yearly" ? "selected" : ""}>चक्रवाढ (Yearly)</option></select></div></div>
      <div class="meta-box" style="border-left:3px solid #34d399;margin-bottom:8px;font-size:.74rem;line-height:1.55">
        <div class="row-between"><span>📅 कालावधी (${esc(fmtDmy(startDate))} → ${esc(fmtDmy(asOfDate))}):</span><b>${res.years}व ${res.months}म ${res.remDays}दि (${res.days} दि.)</b></div>
        <div class="row-between"><span>🏛️ डिक्री मुद्दल + कोर्ट खर्च:</span><b>${esc(fmtInr(res.principal))} + ${esc(fmtInr(res.courtCosts))}</b></div>
        <div class="row-between"><span>📈 एकूण कोर्ट व्याज (${ratePct}% p.a.):</span><b style="color:#fbbf24">+${esc(fmtInr(res.interestTotal))}</b></div>
        <div class="row-between"><span>📆 दरमहा वाढणारे व्याज / दररोज:</span><b style="color:#60a5fa">+${esc(fmtInr(res.monthlyInterest))}/म (+${esc(fmtInr2(res.dailyInterest))}/दि)</b></div>
        <div class="row-between" style="margin-top:4px;padding-top:4px;border-top:1px solid var(--border)"><span>💰 एकूण Judgment रक्कम:</span><b style="color:#34d399;font-size:.86rem">${esc(fmtInr(res.grossTotal))}</b></div>
        <div class="row-between"><span>✅ आतापर्यंतची वसुली:</span><b style="color:#34d399">-${esc(fmtInr(res.recovered))}</b></div>
        <div class="row-between"><span>🔴 निव्वळ बाकी (वसूलपात्र):</span><b style="color:#f87171;font-size:.9rem">${esc(fmtInr(res.netBalance))}</b></div>
      </div>
      <div class="meta-box" style="margin-bottom:8px;font-size:.73rem;border-left:3px solid #60a5fa">
        <div class="row-between" style="margin-bottom:6px"><b>📊 दरमहा पगार कटिंग / हप्ता प्लॅनर</b><input type="number" id="dcMonthlyPay" value="${monthlyCut || ""}" placeholder="दरमहा ₹ (उदा. 8500)" style="width:140px;padding:4px 7px;font-size:.75rem" /></div>
        ${proj.neverClears ? `<div style="color:#f87171;font-weight:700;margin-bottom:5px">⚠️ दरमहा वसुली (${esc(fmtInr(monthlyCut))}) मासिक व्याजापेक्षा (${esc(fmtInr(res.monthlyInterest))}) कमी/समान आहे!</div>` : ""}
        ${monthlyCut > 0 && proj.monthsToClear !== null ? `<div style="color:#34d399;font-weight:700;margin-bottom:5px">✅ दरमहा ${esc(fmtInr(monthlyCut))} ने केस <b>${proj.monthsToClear} महिन्यांत</b> पूर्ण फिटेल (पुढील व्याज: ${esc(fmtInr(proj.totalFutureInterest))}).</div>` : ""}
        <div style="max-height:175px;overflow:auto"><table class="data-tbl" style="font-size:.67rem;margin-top:2px"><thead><tr><th>महिना</th><th>बाकी</th><th>+व्याज</th><th>-वसुली</th><th>शिल्लक</th></tr></thead><tbody>
          ${proj.rows.slice(0, 18).map((r) => `<tr><td>${esc(r.monthLabel)}</td><td>${esc(fmtInr(r.openingBalance))}</td><td style="color:#fbbf24">+${esc(fmtInr(r.monthlyInterest))}</td><td style="color:#34d399">${r.payment ? `-${esc(fmtInr(r.payment))}` : "-"}</td><td><b>${esc(fmtInr(r.closingBalance))}</b></td></tr>`).join("")}
        </tbody></table></div>
      </div>
      <div class="row" style="gap:6px"><button type="button" class="success sm" id="dcSave" style="flex:1">💾 सेव्ह करा</button><button type="button" class="primary sm" id="dcPdf">🖨️ A4 PDF</button><button type="button" class="teal sm" id="dcWa">📲 WhatsApp</button></div>
    `, {
      onAfterRender: (card) => {
        if (!card) return;
        card.querySelector("#dcX")?.addEventListener("click", () => closeModal("decreeCalcModal"));
        const sync = () => {
          principal = Number((card.querySelector("#dcPrin") as HTMLInputElement)?.value || 0);
          courtCosts = Number((card.querySelector("#dcCost") as HTMLInputElement)?.value || 0);
          ratePct = Number((card.querySelector("#dcRate") as HTMLInputElement)?.value || 0);
          startDate = (card.querySelector("#dcStart") as HTMLInputElement)?.value || "";
          asOfDate = (card.querySelector("#dcAsOf") as HTMLInputElement)?.value || getTodayIso();
          decreeDate = (card.querySelector("#dcDecDate") as HTMLInputElement)?.value || "";
          mode = (card.querySelector("#dcMode") as HTMLSelectElement)?.value === "compound_yearly" ? "compound_yearly" : "simple";
          monthlyCut = Number((card.querySelector("#dcMonthlyPay") as HTMLInputElement)?.value || 0);
          render();
        };
        ["#dcPrin", "#dcCost", "#dcRate", "#dcStart", "#dcAsOf", "#dcDecDate", "#dcMode", "#dcMonthlyPay"].forEach((s) => card.querySelector(s)?.addEventListener("change", sync));
        card.querySelector("#dcSave")?.addEventListener("click", async () => {
          const btn = card.querySelector("#dcSave") as HTMLButtonElement; btn.disabled = true; btn.textContent = "⏳ सेव्ह...";
          try {
            await onSaveCase({ ...c, decreePrincipal: principal || undefined, courtInterestPct: ratePct || undefined, courtInterestStartDate: startDate || undefined, decreeDate: decreeDate || undefined, legalMeta: { ...(c.legalMeta || {}), decreeCosts: courtCosts, interestCalcMode: mode } as any, updatedAt: new Date().toISOString() });
            closeModal("decreeCalcModal"); showToast("✅ Judgment व कोर्ट व्याज सेव्ह झाले!", "ok"); await onDone();
          } catch (e) { btn.disabled = false; btn.textContent = "💾 सेव्ह करा"; showToast(e instanceof Error ? e.message : "त्रुटी", "err"); }
        });
        card.querySelector("#dcPdf")?.addEventListener("click", () => {
          const w = window.open("", "_blank"); if (!w) { showToast("Popup Allow करा", "err"); return; }
          w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Decree Calculation — ${esc(c.borrowerName)}</title><style>@page{size:A4 portrait;margin:14mm}body{font-family:sans-serif;color:#111;font-size:12px;line-height:1.5}table{width:100%;border-collapse:collapse;margin-top:10px}th,td{border:1px solid #333;padding:6px 8px;text-align:left}th{background:#f1f5f9}.r{text-align:right}.tot{font-weight:700;background:#eef2ff}</style></head><body>${renderProfileLetterheadHtml()}<h2>EXECUTION / DECREE INTEREST CALCULATION SHEET</h2><div><b>केस:</b> ${esc(c.caseNo || c.cnr || "-")} • <b>कोर्ट:</b> ${esc(c.courtName || "-")}</div><div><b>प्रतिवादी:</b> ${esc(c.borrowerName)} • <b>Judgment तारीख:</b> ${esc(fmtDmy(decreeDate))}</div><div><b>व्याज कालावधी:</b> ${esc(fmtDmy(startDate))} ते ${esc(fmtDmy(asOfDate))} (${res.days} दिवस)</div><table><thead><tr><th>तपशील</th><th class="r">रक्कम (₹)</th></tr></thead><tbody><tr><td>१) डिक्री मुद्दल</td><td class="r">${esc(fmtInr(res.principal))}</td></tr><tr><td>२) कोर्ट मंजूर खर्च</td><td class="r">${esc(fmtInr(res.courtCosts))}</td></tr><tr><td>३) कोर्ट व्याज @ ${ratePct}% p.a. (${res.days} दि.)</td><td class="r">${esc(fmtInr(res.interestTotal))}</td></tr><tr class="tot"><td>एकूण डिक्री रक्कम</td><td class="r">${esc(fmtInr(res.grossTotal))}</td></tr><tr><td>४) वजा: आजपर्यंतची वसुली</td><td class="r">-${esc(fmtInr(res.recovered))}</td></tr><tr class="tot"><td>निव्वळ वसूलपात्र बाकी</td><td class="r">${esc(fmtInr(res.netBalance))}</td></tr></tbody></table><div style="margin-top:10px"><b>पुढील चालू व्याज:</b> दरमहा <b>${esc(fmtInr(res.monthlyInterest))}</b> (दररोज <b>${esc(fmtInr2(res.dailyInterest))}</b>)</div><script>setTimeout(function(){window.print()},250)</script>${getCachedMasterProfile().signatureDataUrl ? `<div style="margin-top:26px;text-align:right"><img src="${getCachedMasterProfile().signatureDataUrl}" style="height:48px;object-fit:contain" /><div style="font-size:11px;font-weight:700">${esc(getCachedMasterProfile().ownerNameEn || getCachedMasterProfile().companyName || "")}</div></div>` : ""}</body></html>`);
          w.document.close();
        });
        card.querySelector("#dcWa")?.addEventListener("click", () => {
          const msg = `⚖️ *Judgment / डिक्री हिशोब*\nप्रतिवादी: ${c.borrowerName}\nकेस क्र.: ${c.caseNo || c.cnr || "-"}\nकालावधी: ${fmtDmy(startDate)} ते ${fmtDmy(asOfDate)} (${res.days} दिवस)\n\n• डिक्री मुद्दल: ${fmtInr(res.principal)}\n• कोर्ट खर्च: ${fmtInr(res.courtCosts)}\n• कोर्ट व्याज (${ratePct}% p.a.): ${fmtInr(res.interestTotal)}\n• एकूण रक्कम: ${fmtInr(res.grossTotal)}\n• जमा वसुली: ${fmtInr(res.recovered)}\n• *निव्वळ बाकी: ${fmtInr(res.netBalance)}*\n• दरमहा वाढणारे व्याज: +${fmtInr(res.monthlyInterest)}/महिना`;
          window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
        });
      }
    });
  };
  render();
}
