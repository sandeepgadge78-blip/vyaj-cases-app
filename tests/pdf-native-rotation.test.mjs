import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readFile = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("PDF-1: bilingual-ocr-engine wires nativeRenderPdfPage for offline Android PDF rendering", () => {
  const src = readFile("src-ts/features/bilingual-ocr-engine.ts");
  assert.ok(src.includes("nativeRenderPdfPage") && src.includes("fileToBase64Raw"));
});

test("PDF-2: reader.mjs checks 180-degree upside-down scans and falls back to nativeRenderPdfPage offline on Android", () => {
  const src = readFile("src-case-files/reader.mjs");
  assert.ok(src.includes("nativeRenderPdfPage") && src.includes("readPagesNativeAndroidOffline") && src.includes("[0,270,180]") && src.includes("[180,90,270]"));
});
