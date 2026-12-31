import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const user = { uid: "pro-v310-owner" };
const fakeCol = { collection: () => fakeCol, doc: () => fakeCol, limit: () => fakeCol, where: () => fakeCol, startAfter: () => fakeCol, get: async () => ({ empty: true, exists: false, docs: [], data: () => ({}) }) };
globalThis.window = { addEventListener() {}, firebase: { apps: [1], app: () => ({}), auth: () => ({ currentUser: user }), firestore: () => fakeCol } };

const { setState } = await import("../src/core/store.js");
setState({ user });
const wasm = await import("../src/core/wasm-engine.js");
const decree = await import("../src/features/decree-engine.js");
const { CaseSearchIndex } = await import("../src/core/search-index.js");
const vaultLock = await import("../src/features/vault-lock-pro.js");
const nativeBridge = await import("../src/core/native-bridge.js");
const stage4 = await import("../src/features/legal-pro-stage4.js");
const stage5 = await import("../src/features/morning-brief.js");

test("v3.1.0 Stage 1: Order XXI Rule 1 CPC & BigInt compound interest", () => {
  const s = decree.computeOrder21Rule1Schedule({
    principal: 100000, courtCosts: 2000, ratePct: 12, startDate: "2025-01-01", asOfDate: "2026-01-01",
    payments: [{ date: "2025-07-02", amount: 15000, note: "Part 1" }]
  });
  assert.equal(s.rows.length, 2);
  assert.equal(s.rows[0].closingInterestDue, 0);
  assert.ok(s.remainingPrincipal < 92000 && s.remainingPrincipal > 90000);
});

test("v3.1.0 Stage 2: Bilingual Inverted Search & PBKDF2 Vault Lock", async () => {
  const idx = new CaseSearchIndex();
  idx.rebuild([{ id: "X1", borrowerName: "सुरेश पाटील", cnr: "MHPU010012342025", mobile: "9822112233", courtName: "Pune Court", status: "active", caseType: "civil" }]);
  assert.deepEqual([...idx.searchIds("MHPU010012342025")], ["X1"]);
  assert.deepEqual([...idx.searchIds("पाटील pune")], ["X1"]);
  const h = await vaultLock.hashVaultSecret("s123", "9876");
  assert.ok(h.startsWith("pbkdf2$150000$"));
  assert.equal((await vaultLock.verifyVaultSecret("s123", "9876", h)).ok, true);
  const leg = await wasm.sha256HexFast("s123:9876");
  assert.equal((await vaultLock.verifyVaultSecret("s123", "9876", leg)).needsUpgrade, true);
});

test("v3.1.0 Stage 3: Native Android Bridge & Capacitor APK config verified", async () => {
  assert.equal(nativeBridge.isNativeAndroid(), false);
  assert.equal(await nativeBridge.nativeOcrDevanagari("abc"), null);
  const cap = JSON.parse(await readFile("capacitor.config.json", "utf8"));
  assert.equal(cap.appId, "com.vyaj.casespro");
  const java = await readFile("android-native/VyajNativePlugin.java", "utf8");
  assert.ok(java.includes("DevanagariTextRecognizerOptions") && java.includes("FLAG_SECURE"));
});

test("v3.1.0 Stage 4 & 5: Limitation Guardian & Morning Courtroom Brief", () => {
  const cases = [
    { id: "L1", borrowerName: "राजू शिंदे", caseType: "ni138", status: "active", chequeBounceDate: "2026-04-05", nextHearingDate: "2026-05-01", salaryReceipts: [{ amount: 12000, status: "court_deposited" }] }
  ];
  const alerts = stage4.computeLimitationAlerts(cases, "2026-05-01");
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].severity, "critical");
  const brief = stage5.buildMorningCourtBriefText(cases, "2026-05-01");
  assert.ok(brief.includes("राजू शिंदे") && brief.includes("12,000"));
});
