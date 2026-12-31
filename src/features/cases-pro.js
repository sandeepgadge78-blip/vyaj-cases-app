import { addMonthsIstClamped, formatPaiseInr, getIstTodayIso, paiseToRupees, toPaise } from "../core/ledger-v16.js";
import { saveCourtCase, deleteCourtCase, pickMasterAndSecondaryCase, mergeCourtCasePair, copyCaseDocBlobs, isRealEcourtsCnr, findDuplicateActiveCaseGroups, saveCourtCaseDocBlob, loadCourtCaseDocBlob, diffDaysFromToday, getCaseFees, getEffectivePrincipal, getCaseRecoveryAmt, getMissingCaseFields, isCaseClosedOrWithdrawn } from "../data/cases-repo.js";
import { esc, fmtDateShort, showToast, openModal, closeModal, openConfirmDialog, printPureWhiteA4 } from "../ui/dom-utils.js";
import { openLimitationGuardianModal, openOrder21CasePickerModal, openSPenAnnotatorModal } from "./legal-pro-stage4.js";
import { openMorningCourtBriefModal } from "./morning-brief.js";
const fmtInr = (v) => formatPaiseInr(toPaise(v));
const A4_CSS = "body{font-family:'Noto Sans Devanagari',Arial,sans-serif;color:#111;font-size:11px;margin:12px}h2{margin:0 0 4px;font-size:15px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #333;padding:5px 6px;text-align:left}th{background:#f1f5f9}.r{text-align:right;font-variant-numeric:tabular-nums}.tot td{font-weight:700;background:#eef2ff}";
function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("File read failed"));
        reader.onload = () => {
            const raw = String(reader.result || "");
            if (!file.type.startsWith("image/")) {
                resolve({ dataUrl: raw, mimeType: file.type || "application/pdf" });
                return;
            }
            const img = new Image();
            img.onload = () => {
                const maxW = 900, scale = img.width > maxW ? maxW / img.width : 1;
                const cv = document.createElement("canvas");
                cv.width = Math.round(img.width * scale);
                cv.height = Math.round(img.height * scale);
                cv.getContext("2d")?.drawImage(img, 0, 0, cv.width, cv.height);
                resolve({ dataUrl: cv.toDataURL("image/jpeg", 0.72), mimeType: "image/jpeg" });
            };
            img.onerror = () => resolve({ dataUrl: raw, mimeType: file.type });
            img.src = raw;
        };
        reader.readAsDataURL(file);
    });
}
export function openQuickFeesModal(uid, c, onDone) {
    const f = getCaseFees(c);
    openModal("caseQuickFeesModal", `<div class="modal-head"><h3>✏️ फी — ${esc(c.borrowerName)}</h3><button type="button" class="sm" id="qfX">✕</button></div>
<div class="field-group"><label>👨‍⚖️ वकील फी (Advocate ₹ — डीफॉल्ट ₹6,000)</label><input type="number" id="qfA" value="${f.adv}"/></div>
<div class="field-group"><label>💳 वकिलाला दिलेली फी (Paid ₹)</label><input type="number" id="qfP" value="${Number(c.advocateFeePaid || 0)}"/></div>
<div class="field-group"><label>📨 बेलिफ व्हिजिट — समन्स (₹)</label><input type="number" id="qfS" value="${f.bSum}"/></div>
<div class="field-group"><label>⚖️ बेलिफ व्हिजिट — डिक्री (₹)</label><input type="number" id="qfD" value="${f.bDec}"/></div>
<div class="row" style="gap:6px;margin-top:8px"><button type="button" class="success" style="flex:1" id="qfSv">💾 सेव्ह करा</button><button type="button" id="qfNo">रद्द</button></div>`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#qfX")?.addEventListener("click", () => closeModal("caseQuickFeesModal"));
            card.querySelector("#qfNo")?.addEventListener("click", () => closeModal("caseQuickFeesModal"));
            card.querySelector("#qfSv")?.addEventListener("click", async () => {
                const n = (id) => Math.max(0, Number(card.querySelector(`#${id}`)?.value || 0) || 0);
                await saveCourtCase(uid, {
                    ...c, advocateFeeAgreed: n("qfA"), advocateFeePaid: n("qfP"),
                    legalMeta: { ...(c.legalMeta || {}), bailiffSummonsFee: n("qfS"), bailiffDecreeFee: n("qfD") }
                });
                closeModal("caseQuickFeesModal");
                showToast("✅ फी सेव्ह झाली", "ok");
                await onDone();
            });
        }
    });
}
export function openDupWrongModal(uid, grp, onDone) {
    openModal("caseDupWrongModal", `<div class="modal-head"><h3>❌ चुकीची नोंद काढा</h3><button type="button" class="sm" id="dwX">✕</button></div>
<div class="muted" style="font-size:.72rem;margin-bottom:6px">जी नोंद चुकीची आहे तिच्या समोरील 🗑️ काढा दाबा:</div>
${grp.map((x, i) => `<div class="meta-box row-between" style="margin-bottom:5px;padding:6px;font-size:.72rem"><div><b>#${i + 1} ${esc(x.borrowerName)}</b><div class="muted">${esc(x.caseNo || x.cnr || "क्र. नाही")} • ${esc(fmtInr(getEffectivePrincipal(x)))}</div></div><button type="button" class="danger xs" data-dw-del="${esc(x.id)}">🗑️ काढा</button></div>`).join("")}`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#dwX")?.addEventListener("click", () => closeModal("caseDupWrongModal"));
            card.querySelectorAll("[data-dw-del]").forEach((db) => db.addEventListener("click", async () => {
                const t = grp.find((x) => x.id === db.getAttribute("data-dw-del"));
                if (!t)
                    return;
                if (!await openConfirmDialog({ title: "चुकीची नोंद काढा", message: `'${t.borrowerName}' ही चुकीची नोंद कायमची काढायची का?`, confirmText: "होय, काढा", danger: true }))
                    return;
                await deleteCourtCase(uid, t);
                closeModal("caseDupWrongModal");
                showToast("🗑️ चुकीची नोंद काढली", "ok");
                await onDone();
            }));
        }
    });
}
export function openCaseReceiptsAndBillModal(uid, c, onDone) {
    const catLbl = { bailiff_summons: "बेलिफ समन्स", bailiff_decree: "बेलिफ डिक्री", court_fee: "कोर्ट फी चलन", advocate: "वकील फी", other: "इतर खर्च" };
    let cur = c;
    const render = () => {
        const recs = cur.legalMeta?.expenseReceipts || [];
        const fees = getCaseFees(cur), prin = getEffectivePrincipal(cur), recAmt = getCaseRecoveryAmt(cur), courtFee = Number(cur.courtFeePaid || 0);
        const grandExp = fees.totalExp + courtFee, netDue = Math.max(0, prin + grandExp - recAmt);
        openModal("caseReceiptsModal", `<div class="modal-head"><h3>🧾 पावती व Bill of Costs — ${esc(cur.borrowerName)}</h3><button type="button" class="sm" id="rcX">✕</button></div>
<div class="meta-box" style="font-size:.72rem;margin-bottom:8px">
<div class="row-between"><span>मुद्दल / दावा:</span><b>${esc(fmtInr(prin))}</b></div>
<div class="row-between"><span>कोर्ट फी + वकील + बेलिफ + इतर:</span><b class="warn-text">${esc(fmtInr(grandExp))}</b></div>
<div class="row-between"><span>वसुली / तडजोड जमा:</span><b class="ok">${esc(fmtInr(recAmt))}</b></div>
<div class="row-between" style="border-top:1px solid var(--border);margin-top:3px;padding-top:3px"><b>निव्वळ येणे बाकी:</b><b>${esc(fmtInr(netDue))}</b></div>
<button type="button" class="primary xs" id="rcBillPdf" style="width:100%;margin-top:6px">🖨️ Bill of Costs PDF प्रिंट करा</button></div>
<div style="font-weight:700;font-size:.74rem;margin-bottom:4px">📎 खर्च पावती जोडा (फोटो / PDF)</div>
<div class="grid-2"><div class="field-group"><label>प्रकार</label><select id="rcCat"><option value="bailiff_summons">बेलिफ समन्स</option><option value="bailiff_decree">बेलिफ डिक्री</option><option value="court_fee">कोर्ट फी चलन</option><option value="advocate">वकील फी</option><option value="other">इतर खर्च</option></select></div>
<div class="field-group"><label>रक्कम (₹)</label><input type="number" id="rcAmt" placeholder="500"/></div></div>
<div class="grid-2"><div class="field-group"><label>तारीख</label><input type="date" id="rcDt" value="${getIstTodayIso()}"/></div>
<div class="field-group"><label>टीप</label><input type="text" id="rcNt" placeholder="पावती क्र. / तपशील"/></div></div>
<div class="field-group"><label>पावती फोटो / PDF निवडा</label><input type="file" id="rcFile" accept="image/*,.pdf"/></div>
<button type="button" class="success" id="rcAdd" style="width:100%;margin-bottom:8px">💾 पावती सेव्ह करा</button>
<div style="max-height:170px;overflow:auto">${recs.length ? recs.map((r) => `<div class="meta-box row-between" style="margin-bottom:4px;padding:6px;font-size:.71rem"><div><b>${esc(catLbl[r.category] || r.category)}</b> • ${esc(fmtDateShort(r.date))} • <b>${esc(fmtInr(r.amount))}</b>${r.note ? `<div class="muted">${esc(r.note)}</div>` : ""}</div><div class="row" style="gap:4px">${r.docId ? `<button type="button" class="primary xs" data-rc-view="${esc(r.docId)}">👁️ पहा</button>` : ""}<button type="button" class="danger xs" data-rc-del="${esc(r.id)}">✕</button></div></div>`).join("") : `<div class="muted" style="font-size:.71rem">अजून पावती जोडलेली नाही.</div>`}</div>`, {
            onAfterRender: (card) => {
                if (!card)
                    return;
                card.querySelector("#rcX")?.addEventListener("click", () => closeModal("caseReceiptsModal"));
                card.querySelector("#rcBillPdf")?.addEventListener("click", () => {
                    const rows = [
                        ["मूळ दावा / मुद्दल (Principal / Claim)", prin],
                        ["कोर्ट फी चलन (Court Fee Paid)", courtFee],
                        ["वकील फी (Advocate Fees)", fees.adv],
                        ["बेलिफ व्हिजिट — समन्स (Bailiff Summons)", fees.bSum],
                        ["बेलिफ व्हिजिट — डिक्री (Bailiff Decree)", fees.bDec],
                        ["इतर केस खर्च (Other Expenses)", fees.otherExp]
                    ];
                    printPureWhiteA4(`<style>${A4_CSS}</style><h2>BILL OF COSTS / केस खर्च विवरणपत्र</h2>
<div><b>ग्राहक / प्रतिवादी:</b> ${esc(cur.borrowerName)} &nbsp;|&nbsp; <b>केस क्र.:</b> ${esc(cur.caseNo || cur.cnr || "-")} &nbsp;|&nbsp; <b>कोर्ट:</b> ${esc(cur.courtName || "-")} &nbsp;|&nbsp; <b>तारीख:</b> ${esc(fmtDateShort(getIstTodayIso()))}</div>
<table><thead><tr><th>अ.क्र.</th><th>तपशील</th><th class="r">रक्कम (₹)</th></tr></thead><tbody>
${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(String(r[0]))}</td><td class="r">${esc(fmtInr(Number(r[1])))}</td></tr>`).join("")}
<tr class="tot"><td colspan="2">एकूण दावा व खर्च (Gross Total)</td><td class="r">${esc(fmtInr(prin + grandExp))}</td></tr>
<tr><td colspan="2">वजा: एकूण वसुली / तडजोड जमा (Less Recovered)</td><td class="r">- ${esc(fmtInr(recAmt))}</td></tr>
<tr class="tot"><td colspan="2">निव्वळ येणे बाकी (Net Balance Due)</td><td class="r">${esc(fmtInr(netDue))}</td></tr>
</tbody></table>`);
                });
                card.querySelector("#rcAdd")?.addEventListener("click", async () => {
                    const cat = card.querySelector("#rcCat")?.value || "other";
                    const amt = Math.max(0, Number(card.querySelector("#rcAmt")?.value || 0) || 0);
                    const dt = card.querySelector("#rcDt")?.value || getIstTodayIso();
                    const nt = card.querySelector("#rcNt")?.value?.trim() || "";
                    const inp = card.querySelector("#rcFile");
                    const file = inp?.files?.[0];
                    if (!amt && !file) {
                        showToast("रक्कम किंवा पावती फाईल निवडा", "err");
                        return;
                    }
                    let docId;
                    let mimeType;
                    if (file) {
                        const { dataUrl, mimeType: mt } = await readFileAsDataUrl(file);
                        docId = `rcpt_${Date.now().toString(36)}`;
                        mimeType = mt;
                        await saveCourtCaseDocBlob(uid, cur.id, docId, dataUrl, mt);
                    }
                    const nextRecs = [...(cur.legalMeta?.expenseReceipts || []), { id: `r_${Date.now().toString(36)}`, category: cat, date: dt, amount: amt, note: nt, docId, mimeType }];
                    const nextMeta = { ...(cur.legalMeta || {}), expenseReceipts: nextRecs };
                    if (cat === "bailiff_summons" && amt > 0)
                        nextMeta.bailiffSummonsFee = Number(nextMeta.bailiffSummonsFee || 0) + amt;
                    if (cat === "bailiff_decree" && amt > 0)
                        nextMeta.bailiffDecreeFee = Number(nextMeta.bailiffDecreeFee || 0) + amt;
                    cur = { ...cur, legalMeta: nextMeta };
                    await saveCourtCase(uid, cur);
                    showToast("✅ पावती जतन झाली", "ok");
                    await onDone();
                    render();
                });
                card.querySelectorAll("[data-rc-view]").forEach((b) => b.addEventListener("click", async () => {
                    const did = b.getAttribute("data-rc-view") || "";
                    const dataUrl = await loadCourtCaseDocBlob(uid, cur.id, did);
                    if (!dataUrl) {
                        showToast("पावती सापडली नाही", "err");
                        return;
                    }
                    const isImg = /^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(dataUrl);
                    const isPdf = /^data:application\/pdf;base64,/i.test(dataUrl);
                    const pv = isImg ? `<img src="${dataUrl}" style="max-width:100%;border-radius:8px"/>` : isPdf ? `<iframe src="${dataUrl}" sandbox="allow-same-origin" style="width:100%;height:70vh;border:0"></iframe>` : `<div class="meta-box" style="padding:12px">⚠️ केवळ Image/PDF समर्थित.</div>`;
                    openModal("caseRcptViewModal", `<div class="modal-head"><h3>📎 पावती</h3><button type="button" class="sm" id="rvX">✕</button></div>${pv}`, {
                        onAfterRender: (vc) => vc?.querySelector("#rvX")?.addEventListener("click", () => closeModal("caseRcptViewModal"))
                    });
                }));
                card.querySelectorAll("[data-rc-del]").forEach((b) => b.addEventListener("click", async () => {
                    const rid = b.getAttribute("data-rc-del") || "", existing = cur.legalMeta?.expenseReceipts || [], target = existing.find((x) => x.id === rid);
                    const nextMeta = { ...(cur.legalMeta || {}), expenseReceipts: existing.filter((x) => x.id !== rid) };
                    if (target) {
                        const amt = Number(target.amount || 0);
                        if (target.category === "bailiff_summons" && amt > 0)
                            nextMeta.bailiffSummonsFee = Math.max(0, Number(nextMeta.bailiffSummonsFee || 0) - amt);
                        if (target.category === "bailiff_decree" && amt > 0)
                            nextMeta.bailiffDecreeFee = Math.max(0, Number(nextMeta.bailiffDecreeFee || 0) - amt);
                    }
                    cur = { ...cur, legalMeta: nextMeta };
                    await saveCourtCase(uid, cur);
                    showToast("पावती काढली", "ok");
                    await onDone();
                    render();
                }));
            }
        });
    };
    render();
}
export function openSettlementPlanModal(uid, c, onDone) {
    let cur = c;
    const render = () => {
        const plan = cur.legalMeta?.settlementPlan || [];
        const paidSum = plan.filter((p) => p.paid).reduce((s, p) => s + Number(p.amount || 0), 0);
        const pendSum = plan.filter((p) => !p.paid).reduce((s, p) => s + Number(p.amount || 0), 0);
        openModal("caseSettlePlanModal", `<div class="modal-head"><h3>📅 तडजोड / हप्ते — ${esc(cur.borrowerName)}</h3><button type="button" class="sm" id="spX">✕</button></div>
<div class="meta-box row-between" style="font-size:.72rem;margin-bottom:8px"><span>जमा हप्ते: <b class="ok">${esc(fmtInr(paidSum))}</b></span><span>बाकी हप्ते: <b class="warn-text">${esc(fmtInr(pendSum))}</b></span></div>
<div class="grid-3"><div class="field-group"><label>एकूण रक्कम (₹)</label><input type="number" id="spTot" placeholder="50000"/></div>
<div class="field-group"><label>हप्ते संख्या</label><input type="number" id="spCnt" value="3" min="1" max="36"/></div>
<div class="field-group"><label>पहिला हप्ता</label><input type="date" id="spDt" value="${getIstTodayIso()}"/></div></div>
<button type="button" class="primary xs" id="spGen" style="width:100%;margin-bottom:8px">➕ हप्त्यांचे वेळापत्रक तयार करा</button>
<div style="max-height:210px;overflow:auto">${plan.length ? plan.map((p, i) => {
            const d = diffDaysFromToday(p.dueDate);
            const ov = !p.paid && d !== null && d < 0;
            return `<div class="meta-box row-between" style="margin-bottom:4px;padding:6px;font-size:.72rem;border-left:3px solid ${p.paid ? "#34d399" : ov ? "#f87171" : "#60a5fa"}">
<div><b>हप्ता #${i + 1}</b> • ${esc(fmtDateShort(p.dueDate))} • <b>${esc(fmtInr(p.amount))}</b> ${p.paid ? `<span class="ok">✅ जमा (${esc(fmtDateShort(p.paidDate || ""))})</span>` : ov ? `<span style="color:#f87171">⚠️ ${Math.abs(d || 0)} दिवस थकीत</span>` : ""}</div>
<div class="row" style="gap:4px">${!p.paid ? `<button type="button" class="success xs" data-sp-pay="${esc(p.id)}">✅ जमा</button>` : ""}<button type="button" class="danger xs" data-sp-del="${esc(p.id)}">✕</button></div></div>`;
        }).join("") : `<div class="muted" style="font-size:.72rem">अजून तडजोड हप्ते जोडलेले नाहीत.</div>`}</div>`, {
            onAfterRender: (card) => {
                if (!card)
                    return;
                card.querySelector("#spX")?.addEventListener("click", () => closeModal("caseSettlePlanModal"));
                card.querySelector("#spGen")?.addEventListener("click", async () => {
                    const tot = Math.max(0, Number(card.querySelector("#spTot")?.value || 0) || 0);
                    const cnt = Math.max(1, Math.min(36, Number(card.querySelector("#spCnt")?.value || 1) || 1));
                    const dt = card.querySelector("#spDt")?.value || getIstTodayIso();
                    if (!tot) {
                        showToast("तडजोड रक्कम टाका", "err");
                        return;
                    }
                    const totP = toPaise(tot);
                    const cntBig = BigInt(cnt);
                    const eachP = totP / cntBig;
                    const remP = totP - eachP * cntBig;
                    const added = Array.from({ length: cnt }, (_, i) => {
                        const amtP = i === cnt - 1 ? eachP + remP : eachP;
                        return { id: `sp_${Date.now().toString(36)}_${i}`, dueDate: addMonthsIstClamped(dt, i), amount: paiseToRupees(amtP), paid: false };
                    });
                    cur = { ...cur, settlementAmount: tot, legalMeta: { ...(cur.legalMeta || {}), settlementPlan: [...(cur.legalMeta?.settlementPlan || []), ...added] } };
                    await saveCourtCase(uid, cur);
                    showToast(`✅ ${cnt} हप्ते तयार झाले`, "ok");
                    await onDone();
                    render();
                });
                card.querySelectorAll("[data-sp-pay]").forEach((b) => b.addEventListener("click", async () => {
                    const pid = b.getAttribute("data-sp-pay") || "";
                    const today = getIstTodayIso();
                    const planNow = cur.legalMeta?.settlementPlan || [];
                    const item = planNow.find((x) => x.id === pid);
                    if (!item || item.paid)
                        return;
                    const nextPlan = planNow.map((x) => x.id === pid ? { ...x, paid: true, paidDate: today } : x);
                    const nextEntries = [{ id: `le_${Date.now().toString(36)}`, date: today, kind: "recovery", amount: item.amount, note: "तडजोड हप्ता जमा" }, ...(cur.ledgerEntries || [])];
                    cur = { ...cur, recoveredTotal: paiseToRupees(toPaise(cur.recoveredTotal || 0) + toPaise(item.amount || 0)), ledgerEntries: nextEntries, legalMeta: { ...(cur.legalMeta || {}), settlementPlan: nextPlan } };
                    await saveCourtCase(uid, cur);
                    showToast("✅ हप्ता वसुलीत जमा झाला", "ok");
                    await onDone();
                    render();
                }));
                card.querySelectorAll("[data-sp-del]").forEach((b) => b.addEventListener("click", async () => {
                    const pid = b.getAttribute("data-sp-del") || "";
                    cur = { ...cur, legalMeta: { ...(cur.legalMeta || {}), settlementPlan: (cur.legalMeta?.settlementPlan || []).filter((x) => x.id !== pid) } };
                    await saveCourtCase(uid, cur);
                    showToast("हप्ता काढला", "ok");
                    await onDone();
                    render();
                }));
            }
        });
    };
    render();
}
export function openBulkMissingEditModal(uid, cases, onDone) {
    const miss = cases.filter((c) => getMissingCaseFields(c).length > 0).slice(0, 15);
    if (!miss.length) {
        showToast("सर्व केसेसचे तपशील पूर्ण आहेत!", "ok");
        return;
    }
    openModal("caseBulkMissingModal", `<div class="modal-head"><h3>⚡ अपूर्ण तपशील बल्क भरा (${miss.length})</h3><button type="button" class="sm" id="bmX">✕</button></div>
<div style="max-height:58vh;overflow:auto">${miss.map((c) => `<div class="meta-box" data-bm-row="${esc(c.id)}" style="margin-bottom:6px;padding:7px;font-size:.71rem">
<div style="font-weight:700;margin-bottom:4px">${esc(c.borrowerName)} <span class="muted">(${esc(getMissingCaseFields(c).join(", "))})</span></div>
<div class="grid-2" style="gap:4px">
<input type="number" data-f="claim" value="${getEffectivePrincipal(c) || ""}" placeholder="दावा रक्कम (₹)"/>
<input type="text" data-f="caseNo" value="${esc(c.caseNo || "")}" placeholder="केस क्र."/>
<input type="text" data-f="court" value="${esc(c.courtName || "")}" placeholder="कोर्ट नाव"/>
<input type="text" data-f="adv" value="${esc(c.advocateName || "")}" placeholder="वकील नाव"/>
<input type="tel" data-f="mob" value="${esc(c.mobile || "")}" placeholder="मोबाईल क्र."/>
<input type="date" data-f="dt" value="${esc(c.nextHearingDate || "")}" title="पुढील तारीख"/>
</div></div>`).join("")}</div>
<div class="row" style="gap:6px;margin-top:8px"><button type="button" class="success" style="flex:1" id="bmSave">💾 सर्व बदल सेव्ह करा</button><button type="button" id="bmNo">बंद</button></div>`, {
        onAfterRender: (card) => {
            if (!card)
                return;
            card.querySelector("#bmX")?.addEventListener("click", () => closeModal("caseBulkMissingModal"));
            card.querySelector("#bmNo")?.addEventListener("click", () => closeModal("caseBulkMissingModal"));
            card.querySelector("#bmSave")?.addEventListener("click", async () => {
                const rows = Array.from(card.querySelectorAll("[data-bm-row]"));
                let saved = 0;
                for (const row of rows) {
                    const id = row.getAttribute("data-bm-row") || "";
                    const c = miss.find((x) => x.id === id);
                    if (!c)
                        continue;
                    const gv = (f) => (row.querySelector(`[data-f="${f}"]`)?.value || "").trim();
                    const claim = Number(gv("claim") || 0) || c.claimAmount || 0;
                    const caseNo = gv("caseNo") || c.caseNo || "";
                    const courtName = gv("court") || c.courtName || "";
                    const advocateName = gv("adv") || c.advocateName || "";
                    const mobile = gv("mob") || c.mobile || "";
                    const nextHearingDate = gv("dt") || c.nextHearingDate || "";
                    if (claim !== (c.claimAmount || 0) || caseNo !== (c.caseNo || "") || courtName !== (c.courtName || "") || advocateName !== (c.advocateName || "") || mobile !== (c.mobile || "") || nextHearingDate !== (c.nextHearingDate || "")) {
                        await saveCourtCase(uid, { ...c, claimAmount: claim, caseNo, courtName, advocateName, mobile, nextHearingDate });
                        saved++;
                    }
                }
                closeModal("caseBulkMissingModal");
                showToast(saved ? `✅ ${saved} केसेसचे तपशील अपडेट झाले` : "कोणताही बदल नाही", "ok");
                if (saved)
                    await onDone();
            });
        }
    });
}
export function openCasesProHub(uid, cases, onDone, dupGroups = findDuplicateActiveCaseGroups(cases)) {
    let tab = "adv";
    const render = () => {
        const advMap = new Map();
        for (const c of cases) {
            const k = (c.advocateName || "वकील नोंद नाही").trim();
            const cur = advMap.get(k) || { name: k, count: 0, agreed: 0, paid: 0, cases: [] };
            cur.count++;
            cur.agreed += getCaseFees(c).adv;
            cur.paid += Number(c.advocateFeePaid || 0);
            cur.cases.push(c);
            advMap.set(k, cur);
        }
        const advList = [...advMap.values()].sort((a, b) => b.agreed - a.agreed);
        const darkhastList = cases.filter((c) => {
            const due = Math.max(0, getEffectivePrincipal(c) + getCaseFees(c).totalExp - getCaseRecoveryAmt(c));
            return due > 0 && (c.status === "closed" || /decree|डिक्री|award|आदेश|execution|डार्कहास्त/i.test(c.stage || ""));
        });
        const lokAdalatList = cases.filter((c) => !isCaseClosedOrWithdrawn(c) && getEffectivePrincipal(c) > 0);
        const instRows = cases.flatMap((c) => (c.legalMeta?.settlementPlan || []).map((p) => ({ c, p }))).sort((a, b) => (a.p.dueDate || "").localeCompare(b.p.dueDate || ""));
        let body = "";
        if (tab === "adv") {
            const totA = advList.reduce((s, x) => s + x.agreed, 0), totP = advList.reduce((s, x) => s + x.paid, 0);
            body = `<div class="meta-box row-between" style="font-size:.72rem;margin-bottom:6px"><span>एकूण फी: <b>${esc(fmtInr(totA))}</b></span><span>दिली: <b class="ok">${esc(fmtInr(totP))}</b></span><span>बाकी: <b class="warn-text">${esc(fmtInr(Math.max(0, totA - totP)))}</b></span></div>
<button type="button" class="primary xs" id="cpAdvPdf" style="width:100%;margin-bottom:6px">🖨️ वकील-निहाय हिशोब PDF</button>
${advList.map((a) => `<div class="meta-box" style="margin-bottom:5px;padding:7px;font-size:.72rem"><div class="row-between"><b>👨‍⚖️ ${esc(a.name)} (${a.count} केसेस)</b><b class="warn-text">बाकी: ${esc(fmtInr(Math.max(0, a.agreed - a.paid)))}</b></div><div class="muted" style="margin-top:2px">एकूण फी: ${esc(fmtInr(a.agreed))} • दिली: ${esc(fmtInr(a.paid))}</div></div>`).join("")}`;
        }
        else if (tab === "darkhast") {
            body = `<div style="font-weight:700;font-size:.74rem;margin-bottom:4px">⚖️ डार्कहास्त (Execution) पात्र केसेस (${darkhastList.length})</div>
${darkhastList.length ? darkhastList.slice(0, 12).map((c) => {
                const due = Math.max(0, getEffectivePrincipal(c) + getCaseFees(c).totalExp - getCaseRecoveryAmt(c));
                return `<div class="meta-box row-between" style="margin-bottom:4px;padding:6px;font-size:.71rem"><div><b>${esc(c.borrowerName)}</b><div class="muted">${esc(c.caseNo || c.cnr || "-")} • ${esc(c.stage || "निकाली")}</div></div><b style="color:#f87171">${esc(fmtInr(due))}</b></div>`;
            }).join("") : `<div class="muted" style="font-size:.71rem;margin-bottom:8px">सध्या डार्कहास्तसाठी प्रलंबित डिक्री केस नाही.</div>`}
<div class="row-between" style="margin:8px 0 4px"><strong style="font-size:.74rem">🤝 लोकअदालत पात्र केसेस (${lokAdalatList.length})</strong><button type="button" class="primary xs" id="cpLokPdf">🖨️ लोकअदालत PDF</button></div>
${lokAdalatList.slice(0, 12).map((c) => `<div class="meta-box row-between" style="margin-bottom:4px;padding:6px;font-size:.71rem"><div><b>${esc(c.borrowerName)}</b><div class="muted">${esc(c.caseNo || c.cnr || "-")} • ${esc(c.courtName || "-")}</div></div><b>${esc(fmtInr(getEffectivePrincipal(c)))}</b></div>`).join("")}`;
        }
        else if (tab === "merge") {
            const sortedC = [...cases].sort((a, b) => (a.borrowerName || "").localeCompare(b.borrowerName || ""));
            const opts = sortedC.map((c) => `<option value="${esc(c.id)}">${esc(c.borrowerName)} (${esc(c.caseNo || c.cnr || "No Case#")} • ${esc(fmtInr(c.claimAmount || 0))})</option>`).join("");
            body = `<div class="meta-box" style="margin-bottom:8px;font-size:.73rem;border-left:3px solid #60a5fa">
        <div style="font-weight:700;margin-bottom:6px">🔗 कोणत्याही २ डुप्लिकेट केसेस एकत्र करा (Manual Merge)</div>
        <select id="cpM1" style="width:100%;margin-bottom:5px"><option value="">-- पहिली केस निवडा --</option>${opts}</select>
        <select id="cpM2" style="width:100%;margin-bottom:6px"><option value="">-- दुसरी केस निवडा --</option>${opts}</select>
        <button type="button" class="success xs" id="cpMGo" style="width:100%">🔗 या २ केसेस मर्ज करा</button>
      </div>
      <div style="font-size:.73rem;font-weight:700;margin-bottom:4px">👥 आपोआप सापडलेल्या डुप्लिकेट जोड्या (${dupGroups.length})</div>
      ${dupGroups.length ? dupGroups.map((g, i) => `<div class="meta-box row-between" style="margin-bottom:5px;padding:6px;font-size:.71rem;gap:6px"><div><b>${esc(g[0].borrowerName)}</b> / <b>${esc(g[1].borrowerName)}</b><div class="muted">${esc(g[0].caseNo || "-")} • ${esc(fmtInr(g[0].claimAmount || 0))} / ${esc(fmtInr(g[1].claimAmount || 0))}</div></div><button type="button" class="primary xs" data-cp-dm="${i}">🔗 मर्ज</button></div>`).join("") : `<div class="muted" style="font-size:.72rem">सध्या आपोआप सापडलेल्या डुप्लिकेट जोड्या नाहीत. वरून कोणतीही २ खाती निवडून मर्ज करू शकता.</div>`}`;
        }
        else {
            body = instRows.length ? instRows.map(({ c, p }) => {
                const d = diffDaysFromToday(p.dueDate);
                const ov = !p.paid && d !== null && d < 0;
                return `<div class="meta-box row-between" style="margin-bottom:4px;padding:6px;font-size:.71rem;border-left:3px solid ${p.paid ? "#34d399" : ov ? "#f87171" : "#60a5fa"}">
<div><b>${esc(c.borrowerName)}</b> • ${esc(fmtDateShort(p.dueDate))} • <b>${esc(fmtInr(p.amount))}</b> ${p.paid ? `<span class="ok">✅ जमा</span>` : ov ? `<span style="color:#f87171">⚠️ थकीत</span>` : ""}</div>
<button type="button" class="primary xs" data-cp-sp="${esc(c.id)}">📅 पहा</button></div>`;
            }).join("") : `<div class="muted" style="font-size:.72rem">अजून कोणत्याही केसमध्ये तडजोड हप्ते नोंदवलेले नाहीत. केसच्या <b>💰 हिशोब → 📅 हप्ते</b> मधून हप्ते जोडा.</div>`;
        }
        openModal("casesProHubModal", `<div class="modal-head"><h3>🚀 कोर्ट केसेस Pro Tools</h3><button type="button" class="sm" id="cpX">✕</button></div>
<div class="row" style="gap:4px;margin-bottom:8px">
<button type="button" class="${tab === "adv" ? "primary" : ""} xs" style="flex:1" data-cpt="adv">👨‍⚖️ वकील हिशोब</button>
<button type="button" class="${tab === "darkhast" ? "primary" : ""} xs" style="flex:1" data-cpt="darkhast">⚖️ डार्कहास्त/लोकअदालत</button>
<button type="button" class="${tab === "settle" ? "primary" : ""} xs" style="flex:1" data-cpt="settle">📅 हप्ते</button><button type="button" class="${tab === "merge" ? "primary" : ""} xs" style="flex:1" data-cpt="merge">🔗 मर्ज${dupGroups.length ? ` (${dupGroups.length})` : ""}</button></div>
<div class="row" style="gap:4px;margin-bottom:8px"><button type="button" class="xs" style="flex:1" id="cpLimitBtn">⏳ मुदत संरक्षक</button><button type="button" class="xs" style="flex:1" id="cpO21Btn">⚖️ Order XXI R.1</button><button type="button" class="xs" style="flex:1" id="cpSpenBtn">✍️ S-Pen</button><button type="button" class="xs" style="flex:1" id="cpBriefBtn">☀️ ब्रीफ</button></div><div style="max-height:56vh;overflow:auto">${body}</div>`, {
            onAfterRender: (card) => {
                if (!card)
                    return;
                card.querySelector("#cpX")?.addEventListener("click", () => closeModal("casesProHubModal"));
                card.querySelector("#cpLimitBtn")?.addEventListener("click", () => { closeModal("casesProHubModal"); openLimitationGuardianModal(cases); });
                card.querySelector("#cpO21Btn")?.addEventListener("click", () => { closeModal("casesProHubModal"); openOrder21CasePickerModal(cases); });
                card.querySelector("#cpSpenBtn")?.addEventListener("click", () => { closeModal("casesProHubModal"); openSPenAnnotatorModal(); });
                card.querySelector("#cpBriefBtn")?.addEventListener("click", () => { closeModal("casesProHubModal"); openMorningCourtBriefModal(cases); });
                card.querySelectorAll("[data-cpt]").forEach((b) => b.addEventListener("click", () => { tab = b.getAttribute("data-cpt") || "adv"; render(); }));
                card.querySelector("#cpAdvPdf")?.addEventListener("click", () => {
                    const totA = advList.reduce((s, x) => s + x.agreed, 0), totP = advList.reduce((s, x) => s + x.paid, 0);
                    printPureWhiteA4(`<style>${A4_CSS}</style><h2>वकील-निहाय फी हिशोब (Advocate Fee Ledger)</h2><div>तारीख: ${esc(fmtDateShort(getIstTodayIso()))}</div>
<table><thead><tr><th>अ.क्र.</th><th>वकिलाचे नाव</th><th class="r">केसेस</th><th class="r">एकूण फी (₹)</th><th class="r">दिलेली फी (₹)</th><th class="r">बाकी फी (₹)</th></tr></thead><tbody>
${advList.map((a, i) => `<tr><td>${i + 1}</td><td>${esc(a.name)}</td><td class="r">${a.count}</td><td class="r">${esc(fmtInr(a.agreed))}</td><td class="r">${esc(fmtInr(a.paid))}</td><td class="r">${esc(fmtInr(Math.max(0, a.agreed - a.paid)))}</td></tr>`).join("")}
<tr class="tot"><td colspan="2">एकूण</td><td class="r">${cases.length}</td><td class="r">${esc(fmtInr(totA))}</td><td class="r">${esc(fmtInr(totP))}</td><td class="r">${esc(fmtInr(Math.max(0, totA - totP)))}</td></tr></tbody></table>`);
                });
                card.querySelector("#cpLokPdf")?.addEventListener("click", () => {
                    const totC = lokAdalatList.reduce((s, c) => s + getEffectivePrincipal(c), 0);
                    printPureWhiteA4(`<style>${A4_CSS}</style><h2>लोकअदालत पात्र केसेस यादी (Lok Adalat List)</h2><div>तारीख: ${esc(fmtDateShort(getIstTodayIso()))} • एकूण केसेस: ${lokAdalatList.length}</div>
<table><thead><tr><th>अ.क्र.</th><th>ग्राहक नाव</th><th>केस क्र. / CNR</th><th>कोर्ट</th><th class="r">दावा रक्कम (₹)</th></tr></thead><tbody>
${lokAdalatList.map((c, i) => `<tr><td>${i + 1}</td><td>${esc(c.borrowerName)}</td><td>${esc(c.caseNo || c.cnr || "-")}</td><td>${esc(c.courtName || "-")}</td><td class="r">${esc(fmtInr(getEffectivePrincipal(c)))}</td></tr>`).join("")}
<tr class="tot"><td colspan="4">एकूण दावा रक्कम</td><td class="r">${esc(fmtInr(totC))}</td></tr></tbody></table>`);
                });
                card.querySelectorAll("[data-cp-sp]").forEach((b) => b.addEventListener("click", () => {
                    const c = cases.find((x) => x.id === b.getAttribute("data-cp-sp"));
                    if (c) {
                        closeModal("casesProHubModal");
                        openSettlementPlanModal(uid, c, onDone);
                    }
                }));
                card.querySelectorAll("[data-cp-dm]").forEach((b) => b.addEventListener("click", () => {
                    const g = dupGroups[Number(b.getAttribute("data-cp-dm"))];
                    if (g && g.length >= 2) {
                        closeModal("casesProHubModal");
                        openSmartMergeModal(uid, g, onDone);
                    }
                }));
                card.querySelector("#cpMGo")?.addEventListener("click", () => {
                    try {
                        const id1 = card.querySelector("#cpM1")?.value || "";
                        const id2 = card.querySelector("#cpM2")?.value || "";
                        if (!id1 || !id2 || id1 === id2) {
                            showToast("कृपया दोन वेगळ्या केसेस निवडा", "err");
                            return;
                        }
                        const c1 = cases.find((x) => x.id === id1), c2 = cases.find((x) => x.id === id2);
                        if (!c1 || !c2) {
                            showToast("निवडलेली केस सापडली नाही", "err");
                            return;
                        }
                        closeModal("casesProHubModal");
                        openSmartMergeModal(uid, [c1, c2], onDone, true);
                    }
                    catch (e) {
                        showToast(e instanceof Error ? e.message : "मर्ज उघडताना त्रुटी", "err");
                    }
                });
            }
        });
    };
    render();
}
export function openSmartMergeModal(uid, grp, onDone, allowManual = false) {
    if (grp.length < 2)
        return;
    const [master, sec] = pickMasterAndSecondaryCase(grp[0], grp[1]);
    let preview = null;
    let blockReason = "";
    try {
        preview = mergeCourtCasePair(master, sec, { allowManual: true });
    }
    catch (e) {
        blockReason = e instanceof Error ? e.message : "मर्ज शक्य नाही";
    }
    const pagesM = (master.caseFiles || []).reduce((s, f) => s + (f.tags?.length || 1), 0);
    const pagesS = (sec.caseFiles || []).reduce((s, f) => s + (f.tags?.length || 1), 0);
    const totalPages = pagesM + pagesS;
    const cnrNote = (master.cnr && sec.cnr && master.cnr.toUpperCase() !== sec.cnr.toUpperCase())
        ? `<div class="muted" style="font-size:.7rem;margin-top:4px;color:#fbbf24">ℹ️ CNR निवड: <b>${esc(preview?.cnr || "-")}</b> ${isRealEcourtsCnr(preview?.cnr) ? "(वैध eCourts CNR)" : "(मुख्य केसचा CNR)"}</div>`
        : "";
    openModal("dupMergeModal", `
    <div class="row-between" style="margin-bottom:8px"><strong>🔗 स्मार्ट डुप्लिकेट मर्ज (${allowManual ? "Manual" : "Auto"})</strong><button type="button" class="xs" id="dmX">✕</button></div>
    <div class="meta-box" style="font-size:.74rem;margin-bottom:8px">
      <div><b>१) ${esc(master.borrowerName)}</b> • ${esc(master.caseNo || master.cnr || "-")} • दावा ${fmtInr(master.claimAmount || 0)} • PDF: ${pagesM} पाने</div>
      <div style="margin-top:4px"><b>२) ${esc(sec.borrowerName)}</b> • ${esc(sec.caseNo || sec.cnr || "-")} • दावा ${fmtInr(sec.claimAmount || 0)} • PDF: ${pagesS} पाने</div>
      ${cnrNote}
    </div>
    ${blockReason ? `<div class="meta-box" style="border-left:3px solid var(--err);font-size:.76rem">${esc(blockReason)}</div>` : `
    <div class="meta-box" style="border-left:3px solid var(--ok);font-size:.75rem;margin-bottom:10px">
      <div style="font-weight:700;color:#4ade80;margin-bottom:4px">✅ मर्ज केल्यानंतरची एकत्रित केस:</div>
      <div>• नाव: <b>${esc(preview.borrowerName)}</b></div>
      <div>• केस क्र.: <b>${esc(preview.caseNo || "-")}</b> • CNR: <b>${esc(preview.cnr || "-")}</b></div>
      <div>• स्टेज: <b>${esc(preview.stage || "-")}</b> • पुढील तारीख: <b>${esc(preview.nextHearingDate || "-")}</b></div>
      <div>• दावा: <b>${fmtInr(preview.claimAmount || 0)}</b> • कोर्ट फी: <b>${fmtInr(preview.courtFeePaid || 0)}</b></div>
      <div>• सर्व PDF फाईल्स सुरक्षित राहतील (${totalPages} पाने) व डुप्लिकेट नोंद हटवली जाईल.</div>
    </div>
    <button type="button" class="success" id="dmGo" style="width:100%">🔗 दोन्ही एकत्र करा (Merge Now)</button>`}
  `, {
        onAfterRender: (card) => {
            card?.querySelector("#dmX")?.addEventListener("click", () => closeModal("dupMergeModal"));
            const goBtn = card?.querySelector("#dmGo");
            goBtn?.addEventListener("click", async () => {
                if (!preview || goBtn.disabled)
                    return;
                goBtn.disabled = true;
                goBtn.textContent = "⏳ मर्ज होत आहे...";
                try {
                    if (sec.caseFiles?.length) {
                        goBtn.textContent = "⏳ PDF फाईल्स एकत्र होत आहेत...";
                        await copyCaseDocBlobs(uid, sec.id, master.id);
                    }
                    const pCnr = String(preview.cnr || "").trim().toUpperCase();
                    const mCnr = String(master.cnr || "").trim().toUpperCase();
                    const sCnr = String(sec.cnr || "").trim().toUpperCase();
                    const transferCnr = Boolean(pCnr && sCnr && pCnr === sCnr && mCnr !== pCnr);
                    const firstSave = await saveCourtCase(uid, transferCnr ? { ...preview, cnr: "" } : preview);
                    await deleteCourtCase(uid, sec);
                    if (transferCnr)
                        await saveCourtCase(uid, { ...firstSave, cnr: preview.cnr });
                    closeModal("dupMergeModal");
                    showToast("✅ दोन्ही डुप्लिकेट केसेस सुरक्षितपणे एकत्र केल्या!", "ok");
                    await onDone();
                }
                catch (e) {
                    goBtn.disabled = false;
                    goBtn.textContent = "🔗 दोन्ही एकत्र करा (Merge Now)";
                    showToast(e instanceof Error ? e.message : "मर्ज अयशस्वी", "err");
                }
            });
        }
    });
}
