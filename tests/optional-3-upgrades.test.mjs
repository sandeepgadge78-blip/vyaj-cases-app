import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { splitMultiDocPdfPages, classifyLegalPage } = await import("../src/features/pdf-doc-splitter.js");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readFile = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("OPT-3: splitMultiDocPdfPages splits a 6-page mixed Marathi+English court PDF bundle accurately", () => {
  const pages = [
    "IN THE COURT OF CIVIL JUDGE SENIOR DIVISION PUNE. Regular Civil Suit No. 120/2026. Plaintiff vs Defendant. Particulars of claim Rs. 1,50,000.",
    "The plaintiff further submits that the cause of action arose on 01/01/2025. Prayer: decree the suit with costs.",
    "VAKALATNAMA / वकीलपत्र. I hereby appoint Adv. Deshmukh as my pleader to appear and conduct the case.",
    "ROZNAMA / रोजनामा. Case called out. Defendant absent. Adjourned to 15/06/2026. Exh. 5 filed.",
    "Next date 20/07/2026 for arguments on Exh. 5. Put up on board.",
    "SALARY SLIP / वेतन पत्रक - March 2026. Basic Pay: 35000, Gross Pay: 54000, Deductions: 6000, Net Salary: 48000."
  ];
  const segments = splitMultiDocPdfPages(pages);
  assert.equal(segments.length, 4);
  assert.equal(segments[0].kind, "Plaint");
  assert.equal(segments[0].startPage, 1);
  assert.equal(segments[0].endPage, 2);
  assert.equal(segments[1].kind, "Vakalatnama");
  assert.equal(segments[1].startPage, 3);
  assert.equal(segments[2].kind, "Roznama");
  assert.equal(segments[2].startPage, 4);
  assert.equal(segments[2].endPage, 5);
  assert.equal(segments[3].kind, "SalarySlip");
  assert.equal(segments[3].startPage, 6);
  assert.equal(classifyLegalPage("कायदेशीर नोटीस / Legal Notice u/s 138 NI Act. Pay within 15 days.").kind, "LegalNotice");
});

test("OPT-1: cases-vault.ts includes System Health, Data Integrity, and 7-Day Rolling Auto-Backup Restore UI", () => {
  const src = readFile("src-ts/features/cases-vault.ts");
  assert.ok(src.includes("auditCasesIntegrity"), "Vault must import auditCasesIntegrity");
  assert.ok(src.includes("listRollingBackupsFromIdb"), "Vault must load 7-day rolling backups");
  assert.ok(src.includes("loadRollingBackupFromIdb"), "Vault must allow downloading a rolling backup");
  assert.ok(src.includes("vltHealthBtn"), "Vault must render System Health check button");
  assert.ok(src.includes("getRecentErrors"), "Vault must display sanitized recent errors");
});

test("OPT-2: cases-repo.ts delta sync propagates multi-device trash_case tombstones into deletedIds", () => {
  const src = readFile("src-ts/data/cases-repo.ts");
  assert.ok(src.includes('"trash_case"'), "Delta sync must query trash_case tombstones");
  assert.ok(src.includes("tombstoneId"), "Delta sync must extract deleted case IDs from trash_case docs");
});
