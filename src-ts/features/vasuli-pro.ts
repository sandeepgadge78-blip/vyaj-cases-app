// Vasuli Pro v2.3.0: Case Close/Re-Open, Monthly Salary Attachment Ledger (Court Deposited vs Withdrawn),
// Full & Final Settlement, Court Withdrawal Ready List, PDF Receipts, CPC Sec 60(1)(i) Calculator,
// Monthly & Employer Recovery Report, and WhatsApp Statement
import {toPaise,paiseToRupees} from "../core/ledger-v16.js";
import type { CourtCase, SalaryReceiptEntry, FullSettlementRecord } from "../data/cases-repo.js";

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inr(n: number): string {
  const num = Math.round(Number(n) || 0);
  return "₹" + num.toLocaleString("en-IN");
}

function curMonthYm(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function nextMonthYm(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym || "");
  if (!m) return curMonthYm();
  let y = Number(m[1]);
  let mo = Number(m[2]) + 1;
  if (mo > 12) { mo = 1; y += 1; }
  return `${y}-${String(mo).padStart(2, "0")}`;
}

function formatMonthLabel(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym || "");
  if (!m) return ym || "-";
  const names = ["जाने", "फेब्रु", "मार्च", "एप्रिल", "मे", "जून", "जुलै", "ऑग", "सप्टें", "ऑक्टो", "नोव्हें", "डिसें"];
  return `${names[Math.max(0, Math.min(11, Number(m[2]) - 1))]} ${m[1]}`;
}

export interface CaseVasuliStats {
  withdrawnTotal: number;
  courtPendingTotal: number;
  settlementTotal: number;
  totalDeposited: number;
  claimBase: number;
  balanceRemaining: number;
  withdrawnPct: number;
  pendingPct: number;
  missedMonths: number;
  receiptCount: number;
}

export function computeCaseVasuliStats(c: CourtCase): CaseVasuliStats {
  const receipts = Array.isArray(c.salaryReceipts) ? c.salaryReceipts : [];
  let paid = 0n, pending = 0n;
  for (const r of receipts) {
    const amt = toPaise(r.amount);
    if (amt <= 0n) continue;
    if (r.status === "withdrawn") paid += amt;
    else pending += amt;
  }
  const settled = toPaise(c.fullSettlement?.amount || 0);
  const settlementTotal = paiseToRupees(settled);
  const recorded=toPaise(c.recoveredTotal || c.courtWithdrawnTotal || 0);
  if(recorded>paid+settled)paid=recorded-settled;
  const withdrawnTotal = paiseToRupees(paid + settled);
  const courtPendingTotal = paiseToRupees(pending);
  const totalDeposited = paiseToRupees(paid + settled + pending);
  const principal = toPaise(c.decreePrincipal || c.claimAmount || 0);
  const claimBase = paiseToRupees(principal);
  const balanceRemaining = Math.max(0,paiseToRupees(principal-paid-settled-pending));
  const withdrawnPct = claimBase > 0 ? Math.min(100, Math.round((withdrawnTotal / claimBase) * 100)) : 0;
  const pendingPct = claimBase > 0 ? Math.min(100 - withdrawnPct, Math.round((courtPendingTotal / claimBase) * 100)) : 0;

  let missedMonths = 0;
  if (receipts.length > 0 && !c.userClosed && c.status !== "closed") {
    const sorted = [...receipts].sort((a, b) => String(b.month).localeCompare(String(a.month)));
    const last = /^(\d{4})-(\d{2})$/.exec(sorted[0].month || "");
    if (last) {
      const now = new Date();
      const diff = (now.getFullYear() - Number(last[1])) * 12 + (now.getMonth() + 1 - Number(last[2]));
      if (diff >= 2) missedMonths = diff;
    }
  }

  return {
    withdrawnTotal,
    courtPendingTotal,
    settlementTotal,
    totalDeposited,
    claimBase,
    balanceRemaining,
    withdrawnPct,
    pendingPct,
    missedMonths,
    receiptCount: receipts.length
  };
}

export function computePortfolioVasuliTotals(cases: CourtCase[]): {
  withdrawnTotal: number;
  courtPendingTotal: number;
  pendingCasesCount: number;
} {
  let withdrawnTotal = 0n;
  let courtPendingTotal = 0n;
  let pendingCasesCount = 0;
  for (const c of cases) {
    if (c.duplicateOf) continue;
    const st = computeCaseVasuliStats(c);
    withdrawnTotal += toPaise(st.withdrawnTotal);
    courtPendingTotal += toPaise(st.courtPendingTotal);
    if (st.courtPendingTotal > 0) pendingCasesCount += 1;
  }
  return { withdrawnTotal:paiseToRupees(withdrawnTotal), courtPendingTotal:paiseToRupees(courtPendingTotal), pendingCasesCount };
}

export function syncCaseVasuliTotals(c: CourtCase, previous: CourtCase): CourtCase {
  const previousPaid=toPaise(computeCaseVasuliStats(previous).withdrawnTotal);
  const tracked=(row:CourtCase)=>toPaise(computeCaseVasuliStats({...row,recoveredTotal:0,courtWithdrawnTotal:0}).withdrawnTotal);
  const outside=previousPaid-tracked(previous);
  const recoveredTotal=paiseToRupees(outside+tracked(c));
  const st = computeCaseVasuliStats({...c,recoveredTotal,courtWithdrawnTotal:recoveredTotal});
  return {
    ...c,
    courtDepositedTotal: paiseToRupees((c.salaryReceipts||[]).reduce((sum,r)=>sum+toPaise(r.amount),0n)),
    courtWithdrawnTotal: paiseToRupees((c.salaryReceipts||[]).reduce((sum,r)=>sum+(r.status==="withdrawn"?toPaise(r.amount):0n),0n)),
    recoveredTotal: st.withdrawnTotal,
    ...(c.fullSettlement ? {settlementAmount:st.settlementTotal,settlementMode:c.fullSettlement.mode} : {})
  };
}

export function calcCpc60SalaryDeduction(netSalary: number, totalDue: number): {
  exempt: number;
  attachablePerMonth: number;
  monthsNeeded: number;
} {
  const sal = Math.max(0, Number(netSalary) || 0);
  const attachablePerMonth = sal > 1000 ? Math.floor((sal - 1000) / 3) : 0;
  const exempt = Math.max(0, sal - attachablePerMonth);
  const due = Math.max(0, Number(totalDue) || 0);
  const monthsNeeded = attachablePerMonth > 0 && due > 0 ? Math.ceil(due / attachablePerMonth) : 0;
  return { exempt, attachablePerMonth, monthsNeeded };
}

export function renderVasuliTabHtml(c: CourtCase): string {
  const st = computeCaseVasuliStats(c);
  const receipts = [...(c.salaryReceipts || [])].sort((a, b) => String(b.month).localeCompare(String(a.month)));
  const defaultMonth = receipts.length ? nextMonthYm(receipts[0].month) : curMonthYm();
  const defaultAmt = c.monthlySalaryAmount || (receipts[0]?.amount || "");

  const rowsHtml = receipts.length
    ? receipts.map((r) => {
        const isW = r.status === "withdrawn";
        return `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 8px;border-radius:8px;margin-bottom:5px;background:${isW ? "rgba(16,185,129,0.10)" : "rgba(245,158,11,0.12)"};border:1px solid ${isW ? "rgba(16,185,129,0.35)" : "rgba(245,158,11,0.4)"};font-size:.73rem">
          <div style="min-width:0;flex:1">
            <div><strong>${esc(formatMonthLabel(r.month))}</strong> • <strong style="color:${isW ? "#34d399" : "#fbbf24"}">${esc(inr(r.amount))}</strong></div>
            <div class="muted" style="font-size:.66rem">${isW ? `✅ काढले${r.withdrawnAt ? ` (${esc(r.withdrawnAt)})` : ""}` : "🏛️ कोर्टात जमा (काढायचे बाकी)"}${r.refNo ? ` • ${esc(r.refNo)}` : ""}${r.note ? ` • ${esc(r.note)}` : ""}</div>
          </div>
          <div style="display:flex;gap:4px;flex:0 0 auto">
            <button type="button" class="xs ${isW ? "" : "success"}" data-stop-open="1" data-vas-toggle="${esc(c.id)}" data-vas-rid="${esc(r.id)}">${isW ? "🏛️ जमा करा" : "✅ काढले टिक"}</button>
            <button type="button" class="xs danger" data-stop-open="1" data-vas-del="${esc(c.id)}" data-vas-rid="${esc(r.id)}" title="हटवा">🗑️</button>
          </div>
        </div>`;
      }).join("")
    : `<div class="muted" style="font-size:.72rem;padding:6px 0">अजून पगार कटिंगची नोंद नाही. खालील फॉर्ममधून महिना व रक्कम जोडा.</div>`;

  const setBox = c.fullSettlement
    ? `<div style="padding:8px;border-radius:8px;background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.4);font-size:.74rem;margin-bottom:8px">
        <strong>🤝 Full & Final Settlement नोंद:</strong> <strong style="color:#34d399">${esc(inr(c.fullSettlement.amount))}</strong> (${esc(c.fullSettlement.mode)} • ${esc(c.fullSettlement.date)})
        ${c.fullSettlement.waiverAmount ? `<div class="muted">सूट (Waiver): ${esc(inr(c.fullSettlement.waiverAmount))}</div>` : ""}
        ${c.fullSettlement.note ? `<div class="muted">${esc(c.fullSettlement.note)}</div>` : ""}
      </div>`
    : "";

  return `
  <div data-stop-open="1" style="font-size:.75rem">
    ${st.missedMonths >= 2 ? `<div style="padding:7px 9px;border-radius:8px;margin-bottom:7px;background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.45);color:#fca5a5;font-weight:700">🔴 अलर्ट: गेल्या ${st.missedMonths} महिन्यांपासून पगार कटिंगची नोंद नाही! Employer / कोर्टात तपासा.</div>` : ""}

    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin-bottom:7px">
      <div class="case-kpi-box"><span>✅ हातात (काढले)</span><strong style="color:#34d399">${esc(inr(st.withdrawnTotal))}</strong></div>
      <div class="case-kpi-box"><span>🏛️ कोर्टात जमा</span><strong style="color:#fbbf24">${esc(inr(st.courtPendingTotal))}</strong></div>
      <div class="case-kpi-box"><span>📉 येणे बाकी</span><strong style="color:#f87171">${esc(inr(st.balanceRemaining))}</strong></div>
    </div>

    ${st.claimBase > 0 ? `<div style="margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;font-size:.68rem;margin-bottom:3px"><span>वसुली प्रगती (${st.withdrawnPct}% काढले + ${st.pendingPct}% कोर्टात)</span><span>लक्ष्य: ${esc(inr(st.claimBase))}</span></div>
      <div style="height:8px;border-radius:999px;background:rgba(148,163,184,0.2);overflow:hidden;display:flex">
        <div style="width:${st.withdrawnPct}%;background:#10b981"></div>
        <div style="width:${st.pendingPct}%;background:#f59e0b"></div>
      </div>
    </div>` : ""}

    <div style="padding:8px;border-radius:9px;background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.28);margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;flex-wrap:wrap">
        <strong>➕ दरमहा पगार कटिंग नोंदवा</strong>
        ${c.monthlySalaryAmount ? `<button type="button" class="xs primary" data-stop-open="1" data-vas-quick="${esc(c.id)}" data-vas-qmonth="${esc(defaultMonth)}" data-vas-qamt="${esc(c.monthlySalaryAmount)}">⚡ ${esc(formatMonthLabel(defaultMonth))} (${esc(inr(c.monthlySalaryAmount))}) अ‍ॅड</button>` : ""}
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-bottom:5px">
        <input type="month" id="vasMonth_${esc(c.id)}" value="${esc(defaultMonth)}" style="padding:6px;border-radius:6px;font-size:.74rem" />
        <input type="number" id="vasAmt_${esc(c.id)}" value="${esc(defaultAmt)}" placeholder="रक्कम ₹ (उदा. 8500)" style="padding:6px;border-radius:6px;font-size:.74rem" />
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-bottom:6px">
        <select id="vasStat_${esc(c.id)}" style="padding:6px;border-radius:6px;font-size:.72rem">
          <option value="court_deposited">🏛️ कोर्टात जमा (काढायचे बाकी)</option>
          <option value="withdrawn">✅ कोर्टातून काढले (हातात आले)</option>
        </select>
        <input type="text" id="vasRef_${esc(c.id)}" placeholder="पावती / टीप (ऐच्छिक)" style="padding:6px;border-radius:6px;font-size:.72rem" />
      </div>
      <button type="button" class="success xs" style="width:100%" data-stop-open="1" data-vas-add="${esc(c.id)}">💾 पगार कटिंग सेव्ह करा</button>
    </div>

    <div style="margin-bottom:8px">
      <div style="font-weight:700;margin-bottom:5px">📅 महिनावार पगार कटिंग यादी (${receipts.length} महिने)</div>
      ${rowsHtml}
    </div>

    ${setBox}

    <details style="margin-bottom:8px;padding:7px 8px;border-radius:8px;background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.3)">
      <summary style="cursor:pointer;font-weight:700">🤝 Full & Final Settlement (एकरकमी तडजोड व केस बंद करा)</summary>
      <div style="margin-top:7px;display:grid;grid-template-columns:1fr 1fr;gap:5px">
        <input type="number" id="setAmt_${esc(c.id)}" value="${esc(c.fullSettlement?.amount || st.balanceRemaining || "")}" placeholder="तडजोड रक्कम ₹" style="padding:6px;border-radius:6px;font-size:.73rem" />
        <input type="number" id="setWaiv_${esc(c.id)}" value="${esc(c.fullSettlement?.waiverAmount || "")}" placeholder="सूट / Waiver ₹" style="padding:6px;border-radius:6px;font-size:.73rem" />
        <input type="date" id="setDate_${esc(c.id)}" value="${esc(c.fullSettlement?.date || todayIso())}" style="padding:6px;border-radius:6px;font-size:.73rem" />
        <select id="setMode_${esc(c.id)}" style="padding:6px;border-radius:6px;font-size:.73rem">
          <option value="RTGS/NEFT">RTGS / NEFT</option>
          <option value="UPI">UPI</option>
          <option value="Cheque">Cheque / DD</option>
          <option value="Cash">Cash (रोख)</option>
          <option value="Court Deposit">Court Deposit</option>
        </select>
      </div>
      <input type="text" id="setNote_${esc(c.id)}" value="${esc(c.fullSettlement?.note || "")}" placeholder="तडजोड टीप / पावती क्र." style="width:100%;margin-top:5px;padding:6px;border-radius:6px;font-size:.73rem" />
      <label style="display:flex;align-items:center;gap:6px;margin:6px 0;font-size:.72rem"><input type="checkbox" id="setClose_${esc(c.id)}" checked /> तडजोड सेव्ह करून ही केस बंद (Closed) करा</label>
      <button type="button" class="success xs" style="width:100%" data-stop-open="1" data-vas-settle="${esc(c.id)}">🤝 Full Settlement सेव्ह करा</button>
    </details>

    <div style="display:flex;flex-wrap:wrap;gap:5px">
      <button type="button" class="xs primary" data-stop-open="1" data-vas-pdf="${esc(c.id)}">📄 Withdrawal / पावती PDF</button>
      <button type="button" class="xs" data-stop-open="1" data-vas-calc="${esc(c.id)}">⚖️ पगार कटिंग कॅल्क्युलेटर</button>
      <button type="button" class="xs" data-stop-open="1" data-vas-wa="${esc(c.id)}">📲 WhatsApp हिशोब</button>
    </div>
  </div>`;
}

export function openCasePrintStatement(c: CourtCase): void {
  const st = computeCaseVasuliStats(c);
  const receipts = [...(c.salaryReceipts || [])].sort((a, b) => String(a.month).localeCompare(String(b.month)));
  const pendingRows = receipts.filter((r) => r.status === "court_deposited");
  const isSettled = Boolean(c.fullSettlement?.amount);
  const title = isSettled ? `Full & Final Settlement पावती — ${c.borrowerName}` : `Court Withdrawal तक्ता — ${c.borrowerName}`;

  const tableRows = receipts.map((r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${esc(formatMonthLabel(r.month))}</td>
      <td style="text-align:right">${esc(inr(r.amount))}</td>
      <td>${r.status === "withdrawn" ? "✅ काढले" : "🏛️ कोर्टात जमा (बाकी)"}</td>
      <td>${esc(r.refNo || r.note || "-")}</td>
    </tr>`).join("");

  const html = `<!doctype html><html lang="mr"><head><meta charset="utf-8"><title>${esc(title)}</title>
  <style>body{font-family:system-ui,sans-serif;padding:24px;color:#111;max-width:780px;margin:auto}
  h2{margin:0 0 6px} .meta{font-size:13px;color:#333;margin-bottom:14px;line-height:1.5}
  table{width:100%;border-collapse:collapse;margin:12px 0;font-size:13px}
  th,td{border:1px solid #bbb;padding:7px 9px;text-align:left} th{background:#f3f4f6}
  .box{padding:12px;border:1px solid #999;border-radius:8px;background:#f9fafb;margin:12px 0;font-size:14px}
  @media print{.noprint{display:none}}</style></head><body>
  <div class="noprint" style="margin-bottom:14px"><button onclick="window.print()" style="padding:8px 16px;font-size:14px;cursor:pointer">🖨️ Print / Save as PDF</button></div>
  <h2>${esc(title)}</h2>
  <div class="meta">
    <strong>प्रतिवादी (Defendant):</strong> ${esc(c.borrowerName)} ${c.mobile ? `(${esc(c.mobile)})` : ""}<br>
    <strong>केस क्र.:</strong> ${esc(c.caseNo || "-")} &nbsp;|&nbsp; <strong>CNR:</strong> ${esc(c.cnr || "-")}<br>
    <strong>कोर्ट:</strong> ${esc(c.courtName || "-")} &nbsp;|&nbsp; <strong>Employer (Garnishee):</strong> ${esc(c.garnisheeEmployer || "-")}<br>
    <strong>दिनांक:</strong> ${esc(todayIso())}
  </div>
  <div class="box">
    <strong>मूळ दावा / डिक्री:</strong> ${esc(inr(st.claimBase))} &nbsp;|&nbsp;
    <strong>हातात आले (काढले):</strong> ${esc(inr(st.withdrawnTotal))} &nbsp;|&nbsp;
    <strong>कोर्टात जमा (काढायचे बाकी):</strong> ${esc(inr(st.courtPendingTotal))} &nbsp;|&nbsp;
    <strong>एकूण बाकी:</strong> ${esc(inr(st.balanceRemaining))}
  </div>
  ${isSettled && c.fullSettlement ? `<div class="box" style="border-color:#16a34a;background:#f0fdf4">
    <strong>🤝 Full & Final Settlement Receipt / No-Dues तपशील:</strong><br>
    तडजोड रक्कम प्राप्त: <strong>${esc(inr(c.fullSettlement.amount))}</strong> (${esc(c.fullSettlement.mode)} • दिनांक ${esc(c.fullSettlement.date)})<br>
    ${c.fullSettlement.waiverAmount ? `सूट (Waiver): ${esc(inr(c.fullSettlement.waiverAmount))}<br>` : ""}
    ${c.fullSettlement.note ? `टीप: ${esc(c.fullSettlement.note)}` : ""}
  </div>` : ""}
  ${receipts.length ? `<h3>महिनावार पगार कटिंग तपशील (Court Deposit / Withdrawal)</h3>
  <table><thead><tr><th>#</th><th>महिना</th><th style="text-align:right">रक्कम</th><th>स्थिती</th><th>पावती / टीप</th></tr></thead>
  <tbody>${tableRows}</tbody>
  <tfoot><tr><th colspan="2">कोर्टात काढायचे बाकी (${pendingRows.length} महिने)</th><th style="text-align:right">${esc(inr(st.courtPendingTotal))}</th><th colspan="2">एकूण जमा: ${esc(inr(st.totalDeposited))}</th></tr></tfoot></table>` : ""}
  <div style="margin-top:36px;display:flex;justify-content:space-between;font-size:13px">
    <div>सही (वादी / Plaintiff)</div><div>सही (वकील / Advocate)</div>
  </div></body></html>`;

  const w = window.open("", "_blank");
  if (w) { w.document.write(html); w.document.close(); }
}

export function sendVasuliWhatsApp(c: CourtCase): void {
  const st = computeCaseVasuliStats(c);
  const lines = [
    `⚖️ *केस वसुली हिशोब — ${c.borrowerName}*`,
    c.caseNo ? `केस क्र.: ${c.caseNo}` : "",
    c.courtName ? `कोर्ट: ${c.courtName}` : "",
    `मूळ दावा / डिक्री: ${inr(st.claimBase)}`,
    `✅ हातात आलेले (काढले): ${inr(st.withdrawnTotal)}`,
    st.courtPendingTotal > 0 ? `🏛️ कोर्टात जमा (काढायचे बाकी): ${inr(st.courtPendingTotal)}` : "",
    c.fullSettlement ? `🤝 Full Settlement: ${inr(c.fullSettlement.amount)} (${c.fullSettlement.date})` : "",
    `📉 निव्वळ येणे बाकी: *${inr(st.balanceRemaining)}*`,
    `दिनांक: ${todayIso()}`
  ].filter(Boolean).join("\n");
  const phone = String(c.mobile || c.advocateMobile || "").replace(/\D/g, "").slice(-10);
  const url = phone.length === 10
    ? `https://wa.me/91${phone}?text=${encodeURIComponent(lines)}`
    : `https://wa.me/?text=${encodeURIComponent(lines)}`;
  window.open(url, "_blank", "noopener");
}

export function openCpc60CalculatorModal(c?: CourtCase): void {
  document.getElementById("vcpCpc60Dlg")?.remove();
  const dlg = document.createElement("dialog");
  dlg.id = "vcpCpc60Dlg";
  dlg.style.cssText = "width:min(94vw,480px);border-radius:14px;padding:16px;border:1px solid #64748b;background:Canvas;color:CanvasText";
  const st = c ? computeCaseVasuliStats(c) : null;
  const initSal = c?.garnisheeNetSalary || 35000;
  const initDue = st?.balanceRemaining || c?.decreePrincipal || c?.claimAmount || 200000;
  dlg.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
      <h3 style="margin:0;font-size:1rem">⚖️ CPC कलम 60(1)(i) पगार कटिंग कॅल्क्युलेटर</h3>
      <button type="button" id="cpc60Close">✕</button>
    </div>
    <p style="font-size:.76rem;opacity:.85;margin:0 0 10px">कायद्यानुसार (Non-maintenance decree): पहिले ₹1,000 + उरलेल्या पगाराचा 2/3 भाग संरक्षित असतो; कमाल <strong>(निव्वळ पगार − ₹1,000) ÷ 3</strong> दरमहा कट करता येतात.</p>
    <label style="display:block;font-size:.8rem;margin-bottom:8px">ग्राहकाचा निव्वळ मासिक पगार (₹)
      <input type="number" id="cpc60Sal" value="${esc(initSal)}" style="width:100%;padding:8px;margin-top:4px;border-radius:8px" />
    </label>
    <label style="display:block;font-size:.8rem;margin-bottom:10px">एकूण वसूलपात्र बाकी (₹)
      <input type="number" id="cpc60Due" value="${esc(initDue)}" style="width:100%;padding:8px;margin-top:4px;border-radius:8px" />
    </label>
    <div id="cpc60Out" style="padding:10px;border-radius:10px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.38);font-size:.84rem;line-height:1.6"></div>`;
  document.body.append(dlg);
  const render = () => {
    const sal = Number((dlg.querySelector("#cpc60Sal") as HTMLInputElement).value) || 0;
    const due = Number((dlg.querySelector("#cpc60Due") as HTMLInputElement).value) || 0;
    const r = calcCpc60SalaryDeduction(sal, due);
    (dlg.querySelector("#cpc60Out") as HTMLElement).innerHTML = `
      <div>💰 कमाल मासिक पगार कटिंग: <strong style="color:#16a34a;font-size:1rem">${esc(inr(r.attachablePerMonth))} / महिना</strong></div>
      <div>🛡️ संरक्षित पगार (ग्राहकाला मिळणारा): <strong>${esc(inr(r.exempt))}</strong></div>
      <div>⏳ पूर्ण रक्कम फिटायला लागणारे महिने: <strong>${r.monthsNeeded ? `${r.monthsNeeded} महिने (~${(r.monthsNeeded / 12).toFixed(1)} वर्षे)` : "-"}</strong></div>`;
  };
  dlg.querySelector("#cpc60Sal")?.addEventListener("input", render);
  dlg.querySelector("#cpc60Due")?.addEventListener("input", render);
  dlg.querySelector("#cpc60Close")?.addEventListener("click", () => dlg.close());
  dlg.addEventListener("close", () => dlg.remove());
  render();
  dlg.showModal();
}

export function openVasuliHubModal(
  cases: CourtCase[],
  saveCase: (c: CourtCase) => Promise<void>,
  onRefresh: () => Promise<void>
): void {
  document.getElementById("vcpVasuliHubDlg")?.remove();
  const dlg = document.createElement("dialog");
  dlg.id = "vcpVasuliHubDlg";
  dlg.style.cssText = "width:min(96vw,640px);max-height:88vh;overflow:auto;border-radius:14px;padding:16px;border:1px solid #64748b;background:Canvas;color:CanvasText";

  const totals = computePortfolioVasuliTotals(cases);
  const pendingList = cases
    .map((c) => ({ c, st: computeCaseVasuliStats(c) }))
    .filter((x) => x.st.courtPendingTotal > 0)
    .sort((a, b) => b.st.courtPendingTotal - a.st.courtPendingTotal);

  const monthMap = new Map<string, { dep: number; wdr: number }>();
  const empMap = new Map<string, { count: number; wdr: number; pend: number }>();
  for (const c of cases) {
    const emp = (c.garnisheeEmployer || "").trim() || "Employer नोंद नाही";
    const st = computeCaseVasuliStats(c);
    if (st.totalDeposited > 0 || c.garnisheeEmployer) {
      const cur = empMap.get(emp) || { count: 0, wdr: 0, pend: 0 };
      cur.count += 1; cur.wdr += st.withdrawnTotal; cur.pend += st.courtPendingTotal;
      empMap.set(emp, cur);
    }
    for (const r of c.salaryReceipts || []) {
      const cur = monthMap.get(r.month) || { dep: 0, wdr: 0 };
      if (r.status === "withdrawn") cur.wdr += Number(r.amount) || 0;
      else cur.dep += Number(r.amount) || 0;
      monthMap.set(r.month, cur);
    }
  }
  const months = [...monthMap.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 12);
  const emps = [...empMap.entries()].sort((a, b) => (b[1].wdr + b[1].pend) - (a[1].wdr + a[1].pend)).slice(0, 12);

  dlg.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
      <h3 style="margin:0;font-size:1rem">🏛️ कोर्ट वसुली हब (जमा vs काढले व रिपोर्ट)</h3>
      <button type="button" id="vhClose">✕</button>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px">
      <div style="padding:10px;border-radius:10px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.38)">
        <div style="font-size:.74rem;opacity:.85">✅ कोर्टातून काढले (हातात आले)</div>
        <div style="font-size:1.15rem;font-weight:800;color:#16a34a">${esc(inr(totals.withdrawnTotal))}</div>
      </div>
      <div style="padding:10px;border-radius:10px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.4)">
        <div style="font-size:.74rem;opacity:.85">🏛️ कोर्टात जमा (काढायचे बाकी)</div>
        <div style="font-size:1.15rem;font-weight:800;color:#d97706">${esc(inr(totals.courtPendingTotal))}</div>
      </div>
    </div>

    <div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap">
      <button type="button" class="vh-tab" data-vht="pending" style="font-weight:700">🏛️ काढायचे बाकी (${pendingList.length})</button>
      <button type="button" class="vh-tab" data-vht="monthly">📈 महिनावार (${months.length})</button>
      <button type="button" class="vh-tab" data-vht="emp">🏢 Employer रिपोर्ट</button>
      <button type="button" id="vhCalcBtn">⚖️ CPC 60 कॅल्क्युलेटर</button>
    </div>

    <div id="vhPanePending">
      ${pendingList.length ? pendingList.map(({ c, st }) => {
        const pMonths = (c.salaryReceipts || []).filter((r) => r.status === "court_deposited");
        return `<div style="padding:9px;border-radius:10px;border:1px solid rgba(245,158,11,0.38);margin-bottom:7px;font-size:.78rem">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
            <div><strong>${esc(c.borrowerName)}</strong> <span style="opacity:.75">${esc(c.caseNo || "")}</span></div>
            <strong style="color:#d97706">${esc(inr(st.courtPendingTotal))} (${pMonths.length} महिने)</strong>
          </div>
          <div style="font-size:.7rem;opacity:.8;margin:4px 0">${esc(c.courtName || "")} ${c.garnisheeEmployer ? `• ${esc(c.garnisheeEmployer)}` : ""}</div>
          <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
            <button type="button" data-vh-withdraw-all="${esc(c.id)}">✅ सर्व काढले टिक करा</button>
            <button type="button" data-vh-pdf="${esc(c.id)}">📄 Withdrawal तक्ता PDF</button>
          </div>
        </div>`;
      }).join("") : `<div style="padding:12px;opacity:.8;font-size:.82rem">🎉 सध्या कोणत्याही केसचे पैसे कोर्टात अडकलेले नाहीत!</div>`}
    </div>

    <div id="vhPaneMonthly" style="display:none;font-size:.78rem">
      ${months.length ? months.map(([ym, v]) => `
        <div style="display:flex;justify-content:space-between;padding:7px 9px;border-bottom:1px solid rgba(148,163,184,0.2)">
          <strong>${esc(formatMonthLabel(ym))}</strong>
          <span>✅ काढले: <strong style="color:#16a34a">${esc(inr(v.wdr))}</strong> &nbsp;|&nbsp; 🏛️ बाकी: <strong style="color:#d97706">${esc(inr(v.dep))}</strong></span>
        </div>`).join("") : `<div style="padding:12px;opacity:.8">अजून महिनावार पगार कटिंग नोंद नाही.</div>`}
    </div>

    <div id="vhPaneEmp" style="display:none;font-size:.78rem">
      ${emps.length ? emps.map(([emp, v]) => `
        <div style="display:flex;justify-content:space-between;padding:7px 9px;border-bottom:1px solid rgba(148,163,184,0.2);gap:8px">
          <span><strong>${esc(emp)}</strong> (${v.count} केसेस)</span>
          <span>✅ ${esc(inr(v.wdr))} • 🏛️ ${esc(inr(v.pend))}</span>
        </div>`).join("") : `<div style="padding:12px;opacity:.8">Employer तपशील उपलब्ध नाही.</div>`}
    </div>`;

  document.body.append(dlg);
  const panes: Record<string, HTMLElement | null> = {
    pending: dlg.querySelector("#vhPanePending"),
    monthly: dlg.querySelector("#vhPaneMonthly"),
    emp: dlg.querySelector("#vhPaneEmp")
  };
  dlg.querySelectorAll(".vh-tab").forEach((b) => b.addEventListener("click", () => {
    const t = b.getAttribute("data-vht") || "pending";
    Object.entries(panes).forEach(([k, el]) => { if (el) el.style.display = k === t ? "block" : "none"; });
  }));
  dlg.querySelector("#vhCalcBtn")?.addEventListener("click", () => openCpc60CalculatorModal());
  dlg.querySelector("#vhClose")?.addEventListener("click", () => dlg.close());
  dlg.addEventListener("close", () => dlg.remove());

  dlg.querySelectorAll("[data-vh-pdf]").forEach((b) => b.addEventListener("click", () => {
    const c = cases.find((x) => x.id === b.getAttribute("data-vh-pdf"));
    if (c) openCasePrintStatement(c);
  }));

  dlg.querySelectorAll("[data-vh-withdraw-all]").forEach((b) => b.addEventListener("click", async () => {
    const c = cases.find((x) => x.id === b.getAttribute("data-vh-withdraw-all"));
    if (!c) return;
    const today = todayIso();
    const nextReceipts: SalaryReceiptEntry[] = (c.salaryReceipts || []).map((r) =>
      r.status === "court_deposited" ? { ...r, status: "withdrawn", withdrawnAt: today } : r
    );
    const updated = syncCaseVasuliTotals({ ...c, salaryReceipts: nextReceipts },c);
    (b as HTMLButtonElement).disabled = true;
    await saveCase(updated);
    dlg.close();
    await onRefresh();
  }));

  dlg.showModal();
}

export function wireVasuliTabEvents(
  shell: HTMLElement,
  cases: CourtCase[],
  saveCase: (c: CourtCase) => Promise<void>,
  onRefresh: () => Promise<void>,
  showToast: (msg: string, type?: "ok" | "err" | "info") => void
): void {
  const byId = (id: string | null) => (id ? cases.find((x) => x.id === id) : undefined);
  const safeSave = async (btn: Element, updated: CourtCase, okMsg: string) => {
    const b = btn as HTMLButtonElement;
    const prev = b.textContent;
    b.disabled = true;
    b.textContent = "⏳ सेव्ह होत आहे…";
    try {
      await saveCase(updated);
      showToast(okMsg, "ok");
      await onRefresh();
    } catch (e: any) {
      showToast("⚠️ सेव्ह एरर: " + (e?.message || "पुन्हा प्रयत्न करा"), "err");
      b.disabled = false;
      b.textContent = prev;
    }
  };

  shell.querySelectorAll("[data-c-userclose]").forEach((btn) => btn.addEventListener("click", async () => {
    const c = byId(btn.getAttribute("data-c-userclose"));
    if (!c) return;
    if (c.userClosed) {
      await safeSave(btn, { ...c, userClosed: false, userClosedAt: "", userCloseReason: "" }, `🔓 '${c.borrowerName}' पुन्हा मुख्य यादीत उघडली!`);
      return;
    }
    const reason = window.prompt(
      `'${c.borrowerName}' ही केस बंद (Close) करून बंद यादीत हलवायची का?\nकारण लिहा (उदा. Full Settlement / पूर्ण वसुली / मागे घेतली):`,
      "Full Settlement"
    );
    if (reason === null) return;
    await safeSave(btn, { ...c, userClosed: true, userClosedAt: todayIso(), userCloseReason: reason.trim() || "बंद केली" }, `🔒 '${c.borrowerName}' बंद केसेसमध्ये हलवली!`);
  }));

  shell.querySelectorAll("[data-vas-add]").forEach((btn) => btn.addEventListener("click", async () => {
    const c = byId(btn.getAttribute("data-vas-add"));
    if (!c) return;
    const month = (shell.querySelector(`#vasMonth_${CSS.escape(c.id)}`) as HTMLInputElement | null)?.value || curMonthYm();
    const amount = Number((shell.querySelector(`#vasAmt_${CSS.escape(c.id)}`) as HTMLInputElement | null)?.value || 0);
    const status = ((shell.querySelector(`#vasStat_${CSS.escape(c.id)}`) as HTMLSelectElement | null)?.value || "court_deposited") as "court_deposited" | "withdrawn";
    const refNo = (shell.querySelector(`#vasRef_${CSS.escape(c.id)}`) as HTMLInputElement | null)?.value?.trim() || "";
    if (!(amount > 0)) { showToast("कृपया अचूक रक्कम टाका.", "err"); return; }
    const entry: SalaryReceiptEntry = {
      id: "sr_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      month,
      amount,
      status,
      depositedAt: todayIso(),
      withdrawnAt: status === "withdrawn" ? todayIso() : "",
      refNo
    };
    const updated = syncCaseVasuliTotals({
      ...c,
      monthlySalaryAmount: amount,
      salaryReceipts: [...(c.salaryReceipts || []), entry]
    },c);
    await safeSave(btn, updated, `✅ ${formatMonthLabel(month)} — ${inr(amount)} नोंद सेव्ह!`);
  }));

  shell.querySelectorAll("[data-vas-quick]").forEach((btn) => btn.addEventListener("click", async () => {
    const c = byId(btn.getAttribute("data-vas-quick"));
    if (!c) return;
    const month = btn.getAttribute("data-vas-qmonth") || curMonthYm();
    const amount = Number(btn.getAttribute("data-vas-qamt") || 0);
    if (!(amount > 0)) return;
    const entry: SalaryReceiptEntry = {
      id: "sr_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      month,
      amount,
      status: "court_deposited",
      depositedAt: todayIso()
    };
    const updated = syncCaseVasuliTotals({ ...c, salaryReceipts: [...(c.salaryReceipts || []), entry] },c);
    await safeSave(btn, updated, `⚡ ${formatMonthLabel(month)} (${inr(amount)}) कोर्टात जमा नोंदली!`);
  }));

  shell.querySelectorAll("[data-vas-toggle]").forEach((btn) => btn.addEventListener("click", async () => {
    const c = byId(btn.getAttribute("data-vas-toggle"));
    const rid = btn.getAttribute("data-vas-rid");
    if (!c || !rid) return;
    const nextReceipts: SalaryReceiptEntry[] = (c.salaryReceipts || []).map((r) => {
      if (r.id !== rid) return r;
      const toWithdrawn = r.status !== "withdrawn";
      return { ...r, status: toWithdrawn ? "withdrawn" : "court_deposited", withdrawnAt: toWithdrawn ? todayIso() : "" };
    });
    const updated = syncCaseVasuliTotals({ ...c, salaryReceipts: nextReceipts },c);
    await safeSave(btn, updated, "✅ वसुली स्थिती अपडेट झाली!");
  }));

  shell.querySelectorAll("[data-vas-del]").forEach((btn) => btn.addEventListener("click", async () => {
    const c = byId(btn.getAttribute("data-vas-del"));
    const rid = btn.getAttribute("data-vas-rid");
    if (!c || !rid) return;
    if (!window.confirm("ही महिन्याची नोंद हटवायची का?")) return;
    const updated = syncCaseVasuliTotals({ ...c, salaryReceipts: (c.salaryReceipts || []).filter((r) => r.id !== rid) },c);
    await safeSave(btn, updated, "🗑️ नोंद हटवली.");
  }));

  shell.querySelectorAll("[data-vas-settle]").forEach((btn) => btn.addEventListener("click", async () => {
    const c = byId(btn.getAttribute("data-vas-settle"));
    if (!c) return;
    const amount = Number((shell.querySelector(`#setAmt_${CSS.escape(c.id)}`) as HTMLInputElement | null)?.value || 0);
    const waiverAmount = Number((shell.querySelector(`#setWaiv_${CSS.escape(c.id)}`) as HTMLInputElement | null)?.value || 0);
    const date = (shell.querySelector(`#setDate_${CSS.escape(c.id)}`) as HTMLInputElement | null)?.value || todayIso();
    const mode = (shell.querySelector(`#setMode_${CSS.escape(c.id)}`) as HTMLSelectElement | null)?.value || "RTGS/NEFT";
    const note = (shell.querySelector(`#setNote_${CSS.escape(c.id)}`) as HTMLInputElement | null)?.value?.trim() || "";
    const shouldClose = Boolean((shell.querySelector(`#setClose_${CSS.escape(c.id)}`) as HTMLInputElement | null)?.checked);
    if (!(amount > 0)) { showToast("तडजोड रक्कम टाका.", "err"); return; }
    const fullSettlement: FullSettlementRecord = { amount, waiverAmount: waiverAmount > 0 ? waiverAmount : 0, date, mode, note };
    const updated = syncCaseVasuliTotals({
      ...c,
      fullSettlement,
      status: shouldClose ? "closed" : c.status,
      stage: shouldClose ? "निकाली / Full Settlement" : c.stage,
      userClosed: shouldClose ? true : c.userClosed,
      userClosedAt: shouldClose ? date : c.userClosedAt,
      userCloseReason: shouldClose ? `Full Settlement (${inr(amount)})` : c.userCloseReason
    },c);
    await safeSave(btn, updated, shouldClose ? `🤝 तडजोड (${inr(amount)}) सेव्ह करून केस बंद केली!` : `🤝 तडजोड (${inr(amount)}) सेव्ह झाली!`);
  }));

  shell.querySelectorAll("[data-vas-pdf]").forEach((b) => b.addEventListener("click", () => {
    const c = byId(b.getAttribute("data-vas-pdf"));
    if (c) openCasePrintStatement(c);
  }));
  shell.querySelectorAll("[data-vas-calc]").forEach((b) => b.addEventListener("click", () => {
    const c = byId(b.getAttribute("data-vas-calc"));
    openCpc60CalculatorModal(c);
  }));
  shell.querySelectorAll("[data-vas-wa]").forEach((b) => b.addEventListener("click", () => {
    const c = byId(b.getAttribute("data-vas-wa"));
    if (c) sendVasuliWhatsApp(c);
  }));

  shell.querySelector("#ccVasuliHubTile")?.addEventListener("click", () => {
    openVasuliHubModal(cases, saveCase, onRefresh);
  });
}
