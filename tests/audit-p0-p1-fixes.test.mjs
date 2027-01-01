import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

globalThis.window = globalThis.window || {
  addEventListener: () => {},
  removeEventListener: () => {},
  firebase: {
    apps: [{}],
    app: () => ({}),
    auth: () => ({}),
    firestore: Object.assign(() => ({}), {
      Timestamp: class {},
      FieldValue: { serverTimestamp: () => null }
    })
  }
};

const { getCaseFees, computeCourtInterestPaise } = await import("../src/data/cases-repo.js");
const { computeDecreeBreakdown, buildMonthlyPayoffSchedule } = await import("../src/features/decree-engine.js");
const { computeMonthlyAndCourtStats, getTodayIso, getCurrentYm } = await import("../src/features/auto-salary-pro.js");
const { mergeDeltaCases } = await import("../src/data/offline-store.js");
const { processPixels } = await import("../src/core/background.js");
const { getIstTodayIso, toPaise } = await import("../src/core/ledger-v16.js");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readFile = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("BUG-001: getCaseFees has no phantom Rs 6000 and no double count", () => {
  const f1 = getCaseFees({ id: "c1", expensesTotal: 1500, ledgerEntries: [{ id: "e1", kind: "expense", amount: 1500, note: "Court Fee" }], legalMeta: {} });
  assert.equal(f1.adv, 0); assert.equal(f1.totalExp, 1500);
  const f2 = getCaseFees({
    id: "c2", advocateFeeAgreed: 6000, expensesTotal: 7500,
    ledgerEntries: [
      { id: "e1", kind: "expense", category: "advocate", amount: 3000, note: "Advocate" },
      { id: "e2", kind: "expense", category: "bailiff_summons", amount: 500, note: "Bailiff" },
      { id: "e3", kind: "expense", category: "court_fee", amount: 4000, note: "Stamp" }
    ],
    legalMeta: { bailiffSummonsFee: 500, bailiffDecreeFee: 1000 }
  });
  assert.equal(f2.otherExp, 4000); assert.equal(f2.totalExp, 11500);
});

test("BUG-013: half-up interest & BigInt monthly payoff", () => {
  const r1 = computeCourtInterestPaise(100001, 9, "2025-01-01", "2025-05-12");
  const r2 = computeDecreeBreakdown({ principal: 100001, courtCosts: 0, ratePct: 9, startDate: "2025-01-01", asOfDate: "2025-05-12", recovered: 0, mode: "simple" });
  assert.equal(r1.interestPaise, toPaise(r2.interestTotal));
  const sched = buildMonthlyPayoffSchedule(50000, 50000, 12, 10000, "2026-01-01", 24, "simple");
  assert.equal(sched.monthsToClear, 6); assert.equal(sched.rows.at(-1).closingBalance, 0);
});

test("BUG-013/014/005: IST salary stats, tombstones, non-detaching pixels", async () => {
  assert.equal(getTodayIso(), getIstTodayIso(0));
  assert.equal(getCurrentYm(), getIstTodayIso(0).slice(0, 7));
  const st = computeMonthlyAndCourtStats([{ id: "s1", monthlySalaryAmount: 3333.33, salaryReceipts: [{ id: "r1", month: "2026-01", amount: 1000.1, status: "court_deposited" }] }, { id: "s2", monthlySalaryAmount: 1666.67, salaryReceipts: [{ id: "r2", month: "2026-01", amount: 500.9, status: "court_deposited" }] }]);
  assert.equal(st.monthlyTotal, 5000); assert.equal(st.courtPendingTotal, 1501);
  const merged = mergeDeltaCases([{ id: "a", status: "active" }, { id: "b", status: "active" }, { id: "c", status: "active" }], [{ id: "b", status: "active", isDeleted: true }], ["c"]);
  assert.deepEqual(merged.map((x) => x.id), ["a"]);
  const buf = new Uint8ClampedArray(64 * 64 * 4).fill(180);
  const out = await processPixels(buf, { width: 64, height: 64, deep: false });
  assert.equal(buf.byteLength, 64 * 64 * 4); assert.equal(out.byteLength, 64 * 64 * 4);
});

test("BUG-002/006/009/010/012/015/016: wiring & hardening checks", () => {
  assert.ok(!readFile("src-ts/features/bilingual-ocr-engine.ts").includes("Math.min(pageImages.length, 4)"));
  assert.ok(readFile("src-case-files/reader.mjs").includes("nativeOcrDevanagari"));
  assert.ok(readFile("src-ts/features/vault-lock-pro.ts").includes("nativeAuthenticateBiometric"));
  assert.ok(readFile("android-native/VyajNativePlugin.java").includes("MAX_BITMAP_DIM = 2048"));
  assert.ok(!readFile("src-ts/main.ts").includes("MutationObserver"));
  assert.ok(readFile("src-ts/features/cases.ts").includes("casesLoadMoreObserver"));
  assert.ok(readFile("sw.js").includes('e.request.mode === "navigate"'));
});
