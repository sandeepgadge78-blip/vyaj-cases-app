import { matchSavedLicenseCanonical } from "./license-vault.js";
import { getIstTodayIso, paiseToRupees, toPaise as toPaiseBig } from "../core/ledger-v16.js";
import { getState } from "../core/store.js";
import { syncBooksFundsToCloud, fetchBooksFundsFromCloud } from "../data/capital-repo.js";
import { esc, openModal, closeModal, showToast, printPureWhiteA4 } from "../ui/dom-utils.js";
const K_CFG = "vyaj_books_cfg_v1", K_LCFG = "vyaj_books_lcfg_v1", K_OVR = "vyaj_books_ovr_v1", K_MAN = "vyaj_books_man_v1", K_FUND = "vyaj_books_fund_v1", NO_LIC = "__NONE__";
const BOOKS_CSS = `@media print{~W,#courtCasesWorkspace{display:none~I;visibility:hidden~I}}~W{position:fixed~I;inset:0~I;z-index:66~I;~B#0a0c10~I;~Cf1f5f9~I;~X~I;flex-direction:column~I;overflow:hidden~I;font-family:sans-serif~I}~W .bh{~X;~A;~Jspace-between;gap:6px;~P8px 11px;~B#0d111a;border-bottom:1px solid ~R.09)}~W .bt{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;~P6px 9px;~B#0b0f17;border-bottom:1px solid ~R.07)}~W .btt{~P6px 3px;~D9px;~E~R.1);~B~R.04);~C94a3b8;~S.66rem;~F800;~H32px~I;~M0~I}~W .btt.a{~Brgba(96,165,250,.2);~C93c5fd;~Lrgba(96,165,250,.45)}~W .bb{flex:1;overflow-y:auto;~P8px 10px 26px;max-width:760px;width:100%;~M0 auto;box-sizing:border-box}~W .bc{~B#161b26;~E~R.09);~D12px;~P8px 9px;~U7px}~W .br{~X;~A;gap:7px;~P7px 8px;~D10px;~B#121722;~E~R.08);~U5px;contain:layout style paint}~W .br.s{~Lrgba(52,211,153,.45);~Brgba(16,185,129,.09)}~W .bk{width:18px~I;height:18px~I;~H18px~I;accent-~C10b981;~M0~I;flex:0 0 18px~I}~W .bn{~P4px 8px~I;~H27px~I;~M0~I;~D999px~I;~S.65rem~I;~F700~I;width:auto~I;flex:0 0 auto~I}~W .bg{~B~R.07);~Ce2e8f0;~E~R.13)}~W .bp{~Brgba(16,185,129,.16);~C34d399;~Ergba(52,211,153,.4)}~W .ba{~Brgba(59,130,246,.18);~C93c5fd;~Ergba(96,165,250,.4)}~W .bw{~Brgba(245,158,11,.16);~Cfbbf24;~Ergba(245,158,11,.4)}~W .bpr{~Blinear-gradient(135deg,#10b981,#059669);~Cfff;border:none}~W .blw{~X;gap:5px;overflow-x:auto;~P2px 0 6px;~U4px;scrollbar-width:none}~W .blw::-webkit-scrollbar{display:none}~W .lp{~P4px 9px~I;~H26px~I;~M0~I;~D999px~I;~S.65rem~I;~F800~I;white-space:nowrap;flex:0 0 auto~I;~B#141a26;~Ccbd5e1;~E~R.12)}~W .lp.a{~Brgba(59,130,246,.24);~C93c5fd;~Lrgba(96,165,250,.55)}~W .bl{display:inline-block;margin-left:5px;~P1px 6px;~D999px;~S.58rem;~F800;~Brgba(56,189,248,.16);~C7dd3fc;~Ergba(56,189,248,.35);vertical-align:middle}~W .bl0{~Brgba(245,158,11,.15);~Cfbbf24;~Lrgba(245,158,11,.35)}~W .bi{~M0;~P5px 8px;~D9px;~B#141821;~E~R.12);~Ccbd5e1;~S.69rem}~W .bal{~P6px 9px;~D10px;~U6px;~S.68rem;~F700;cursor:pointer;~X;~Jspace-between;~A;gap:6px}~W .bal.ex{~Brgba(239,68,68,.16);~Ergba(248,113,113,.45);~Cfca5a5}~W .bal.wn{~Brgba(245,158,11,.15);~Ergba(251,191,36,.42);~Cfde68a}.bkp-b{width:100%;~X;~Jspace-between;~A;~P9px 11px;~U7px;~D11px;~B#161d2b;~Ergba(56,189,248,.45);~Cfff;text-align:left}.bkp-b.w{~Lrgba(245,158,11,.45)}`.replace(/~([A-Z])/g, (_, k) => ({ W: "#bkW", I: "!important", R: "rgba(255,255,255,", B: "background:", D: "border-radius:", F: "font-weight:", S: "font-size:", P: "padding:", E: "border:1px solid ", A: "align-items:center", X: "display:flex", J: "justify-content:", M: "margin:", C: "color:#", H: "min-height:", L: "border-color:", U: "margin-bottom:" }[k]));
const P_LAND = `@page{size:A4 landscape;margin:8mm}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}table{width:100%;border-collapse:collapse;font-size:10px}.n{text-align:right;font-variant-numeric:tabular-nums}.c{text-align:center}.b{font-weight:700}.pb{page-break-after:always}`;
const P_BASE = `@page{size:A4 portrait;margin:10mm}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}table{width:100%;border-collapse:collapse;font-size:11px}.n{text-align:right;font-variant-numeric:tabular-nums}.c{text-align:center}.b{font-weight:700}.pb{page-break-after:always}`;
let tab = "balance", mode = "color", qStr = "", dFrom = "", dTo = "", licFilter = "", initSel = false;
let selIds = new Set(), casesRef = [], rowsCache = null;
let searchTimer = null;
const on = (e, f) => e?.addEventListener("click", f);
const uidKey = (k) => { const uid = getState().user?.uid; return uid ? `${k}_${uid}` : k; };
const jGet = (k, fb) => { try {
    const sk = uidKey(k);
    const r = localStorage.getItem(sk) ?? (sk !== k ? localStorage.getItem(k) : null);
    return r ? JSON.parse(r) : fb;
}
catch {
    return fb;
} };
const jSet = (k, v) => { try {
    localStorage.setItem(uidKey(k), JSON.stringify(v));
}
catch {
    return;
} };
const normLic = (s) => matchSavedLicenseCanonical(String(s || "").normalize("NFKC").replace(/[\u200B-\u200D\uFEFF\u00A0]/g, " ").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s*-\s*/g, "-").replace(/\s+/g, " ").replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "").trim().toUpperCase().replace(/^(?:RBI|REB|R8E|R8I|RBE)-(\d+)$/, "RBE-$1"));
const licKey = (r) => normLic(r.licenseNo) || NO_LIC;
const licLbl = (k) => (k === NO_LIC ? "परवाना नाही" : k);
const dmy = (s) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : s || ""; };
const inr = (n) => Math.round(Number(n) || 0).toLocaleString("en-IN");
const toPaise = (n) => Number(toPaiseBig(Math.max(0, Number(n) || 0)));
const rsPFromPaise = (p) => { const v = Math.max(0, Math.round(p)); return [Math.floor(v / 100).toLocaleString("en-IN"), String(v % 100).padStart(2, "0")]; };
const rsP = (n) => rsPFromPaise(toPaise(n));
const daysBetween = (a, b) => { if (!a || !b)
    return 0; const t1 = new Date(`${a}T00:00:00`).getTime(), t2 = new Date(`${b}T00:00:00`).getTime(); return (Number.isNaN(t1) || Number.isNaN(t2)) ? 0 : Math.max(0, Math.round((t2 - t1) / 86400000)); };
const ratePa = (r, p) => { const x = Number(r || 0); return !x ? 12 : (p === "monthly" || p === "month" || (x <= 5 && p !== "yearly")) ? +(x * 12).toFixed(2) : x; };
const daysTo = (iso) => { if (!iso)
    return null; const t = new Date(`${iso}T00:00:00`).getTime(); if (Number.isNaN(t))
    return null; const now = new Date(); now.setHours(0, 0, 0, 0); return Math.round((t - now.getTime()) / 86400000); };
function getBaseCfg() {
    const st = getState(), sv = jGet(K_CFG, {}), lm = casesRef.find((c) => c.legalMeta?.licenseNo || c.legalMeta?.plaintiffName)?.legalMeta;
    return { lenderName: sv.lenderName ?? (lm?.plaintiffName || st?.profile?.name || ""), lenderAddress: sv.lenderAddress ?? (st?.profile?.address || ""), licenseNo: normLic(sv.licenseNo ?? (lm?.licenseNo || "")), openingBalance: Number(sv.openingBalance || 0), startPageNo: Math.max(1, Number(sv.startPageNo || 1)), expiryDate: String(sv.expiryDate || "") };
}
function getLicCfg(lic) {
    const base = getBaseCfg(), k = normLic(lic);
    if (!k || k === NO_LIC)
        return base;
    const all = jGet(K_LCFG, {}), ov = all[k] || Object.entries(all).find(([key]) => normLic(key) === k)?.[1];
    if (!ov)
        return { ...base, licenseNo: k };
    return { lenderName: ov.lenderName ?? base.lenderName, lenderAddress: ov.lenderAddress ?? base.lenderAddress, licenseNo: k, openingBalance: Number(ov.openingBalance ?? base.openingBalance), startPageNo: Math.max(1, Number(ov.startPageNo ?? base.startPageNo)), expiryDate: String(ov.expiryDate ?? "") };
}
function getFundRows(activeLic) {
    const all = jGet(K_FUND, []), k = normLic(activeLic) || NO_LIC;
    return all.filter((f) => licKey(f) === k && (!dFrom || !f.date || f.date >= dFrom) && (!dTo || !f.date || f.date <= dTo)).sort((a, b) => (a.date || "").localeCompare(b.date || ""));
}
const MODE_LBL = { Bank: "बँक / NEFT-RTGS", UPI: "UPI", Cash: "रोकड (Cash)", Cheque: "चेक (Cheque)" };
function parseFundDateIso(text) {
    const m1 = text.match(/\b(20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/);
    if (m1)
        return `${m1[1]}-${m1[2].padStart(2, "0")}-${m1[3].padStart(2, "0")}`;
    const m2 = text.match(/\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20\d{2}|\d{2})\b/);
    if (m2) {
        const y = m2[3].length === 2 ? `20${m2[3]}` : m2[3];
        return `${y}-${m2[2].padStart(2, "0")}-${m2[1].padStart(2, "0")}`;
    }
    const mons = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
    const m3 = text.match(/\b(0?[1-9]|[12]\d|3[01])\s+([A-Za-z]{3,9})[,\s]+(20\d{2})\b/i);
    if (m3) {
        const mo = mons[m3[2].slice(0, 3).toLowerCase()];
        if (mo)
            return `${m3[3]}-${mo}-${m3[1].padStart(2, "0")}`;
    }
    return getIstTodayIso(0);
}
function parseFundingReceiptText(raw) {
    const t = String(raw || "").replace(/\r/g, "\n");
    let mode = "Bank";
    if (/\b(upi|gpay|google\s*pay|phonepe|paytm|bhim|vpa)\b|@[a-z]{2,}/i.test(t))
        mode = "UPI";
    else if (/\b(cheque|chq|check\s*no)\b|चेक/i.test(t))
        mode = "Cheque";
    else if (/\b(cash|by\s+cash|cash\s+received)\b|रोकड|रोख/i.test(t))
        mode = "Cash";
    else if (/\b(neft|rtgs|imps|bank|a\/c|account|transfer)\b|बँक/i.test(t))
        mode = "Bank";
    let amount = 0;
    const amtPats = [
        /(?:₹|rs\.?|inr)\s*([0-9][0-9,]{1,12}(?:\.\d{1,2})?)/gi,
        /(?:amount|credited|received|paid|total|रक्कम|जमा)\s*[:\-]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]{2,12}(?:\.\d{1,2})?)/gi,
    ];
    const cands = [];
    for (const rx of amtPats) {
        let m;
        while ((m = rx.exec(t)) !== null) {
            const v = Number(String(m[1]).replace(/,/g, ""));
            if (v >= 100 && v <= 500000000)
                cands.push(v);
        }
    }
    if (cands.length)
        amount = Math.max(...cands);
    let refNo = "";
    const refM = t.match(/(?:utr|rrn|upi\s*ref(?:erence)?|ref(?:erence)?\s*(?:no|id)?|txn\s*id|transaction\s*id|cheque\s*no|chq\s*no)\s*[:\-#]?\s*([A-Z0-9]{6,24})/i) || t.match(/\b(\d{12})\b/);
    if (refM)
        refNo = refM[1].trim();
    let personName = "";
    const namePats = [
        /(?:received\s+from|paid\s+by|from|sender|remitter|party\s*name|name|नाव|कडून)\s*[:\-]\s*([A-Za-z\u0900-\u097F][A-Za-z\u0900-\u097F .]{2,42})/i,
        /(?:neft|rtgs|imps|upi)[/\-][A-Z0-9]+[/\-]([A-Za-z][A-Za-z .]{2,36})/i,
    ];
    for (const rx of namePats) {
        const nm = t.match(rx);
        if (nm?.[1]) {
            const cl = nm[1].split(/\n|\||@|a\/c|acct|bank|upi|rs\.?|inr/i)[0].trim();
            if (cl.length >= 3) {
                personName = cl;
                break;
            }
        }
    }
    const kind = /\b(repay|returned|refund|paid\s+to)\b|परतफेड/i.test(t) ? "udhari_repay" : /\b(own\s+capital|capital|स्वतःचे\s+भांडवल)\b/i.test(t) ? "capital" : "udhari";
    return { personName, date: parseFundDateIso(t), amount, mode, refNo, kind };
}
async function extractTextFromFileSmart(file, onStatus) {
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (isPdf) {
        onStatus("📄 PDF वाचत आहे...");
        const modPath = "../case-files/reader.mjs";
        const reader = await import(modPath);
        const recognize = async (canvas) => {
            onStatus("🔍 स्कॅन PDF वर OCR चालू आहे...");
            const { loadTesseractOnDemand } = await import("./ocr-scanner.js");
            const T = await loadTesseractOnDemand();
            const res = await T.recognize(canvas, "eng+mar");
            return String(res?.data?.text || "");
        };
        const pages = await reader.readPages(file, (n, tot) => onStatus(`📄 PDF पान ${n}/${tot} वाचत आहे...`), recognize);
        return pages.join("\n");
    }
    onStatus("📷 फोटोवरून OCR स्कॅन चालू आहे...");
    const { loadTesseractOnDemand } = await import("./ocr-scanner.js");
    const T = await loadTesseractOnDemand();
    const res = await T.recognize(file, "eng+mar");
    return String(res?.data?.text || "");
}
let cloudSyncBusy = false, cloudSyncedOnce = false;
const getActiveUid = () => String(getState()?.user?.uid || getState()?.uid || "");
async function pushFundsToCloud() {
    const uid = getActiveUid();
    if (!uid || cloudSyncBusy)
        return false;
    cloudSyncBusy = true;
    try {
        return await syncBooksFundsToCloud(uid, jGet(K_FUND, []));
    }
    finally {
        cloudSyncBusy = false;
    }
}
async function pullFundsFromCloud(onUpdated) {
    const uid = getActiveUid();
    if (!uid)
        return 0;
    const entries = await fetchBooksFundsFromCloud(uid);
    if (!entries.length)
        return 0;
    const cloudRows = entries.map((e) => ({
        id: String(e.id || `f_${crypto.randomUUID().slice(0, 8)}`),
        licenseNo: normLic(e.licenseNo || ""),
        kind: (e.kind === "capital" || e.kind === "udhari_repay" ? e.kind : "udhari"),
        date: String(e.date || ""),
        personName: String(e.personName || ""),
        mode: (e.mode === "UPI" || e.mode === "Cash" || e.mode === "Cheque" ? e.mode : "Bank"),
        refNo: String(e.refNo || ""),
        particulars: String(e.particulars || e.note || ""),
        folio: String(e.folio || ""),
        amount: Number(e.amount) || 0,
    }));
    const local = jGet(K_FUND, []), byId = new Map();
    for (const c of cloudRows)
        byId.set(c.id, c);
    for (const l of local)
        byId.set(l.id, l);
    const merged = [...byId.values()];
    if (merged.length !== local.length) {
        jSet(K_FUND, merged);
        onUpdated?.();
        return merged.length - local.length;
    }
    return 0;
}
function parseBulkStatementRows(raw) {
    const lines = String(raw || "").replace(/\r/g, "\n").split("\n").map((s) => s.trim()).filter((s) => s.length >= 12);
    const out = [], seen = new Set();
    const dateRx = /\b(?:20\d{2}[-/.](?:0?[1-9]|1[0-2])[-/.](?:0?[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])[-/.](?:0?[1-9]|1[0-2])[-/.](?:20\d{2}|\d{2})|(?:0?[1-9]|[12]\d|3[01])\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[,\s]+20\d{2})\b/i;
    for (const ln of lines) {
        if (!dateRx.test(ln))
            continue;
        if (/\b(opening\s+balance|closing\s+balance|statement\s+period|total\s+debit|total\s+credit|brought\s+forward)\b/i.test(ln))
            continue;
        const nums = [...ln.matchAll(/(?:₹|rs\.?|inr)?\s*([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.\d{1,2})?|[0-9]{4,8}\.\d{2})\b/gi)]
            .map((m) => Number(String(m[1]).replace(/,/g, "")))
            .filter((v) => v >= 500 && v <= 500000000);
        if (!nums.length)
            continue;
        const amt = nums[0], dt = parseFundDateIso(ln);
        let mode = "Bank";
        if (/\b(upi|gpay|phonepe|paytm|bhim)\b|@[a-z]{2,}/i.test(ln))
            mode = "UPI";
        else if (/\b(chq|cheque)\b|चेक/i.test(ln))
            mode = "Cheque";
        else if (/\b(cash|atm)\b|रोकड/i.test(ln))
            mode = "Cash";
        const refM = ln.match(/\b(\d{10,16})\b/) || ln.match(/(?:neft|rtgs|imps|upi)[/\-]([A-Z0-9]{6,20})/i);
        const refNo = refM ? refM[1] : "";
        const slashM = ln.match(/(?:neft|rtgs|imps|upi)[/\-][A-Z0-9]+[/\-]([A-Za-z][A-Za-z .]{2,32})/i);
        const pName = slashM?.[1] ? slashM[1].trim() : (ln.replace(dateRx, "").replace(/\b\d[\d,]*\.\d{2}\b/g, "").replace(/\b\d{6,}\b/g, "").replace(/\b(cr|dr|neft|rtgs|imps|upi|by|to|transfer|inr|rs)\b/gi, " ").replace(/[^A-Za-z\u0900-\u097F .]/g, " ").replace(/\s+/g, " ").trim().slice(0, 34).trim() || "बँक व्यवहार");
        const kind = /\b(dr|debit|paid\s+to|withdrawal)\b/i.test(ln) && !/\b(cr|credit|received)\b/i.test(ln) ? "udhari_repay" : "udhari";
        const sig = `${dt}|${amt}|${pName.slice(0, 12)}`;
        if (seen.has(sig))
            continue;
        seen.add(sig);
        out.push({ personName: pName, date: dt, amount: amt, mode, refNo, kind });
        if (out.length >= 40)
            break;
    }
    return out;
}
function getExpiryAlerts() {
    const out = [], seen = new Set();
    const lmap = jGet(K_LCFG, {});
    for (const [lic, c] of Object.entries(lmap)) {
        const d = daysTo(String(c?.expiryDate || ""));
        if (d !== null && d <= 30) {
            out.push({ lic, days: d, exp: String(c.expiryDate) });
            seen.add(lic);
        }
    }
    const b = getBaseCfg();
    if (b.licenseNo && !seen.has(b.licenseNo)) {
        const d = daysTo(b.expiryDate);
        if (d !== null && d <= 30)
            out.push({ lic: b.licenseNo, days: d, exp: b.expiryDate });
    }
    return out.sort((a, b) => a.days - b.days);
}
function getAllRows(force = false) {
    if (rowsCache && !force)
        return rowsCache;
    const st = getState(), brMap = new Map();
    if (Array.isArray(st?.borrowers))
        for (const b of st.borrowers)
            if (b?.id && !b.isDeleted)
                brMap.set(String(b.id), b);
    const ovr = jGet(K_OVR, {}), mans = jGet(K_MAN, []), raw = [];
    for (const c of casesRef) {
        const b = c.borrowerId ? brMap.get(String(c.borrowerId)) : null, lm = c.legalMeta;
        const reds = Array.isArray(b?.principalReductions) ? b.principalReductions : [];
        const rP = Number(c.recoveredTotal || 0) || reds.reduce((s, r) => s + Number(r?.amount || 0), 0);
        const rI = (Array.isArray(b?.paymentHistory) ? b.paymentHistory : []).reduce((s, p) => s + Number(p?.interestPaid || p?.amount || 0), 0);
        const id = `c_${c.id}`, ov = ovr[id] || {};
        raw.push({
            id, source: "case", licenseNo: normLic(ov.licenseNo ?? lm?.licenseNo ?? ""),
            name: c.borrowerName || String(b?.name || ""), address: String(lm?.defendantResidenceAddr || lm?.defendantOfficeAddr || b?.note || ""), mobile: c.mobile || String(b?.mobile || ""),
            loanDate: String(c.loanDate || b?.loanDate || c.filingDate || ""), amount: Number(c.decreePrincipal || c.claimAmount || b?.originalPrincipal || b?.principal || 0),
            ratePa: Number(c.courtInterestPct || lm?.claimedInterestPct || (b ? ratePa(b.rate, b.ratePeriod) : 12)),
            repayDate: (reds.length ? String(reds[reds.length - 1]?.date || "") : "") || (c.recoveredTotal ? String(c.updatedAt || "").slice(0, 10) : ""), repayPrincipal: rP, repayInterest: rI,
            cashBookPageOut: "", cashBookPageIn: "", ledgerFolio: "", formNo: "",
            businessType: "Non-Agriculture", loanType: "Un-Secured", maturityDate: "", securityDetails: "Nil (Un-Secured)",
            promissoryNoteNo: "", documentsParticulars: "Demand Promissory Note & Form No. 10", billOfExchangeNo: "-",
            specialCondition: "Repayable on demand", otherInfo: c.caseNo ? `Case: ${c.caseNo}` : "", ...ov,
        });
    }
    for (const m of mans) {
        const ov = ovr[m.id] || {};
        raw.push({ ...m, ...ov, licenseNo: normLic(ov.licenseNo ?? m.licenseNo ?? "") });
    }
    raw.sort((a, b) => (a.loanDate || "9999-99-99").localeCompare(b.loanDate || "9999-99-99") || a.name.localeCompare(b.name));
    const seqMap = new Map();
    for (const r of raw) {
        const k = licKey(r), n = (seqMap.get(k) || 0) + 1;
        seqMap.set(k, n);
        const sp = getLicCfg(k === NO_LIC ? "" : k).startPageNo, pg = String(sp + Math.floor((n - 1) / 8)), f = String(n);
        if (!r.ledgerFolio)
            r.ledgerFolio = f;
        if (!r.formNo)
            r.formNo = f;
        if (!r.promissoryNoteNo)
            r.promissoryNoteNo = `PN/${f}`;
        if (!r.cashBookPageOut)
            r.cashBookPageOut = pg;
        if (!r.cashBookPageIn && r.repayPrincipal > 0)
            r.cashBookPageIn = String(Number(pg) + 1);
    }
    if (!initSel && raw.length) {
        raw.forEach((r) => selIds.add(r.id));
        initSel = true;
    }
    rowsCache = raw;
    return raw;
}
function getLicGroups(rows) {
    const m = new Map();
    for (const r of rows) {
        const k = licKey(r);
        if (!m.has(k))
            m.set(k, []);
        m.get(k).push(r);
    }
    return [...m.entries()].sort((a, b) => (a[0] === NO_LIC ? 1 : b[0] === NO_LIC ? -1 : a[0].localeCompare(b[0])));
}
function dailyBalance(sel, ob) {
    const m = new Map();
    const get = (d) => { const k = d || "0000-00-00"; if (!m.has(k))
        m.set(k, { d, repP: 0n, advP: 0n, pI: new Set(), pO: new Set() }); return m.get(k); };
    for (const r of sel) {
        if (r.amount > 0) {
            const e = get(r.loanDate);
            e.advP += toPaiseBig(r.amount);
            if (r.cashBookPageOut)
                e.pO.add(r.cashBookPageOut);
        }
        if (r.repayPrincipal > 0) {
            const e = get(r.repayDate || r.loanDate);
            e.repP += toPaiseBig(r.repayPrincipal);
            if (r.cashBookPageIn)
                e.pI.add(r.cashBookPageIn);
        }
    }
    let runP = toPaiseBig(Math.max(0, Number(ob) || 0));
    return [...m.values()].sort((a, b) => (a.d || "").localeCompare(b.d || "")).map((x) => {
        const nextP = runP - x.repP + x.advP;
        runP = nextP > 0n ? nextP : 0n;
        return { date: x.d, repay: paiseToRupees(x.repP), pageIn: [...x.pI].join(",") || "—", adv: paiseToRupees(x.advP), pageOut: [...x.pO].join(",") || "—", bal: paiseToRupees(runP) };
    });
}
function buildBalanceHtml(sel, cfg, activeLic, col) {
    const ds = dailyBalance(sel, cfg.openingBalance), [obR, obP] = rsP(cfg.openingBalance), lc = col ? "#b4534a" : "#000", ic = col ? "#1e3a8a" : "#000";
    const maxInv = Math.max(cfg.openingBalance, ...ds.map((d) => d.bal)), [mxR, mxP] = rsP(maxInv);
    const body = `${cfg.openingBalance > 0 ? `<tr><td>Opening B/F</td><td colspan="2" class="c">मागील वर्षाअखेर शिल्लक</td><td class="c">—</td><td class="n">0</td><td class="c">00</td><td class="c">—</td><td class="n b">${obR}</td><td class="c b">${obP}</td></tr>` : ""}${ds.map((d) => { const [rR, rP] = rsP(d.repay), [aR, aP] = rsP(d.adv), [bR, bP] = rsP(d.bal); return `<tr><td>${esc(dmy(d.date) || "-")}</td><td class="n">${d.repay > 0 ? rR : "0"}</td><td class="c">${d.repay > 0 ? rP : "00"}</td><td class="c">${d.repay > 0 ? esc(d.pageIn) : "—"}</td><td class="n">${d.adv > 0 ? aR : "0"}</td><td class="c">${d.adv > 0 ? aP : "00"}</td><td class="c">${d.adv > 0 ? esc(d.pageOut) : "—"}</td><td class="n b">${bR}</td><td class="c b">${bP}</td></tr>`; }).join("")}${"<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>".repeat(Math.max(4, 18 - ds.length))}`;
    return `<style>.bp13{background:${col ? "#fbf6ea" : "#fff"};color:#111;font-family:Georgia,serif;padding:8px}.bp13 .h{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px double ${lc};padding-bottom:4px;margin-bottom:4px}.bp13 .h h1{margin:0;font-size:18px;text-align:center}.bp13 .sub{text-align:center;font-size:10.5px;margin-bottom:5px;color:#333}.bp13 th,.bp13 td{border:1px solid ${lc};padding:4px}.bp13 th{background:${col ? "#f4ead5" : "#f2f2f2"};font-size:10px;text-align:center}.bp13 td{color:${ic}}.bp13 .cn th{font-size:9px;padding:2px;background:${col ? "#efe2c6" : "#eaeaea"}}.bp13 .ft{margin-top:7px;font-size:11px;font-weight:700;color:#111;border-top:1px solid ${lc};padding-top:5px}</style><div class="bp13"><div class="h"><span><b>Form No. 13</b></span><h1>BALANCE BOOK (भांडवल खाते)</h1><span><b>Rule 19</b></span></div><div class="sub">महाराष्ट्र सावकारी (नियमन) नियम, २०१४ (कलम १२ साठी)</div><div style="font-size:11px;display:flex;justify-content:space-between;margin-bottom:5px"><span>सावकाराचे नाव (Money-lender): <b>${esc(cfg.lenderName || "-")}</b></span><span>परवाना क्र. (Licence No.): <b>${esc(activeLic || "-")}</b></span></div><table><thead><tr><th rowspan="2">तारीख<br/>Date</th><th colspan="2">जमा रक्कम<br/>Repayment of Loans</th><th rowspan="2">मेलपान<br/>Page No. of Cash Books</th><th colspan="2">उधार रक्कम<br/>Amount of Loan Advance</th><th rowspan="2">मेलपान<br/>Page No. of Cash Books</th><th colspan="2">बाकी निकलती रक्कम<br/>Total Amount Remained Invested</th></tr><tr><th>Rs.</th><th>P.</th><th>Rs.</th><th>P.</th><th>Rs.</th><th>P.</th></tr><tr class="cn"><th>(1)</th><th colspan="2">(2)</th><th>(3)</th><th colspan="2">(4)</th><th>(5)</th><th colspan="2">(6)</th></tr></thead><tbody>${body}</tbody></table><div class="ft">कमाल गुंतवलेले भांडवल (Maximum Capital Invested): ₹${mxR}.${mxP} (यावरून वार्षिक तपासणी फी ठरते)</div></div>`;
}
function buildCashHtml(sel, cfg, activeLic, col) {
    const left = [], right = [], funds = getFundRows(activeLic);
    let capTotal = 0, udhTotal = 0;
    for (const fn of funds) {
        const ps = toPaise(fn.amount);
        if (!ps)
            continue;
        if (fn.kind === "udhari_repay")
            right.push({ d: fn.date, p: fn.particulars || "व्यवसाय उधारी परतफेड", f: fn.folio || "-", paise: ps });
        else {
            if (fn.kind === "capital")
                capTotal += ps;
            else
                udhTotal += ps;
            left.push({ d: fn.date, p: fn.particulars || (fn.kind === "capital" ? "स्वतःचे भांडवल" : "व्यवसाय उधारी"), f: fn.folio || (fn.kind === "capital" ? "Cap-01" : "C-01"), paise: ps });
        }
    }
    for (const r of sel) {
        if (r.amount > 0)
            right.push({ d: r.loanDate, p: `${r.name} यांना कर्ज @ ${r.ratePa}% द.सा.${r.promissoryNoteNo ? ` (${r.promissoryNoteNo})` : ""}`, f: r.ledgerFolio || "-", paise: toPaise(r.amount) });
        const repP = toPaise(r.repayPrincipal) + toPaise(r.repayInterest);
        if (repP > 0)
            left.push({ d: r.repayDate || r.loanDate, p: `${r.name} — परतफेड (${r.repayInterest > 0 ? `मुद्दल ₹${inr(r.repayPrincipal)}, व्याज ₹${inr(r.repayInterest)}` : `मुद्दल ₹${inr(r.repayPrincipal)}`})`, f: r.ledgerFolio || "-", paise: repP });
    }
    left.sort((a, b) => (a.d || "").localeCompare(b.d || ""));
    right.sort((a, b) => (a.d || "").localeCompare(b.d || ""));
    const sumL = left.reduce((s, e) => s + e.paise, 0), sumR = right.reduce((s, e) => s + e.paise, 0);
    const closeDate = dTo || [...left, ...right].map((x) => x.d).filter(Boolean).sort().pop() || "";
    if (sumL > sumR)
        right.push({ d: closeDate, p: "शिल्लक रोकड पुढे नेली (हातात/बँकेत — By Balance C/F)", f: "-", paise: sumL - sumR, bold: true });
    else if (sumR > sumL)
        left.push({ d: closeDate, p: "भांडवल / उधारी तूट (रोकड समायोजन — To Capital Req.)", f: "-", paise: sumR - sumL, bold: true });
    const [gR, gP] = rsPFromPaise(Math.max(sumL, sumR)), rowCount = Math.max(12, left.length, right.length);
    const bd = col ? "#4b5563" : "#000", hdBg = col ? "#f1efe6" : "#eee", bg = col ? "#fbfaf5" : "#fff", ink = col ? "#1e3a5f" : "#000";
    const rowsHtml = Array.from({ length: rowCount }, (_, i) => {
        const l = left[i], r = right[i], [lR, lP] = l ? rsPFromPaise(l.paise) : ["", ""], [rR, rP] = r ? rsPFromPaise(r.paise) : ["", ""];
        const lc = l?.bold ? " b" : "", rc = r?.bold ? " b" : "";
        return `<tr><td class="c${lc}">${l ? esc(dmy(l.d) || "-") : "&nbsp;"}</td><td class="${lc}">${l ? esc(l.p) : ""}</td><td class="c${lc}">${l ? esc(l.f) : ""}</td><td class="n${lc}">${lR}</td><td class="c${lc}">${lP}</td><td class="c dv${rc}">${r ? esc(dmy(r.d) || "-") : ""}</td><td class="${rc}">${r ? esc(r.p) : ""}</td><td class="c${rc}">${r ? esc(r.f) : ""}</td><td class="n${rc}">${rR}</td><td class="c${rc}">${rP}</td></tr>`;
    }).join("");
    const fundNote = (capTotal > 0 || udhTotal > 0) ? `स्वतःचे भांडवल (₹${rsPFromPaise(capTotal)[0]}) + व्यवसाय उधारी (₹${rsPFromPaise(udhTotal)[0]}) = ₹${rsPFromPaise(capTotal + udhTotal)[0]}` : `ग्राहक नोंदी: ${sel.length}`;
    return `<style>.cb6{background:${bg};color:#111;font-family:Georgia,serif;padding:8px;border:1.5px solid ${bd}}.cb6 h2{margin:0;font-size:16px;text-align:center}.cb6 .sub{text-align:center;font-size:10.5px;margin:2px 0 6px;color:#333}.cb6 th,.cb6 td{border:1px solid ${bd};padding:3px 4px}.cb6 th{background:${hdBg};font-size:9.5px;text-align:center}.cb6 td{color:${ink};font-size:9.5px}.cb6 .dv{border-left:2.2px solid ${bd}}.cb6 .tot td{background:${hdBg};color:#111;font-weight:700;border-top:2px solid ${bd}}</style><div class="cb6"><h2>नमुना क्र. ६ (नियम १८ पहा) — रोकड वही (CASH BOOK)</h2><div class="sub">${esc(fundNote)} • सावकार: <b>${esc(cfg.lenderName || "-")}</b> • परवाना क्र.: <b>${esc(activeLic || "-")}</b></div><table><thead><tr><th colspan="5">जमा बाजू (आलेले पैसे) — RECEIPTS</th><th colspan="5" class="dv">वाटप बाजू (कर्ज वाटप व शिल्लक) — DISBURSEMENTS</th></tr><tr><th rowspan="2" style="width:8%">तारीख</th><th rowspan="2" style="width:24%">तपशील</th><th rowspan="2" style="width:6%">खाते पान</th><th colspan="2">रक्कम</th><th rowspan="2" class="dv" style="width:8%">तारीख</th><th rowspan="2" style="width:24%">तपशील</th><th rowspan="2" style="width:6%">खाते पान</th><th colspan="2">रक्कम</th></tr><tr><th style="width:9%">रुपये</th><th style="width:3%">पैसे</th><th style="width:9%">रुपये</th><th style="width:3%">पैसे</th></tr></thead><tbody>${rowsHtml}<tr class="tot"><td></td><td>एकूण जमा (Total Receipts)</td><td></td><td class="n">${gR}</td><td class="c">${gP}</td><td class="dv"></td><td>एकूण वाटप (Total Disbursements)</td><td></td><td class="n">${gR}</td><td class="c">${gP}</td></tr></tbody></table></div>`;
}
function buildLedgerHtml(sel, cfg, activeLic, col) {
    const bd = col ? "#0f766e" : "#000", hdBg = col ? "#e6f7f4" : "#eee", cnBg = col ? "#d1f0eb" : "#e5e5e5";
    const fmtAmt = (n) => { const [r, p] = rsP(n); return `${r}.${p}`; };
    return `<style>.lb9{font-family:Georgia,serif;color:#111}.lb9 .k{border:1.5px solid ${bd};padding:8px;margin-bottom:10px;page-break-inside:avoid;background:#fff}.lb9 h2{margin:0 0 2px;font-size:15px;text-align:center}.lb9 .sub{text-align:center;font-size:10px;margin-bottom:7px;color:#333}.lb9 .kh{display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;border-bottom:1px solid ${bd};padding-bottom:4px;margin-bottom:4px;font-size:10.5px}.lb9 table{width:100%;border-collapse:collapse;font-size:8.8px}.lb9 th,.lb9 td{border:1px solid ${bd};padding:3px}.lb9 th{background:${hdBg};text-align:center;font-weight:700}.lb9 .cn th{background:${cnBg};font-size:8px;padding:1.5px}</style><div class="lb9"><h2>नमुना क्र. ९ (नियम १८ पहा) — खातेवही (LEDGER BOOK)</h2><div class="sub">महाराष्ट्र सावकारी (नियमन) नियम, २०१४ • सावकार: <b>${esc(cfg.lenderName || "-")}</b> • परवाना क्र.: <b>${esc(activeLic || "-")}</b> • एकूण खाती: ${sel.length}</div>${sel.map((r) => {
        const hasRep = r.repayPrincipal > 0 || r.repayInterest > 0, remPrinP = Math.max(0, toPaise(r.amount) - toPaise(r.repayPrincipal)), repTotP = toPaise(r.repayPrincipal) + toPaise(r.repayInterest);
        const [remR, remP] = rsPFromPaise(remPrinP), [rtR, rtP] = rsPFromPaise(repTotP), days = hasRep ? daysBetween(r.loanDate, r.repayDate || r.loanDate) : 0;
        const repRow = hasRep ? `<tr><td class="c">${esc(dmy(r.repayDate || r.loanDate) || "-")}</td><td class="c">—</td><td class="c">—</td><td class="n">${r.repayPrincipal > 0 ? fmtAmt(r.repayPrincipal) : "0.00"}</td><td class="n">${r.repayInterest > 0 ? fmtAmt(r.repayInterest) : "0.00"}</td><td class="c">—</td><td class="n b">${rtR}.${rtP}</td><td class="n b">${remR}.${remP}</td><td class="c">0.00</td><td class="c">—</td><td class="n">${fmtAmt(r.amount)}</td><td class="c">${days || "—"}</td><td class="n">${r.repayInterest > 0 ? fmtAmt(r.repayInterest) : "0.00"}</td><td>रोकड पान ${esc(r.cashBookPageIn || "-")}</td></tr>` : "";
        const blanks = "<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>".repeat(3);
        return `<div class="k"><div class="kh"><span><b>ऋणकोचे नाव (Debtor):</b> ${esc(r.name)}</span><span><b>खाते पान क्र. (Ledger Folio):</b> ${esc(r.ledgerFolio || "-")}</span><span><b>व्याज दर:</b> ${r.ratePa}% द.सा.</span></div><div style="font-size:9.5px;margin-bottom:4px"><b>पत्ता (Address):</b> ${esc(r.address || "-")} • <b>PN क्र.:</b> ${esc(r.promissoryNoteNo || "-")} • <b>कर्ज प्रकार:</b> ${esc(r.loanType)} (${esc(r.businessType)})</div><table><thead><tr><th rowspan="2">तारीख<br/>Date</th><th rowspan="2">घेतलेले मुद्दल<br/>Principal Borrowed</th><th rowspan="2">फी देय<br/>Fees Due</th><th colspan="4">परतफेड जमा / Amount Repaid or Credited</th><th colspan="3">व्यवहारानंतर शिल्लक / Balance Due</th><th colspan="3">व्याज गणनेचा तपशील / Interest Calculation</th><th rowspan="2">शेरा<br/>Remarks</th></tr><tr><th>मुद्दल<br/>Prin.</th><th>व्याज<br/>Int.</th><th>फी<br/>Fees</th><th>एकूण<br/>Total</th><th>मुद्दल<br/>Prin.</th><th>व्याज<br/>Int.</th><th>फी<br/>Fees</th><th>देय मुद्दल<br/>Prin. Due</th><th>दिवस<br/>Days</th><th>वसूल व्याज<br/>Int. Rec.</th></tr><tr class="cn"><th>(1)</th><th>(2)</th><th>(3)</th><th>(4)</th><th>(5)</th><th>(6)</th><th>(7)</th><th>(8)</th><th>(9)</th><th>(10)</th><th>(11)</th><th>(12)</th><th>(13)</th><th>(14)</th></tr></thead><tbody><tr><td class="c">${esc(dmy(r.loanDate) || "-")}</td><td class="n b">${fmtAmt(r.amount)}</td><td class="c">—</td><td class="c">—</td><td class="c">—</td><td class="c">—</td><td class="c">—</td><td class="n b">${fmtAmt(r.amount)}</td><td class="c">—</td><td class="c">—</td><td class="c">—</td><td class="c">—</td><td class="c">—</td><td>पान ${esc(r.cashBookPageOut || "1")} • ${esc(r.promissoryNoteNo || "")}</td></tr>${repRow}${blanks}</tbody></table></div>`;
    }).join("")}</div>`;
}
function buildCreditorLedgerHtml(cfg, activeLic, col) {
    const funds = getFundRows(activeLic).filter((f) => f.kind === "udhari" || f.kind === "udhari_repay");
    const groups = new Map();
    for (const f of funds) {
        const key = (f.folio || f.personName || f.id).toUpperCase();
        if (!groups.has(key))
            groups.set(key, { name: f.personName || f.particulars || "व्यक्ती", folio: f.folio || "-", rows: [] });
        groups.get(key).rows.push(f);
    }
    const bd = col ? "#7c2d12" : "#000", hdBg = col ? "#ffedd5" : "#eee";
    let grandPayableP = 0;
    const cards = [...groups.values()].map((g) => {
        let balP = 0;
        const trs = g.rows.map((r) => {
            const p = toPaise(r.amount), isIn = r.kind === "udhari";
            balP = isIn ? balP + p : Math.max(0, balP - p);
            const [inR, inP] = isIn ? rsPFromPaise(p) : ["—", ""], [outR, outP] = !isIn ? rsPFromPaise(p) : ["—", ""], [bR, bP] = rsPFromPaise(balP);
            return `<tr><td class="c">${esc(dmy(r.date) || "-")}</td><td>${esc(r.particulars || (isIn ? "व्यवसाय उधारी" : "परतफेड"))}</td><td class="c">${esc(r.mode || "Bank")}${r.refNo ? `<br/><small>${esc(r.refNo)}</small>` : ""}</td><td class="n">${isIn ? `${inR}.${inP}` : "—"}</td><td class="n">${!isIn ? `${outR}.${outP}` : "—"}</td><td class="n b">${bR}.${bP}</td></tr>`;
        }).join("");
        grandPayableP += balP;
        const [fbR, fbP] = rsPFromPaise(balP);
        return `<div class="ck"><div class="ch"><span><b>खाते पान: ${esc(g.folio)}</b> • ${esc(g.name)}</span><span><b>बाकी देणे: ₹${fbR}.${fbP}</b></span></div><table><thead><tr><th>तारीख</th><th>तपशील</th><th>माध्यम / Ref</th><th>घेतलेली उधारी (₹)</th><th>परतफेड (₹)</th><th>बाकी देणे (₹)</th></tr></thead><tbody>${trs}</tbody></table></div>`;
    }).join("");
    const [gpR, gpP] = rsPFromPaise(grandPayableP);
    return `<style>.clg{font-family:Georgia,serif;color:#111}.clg h2{margin:0 0 2px;font-size:16px;text-align:center}.clg .sub{text-align:center;font-size:10.5px;margin-bottom:8px;color:#333}.clg .ck{border:1.5px solid ${bd};padding:8px;margin-bottom:10px;page-break-inside:avoid}.clg .ch{display:flex;justify-content:space-between;border-bottom:1px solid ${bd};padding-bottom:4px;margin-bottom:5px;font-size:11.5px}.clg th,.clg td{border:1px solid ${bd};padding:4px 5px;font-size:10px}.clg th{background:${hdBg};text-align:center}.clg .ft{margin-top:8px;padding:6px 8px;border:1.5px solid ${bd};background:${hdBg};font-size:12px;font-weight:700;display:flex;justify-content:space-between}</style><div class="clg"><h2>व्यवसाय उधारी खातेवही (CREDITOR LEDGER)</h2><div class="sub">सावकार: <b>${esc(cfg.lenderName || "-")}</b> • परवाना क्र.: <b>${esc(activeLic || "-")}</b> • एकूण सावकार/व्यक्ती: ${groups.size}</div>${cards || `<div class="c" style="padding:18px;border:1px dashed ${bd}">अद्याप व्यवसाय उधारी नोंद नाही.</div>`}<div class="ft"><span>एकूण व्यवसाय उधारी देणे बाकी (Total Creditors Payable)</span><span>₹${gpR}.${gpP}</span></div></div>`;
}
function buildBalanceSheetHtml(sel, cfg, activeLic, col) {
    const funds = getFundRows(activeLic);
    const capP = funds.filter((f) => f.kind === "capital").reduce((s, f) => s + toPaise(f.amount), 0);
    const credMap = new Map();
    for (const f of funds) {
        if (f.kind !== "udhari" && f.kind !== "udhari_repay")
            continue;
        const key = (f.folio || f.personName || f.id).toUpperCase();
        const cur = credMap.get(key) || { label: `${f.personName || "उधारी"} (${f.folio || "-"})`, paise: 0 };
        cur.paise = f.kind === "udhari" ? cur.paise + toPaise(f.amount) : Math.max(0, cur.paise - toPaise(f.amount));
        credMap.set(key, cur);
    }
    const creditors = [...credMap.values()].filter((c) => c.paise > 0);
    const udhNetP = creditors.reduce((s, c) => s + c.paise, 0);
    const intEarnedP = sel.reduce((s, r) => s + toPaise(r.repayInterest), 0);
    const loansRecP = toPaise(cfg.openingBalance) + sel.reduce((s, r) => s + Math.max(0, toPaise(r.amount) - toPaise(r.repayPrincipal)), 0);
    const totalInP = capP + udhNetP + sel.reduce((s, r) => s + toPaise(r.repayPrincipal) + toPaise(r.repayInterest), 0);
    const totalOutP = sel.reduce((s, r) => s + toPaise(r.amount), 0);
    const closingCashP = Math.max(0, totalInP - totalOutP);
    const extraCapP = Math.max(0, (loansRecP + closingCashP) - (capP + udhNetP + intEarnedP));
    const totLiabP = capP + udhNetP + intEarnedP + extraCapP, totAssetP = loansRecP + closingCashP;
    const ds = dailyBalance(sel, cfg.openingBalance), maxCapP = toPaise(Math.max(cfg.openingBalance, ...ds.map((d) => d.bal)));
    const estFeeP = Math.min(5000000, Math.round(maxCapP * 0.01));
    const fmt = (ps) => { const [r, p] = rsPFromPaise(ps); return `₹${r}.${p}`; };
    const bd = col ? "#1e3a8a" : "#000", hdBg = col ? "#dbeafe" : "#eee";
    const liabRows = [
        ["स्वतःचे भांडवल (Own Capital)", fmt(capP)],
        ...creditors.map((c) => [`व्यवसाय उधारी — ${c.label}`, fmt(c.paise)]),
        ...(intEarnedP > 0 ? [["वसूल व्याज उत्पन्न (Interest Earned)", fmt(intEarnedP)]] : []),
        ...(extraCapP > 0 ? [["मागील शिल्लक / अतिरिक्त भांडवल समायोजन", fmt(extraCapP)]] : []),
    ];
    const assetRows = [
        [`कर्जदारांकडे येणे बाकी मुद्दल (${sel.length} खाती)`, fmt(loansRecP)],
        ["हातात / बँकेत शिल्लक रोकड (Closing Cash/Bank)", fmt(closingCashP)],
    ];
    const rc = Math.max(liabRows.length, assetRows.length, 4);
    const body = Array.from({ length: rc }, (_, i) => {
        const l = liabRows[i], a = assetRows[i];
        return `<tr><td>${l ? esc(l[0]) : "&nbsp;"}</td><td class="n">${l ? l[1] : ""}</td><td class="dv">${a ? esc(a[0]) : ""}</td><td class="n">${a ? a[1] : ""}</td></tr>`;
    }).join("");
    return `<style>.bs{font-family:Georgia,serif;color:#111;border:1.5px solid ${bd};padding:10px;background:#fff}.bs h2{margin:0 0 2px;font-size:17px;text-align:center}.bs .sub{text-align:center;font-size:10.5px;margin-bottom:8px;color:#333}.bs th,.bs td{border:1px solid ${bd};padding:5px 6px;font-size:10.5px}.bs th{background:${hdBg};text-align:center}.bs .dv{border-left:2px solid ${bd}}.bs .tot td{background:${hdBg};font-weight:700;border-top:2px solid ${bd}}.bs .fee{margin-top:10px;padding:7px 9px;border:1px solid ${bd};background:${col ? "#eff6ff" : "#f5f5f5"};font-size:10.5px}</style><div class="bs"><h2>ताळेबंद (BALANCE SHEET)</h2><div class="sub">सावकार: <b>${esc(cfg.lenderName || "-")}</b> • परवाना क्र.: <b>${esc(activeLic || "-")}</b> • तारीख: ${esc(dmy(dTo || new Date().toISOString().slice(0, 10)))}</div><table><thead><tr><th style="width:36%">देयता बाजू (LIABILITIES)</th><th style="width:14%">रक्कम (₹)</th><th class="dv" style="width:36%">मालमत्ता बाजू (ASSETS)</th><th style="width:14%">रक्कम (₹)</th></tr></thead><tbody>${body}<tr class="tot"><td>एकूण देयता (Total Liabilities)</td><td class="n">${fmt(totLiabP)}</td><td class="dv">एकूण मालमत्ता (Total Assets)</td><td class="n">${fmt(totAssetP)}</td></tr></tbody></table><div class="fee"><b>📌 कलम १२ वार्षिक तपासणी फी अंदाज (Section 12 Inspection Fee):</b><br/>कमाल गुंतवलेले भांडवल (Form No. 13): <b>${fmt(maxCapP)}</b> • अंदाजित तपासणी फी (१%, कमाल ₹५०,०००): <b>${fmt(estFeeP)}</b> <small>(परवाना नूतनीकरणाच्या वेळी निबंधक कार्यालयाच्या अंतिम स्लॅबनुसार पडताळणी करावी)</small></div></div>`;
}
function openLicensePrintPicker(t, pool) {
    const gs = getLicGroups(pool);
    if (!gs.length) {
        showToast("प्रिंटसाठी केस नोंद नाही.", "err");
        return;
    }
    if (gs.length === 1) {
        const [k, rs] = gs[0], ch = rs.filter((r) => selIds.has(r.id));
        printBook(t, ch.length ? ch : rs, k === NO_LIC ? "" : k);
        return;
    }
    const tLbl = t === "audit" ? "📦 Audit Pack (सर्व वह्या)" : t === "cash" ? "Cash Book" : t === "ledger" ? "Ledger Book" : t === "balance" ? "Balance Book (Form 13)" : "Form No. 10";
    const btns = gs.map(([k, rs]) => {
        const ch = rs.filter((r) => selIds.has(r.id)), use = ch.length ? ch : rs, tot = use.reduce((s, r) => s + (Number(r.amount) || 0), 0);
        return `<button type="button" class="bkp-b ${k === NO_LIC ? "w" : ""}" data-plk="${esc(k)}"><div><div style="font-size:.82rem;font-weight:800">${k === NO_LIC ? "⚠️ परवाना नाही" : `🪪 ${esc(k)}`}</div><div style="font-size:.66rem;color:#94a3b8;margin-top:2px">ग्राहक: <b>${use.length}</b>${ch.length && ch.length !== rs.length ? ` / ${rs.length}` : ""} • उधार: ₹${inr(tot)}</div></div><span style="font-size:.72rem;font-weight:800;color:#34d399">🖨️ PDF ›</span></button>`;
    }).join("");
    openModal("bookLicPickModal", `<div class="row-between" style="margin-bottom:7px"><strong>🪪 परवाना निवडा — ${tLbl}</strong><button type="button" class="xs" id="plX">✕</button></div><div style="font-size:.69rem;color:#94a3b8;margin-bottom:8px">प्रत्येक परवान्याची वही स्वतंत्र राहील — २ परवान्यांच्या नोंदी एकत्र येणार नाहीत.</div>${btns}`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            on(card.querySelector("#plX"), () => closeModal("bookLicPickModal"));
            card.querySelectorAll("[data-plk]").forEach((b) => b.addEventListener("click", () => {
                const k = b.getAttribute("data-plk") || "", rs = pool.filter((r) => licKey(r) === k), ch = rs.filter((r) => selIds.has(r.id));
                closeModal("bookLicPickModal");
                printBook(t, ch.length ? ch : rs, k === NO_LIC ? "" : k);
            }));
        },
    });
}
function printBook(t, sel, forcedLic) {
    if (!sel.length && t !== "creditors") {
        showToast("कृपया किमान १ केस निवडा.", "err");
        return;
    }
    if (new Set(sel.map(licKey)).size > 1) {
        openLicensePrintPicker(t, sel);
        return;
    }
    const activeLic = normLic(forcedLic ?? sel[0]?.licenseNo ?? "") || getBaseCfg().licenseNo;
    const cfg = getLicCfg(activeLic), col = mode === "color";
    if (t === "audit") {
        printPureWhiteA4(`<style>${P_LAND}</style><div class="pb">${buildCashHtml(sel, cfg, activeLic, col)}</div><div class="pb">${buildLedgerHtml(sel, cfg, activeLic, col)}</div><div class="pb">${buildBalanceHtml(sel, cfg, activeLic, col)}</div>${buildBalanceSheetHtml(sel, cfg, activeLic, col)}`);
        return;
    }
    if (t === "creditors") {
        printPureWhiteA4(`<style>${P_BASE}</style>${buildCreditorLedgerHtml(cfg, activeLic, col)}`);
        return;
    }
    if (t === "bsheet") {
        printPureWhiteA4(`<style>${P_BASE}</style>${buildBalanceSheetHtml(sel, cfg, activeLic, col)}`);
        return;
    }
    if (t === "balance") {
        printPureWhiteA4(`<style>${P_BASE}</style>${buildBalanceHtml(sel, cfg, activeLic, col)}`);
        return;
    }
    if (t === "cash") {
        printPureWhiteA4(`<style>${P_LAND}</style>${buildCashHtml(sel, cfg, activeLic, col)}`);
        return;
    }
    if (t === "ledger") {
        printPureWhiteA4(`<style>${P_LAND}</style>${buildLedgerHtml(sel, cfg, activeLic, col)}`);
        return;
    }
    const bg = col ? "#d78fa4" : "#fff", bc = col ? "#7a3b4e" : "#111";
    const st = (ok, s) => ok ? `<b>${s}</b>` : `<span style="text-decoration:line-through;opacity:.6">${s}</span>`;
    const pgs = sel.map((r) => { const [aR, aP] = rsP(r.amount), rl = normLic(r.licenseNo) || activeLic; return `<div class="f"><div class="sub">Statement showing the details of conditions of the loan</div><div class="tr"><span>No. <b>${esc(r.formNo || "-")}</b></span><h1>Form No. 10</h1><span>(Rule 18)</span></div><div class="ln">Name of Money-lender <span class="fl">${esc(cfg.lenderName)}</span></div><div class="ln">Address <span class="fl">${esc(cfg.lenderAddress)}</span></div><div style="display:flex;gap:12px"><div class="ln" style="flex:1.1">Licence No. <span class="fl">${esc(rl)}</span></div><div class="ln" style="flex:.9">Date : <span class="fl">${esc(dmy(r.loanDate))}</span></div></div><div class="ln">Name of the debtor <span class="fl">${esc(r.name)}</span></div><div class="ln">Address <span class="fl">${esc(r.address)}</span></div><div class="rw">Business of Borrower : ${st(r.businessType === "Agriculture", "Agriculture")} / ${st(r.businessType === "Non-Agriculture", "Non-Agriculture")}</div><div class="rw">Type of Loan : ${st(r.loanType === "Secured", "Secured")} / ${st(r.loanType === "Un-Secured", "Un-Secured")}</div><div class="ln">The Number of The Ledger Account or Ledger Folio <span class="fl">${esc(r.ledgerFolio)}</span></div><div class="it"><span>1. Amount of loan</span><b>Rs. ${aR}.${aP}/-</b></div><div class="it"><span>2. Date of loan</span><b>${esc(dmy(r.loanDate) || "-")}</b></div><div class="it"><span>3. Date of maturity of loan if any</span><b>${esc(dmy(r.maturityDate) || "On Demand")}</b></div><div class="it"><span>4. Rate of interest per annum</span><b>${r.ratePa}% per annum</b></div><div class="it"><span>5. Nature and particulars of security <small>(weight, estimated value etc.)</small></span><b>${esc(r.securityDetails || "Nil")} | Promissory Note No.: ${esc(r.promissoryNoteNo || "-")}</b></div><div class="it"><span>6. Particular of documents if any</span><b>${esc(r.documentsParticulars || "-")} | Bill of Exchange No.: ${esc(r.billOfExchangeNo || "-")}</b></div><div class="it"><span>7. Any special condition on which the loan has been made</span><b>${esc(r.specialCondition || "-")}</b></div><div class="it"><span>8. Other connected information</span><b>${esc(r.otherInfo || "-")}</b></div><div class="n b" style="margin-top:32px">Signature of the Money-lender</div><div class="ln" style="margin-top:14px">I have received the copy of Form on date <span class="fl">${esc(dmy(r.loanDate))}</span></div><div class="b" style="margin-top:24px">Signature of Debtor</div><div class="nb"><b>N. B. :-</b> If debtors address is changed please intimate us. otherwise the letter will be sent to the old address.</div></div>`; }).join("");
    printPureWhiteA4(`<style>${P_BASE}.f{background:${bg};color:#161616;font-family:Georgia,serif;padding:20px 24px;border:1.5px solid ${bc};page-break-after:always;min-height:262mm;box-sizing:border-box;font-size:13px}.f:last-child{page-break-after:auto}.sub{text-align:center;text-decoration:underline;margin-bottom:6px}.tr{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:12px}.tr h1{margin:0;font-size:25px}.ln{display:flex;gap:8px;margin:8px 0;align-items:baseline}.fl{flex:1;border-bottom:1px solid #222;padding:0 5px 1px;font-weight:700;min-height:16px}.rw{margin:8px 0}.it{display:flex;justify-content:space-between;gap:10px;margin:9px 0;border-bottom:1px dotted rgba(0,0,0,.3);padding-bottom:3px}.nb{margin-top:22px;padding-top:7px;border-top:1.5px solid #161616;font-size:12px}</style>${pgs}`);
}
function openFundingModal(activeLic, onDone, autoOpenImport = false) {
    const k = normLic(activeLic) || NO_LIC;
    let bulkRows = [];
    const renderModal = (prefill, statusMsg = "") => {
        const all = jGet(K_FUND, []), list = all.filter((f) => licKey(f) === k).sort((a, b) => (a.date || "").localeCompare(b.date || ""));
        const capS = list.filter((f) => f.kind === "capital").reduce((s, f) => s + (Number(f.amount) || 0), 0);
        const udhIn = list.filter((f) => f.kind === "udhari").reduce((s, f) => s + (Number(f.amount) || 0), 0);
        const udhOut = list.filter((f) => f.kind === "udhari_repay").reduce((s, f) => s + (Number(f.amount) || 0), 0);
        const udhNet = Math.max(0, udhIn - udhOut);
        const nextC = `C-${String(new Set(list.filter((f) => f.kind !== "capital").map((f) => (f.personName || f.folio || f.id).toLowerCase())).size + 1).padStart(2, "0")}`;
        const defKind = prefill?.kind || "udhari";
        const defMode = prefill?.mode || "Bank";
        const defFolio = defKind === "capital" ? "Cap-01" : nextC;
        const items = list.length ? list.map((f) => {
            const mTag = f.mode ? ` • ${f.mode}` : "", rTag = f.refNo ? ` • Ref:${f.refNo}` : "";
            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;border:1px solid rgba(255,255,255,.1);border-radius:8px;margin-bottom:5px;font-size:.71rem"><div style="min-width:0"><div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(f.personName || f.particulars)}</div><div style="font-size:.62rem;color:#94a3b8">${esc(dmy(f.date) || "-")} • पान: ${esc(f.folio || "-")}${esc(mTag)}${esc(rTag)}</div></div><div style="display:flex;align-items:center;gap:6px;flex-shrink:0"><b style="color:${f.kind === "udhari_repay" ? "#f87171" : "#34d399"}">₹${inr(f.amount)}</b><button type="button" class="xs" data-fdel="${esc(f.id)}">✕</button></div></div>`;
        }).join("") : `<div style="font-size:.7rem;color:#94a3b8;margin-bottom:8px">अद्याप स्वतःचे भांडवल किंवा व्यवसाय उधारी नोंद नाही.</div>`;
        openModal("bookFundModal", `<div class="row-between" style="margin-bottom:6px"><strong>💰 भांडवल व उधारी (${esc(licLbl(k))}) <span style="font-size:.6rem;color:#38bdf8">${getActiveUid() ? "☁️ Cloud" : "📱 Local"}</span></strong><button type="button" class="xs" id="bfX">✕</button></div>
<div style="font-size:.67rem;color:#94a3b8;margin-bottom:7px">भांडवल: <b style="color:#fff">₹${inr(capS)}</b> • व्यवसाय उधारी (निव्वळ): <b style="color:#34d399">₹${inr(udhNet)}</b> • एकूण निधी: <b style="color:#60a5fa">₹${inr(capS + udhNet)}</b></div>
<div style="padding:7px 9px;border:1px dashed rgba(56,189,248,.5);border-radius:10px;background:rgba(56,189,248,.08);margin-bottom:8px;display:flex;align-items:center;justify-content:space-between;gap:8px"><div style="font-size:.68rem;color:#e0f2fe"><b>📷 Smart PDF / Photo Import</b><div id="bfSt" style="font-size:.62rem;color:#93c5fd;margin-top:2px">${esc(statusMsg || "बँक पावती, UPI स्क्रीनशॉट किंवा PDF निवडा — नाव, तारीख, रक्कम व माध्यम आपोआप भरेल")}</div></div><label class="bn ba" style="cursor:pointer;display:inline-flex;align-items:center">📂 फाईल<input type="file" id="bfFile" accept="image/*,application/pdf,.pdf" style="display:none" /></label></div>
${bulkRows.length >= 2 ? `<div style="border:1px solid rgba(52,211,153,.45);border-radius:10px;padding:7px;background:rgba(16,185,129,.08);margin-bottom:8px"><div class="row-between" style="margin-bottom:5px;font-size:.7rem"><b style="color:#34d399">📑 बँक स्टेटमेंट बल्क यादी (${bulkRows.length} व्यवहार)</b><button type="button" class="xs" id="bfClrBlk">रद्द</button></div><div style="max-height:140px;overflow-y:auto">${bulkRows.map((br, idx) => `<label style="display:flex;align-items:center;gap:6px;padding:4px 3px;border-bottom:1px solid rgba(255,255,255,.07);font-size:.66rem"><input type="checkbox" data-bidx="${idx}" checked style="width:15px;height:15px;margin:0" /><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>${esc(br.personName)}</b> • ${esc(dmy(br.date))} • ${br.mode}</span><b style="color:${br.kind === "udhari_repay" ? "#f87171" : "#34d399"}">₹${inr(br.amount)}</b></label>`).join("")}</div><button type="button" class="success xs" id="bfImpAll" style="width:100%;margin-top:6px">✅ निवडलेले सर्व रोकड वहीत जोडा</button></div>` : ""}
<div style="max-height:135px;overflow-y:auto;margin-bottom:8px">${items}</div>
<div class="grid-2"><div class="field-group"><label>प्रकार</label><select id="bfK"><option value="udhari" ${defKind === "udhari" ? "selected" : ""}>व्यवसाय उधारी (आलेली)</option><option value="capital" ${defKind === "capital" ? "selected" : ""}>स्वतःचे भांडवल</option><option value="udhari_repay" ${defKind === "udhari_repay" ? "selected" : ""}>व्यवसाय उधारी परतफेड</option></select></div><div class="field-group"><label>तारीख</label><input type="date" id="bfD" value="${esc(prefill?.date || new Date().toISOString().slice(0, 10))}" /></div></div>
<div class="grid-2"><div class="field-group"><label>व्यक्तीचे नाव / स्रोत</label><input id="bfN" placeholder="उदा. अजय शर्मा / स्वतःचे भांडवल" value="${esc(prefill?.personName || "")}" /></div><div class="field-group"><label>रक्कम (₹)</label><input type="number" id="bfA" placeholder="150000" value="${prefill?.amount ? String(prefill.amount) : ""}" /></div></div>
<div class="grid-3"><div class="field-group"><label>माध्यम (Mode)</label><select id="bfM"><option value="Bank" ${defMode === "Bank" ? "selected" : ""}>बँक (NEFT/RTGS)</option><option value="UPI" ${defMode === "UPI" ? "selected" : ""}>UPI</option><option value="Cash" ${defMode === "Cash" ? "selected" : ""}>रोकड (Cash)</option><option value="Cheque" ${defMode === "Cheque" ? "selected" : ""}>चेक (Cheque)</option></select></div><div class="field-group"><label>UTR / चेक क्र.</label><input id="bfR" placeholder="ऐच्छिक" value="${esc(prefill?.refNo || "")}" /></div><div class="field-group"><label>खाते पान</label><input id="bfF" value="${esc(defFolio)}" /></div></div>
<div class="row" style="gap:8px;margin-top:8px"><button type="button" class="success" style="flex:1" id="bfAdd">➕ जोडा</button><button type="button" class="ba" id="bfCredPdf">📋 उधारी PDF</button><button type="button" id="bfOk">बंद</button></div>`, {
            onAfterRender: (card) => {
                if (!card)
                    return;
                const g = (id) => (card.querySelector(`#${id}`)?.value || "").trim();
                const fileInp = card.querySelector("#bfFile");
                if (autoOpenImport && fileInp && !prefill && !statusMsg) {
                    autoOpenImport = false;
                    fileInp.click();
                }
                card.querySelector("#bfK")?.addEventListener("change", () => {
                    const fl = card.querySelector("#bfF");
                    if (fl)
                        fl.value = g("bfK") === "capital" ? "Cap-01" : nextC;
                });
                card.querySelector("#bfN")?.addEventListener("blur", () => {
                    const nm = g("bfN").toLowerCase();
                    if (!nm)
                        return;
                    const prev = list.find((x) => (x.personName || "").toLowerCase() === nm && x.folio);
                    const fl = card.querySelector("#bfF");
                    if (prev && fl)
                        fl.value = prev.folio;
                });
                fileInp?.addEventListener("change", async () => {
                    const f = fileInp.files?.[0];
                    if (!f)
                        return;
                    const stEl = card.querySelector("#bfSt");
                    const setSt = (m) => { if (stEl)
                        stEl.textContent = m; };
                    try {
                        const rawText = await extractTextFromFileSmart(f, setSt);
                        const multi = parseBulkStatementRows(rawText);
                        if (multi.length >= 2) {
                            bulkRows = multi;
                            renderModal(undefined, `✅ स्टेटमेंटमधून ${multi.length} व्यवहार ओळखले — टिक तपासून 'निवडलेले सर्व जोडा' दाबा.`);
                            return;
                        }
                        bulkRows = [];
                        const parsed = parseFundingReceiptText(rawText);
                        const okMsg = parsed.amount > 0
                            ? `✅ ओळखले: ₹${inr(parsed.amount)} • ${parsed.mode}${parsed.personName ? ` • ${parsed.personName}` : ""}${parsed.refNo ? ` • Ref:${parsed.refNo}` : ""} (तपासून जोडा)`
                            : "⚠️ रक्कम स्पष्ट सापडली नाही — कृपया तपशील तपासून मॅन्युअली भरा.";
                        renderModal(parsed, okMsg);
                    }
                    catch (err) {
                        setSt(`❌ स्कॅन त्रुटी: ${String(err?.message || err || "पुन्हा प्रयत्न करा")}`);
                    }
                });
                on(card.querySelector("#bfX"), () => { closeModal("bookFundModal"); onDone(); });
                on(card.querySelector("#bfOk"), () => { closeModal("bookFundModal"); onDone(); });
                on(card.querySelector("#bfClrBlk"), () => { bulkRows = []; renderModal(); });
                on(card.querySelector("#bfImpAll"), () => {
                    const idxs = [...card.querySelectorAll("[data-bidx]:checked")].map((el) => Number(el.getAttribute("data-bidx")));
                    if (!idxs.length) {
                        showToast("किमान १ व्यवहार निवडा.", "err");
                        return;
                    }
                    const cur = jGet(K_FUND, []);
                    let cIdx = new Set(cur.filter((f) => licKey(f) === k && f.kind !== "capital").map((f) => (f.personName || f.folio || f.id).toLowerCase())).size;
                    for (const i of idxs) {
                        const br = bulkRows[i];
                        if (!br || br.amount <= 0)
                            continue;
                        const prev = cur.find((x) => licKey(x) === k && (x.personName || "").toLowerCase() === br.personName.toLowerCase() && x.folio);
                        const fl = prev?.folio || `C-${String(++cIdx).padStart(2, "0")}`;
                        const modeTxt = `${MODE_LBL[br.mode]}${br.refNo ? ` • ${br.refNo}` : ""}`;
                        const part = br.kind === "udhari_repay" ? `व्यवसाय उधारी परतफेड - ${br.personName} (${modeTxt})` : `व्यवसाय उधारी - ${br.personName} (${modeTxt})`;
                        cur.push({ id: `f_${crypto.randomUUID().slice(0, 8)}`, licenseNo: k === NO_LIC ? "" : k, kind: br.kind, date: br.date, personName: br.personName, mode: br.mode, refNo: br.refNo, particulars: part, folio: fl, amount: br.amount });
                    }
                    jSet(K_FUND, cur);
                    bulkRows = [];
                    void pushFundsToCloud();
                    showToast(`${idxs.length} व्यवहार रोकड वहीत जोडले व सिंक सुरू`, "ok");
                    renderModal();
                });
                on(card.querySelector("#bfCredPdf"), () => { closeModal("bookFundModal"); printBook("creditors", [], k === NO_LIC ? "" : k); });
                card.querySelectorAll("[data-fdel]").forEach((b) => b.addEventListener("click", () => {
                    const id = b.getAttribute("data-fdel") || "";
                    jSet(K_FUND, jGet(K_FUND, []).filter((x) => x.id !== id));
                    void pushFundsToCloud();
                    renderModal();
                }));
                on(card.querySelector("#bfAdd"), () => {
                    const amt = Number(g("bfA")) || 0, pName = g("bfN"), kind = (g("bfK") || "udhari"), pMode = (g("bfM") || "Bank"), refNo = g("bfR");
                    if (amt <= 0 || !pName) {
                        showToast("व्यक्तीचे नाव आणि रक्कम आवश्यक आहे.", "err");
                        return;
                    }
                    const modeTxt = `${MODE_LBL[pMode]}${refNo ? ` • ${refNo}` : ""}`;
                    const part = kind === "capital" ? `स्वतःचे भांडवल - ${pName} (${modeTxt})` : kind === "udhari" ? `व्यवसाय उधारी - ${pName} (${modeTxt})` : `व्यवसाय उधारी परतफेड - ${pName} (${modeTxt})`;
                    const cur = jGet(K_FUND, []);
                    cur.push({ id: `f_${crypto.randomUUID().slice(0, 8)}`, licenseNo: k === NO_LIC ? "" : k, kind, date: g("bfD"), personName: pName, mode: pMode, refNo, particulars: part, folio: g("bfF") || (kind === "capital" ? "Cap-01" : nextC), amount: amt });
                    jSet(K_FUND, cur);
                    void pushFundsToCloud();
                    showToast("रोकड वहीत भांडवल / उधारी जोडली", "ok");
                    renderModal();
                });
            },
        });
    };
    renderModal();
}
function openBulkLicAssign(sel, onDone) {
    if (!sel.length) {
        showToast("आधी किमान १ ग्राहक निवडा.", "err");
        return;
    }
    const allLics = [...new Set(getAllRows().map((x) => normLic(x.licenseNo)).filter(Boolean))];
    openModal("bookBulkLicModal", `<div class="row-between" style="margin-bottom:7px"><strong>🪪 Bulk परवाना लावा (${sel.length} ग्राहक)</strong><button type="button" class="xs" id="blX">✕</button></div><div style="font-size:.7rem;color:#94a3b8;margin-bottom:8px">निवडलेल्या सर्व <b>${sel.length}</b> ग्राहकांना खालील परवाना क्र. एकाच वेळी लागेल.</div><datalist id="bkBulkDL">${allLics.map((l) => `<option value="${esc(l)}"></option>`).join("")}</datalist><div class="field-group"><label>परवाना क्र. (Licence No.)</label><input id="blInp" list="bkBulkDL" placeholder="उदा. ML-2025-001" value="${esc(licFilter && licFilter !== NO_LIC ? licFilter : "")}" /></div><div class="row" style="gap:8px;margin-top:8px"><button type="button" class="success" style="flex:1" id="blSv">💾 सर्वांना लावा</button><button type="button" id="blNo">रद्द करा</button></div>`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            on(card.querySelector("#blX"), () => closeModal("bookBulkLicModal"));
            on(card.querySelector("#blNo"), () => closeModal("bookBulkLicModal"));
            on(card.querySelector("#blSv"), () => {
                const lic = normLic(card.querySelector("#blInp")?.value);
                if (!lic) {
                    showToast("कृपया परवाना क्र. टाका.", "err");
                    return;
                }
                const ov = jGet(K_OVR, {});
                for (const r of sel)
                    ov[r.id] = { ...(ov[r.id] || {}), licenseNo: lic };
                jSet(K_OVR, ov);
                rowsCache = null;
                closeModal("bookBulkLicModal");
                showToast(`${sel.length} ग्राहकांना ${lic} लावला`, "ok");
                onDone();
            });
        },
    });
}
function openEditor(row, onDone) {
    const isNew = !row, allLics = [...new Set(getAllRows().map((x) => normLic(x.licenseNo)).filter(Boolean))];
    const r = row || {
        id: `m_${crypto.randomUUID().slice(0, 8)}`, source: "manual", licenseNo: licFilter && licFilter !== NO_LIC ? licFilter : getBaseCfg().licenseNo,
        name: "", address: "", mobile: "", loanDate: getIstTodayIso(0), amount: 0, ratePa: 12, repayDate: "",
        repayPrincipal: 0, repayInterest: 0, cashBookPageOut: "1", cashBookPageIn: "", ledgerFolio: "", formNo: "",
        businessType: "Non-Agriculture", loanType: "Un-Secured", maturityDate: "", securityDetails: "Nil (Un-Secured)",
        promissoryNoteNo: "", documentsParticulars: "Demand Promissory Note", billOfExchangeNo: "-", specialCondition: "Repayable on demand", otherInfo: "",
    };
    const inp = (id, lbl, val, type = "text", list = "") => `<div class="field-group"><label>${lbl}</label><input type="${type}" id="${id}" value="${esc(String(val ?? ""))}"${list ? ` list="${list}"` : ""} /></div>`;
    openModal("bookRowEditModal", `<div class="row-between" style="margin-bottom:7px"><strong>${isNew ? "➕ नवीन नोंद" : `✏️ ${esc(r.name)}`}</strong><button type="button" class="xs" id="brX">✕</button></div><datalist id="bkLicDL">${allLics.map((l) => `<option value="${esc(l)}"></option>`).join("")}</datalist><div class="grid-2">${inp("brName", "ग्राहकाचे नाव", r.name)}${inp("brLic", "🪪 परवाना क्र.", r.licenseNo, "text", "bkLicDL")}</div><div class="grid-2">${inp("brLD", "कर्ज / PN तारीख", r.loanDate, "date")}${inp("brAmt", "उधार रक्कम (₹)", r.amount, "number")}</div>${inp("brAddr", "पत्ता", r.address)}<div class="grid-3">${inp("brRt", "व्याज (% p.a.)", r.ratePa, "number")}${inp("brRP", "जमा मुद्दल (₹)", r.repayPrincipal, "number")}${inp("brRI", "जमा व्याज (₹)", r.repayInterest, "number")}</div><div class="grid-2">${inp("brRD", "जमा तारीख", r.repayDate, "date")}${inp("brFo", "खाते क्र. (Folio)", r.ledgerFolio)}</div><div class="grid-2">${inp("brPO", "मेलपान उधार", r.cashBookPageOut)}${inp("brPI", "मेलपान जमा", r.cashBookPageIn)}</div><div class="grid-2">${inp("brFn", "Form 10 क्र.", r.formNo)}${inp("brPn", "PN No.", r.promissoryNoteNo)}</div><div class="grid-2"><div class="field-group"><label>व्यवसाय</label><select id="brBz"><option value="Non-Agriculture" ${r.businessType === "Non-Agriculture" ? "selected" : ""}>Non-Agriculture</option><option value="Agriculture" ${r.businessType === "Agriculture" ? "selected" : ""}>Agriculture</option></select></div><div class="field-group"><label>कर्ज प्रकार</label><select id="brLt"><option value="Un-Secured" ${r.loanType === "Un-Secured" ? "selected" : ""}>Un-Secured</option><option value="Secured" ${r.loanType === "Secured" ? "selected" : ""}>Secured</option></select></div></div><div class="grid-2">${inp("brMt", "Maturity Date", r.maturityDate, "date")}${inp("brBe", "Bill of Exchange", r.billOfExchangeNo)}</div>${inp("brSc", "Security", r.securityDetails)}${inp("brDc", "Documents", r.documentsParticulars)}${inp("brCn", "Condition", r.specialCondition)}<div class="row" style="gap:8px;margin-top:8px"><button type="button" class="success" style="flex:1" id="brSv">💾 सेव्ह करा</button><button type="button" id="brNo">रद्द करा</button></div>`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            const g = (id) => (card.querySelector(`#${id}`)?.value || "").trim();
            on(card.querySelector("#brX"), () => closeModal("bookRowEditModal"));
            on(card.querySelector("#brNo"), () => closeModal("bookRowEditModal"));
            on(card.querySelector("#brSv"), () => {
                if (!g("brName")) {
                    showToast("ग्राहकाचे नाव आवश्यक आहे.", "err");
                    return;
                }
                const u = { ...r, name: g("brName"), licenseNo: normLic(g("brLic")), address: g("brAddr"), loanDate: g("brLD"), amount: Number(g("brAmt")) || 0, ratePa: Number(g("brRt")) || 12, repayPrincipal: Number(g("brRP")) || 0, repayInterest: Number(g("brRI")) || 0, repayDate: g("brRD"), cashBookPageOut: g("brPO"), cashBookPageIn: g("brPI"), ledgerFolio: g("brFo"), formNo: g("brFn"), businessType: g("brBz") === "Agriculture" ? "Agriculture" : "Non-Agriculture", loanType: g("brLt") === "Secured" ? "Secured" : "Un-Secured", promissoryNoteNo: g("brPn"), maturityDate: g("brMt"), securityDetails: g("brSc"), documentsParticulars: g("brDc"), billOfExchangeNo: g("brBe"), specialCondition: g("brCn") };
                if (isNew) {
                    const ms = jGet(K_MAN, []);
                    ms.push(u);
                    jSet(K_MAN, ms);
                    selIds.add(u.id);
                }
                else {
                    const ov = jGet(K_OVR, {});
                    ov[u.id] = u;
                    jSet(K_OVR, ov);
                }
                rowsCache = null;
                closeModal("bookRowEditModal");
                showToast("वहीची नोंद सेव्ह झाली", "ok");
                onDone();
            });
        },
    });
}
function renderBooks() {
    if (!document.getElementById("books-pro-css")) {
        const st = document.createElement("style");
        st.id = "books-pro-css";
        st.textContent = BOOKS_CSS;
        document.head.appendChild(st);
    }
    let sh = document.getElementById("bkW");
    const prevScroll = sh?.querySelector(".bb")?.scrollTop || 0;
    if (!sh) {
        sh = document.createElement("div");
        sh.id = "bkW";
        document.body.appendChild(sh);
    }
    const all = getAllRows(), ql = qStr.trim().toLowerCase();
    const dateScoped = all.filter((r) => (!dFrom || !r.loanDate || r.loanDate >= dFrom) && (!dTo || !r.loanDate || r.loanDate <= dTo));
    const groups = getLicGroups(dateScoped);
    if (licFilter && !groups.some(([k]) => k === licFilter))
        licFilter = "";
    const activeLicKey = licFilter && licFilter !== NO_LIC ? licFilter : "";
    const cfg = getLicCfg(activeLicKey), alerts = getExpiryAlerts();
    const vis = dateScoped.filter((r) => (!licFilter || licKey(r) === licFilter) && (!ql || `${r.name} ${r.licenseNo} ${r.loanDate} ${r.promissoryNoteNo} ${r.ledgerFolio}`.toLowerCase().includes(ql)));
    const sel = vis.filter((r) => selIds.has(r.id));
    const ds = dailyBalance(sel, cfg.openingBalance), inv = ds.length ? ds[ds.length - 1].bal : cfg.openingBalance;
    const tAdv = sel.reduce((s, r) => s + (Number(r.amount) || 0), 0), tRep = sel.reduce((s, r) => s + (Number(r.repayPrincipal) || 0), 0);
    const licBar = `<div class="blw"><button type="button" class="lp ${!licFilter ? "a" : ""}" data-lf="">📋 सर्व (${dateScoped.length})</button>${groups.map(([k, rs]) => `<button type="button" class="lp ${licFilter === k ? "a" : ""}" data-lf="${esc(k)}">${k === NO_LIC ? "⚠️" : "🪪"} ${esc(licLbl(k))} (${rs.length})</button>`).join("")}</div>`;
    const alertHtml = alerts.map((a) => `<div class="bal ${a.days <= 0 ? "ex" : "wn"}" data-al="${esc(a.lic)}"><span>${a.days <= 0 ? `🚨 मुदत संपली: ${esc(a.lic)}` : `⏳ नूतनीकरण (${a.days} दि.): ${esc(a.lic)}`}</span><span>${esc(dmy(a.exp))} ›</span></div>`).join("");
    sh.innerHTML = `<div class="bh"><button type="button" class="bn bg" id="bkX">‹ मागे</button><strong style="font-size:.9rem">📚 वैधानिक वह्या (केसेस)</strong><div style="display:flex;gap:4px"><button type="button" class="bn bg" id="bkC" style="background:${mode === "color" ? "#db2777" : "rgba(255,255,255,.07)"};color:#fff">🎨 Color</button><button type="button" class="bn bg" id="bkB" style="background:${mode === "bw" ? "#f8fafc" : "rgba(255,255,255,.07)"};color:${mode === "bw" ? "#0a0c10" : "#cbd5e1"}">⬛ B&W</button></div></div>
<div class="bt"><button type="button" class="btt ${tab === "cash" ? "a" : ""}" data-bt="cash">📒 Cash (F6)</button><button type="button" class="btt ${tab === "ledger" ? "a" : ""}" data-bt="ledger">📖 Ledger (F9)</button><button type="button" class="btt ${tab === "balance" ? "a" : ""}" data-bt="balance">⚖️ Balance (F13)</button><button type="button" class="btt ${tab === "form10" ? "a" : ""}" data-bt="form10">📄 Form 10</button></div>
<div class="bb">${alertHtml}${licBar}<details class="bc"><summary style="cursor:pointer;font-size:.73rem;font-weight:700;color:#93c5fd">⚙️ प्रोफाइल, मागील शिल्लक व मुदत — ${activeLicKey ? `🪪 ${esc(activeLicKey)}` : esc(cfg.licenseNo || "डीफॉल्ट")}</summary><div class="grid-2" style="margin-top:6px"><div class="field-group"><label>Money-lender नाव</label><input id="bkLN" value="${esc(cfg.lenderName)}" /></div><div class="field-group"><label>परवाना क्र.</label><input id="bkLC" value="${esc(activeLicKey || cfg.licenseNo)}" ${activeLicKey ? "readonly" : ""} /></div></div><div class="field-group"><label>पत्ता</label><input id="bkLA" value="${esc(cfg.lenderAddress)}" /></div><div class="grid-3"><div class="field-group"><label>मागील शिल्लक (₹)</label><input type="number" id="bkOB" value="${cfg.openingBalance}" /></div><div class="field-group"><label>मेलपान सुरुवात</label><input type="number" id="bkSP" value="${cfg.startPageNo}" /></div><div class="field-group"><label>मुदत तारीख</label><input type="date" id="bkEX" value="${esc(cfg.expiryDate)}" /></div></div><button type="button" class="success xs" id="bkSC" style="width:100%">💾 ${activeLicKey ? `${esc(activeLicKey)} प्रोफाइल` : "प्रोफाइल"} सेव्ह करा</button></details>
<div class="bc" style="display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap"><div style="font-size:.72rem">निवडलेले: <b style="color:#34d399">${sel.length}/${vis.length}</b>${licFilter ? ` • <span style="color:#7dd3fc">${esc(licLbl(licFilter))}</span>` : ""}<div style="font-size:.65rem;color:#94a3b8;margin-top:2px">उधार: <b style="color:#fff">₹${inr(tAdv)}</b> • जमा: <b style="color:#34d399">₹${inr(tRep)}</b> • बाकी: <b style="color:#60a5fa">₹${inr(inv)}</b></div></div><div style="display:flex;gap:4px;flex-wrap:wrap"><button type="button" class="bn bp" id="bkFnd">💰 भांडवल/उधारी</button><button type="button" class="bn bw" id="bkBlk">🪪 लावा</button><button type="button" class="bn ba" id="bkAdd">➕ नोंद</button><button type="button" class="bn ba" id="bkAud">📦 Audit</button><button type="button" class="bn bpr" id="bkPr">🖨️ PDF (${sel.length})</button></div></div>
${tab === "cash" ? (() => { const fds = getFundRows(activeLicKey || cfg.licenseNo); const cp = fds.filter((x) => x.kind === "capital").reduce((s, x) => s + (Number(x.amount) || 0), 0); const ud = Math.max(0, fds.filter((x) => x.kind === "udhari").reduce((s, x) => s + (Number(x.amount) || 0), 0) - fds.filter((x) => x.kind === "udhari_repay").reduce((s, x) => s + (Number(x.amount) || 0), 0)); return `<div class="bc" style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;border-color:rgba(16,185,129,.35);background:rgba(16,185,129,.07)"><div style="font-size:.7rem"><b>💰 व्यवसाय भांडवल व उधारी</b><div style="font-size:.63rem;color:#94a3b8;margin-top:2px">भांडवल: <b style="color:#fff">₹${inr(cp)}</b> • उधारी: <b style="color:#34d399">₹${inr(ud)}</b> • नोंदी: <b>${fds.length}</b></div></div><div style="display:flex;gap:5px"><button type="button" class="bn bp" id="bkFnd2">➕ नाव जोडा</button><button type="button" class="bn ba" id="bkImp">📷 Smart PDF</button><button type="button" class="bn bw" id="bkCred">📋 उधारी वही</button><button type="button" class="bn bg" id="bkBS">📊 ताळेबंद</button></div></div>`; })() : ""}
<div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-bottom:5px"><input type="date" id="bkDF" class="bi" value="${esc(dFrom)}" /><input type="date" id="bkDT" class="bi" value="${esc(dTo)}" /></div>
<div style="display:flex;gap:5px;align-items:center;margin-bottom:7px"><input id="bkQ" class="bi" value="${esc(qStr)}" placeholder="🔍 नाव, परवाना क्र., तारीख शोधा..." style="flex:1;min-width:0;border-radius:999px;padding:6px 10px;color:#fff" /><button type="button" class="bn bg" id="bkAll">सर्व</button><button type="button" class="bn bg" id="bkNon">काढा</button></div>
${vis.length ? vis.map((r) => { const s = selIds.has(r.id), rl = normLic(r.licenseNo); return `<div class="br ${s ? "s" : ""}"><input type="checkbox" class="bk" data-bkc="${esc(r.id)}" ${s ? "checked" : ""} /><div style="flex:1;min-width:0"><div style="font-size:.8rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.name)}<span class="bl ${rl ? "" : "bl0"}">${rl ? `🪪 ${esc(rl)}` : "⚠️ परवाना नाही"}</span></div><div style="font-size:.63rem;color:#94a3b8">📅 ${esc(dmy(r.loanDate) || "-")} • उधार: <b style="color:#fff">₹${inr(r.amount)}</b>${r.repayPrincipal ? ` • जमा: <b style="color:#34d399">₹${inr(r.repayPrincipal)}</b>` : ""} • क्र:${esc(r.ledgerFolio)} • पान:${esc(r.cashBookPageOut || "1")}</div></div><button type="button" class="bn bp" data-bkp="${esc(r.id)}">📄 PDF</button><button type="button" class="bn bg" data-bke="${esc(r.id)}">✏️</button></div>`; }).join("") : `<div style="text-align:center;color:#94a3b8;padding:20px;font-size:.76rem">कोणतीही केस नोंद नाही.</div>`}</div>`;
    const bb = sh.querySelector(".bb");
    if (bb && prevScroll > 0)
        bb.scrollTop = prevScroll;
    on(sh.querySelector("#bkX"), () => sh?.remove());
    on(sh.querySelector("#bkC"), () => { mode = "color"; renderBooks(); });
    on(sh.querySelector("#bkB"), () => { mode = "bw"; renderBooks(); });
    sh.querySelectorAll("[data-bt]").forEach((b) => b.addEventListener("click", () => { tab = b.getAttribute("data-bt"); renderBooks(); }));
    sh.querySelectorAll("[data-lf]").forEach((b) => b.addEventListener("click", () => { licFilter = b.getAttribute("data-lf") || ""; renderBooks(); }));
    sh.querySelectorAll("[data-al]").forEach((b) => b.addEventListener("click", () => { licFilter = b.getAttribute("data-al") || ""; renderBooks(); }));
    on(sh.querySelector("#bkSC"), () => {
        const g = (id) => (sh?.querySelector(`#${id}`)?.value || "").trim();
        const rec = { lenderName: g("bkLN"), lenderAddress: g("bkLA"), licenseNo: normLic(activeLicKey || g("bkLC")), openingBalance: Number(g("bkOB")) || 0, startPageNo: Math.max(1, Number(g("bkSP")) || 1), expiryDate: g("bkEX") };
        if (activeLicKey) {
            const lm = jGet(K_LCFG, {});
            lm[activeLicKey] = rec;
            jSet(K_LCFG, lm);
        }
        else {
            jSet(K_CFG, rec);
            if (rec.licenseNo) {
                const lm = jGet(K_LCFG, {});
                lm[rec.licenseNo] = rec;
                jSet(K_LCFG, lm);
            }
        }
        rowsCache = null;
        showToast("प्रोफाइल सेव्ह झाले", "ok");
        renderBooks();
    });
    on(sh.querySelector("#bkFnd"), () => openFundingModal(activeLicKey || cfg.licenseNo, renderBooks));
    on(sh.querySelector("#bkFnd2"), () => openFundingModal(activeLicKey || cfg.licenseNo, renderBooks));
    on(sh.querySelector("#bkImp"), () => openFundingModal(activeLicKey || cfg.licenseNo, renderBooks, true));
    on(sh.querySelector("#bkCred"), () => printBook("creditors", [], activeLicKey || cfg.licenseNo));
    on(sh.querySelector("#bkBS"), () => { if (licFilter)
        printBook("bsheet", sel, activeLicKey);
    else
        openLicensePrintPicker("bsheet", dateScoped); });
    on(sh.querySelector("#bkBlk"), () => openBulkLicAssign(sel, renderBooks));
    on(sh.querySelector("#bkAdd"), () => openEditor(null, renderBooks));
    on(sh.querySelector("#bkAud"), () => { if (licFilter)
        printBook("audit", sel, activeLicKey);
    else
        openLicensePrintPicker("audit", dateScoped); });
    on(sh.querySelector("#bkPr"), () => { if (licFilter)
        printBook(tab, sel, activeLicKey);
    else
        openLicensePrintPicker(tab, dateScoped); });
    on(sh.querySelector("#bkAll"), () => { vis.forEach((r) => selIds.add(r.id)); renderBooks(); });
    on(sh.querySelector("#bkNon"), () => { vis.forEach((r) => selIds.delete(r.id)); renderBooks(); });
    sh.querySelector("#bkDF")?.addEventListener("change", (e) => { dFrom = e.target.value; renderBooks(); });
    sh.querySelector("#bkDT")?.addEventListener("change", (e) => { dTo = e.target.value; renderBooks(); });
    const qi = sh.querySelector("#bkQ");
    qi?.addEventListener("input", () => {
        qStr = qi.value;
        if (searchTimer)
            window.clearTimeout(searchTimer);
        searchTimer = window.setTimeout(() => { renderBooks(); const el = document.querySelector("#bkQ"); if (el) {
            el.focus();
            el.setSelectionRange(el.value.length, el.value.length);
        } }, 120);
    });
    sh.querySelectorAll("[data-bkc]").forEach((c) => c.addEventListener("change", () => { const id = c.getAttribute("data-bkc") || ""; if (c.checked)
        selIds.add(id);
    else
        selIds.delete(id); renderBooks(); }));
    sh.querySelectorAll("[data-bkp]").forEach((b) => b.addEventListener("click", () => { const f = all.find((x) => x.id === b.getAttribute("data-bkp")); if (f)
        printBook(tab, [f], normLic(f.licenseNo)); }));
    sh.querySelectorAll("[data-bke]").forEach((b) => b.addEventListener("click", () => { const f = all.find((x) => x.id === b.getAttribute("data-bke")); if (f)
        openEditor(f, renderBooks); }));
}
export function openStatutoryBooksWorkspace(cases = [], initialTab = "balance") {
    casesRef = cases.filter((c) => !c.duplicateOf && !c.userClosed);
    rowsCache = null;
    tab = initialTab;
    renderBooks();
    if (!cloudSyncedOnce) {
        cloudSyncedOnce = true;
        void pullFundsFromCloud(() => { if (document.getElementById("bkW"))
            renderBooks(); });
    }
}
