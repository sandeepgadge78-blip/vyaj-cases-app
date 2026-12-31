import { getEffectivePrincipal, isCaseClosedOrWithdrawn, recoverableExpenses } from "../data/cases-repo.js";
import { computeOrder21Rule1Schedule } from "./decree-engine.js";
import { formatPaiseInr, getIstTodayIso, paiseToRupees, toPaise } from "../core/ledger-v16.js";
import { esc, fmtDateShort, openModal, closeModal, printPureWhiteA4, showToast } from "../ui/dom-utils.js";
const fmtInr = (v) => formatPaiseInr(toPaise(v));
const addDaysIso = (iso, days) => { const ms = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`); return Number.isFinite(ms) ? new Date(ms + days * 86400000).toISOString().slice(0, 10) : ""; };
const diffIsoDays = (aIso, bIso) => { const a = Date.parse(`${aIso.slice(0, 10)}T00:00:00Z`), b = Date.parse(`${bIso.slice(0, 10)}T00:00:00Z`); return Number.isFinite(a) && Number.isFinite(b) ? Math.floor((b - a) / 86400000) : 9999; };
export function computeLimitationAlerts(cases, todayIso = getIstTodayIso()) {
    const alerts = [];
    for (const c of cases) {
        if (!c || c.duplicateOf || isCaseClosedOrWithdrawn(c))
            continue;
        const labelNo = c.caseNo || c.cnr || "Pending";
        if (c.caseType === "ni138" && c.chequeBounceDate && !c.filingDate) {
            if (!c.noticeDate) {
                const d = addDaysIso(c.chequeBounceDate, 30), left = diffIsoDays(todayIso, d);
                if (left <= 30)
                    alerts.push({ caseId: c.id, borrowerName: c.borrowerName, caseNo: labelNo, rule: "NI Act s.138(b) — नोटीस मुदत (३० दिवस)", deadlineIso: d, daysLeft: left, severity: left <= 7 ? "critical" : "warning", detail: left < 0 ? `${Math.abs(left)} दिवस मुदत संपली!` : `${left} दिवस बाकी` });
            }
            else {
                const d = addDaysIso(c.noticeDate, 45), left = diffIsoDays(todayIso, d);
                if (left <= 30)
                    alerts.push({ caseId: c.id, borrowerName: c.borrowerName, caseNo: labelNo, rule: "NI Act s.142(1)(b) — तक्रार दाखल मुदत (४५ दिवस)", deadlineIso: d, daysLeft: left, severity: left <= 10 ? "critical" : "warning", detail: left < 0 ? `${Math.abs(left)} दिवस मुदत संपली!` : `${left} दिवस बाकी` });
            }
        }
        if ((c.caseType === "civil" || c.caseType === "summary37" || c.caseType === "notice") && c.loanDate && !c.filingDate) {
            const d = addDaysIso(c.loanDate, 1095), left = diffIsoDays(todayIso, d);
            if (left <= 180)
                alerts.push({ caseId: c.id, borrowerName: c.borrowerName, caseNo: labelNo, rule: "Limitation Act Art. 19 — दिवाणी दावा मुदत (३ वर्षे)", deadlineIso: d, daysLeft: left, severity: left <= 45 ? "critical" : "warning", detail: left < 0 ? `${Math.abs(left)} दिवस कालबाह्य!` : `${left} दिवस बाकी` });
        }
        if (c.caseType === "execution" && c.courtInterestStartDate) {
            const d = addDaysIso(c.courtInterestStartDate, 4383), left = diffIsoDays(todayIso, d);
            if (left <= 365)
                alerts.push({ caseId: c.id, borrowerName: c.borrowerName, caseNo: labelNo, rule: "Limitation Act Art. 136 — दरखास्त मुदत (१२ वर्षे)", deadlineIso: d, daysLeft: left, severity: left <= 90 ? "critical" : "warning", detail: left < 0 ? `${Math.abs(left)} दिवस मुदत संपली!` : `${left} दिवस बाकी` });
        }
    }
    return alerts.sort((a, b) => a.daysLeft - b.daysLeft);
}
export function openLimitationGuardianModal(cases) {
    const alerts = computeLimitationAlerts(cases);
    const body = alerts.length
        ? alerts.map((a) => `<div class="meta-box" style="margin-bottom:6px;padding:8px;border-left:4px solid ${a.severity === "critical" ? "#ef4444" : "#f59e0b"}"><div class="row-between"><strong>${esc(a.borrowerName)}</strong><span class="badge" style="background:${a.severity === "critical" ? "rgba(239,68,68,.2);color:#f87171" : "rgba(245,158,11,.2);color:#fbbf24"}">${esc(a.detail)}</span></div><div class="muted" style="font-size:.72rem;margin-top:2px">${esc(a.rule)}</div><div class="muted" style="font-size:.7rem">केस: ${esc(a.caseNo)} • अंतिम तारीख: <b>${esc(fmtDateShort(a.deadlineIso))}</b></div></div>`).join("")
        : `<div class="meta-box" style="padding:14px;text-align:center;color:#34d399">✅ सर्व सक्रिय केसेस कायदेशीर मुदतीच्या आत सुरक्षित आहेत!</div>`;
    openModal("limitationGuardianModal", `<div class="modal-head"><h3>⏳ Limitation Guardian (मुदत संरक्षक)</h3><button type="button" class="sm" id="lgX">✕</button></div><div class="muted" style="font-size:.72rem;margin-bottom:8px">NI Act s.138, दिवाणी दावा (३ वर्षे) आणि दरखास्त (१२ वर्षे) मुदत तपासणी</div><div style="max-height:62vh;overflow:auto">${body}</div>`, {
        onAfterRender: (card) => card?.querySelector("#lgX")?.addEventListener("click", () => closeModal("limitationGuardianModal"))
    });
}
export function openOrder21CourtSheetModal(c) {
    const principal = getEffectivePrincipal(c), costs = paiseToRupees(recoverableExpenses(c));
    const ratePct = Number(c.courtInterestPct || c.legalMeta?.claimedInterestPct || 9);
    const startDate = c.courtInterestStartDate || c.filingDate || c.loanDate || getIstTodayIso(), asOfDate = getIstTodayIso();
    const payments = [
        ...(c.ledgerEntries || []).filter((e) => e && e.kind === "recovery" && Number(e.amount) > 0 && e.date).map((e) => ({ date: e.date, amount: Number(e.amount), note: e.note || "Ledger Recovery" })),
        ...(c.salaryReceipts || []).filter((s) => s && s.status === "withdrawn" && Number(s.amount) > 0 && (s.withdrawnAt || s.depositedAt)).map((s) => ({ date: s.withdrawnAt || s.depositedAt || asOfDate, amount: Number(s.amount), note: `Salary (${s.month || ""})` }))
    ];
    const sched = computeOrder21Rule1Schedule({ principal, courtCosts: costs, ratePct, startDate, asOfDate, payments });
    const rowsHtml = sched.rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(fmtDateShort(r.date))}</td><td style="text-align:right">${r.days}</td><td style="text-align:right">${esc(fmtInr(r.accruedInterest))}</td><td style="text-align:right">${esc(fmtInr(r.payment))}</td><td style="text-align:right">${esc(fmtInr(r.towardInterest))}</td><td style="text-align:right">${esc(fmtInr(r.towardPrincipal))}</td><td style="text-align:right"><b>${esc(fmtInr(r.closingPrincipal))}</b></td></tr>`).join("");
    openModal("order21SheetModal", `<div class="modal-head"><h3>⚖️ Order XXI Rule 1 CPC हिशोब पत्रक</h3><button type="button" class="sm" id="o21X">✕</button></div><div class="meta-box" style="font-size:.73rem;margin-bottom:8px"><div><b>${esc(c.borrowerName)}</b> • ${esc(c.caseNo || c.cnr || "Pending")} • ${esc(c.courtName || "-")}</div><div class="muted" style="margin-top:3px">मुद्दल: <b>${esc(fmtInr(principal))}</b> • व्याजदर: <b>${ratePct}% p.a.</b> • खर्च: <b>${esc(fmtInr(costs))}</b></div><div style="margin-top:4px;color:#fbbf24">बाकी मुद्दल: <b>${esc(fmtInr(sched.remainingPrincipal))}</b> • बाकी व्याज: <b>${esc(fmtInr(sched.remainingInterest))}</b> • एकूण देय: <b style="color:#f87171">${esc(fmtInr(sched.netBalance))}</b></div></div><div style="max-height:46vh;overflow:auto;margin-bottom:8px"><table style="width:100%;border-collapse:collapse;font-size:.69rem"><thead><tr style="background:rgba(255,255,255,.06)"><th>#</th><th>तारीख</th><th>दिवस</th><th>व्याज</th><th>जमा</th><th>व्याजात वजा</th><th>मुद्दलात वजा</th><th>शिल्लक मुद्दल</th></tr></thead><tbody>${rowsHtml || `<tr><td colspan="8" style="text-align:center;padding:8px">नोंदी नाहीत</td></tr>`}</tbody></table></div><button type="button" class="primary sm" id="o21PrintBtn" style="width:100%">🖨️ कोर्टासाठी Pure-White A4 Calculation Sheet प्रिंट करा</button>`, {
        maxWidth: "740px",
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#o21X")?.addEventListener("click", () => closeModal("order21SheetModal"));
            card.querySelector("#o21PrintBtn")?.addEventListener("click", () => {
                printPureWhiteA4(`<style>body{font-family:sans-serif;font-size:11px;color:#000}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #334155;padding:5px 6px}th{background:#f1f5f9}</style><h2 style="margin:0 0 4px">CALCULATION SHEET (ORDER XXI RULE 1, CPC 1908)</h2><div><strong>Court:</strong> ${esc(c.courtName || "-")} | <strong>Case No / CNR:</strong> ${esc(c.caseNo || c.cnr || "-")}</div><div><strong>Party:</strong> ${esc(c.borrowerName)} | <strong>Period:</strong> ${esc(fmtDateShort(startDate))} to ${esc(fmtDateShort(asOfDate))} @ ${ratePct}% p.a.</div><table><thead><tr><th>#</th><th>Date</th><th>Days</th><th>Accrued Int.</th><th>Payment</th><th>Toward Int.</th><th>Toward Prin.</th><th>Closing Prin.</th></tr></thead><tbody>${rowsHtml}</tbody></table><div style="margin-top:10px;border:1px solid #334155;padding:8px"><strong>Remaining Principal:</strong> ${esc(fmtInr(sched.remainingPrincipal))} | <strong>Remaining Interest:</strong> ${esc(fmtInr(sched.remainingInterest))} | <strong>Recoverable Costs:</strong> ${esc(fmtInr(sched.courtCosts))} | <strong>NET BALANCE DUE: ${esc(fmtInr(sched.netBalance))}</strong></div><p style="margin-top:14px;font-size:10px">Appropriation Rule: Payments credited first towards accrued interest and balance towards principal per Order XXI Rule 1 CPC (BigInt Paise exact arithmetic).</p>`);
            });
        }
    });
}
export function openOrder21CasePickerModal(cases) {
    const active = cases.filter((c) => c && !c.duplicateOf).sort((a, b) => (a.borrowerName || "").localeCompare(b.borrowerName || ""));
    const opts = active.map((c) => `<option value="${esc(c.id)}">${esc(c.borrowerName)} (${esc(c.caseNo || c.cnr || "Pending")} • ${esc(fmtInr(getEffectivePrincipal(c)))})</option>`).join("");
    openModal("order21PickModal", `<div class="modal-head"><h3>⚖️ Order XXI Rule 1 साठी केस निवडा</h3><button type="button" class="sm" id="o21pX">✕</button></div><select id="o21pSel" style="width:100%;margin-bottom:10px"><option value="">-- केस निवडा --</option>${opts}</select><button type="button" class="primary sm" id="o21pGo" style="width:100%">📊 हिशोब पत्रक उघडा</button>`, {
        onAfterRender: (card) => {
            card?.querySelector("#o21pX")?.addEventListener("click", () => closeModal("order21PickModal"));
            card?.querySelector("#o21pGo")?.addEventListener("click", () => {
                const target = active.find((x) => x.id === card.querySelector("#o21pSel")?.value);
                if (!target) {
                    showToast("कृपया केस निवडा", "err");
                    return;
                }
                closeModal("order21PickModal");
                openOrder21CourtSheetModal(target);
            });
        }
    });
}
export function openSPenAnnotatorModal(title = "S-Pen कोर्ट नोट्स / डॉक्युमेंट मार्कअप") {
    openModal("spenAnnotatorModal", `<div class="modal-head"><h3>✍️ ${esc(title)}</h3><button type="button" class="sm" id="spX">✕</button></div><div class="row" style="gap:5px;flex-wrap:wrap;margin-bottom:6px"><button type="button" class="primary xs" data-sptool="red">🔴 लाल पेन</button><button type="button" class="xs" data-sptool="blue">🔵 निळा पेन</button><button type="button" class="xs" data-sptool="hi">🟡 हायलायटर</button><label style="font-size:.7rem;display:flex;align-items:center;gap:4px"><input type="checkbox" id="spPalmChk" /> S-Pen Only</label><button type="button" class="xs" id="spClear">🧹 साफ</button><button type="button" class="success xs" id="spSave">💾 PNG सेव्ह</button></div><canvas id="spCanvas" width="760" height="520" style="width:100%;height:56vh;background:#fff;border-radius:8px;touch-action:none;border:1px solid #475569;cursor:crosshair"></canvas>`, {
        maxWidth: "800px",
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#spX")?.addEventListener("click", () => closeModal("spenAnnotatorModal"));
            const canvas = card.querySelector("#spCanvas"), ctx = canvas?.getContext("2d");
            if (!canvas || !ctx)
                return;
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            let tool = "red", drawing = false;
            const palmChk = card.querySelector("#spPalmChk");
            card.querySelectorAll("[data-sptool]").forEach((b) => b.addEventListener("click", () => { tool = b.getAttribute("data-sptool") || "red"; card.querySelectorAll("[data-sptool]").forEach((x) => x.classList.remove("primary")); b.classList.add("primary"); }));
            const pt = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * (canvas.width / r.width), y: (e.clientY - r.top) * (canvas.height / r.height) }; };
            canvas.addEventListener("pointerdown", (e) => { if (palmChk?.checked && e.pointerType !== "pen")
                return; drawing = true; canvas.setPointerCapture(e.pointerId); const p = pt(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); });
            canvas.addEventListener("pointermove", (e) => { if (!drawing || (palmChk?.checked && e.pointerType !== "pen"))
                return; const p = pt(e), pr = e.pressure > 0 ? e.pressure : 0.5; ctx.lineCap = "round"; ctx.lineJoin = "round"; if (tool === "hi") {
                ctx.strokeStyle = "rgba(250,204,21,0.35)";
                ctx.lineWidth = 18;
            }
            else if (tool === "blue") {
                ctx.strokeStyle = "#1d4ed8";
                ctx.lineWidth = Math.max(1.5, pr * 5);
            }
            else {
                ctx.strokeStyle = "#dc2626";
                ctx.lineWidth = Math.max(1.5, pr * 5);
            } ctx.lineTo(p.x, p.y); ctx.stroke(); });
            const stop = () => { drawing = false; };
            canvas.addEventListener("pointerup", stop);
            canvas.addEventListener("pointercancel", stop);
            card.querySelector("#spClear")?.addEventListener("click", () => { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height); });
            card.querySelector("#spSave")?.addEventListener("click", () => { const a = document.createElement("a"); a.href = canvas.toDataURL("image/png"); a.download = `vyaj-spen-note-${getIstTodayIso()}.png`; a.click(); showToast("✅ S-Pen नोट PNG डाउनलोड झाली!", "ok"); });
        }
    });
}
