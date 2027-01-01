import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { auditCasesIntegrity, migrateCaseSchema, CURRENT_CASE_SCHEMA_VERSION } = await import("../src/data/integrity-engine.js");
const { recordPerfMetric, measureAsync, getPerfSummary, clearPerfMetrics } = await import("../src/core/perf-monitor.js");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readFile = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("P3-1: auditCasesIntegrity detects duplicate CNRs, negative amounts, withdrawn > deposited, invalid dates, orphan links", () => {
  const report = auditCasesIntegrity([
    { id: "c1", borrowerName: "A", cnr: "MHPU010011223344", claimAmount: 50000, courtDepositedTotal: 10000, courtWithdrawnTotal: 5000, nextHearingDate: "2026-06-15" },
    { id: "c2", borrowerName: "B", cnr: "mhpu-0100-1122-3344", claimAmount: -200, courtDepositedTotal: 2000, courtWithdrawnTotal: 3500, nextHearingDate: "2026-02-30" },
    { id: "c3", borrowerName: "C", duplicateOf: "missing_parent", claimAmount: 10000 }
  ]);
  const codes = new Set(report.findings.map((f) => f.code));
  assert.ok(codes.has("DUPLICATE_CNR") && codes.has("NEGATIVE_AMOUNT") && codes.has("WITHDRAWN_EXCEEDS_DEPOSITED") && codes.has("INVALID_DATE") && codes.has("ORPHAN_DUPLICATE_LINK"));
  assert.equal(report.errorCount, 3); assert.equal(report.warnCount, 2);
});

test("P3-1: migrateCaseSchema upgrades v1 records safely without dropping fields", () => {
  const migrated = migrateCaseSchema({ id: "x1", borrowerName: "Test", cnr: " mhpu010099887766 ", customTag: "keep-me" });
  assert.equal(migrated.schemaVersion, CURRENT_CASE_SCHEMA_VERSION);
  assert.equal(migrated.cnr, "MHPU010099887766");
  assert.equal(migrated.customTag, "keep-me");
});

test("P3-2: offline-store v2 includes 7-day rolling autoBackups store and helpers", () => {
  const src = readFile("src-ts/data/offline-store.ts");
  assert.ok(src.includes("DB_VERSION = 2") && src.includes("autoBackups") && src.includes("saveRollingBackupToIdb") && src.includes("listRollingBackupsFromIdb") && src.includes("loadRollingBackupFromIdb"));
});

test("P3-3: perf-monitor tracks p50, max, and count via recordPerfMetric and measureAsync", async () => {
  clearPerfMetrics();
  recordPerfMetric("search", 2.5); recordPerfMetric("search", 8.0); recordPerfMetric("search", 15.0);
  assert.equal(await measureAsync("deltaSync", async () => 42), 42);
  const sRow = getPerfSummary().find((r) => r.name === "search");
  assert.equal(sRow.count, 3); assert.equal(sRow.p50Ms, 8); assert.equal(sRow.maxMs, 15);
  clearPerfMetrics();
});
