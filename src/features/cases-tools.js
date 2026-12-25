import { toPaise, formatPaiseInr, getIstTodayIso } from "../core/ledger-v16.js";
import { CASE_TYPE_LABELS, recoverableExpenses, saveCourtCase, computeCaseInterestTillDatePaise } from "../data/cases-repo.js";
import { esc, fmtDateShort, showToast, openWhatsApp, openModal, closeModal, printPureWhiteA4 } from "../ui/dom-utils.js";
function diffDaysFromToday(iso) {
    const s = String(iso || "").trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s))
        return null;
    const t = new Date(`${getIstTodayIso(0)}T00:00:00Z`).getTime();
    const d = new Date(`${s}T00:00:00Z`).getTime();
    if (!Number.isFinite(t) || !Number.isFinite(d))
        return null;
    return Math.round((d - t) / 86_400_000);
}
function extractVcUrl(c) {
    const hay = `${c.judgeName || ""} ${c.courtName || ""} ${c.notes || ""}`;
    const m = hay.match(/(?:https?:\/\/)?(meet\.google\.com\/[a-z0-9-]+|zoom\.us\/j\/\d+[^\s]*)/i);
    if (!m || !m[1])
        return null;
    return `https://${m[1].replace(/[.,;)\]]+$/, "")}`;
}
function sortActiveCases(list) {
    return [...list].sort((a, b) => {
        const da = a.nextHearingDate || "9999-12-31";
        const db = b.nextHearingDate || "9999-12-31";
        if (da !== db)
            return da.localeCompare(db);
        return a.borrowerName.localeCompare(b.borrowerName);
    });
}
function sortClosedCases(list) {
    return [...list].sort((a, b) => {
        const da = a.nextHearingDate || "0000-00-00";
        const db = b.nextHearingDate || "0000-00-00";
        if (da !== db)
            return db.localeCompare(da);
        return a.borrowerName.localeCompare(b.borrowerName);
    });
}
export function downloadCasesCsv(list) {
    if (!list.length) {
        showToast("निर्यात करण्यासाठी कोणतीही केस नाही.", "err");
        return;
    }
    const ordered = [...sortActiveCases(list.filter((c) => c.status === "active")), ...sortClosedCases(list.filter((c) => c.status !== "active"))];
    const cell = (v) => {
        const s = String(v ?? "").replace(/"/g, '""');
        const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
        return `"${safe}"`;
    };
    const header = ["Status", "Borrower / Party", "Mobile", "Case Type", "Case No", "CNR", "Court", "Judge / VC", "Stage / Disposal", "Next / Decision Date", "Claim (INR)", "Expenses (INR)", "Recovered (INR)", "Advocate"].map(cell).join(",");
    const lines = ordered.map((c) => [
        c.status === "active" ? "ACTIVE" : "CLOSED",
        c.borrowerName, c.mobile || "", CASE_TYPE_LABELS[c.caseType] || c.caseType,
        c.caseNo || "", c.cnr || "", c.courtName || "", c.judgeName || "",
        c.stage, c.nextHearingDate || "", c.claimAmount, c.expensesTotal, c.recoveredTotal, c.advocateName || ""
    ].map(cell).join(","));
    const blob = new Blob(["\uFEFF" + [header, ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `court-cases-${getIstTodayIso(0)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    showToast("📊 Excel/CSV फाईल डाऊनलोड झाली.", "ok");
}
export function downloadHearingsIcs(list) {
    const upcoming = sortActiveCases(list.filter((c) => {
        if (c.duplicateOf || c.userClosed || c.status !== "active" || !c.nextHearingDate)
            return false;
        const d = diffDaysFromToday(c.nextHearingDate);
        return d !== null && d >= 0;
    }));
    if (!upcoming.length) {
        showToast("कॅलेंडरसाठी कोणत्याही आगामी सुनावण्या नाहीत.", "err");
        return;
    }
    const escIcs = (s) => s.replace(/\r/g, "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
    const events = upcoming.map((c) => {
        const ymd = (c.nextHearingDate || "").replace(/-/g, "");
        const vc = extractVcUrl(c);
        const desc = `CNR: ${c.cnr || "-"}\nCase No: ${c.caseNo || "-"}\nCourt: ${c.courtName || "-"}\nStage: ${c.stage}${vc ? `\nVC: ${vc}` : ""}`;
        return [
            "BEGIN:VEVENT",
            `UID:vyaj-case-${c.id}-${ymd}@vyaj-aap`,
            `DTSTART;VALUE=DATE:${ymd}`,
            `SUMMARY:${escIcs(`⚖️ ${c.borrowerName} (${c.caseNo || c.cnr || "Court"})`)}`,
            `LOCATION:${escIcs(c.courtName || "")}`,
            `DESCRIPTION:${escIcs(desc)}`,
            ...[15, 10, 4].flatMap(hours => [
                "BEGIN:VALARM", `TRIGGER:-PT${hours}H`, "ACTION:DISPLAY",
                `DESCRIPTION:${escIcs("उद्या सुनावणी · " + c.borrowerName)}`, "END:VALARM"
            ]),
            "END:VEVENT"
        ].join("\r\n");
    }).join("\r\n");
    const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Vyaj Infinity X//Court Cases OS//MR", events, "END:VCALENDAR"].join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `court-hearings-${getIstTodayIso(0)}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    showToast(`📆 ${upcoming.length} सुनावण्या कॅलेंडर (.ics) मध्ये डाऊनलोड झाल्या.`, "ok");
}
export function openInterestTillDateModal(c) {
    const lm = c.legalMeta || {};
    const initRate = c.courtInterestPct || lm.claimedInterestPct || 18;
    const initStart = c.courtInterestStartDate || c.filingDate || c.loanDate || getIstTodayIso(0);
    openModal("caseCalcTillDateModal", `
<div class="modal-head"><h3>🧮 BigInt व्याज कॅल्क्युलेटर (Calculate Till Date)</h3><button type="button" class="sm" id="ctdClose">✕</button></div><div class="meta-box" style="font-size:.7rem;margin-bottom:7px">
मुद्दल: <strong>${esc(formatPaiseInr(toPaise(c.decreePrincipal || c.claimAmount || 0)))}</strong> • मागणी दर: <strong>${esc(lm.claimedInterestPct || 18)}%</strong> • कोर्ट मंजूर दर: <strong>${c.courtInterestPct ? `${esc(c.courtInterestPct)}%` : "Pending"}</strong></div><div class="grid-2" style="gap:6px"><div class="field-group"><label>मुद्दल (₹)</label><input type="number" id="ctdPrin" value="${esc(c.decreePrincipal || c.claimAmount || 0)}" /></div><div class="field-group"><label>वार्षिक दर (% p.a.)</label><input type="number" step="0.25" id="ctdRate" value="${esc(initRate)}" /></div><div class="field-group"><label>सुरू दिनांक</label><input type="date" id="ctdStart" value="${esc(initStart)}" /></div><div class="field-group"><label>अंतिम दिनांक (Till Date)</label><input type="date" id="ctdTill" value="${esc(getIstTodayIso(0))}" /></div></div><label style="display:flex;align-items:center;gap:6px;font-size:.72rem;margin:6px 0"><input type="checkbox" id="ctdWaive" ${lm.preSuitInterestWaived ? "checked" : ""} /> व्याज माफ / Stop Interest (₹0)</label><div id="ctdOut" class="meta-box" style="margin:8px 0;border-left:3px solid var(--ok);font-size:.76rem"></div><div class="row" style="gap:6px"><button type="button" class="primary sm" style="flex:1" id="ctdCalcBtn">🧮 हिशोब करा</button><button type="button" class="success sm" style="flex:1" id="ctdPrintBtn">🖨️ Statement PDF</button></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#ctdClose")?.addEventListener("click", () => closeModal("caseCalcTillDateModal"));
            const out = card.querySelector("#ctdOut");
            const run = () => {
                const p = Number(card.querySelector("#ctdPrin")?.value || 0);
                const r = Number(card.querySelector("#ctdRate")?.value || 0);
                const s = String(card.querySelector("#ctdStart")?.value || "");
                const e = String(card.querySelector("#ctdTill")?.value || "");
                const w = Boolean(card.querySelector("#ctdWaive")?.checked);
                const res = computeCaseInterestTillDatePaise(p, r, s, e, w);
                const expP = recoverableExpenses(c);
                const recP = toPaise(c.recoveredTotal || 0);
                const netP = res.totalPaise + expP > recP ? res.totalPaise + expP - recP : 0n;
                if (out)
                    out.innerHTML = `<div>कालावधी: <strong>${res.days} दिवस</strong> • व्याज (BigInt): <strong class="warn-text">${esc(formatPaiseInr(res.interestPaise))}</strong></div><div>एकूण (मुद्दल + व्याज + खर्च - वसुली): <strong class="err">${esc(formatPaiseInr(netP))}</strong></div>`;
                return { p, r, s, e, w, res, netP };
            };
            run();
            card.querySelector("#ctdCalcBtn")?.addEventListener("click", run);
            card.querySelector("#ctdPrintBtn")?.addEventListener("click", () => {
                const d = run();
                printPureWhiteA4(`<h2>${esc(c.borrowerName)}</h2><p>Case: ${esc(c.caseNo || "Pending")} | Court: ${esc(c.courtName || "-")}</p><table border="1" cellspacing="0" cellpadding="6" style="width:100%;border-collapse:collapse"><tr><td>Principal</td><td>${esc(formatPaiseInr(toPaise(d.p)))}</td></tr><tr><td>Period (${d.s} to ${d.e})</td><td>${d.res.days} days @ ${d.w ? "0% (Waived)" : `${d.r}% p.a.`}</td></tr><tr><td>Interest (BigInt Paise)</td><td>${esc(formatPaiseInr(d.res.interestPaise))}</td></tr><tr><td>Court/Advocate Expenses</td><td>${esc(formatPaiseInr(toPaise(c.expensesTotal || 0)))}</td></tr><tr><td>Total Recovery</td><td>${esc(formatPaiseInr(toPaise(c.recoveredTotal || 0)))}</td></tr><tr><td><strong>Net Receivable</strong></td><td><strong>${esc(formatPaiseInr(d.netP))}</strong></td></tr></table>`);
            });
        }
    });
}
export function openHearingReminderModal(c, workspaceUid, refreshWorkspace) {
    const rs = c.legalMeta?.reminderSlots || { prev10am: true, prev4pm: true, prev6pm: true, days7: false, days3: false, sameDay: true };
    openModal("caseReminderModal", `
<div class="modal-head"><h3>🔔 सुनावणी रिमाइंडर सेटिंग्ज</h3><button type="button" class="sm" id="crClose">✕</button></div><div class="meta-box" style="font-size:.71rem;margin-bottom:8px">पुढील तारीख: <strong>${c.nextHearingDate ? esc(fmtDateShort(c.nextHearingDate)) : "Pending"}</strong><div class="muted" style="margin-top:3px">तारीख बदलल्यास जुन्या तारखेचे अलर्ट आपोआप रद्द होतील आणि लॉक स्क्रीनवर संवेदनशील माहिती दिसणार नाही.</div></div><div style="display:flex;flex-direction:column;gap:6px;font-size:.74rem;margin-bottom:10px"><label><input type="checkbox" id="cr10" ${rs.prev10am !== false ? "checked" : ""} /> आदल्या दिवशी सकाळी 10:00 AM IST</label><label><input type="checkbox" id="cr16" ${rs.prev4pm !== false ? "checked" : ""} /> आदल्या दिवशी दुपारी 4:00 PM IST</label><label><input type="checkbox" id="cr18" ${rs.prev6pm !== false ? "checked" : ""} /> आदल्या दिवशी संध्याकाळी 6:00 PM IST</label><label><input type="checkbox" id="cr7d" ${rs.days7 ? "checked" : ""} /> ७ दिवस आधी (Optional)</label><label><input type="checkbox" id="cr3d" ${rs.days3 ? "checked" : ""} /> ३ दिवस आधी (Optional)</label><label><input type="checkbox" id="cr0d" ${rs.sameDay !== false ? "checked" : ""} /> सुनावणीच्या दिवशी सकाळी</label></div><button type="button" class="success sm" style="width:100%" id="crSave">💾 रिमाइंडर सेव्ह करा</button>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#crClose")?.addEventListener("click", () => closeModal("caseReminderModal"));
            card.querySelector("#crSave")?.addEventListener("click", async () => {
                const nextSlots = {
                    prev10am: Boolean(card.querySelector("#cr10")?.checked),
                    prev4pm: Boolean(card.querySelector("#cr16")?.checked),
                    prev6pm: Boolean(card.querySelector("#cr18")?.checked),
                    days7: Boolean(card.querySelector("#cr7d")?.checked),
                    days3: Boolean(card.querySelector("#cr3d")?.checked),
                    sameDay: Boolean(card.querySelector("#cr0d")?.checked)
                };
                await saveCourtCase(workspaceUid, { ...c, legalMeta: { ...(c.legalMeta || {}), reminderSlots: nextSlots }, updatedAt: new Date().toISOString() });
                closeModal("caseReminderModal");
                showToast("✅ सुनावणी रिमाइंडर स्लॉट्स सेव्ह झाले!", "ok");
                await refreshWorkspace();
            });
        }
    });
}
export function openLegalDraftGeneratorModal(c) {
    const lm = c.legalMeta || {};
    const pend = (v) => (v ? String(v) : "[PENDING — भरा]");
    const templates = [
        { id: "demand_notice", label: "१. कायदेशीर नोटीस (Demand Notice)", build: () => `LEGAL DEMAND NOTICE\nDate: ${pend(c.noticeDate)}\nTo: ${c.borrowerName}\nResidence: ${pend(lm.defendantResidenceAddr)}\nOffice: ${pend(lm.defendantOfficeAddr)}\n\nUnder instructions of ${pend(lm.plaintiffName)} (CA: ${pend(lm.constitutedAttorney)}), you are called upon to pay Rs.${(c.claimAmount || 0).toLocaleString("en-IN")}/- within 15 days from receipt of this notice.` },
        { id: "promissory_note", label: "२. वचनचिठ्ठी ड्राफ्ट (Promissory Note)", build: () => `ON DEMAND PROMISSORY NOTE\nDate: ${pend(c.loanDate)} | Amount: Rs.${(c.claimAmount || 0).toLocaleString("en-IN")}/-\nDebtor: ${c.borrowerName} (${pend(lm.defendantResidenceAddr)})\nCreditor: ${pend(lm.plaintiffName)}\nInterest: ${pend(lm.claimedInterestPct || 18)}% p.a.` },
        { id: "form10", label: "३. नमुना १० (Form No. 10)", build: () => `FORM NO. 10 — LOAN PARTICULARS\nDebtor: ${c.borrowerName}\nLoan Date: ${pend(c.loanDate)}\nPrincipal: Rs.${(c.claimAmount || 0).toLocaleString("en-IN")}/-\nLicence No.: ${pend(lm.licenseNo)}` },
        { id: "particulars", label: "४. दावा तपशील (Particulars of Claim)", build: () => `PARTICULARS OF CLAIM\nPrincipal Claim: Rs.${(c.claimAmount || 0).toLocaleString("en-IN")}/-\nPre-Suit Interest: ${lm.preSuitInterestWaived ? "Rs.0/- (Waived)" : "[PENDING]"}\nClaimed Future Interest: ${pend(lm.claimedInterestPct || 18)}% p.a. from filing\nCourt Awarded Rate: ${c.courtInterestPct ? `${c.courtInterestPct}%` : "[PENDING ORDER]"}\nCourt Fee Paid: Rs.${(c.courtFeePaid || 0).toLocaleString("en-IN")}/- (GRN: ${pend(c.challanGrn)})` },
        { id: "interest_stmt", label: "५. खाते व व्याज विवरणपत्र (Interest Statement)", build: () => `ACCOUNT & INTEREST STATEMENT\nCase: ${pend(c.caseNo)} | Party: ${c.borrowerName}\nPrincipal: Rs.${(c.claimAmount || 0).toLocaleString("en-IN")}/-\nExpenses: Rs.${(c.expensesTotal || 0).toLocaleString("en-IN")}/-\nRecovered: Rs.${(c.recoveredTotal || 0).toLocaleString("en-IN")}/-` },
        { id: "settlement", label: "६. तडजोड पत्र (Settlement Letter)", build: () => `CONSENT / SETTLEMENT TERMS\nBetween ${pend(lm.plaintiffName)} AND ${c.borrowerName}\nCase No.: ${pend(c.caseNo)} (${pend(c.courtName)})\nAgreed Settlement Amount: Rs.${(c.settlementAmount || c.claimAmount || 0).toLocaleString("en-IN")}/-` },
        { id: "receipt", label: "७. वसुली पावती (Recovery Receipt)", build: () => `RECOVERY RECEIPT\nReceived from: ${c.borrowerName}\nTotal Recovered Till Date: Rs.${(c.recoveredTotal || 0).toLocaleString("en-IN")}/-\nCase No.: ${pend(c.caseNo)}` },
        { id: "advocate_summary", label: "८. वकील संक्षिप्त अहवाल (Advocate Summary)", build: () => `ADVOCATE BRIEF — ${c.borrowerName}\nCourt: ${pend(c.courtName)} | Case No.: ${pend(c.caseNo)} | CNR: ${pend(c.cnr)}\nAdvocate: ${pend(c.advocateName)} (${pend(c.advocateMobile)})\nClaim: Rs.${(c.claimAmount || 0).toLocaleString("en-IN")}/- | Fee Paid: Rs.${(c.courtFeePaid || 0).toLocaleString("en-IN")}/-\nNext Hearing: ${pend(c.nextHearingDate)}` },
        { id: "exhibit_index", label: "९. कागदपत्रे अनुक्रमणिका (Exhibit Index)", build: () => `LIST OF EXHIBITS — ${c.borrowerName}\n${(c.courtDocs || []).map((d, i) => `${i + 1}. ${d.label || d.slot} [${d.exhibitTag || "-"}] — ${d.pageRange || `प.${d.pageNumber || 1}`}`).join("\n") || "[PENDING — कागदपत्रे जोडा]"}` },
        { id: "recovery_report", label: "१०. वसुली अहवाल (Recovery Report)", build: () => `RECOVERY & EXECUTION REPORT\nDefendant: ${c.borrowerName} | Emp ID: ${pend(lm.defendantEmpId)}\nEmployer/Garnishee: ${pend(c.garnisheeEmployer || lm.defendantOfficeAddr)}\nDecree Date: ${pend(c.decreeDate)} | Recovered: Rs.${(c.recoveredTotal || 0).toLocaleString("en-IN")}/-` },
        { id: "case_history", label: "११. संपूर्ण केस इतिहास (Case History PDF)", build: () => `COMPLETE CASE HISTORY\n${c.borrowerName} | ${pend(c.courtName)} | ${pend(c.caseNo)}\nHearings:\n${(c.hearings || []).map((h) => `- ${h.date || "Pending"}: ${h.stage} (${h.orderNote || "-"})`).join("\n") || "अजून सुनावणी नोंद नाही"}` }
    ];
    openModal("caseDraftGenModal", `
<div class="modal-head"><h3>📝 लीगल डॉक्युमेंट जनरेटर (११ ड्राफ्ट्स)</h3><button type="button" class="sm" id="dgClose">✕</button></div><div class="field-group"><label>ड्राफ्ट निवडा</label><select id="dgSel">${templates.map((t) => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join("")}</select></div><div class="field-group"><label>प्रिव्ह्यू व एडिट ([PENDING] फील्ड्स तपासा)</label><textarea id="dgTxt" rows="9" style="font-family:monospace;font-size:.72rem"></textarea></div><div class="row" style="gap:6px;flex-wrap:wrap"><button type="button" class="success sm" style="flex:1" id="dgPdf">🖨️ Export A4 PDF</button><button type="button" class="teal sm" style="flex:1" id="dgWa">📲 वकील Review (WA)</button><button type="button" class="xs" id="dgCopy">📋 Copy</button></div>
`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            const sel = card.querySelector("#dgSel");
            const txt = card.querySelector("#dgTxt");
            const sync = () => { const t = templates.find((x) => x.id === sel?.value) || templates[0]; if (txt)
                txt.value = t.build(); };
            sync();
            sel?.addEventListener("change", sync);
            card.querySelector("#dgClose")?.addEventListener("click", () => closeModal("caseDraftGenModal"));
            card.querySelector("#dgPdf")?.addEventListener("click", () => {
                const body = esc(txt?.value || "").replace(/\[PENDING[^\]]*\]/g, '<mark style="background:#fef08a;padding:1px 3px">$&</mark>').replace(/\n/g, "<br/>");
                printPureWhiteA4(`<div style="font-size:12pt;line-height:1.6">${body}</div>`);
            });
            card.querySelector("#dgWa")?.addEventListener("click", () => openWhatsApp(c.advocateMobile || "", txt?.value || ""));
            card.querySelector("#dgCopy")?.addEventListener("click", async () => { await navigator.clipboard?.writeText(txt?.value || "").catch(() => { }); showToast("📋 ड्राफ्ट कॉपी झाला!", "ok"); });
        }
    });
}
