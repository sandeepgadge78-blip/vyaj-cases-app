import test from "node:test";
import assert from "node:assert/strict";

const { recoverableExpenses, getEffectivePrincipal, getCaseFees, computeCourtInterestPaise, computeMaharashtraSec43RefundPaise, computeCpcSec60AttachablePaise } = await import("../src/data/case-financials.js");
const { CaseSearchIndex } = await import("../src/core/search-index.js");
const { sanitizeErrorMessage, recordAppError, getRecentErrors, clearRecentErrors } = await import("../src/core/error-monitor.js");

test("P2-1: case-financials runs standalone without Firebase and preserves BigInt paise accuracy", () => {
  assert.equal(getEffectivePrincipal({ claimAmount: 50000, decreePrincipal: 65000 }), 65000);
  assert.equal(recoverableExpenses({ expensesTotal: 5000, ledgerEntries: [{ kind: "expense", amount: 1200, internalCost: true }] }), 380000n);
  assert.equal(getCaseFees({ advocateFeeAgreed: 4000, expensesTotal: 2500, ledgerEntries: [{ kind: "expense", category: "advocate", amount: 1000 }] }).totalExp, 5500);
  assert.equal(computeCourtInterestPaise(100000, 12, "2025-01-01", "2026-01-01").interestPaise, 1200000n);
  assert.equal(computeMaharashtraSec43RefundPaise(4000, "Lok Adalat").refundPaise, 400000n);
  assert.equal(computeCpcSec60AttachablePaise(31000), 1000000n);
});

test("P2-2: prefix-bucketed CaseSearchIndex handles Devanagari digits, syncDelta, and 2k cases fast", () => {
  const idx = new CaseSearchIndex();
  const sample = Array.from({ length: 2000 }, (_, i) => ({
    id: `case_${i}`, borrowerName: i === 1234 ? "राहुल देशमुख" : `Borrower ${i}`,
    caseNo: `RCS/${100 + i}/2026`, cnr: `MHPU0100${String(i).padStart(8, "0")}`, mobile: `98${String(10000000 + i)}`, courtName: "Pune Civil Court"
  }));
  idx.rebuild(sample);
  const t0 = performance.now();
  const hits = idx.searchIds("राहु");
  const elapsed = performance.now() - t0;
  assert.ok(hits?.has("case_1234"));
  assert.ok(elapsed < 25, `Expected <25ms on 2000 cases, got ${elapsed.toFixed(2)}ms`);
  assert.ok(idx.searchIds("१३३४")?.has("case_1234"));
  idx.syncDelta([{ id: "case_9999", borrowerName: "सुनीता पाटील", caseNo: "SCC/999/2026", courtName: "Satara" }], ["case_1234"]);
  assert.ok(!idx.searchIds("राहु")?.has("case_1234"));
  assert.ok(idx.searchIds("सुनी")?.has("case_9999"));
});

test("P2-3: error-monitor redacts PII/financial data and caps ring buffer to 30", () => {
  clearRecentErrors();
  const msg = sanitizeErrorMessage(new Error("Failed for test@example.com phone 9876543210 amt ₹45,000 CNR MHPU010012345678"));
  assert.ok(!msg.includes("test@example.com") && msg.includes("[email]"));
  assert.ok(!msg.includes("9876543210") && msg.includes("[phone]"));
  assert.ok(!msg.includes("45,000") && msg.includes("[amt]"));
  assert.ok(!msg.includes("MHPU010012345678") && msg.includes("[cnr]"));
  for (let i = 0; i < 40; i++) recordAppError("test", `err-${i}`);
  const list = getRecentErrors();
  assert.equal(list.length, 30); assert.equal(list[0].message, "err-10"); assert.equal(list[29].message, "err-39");
  clearRecentErrors();
});
