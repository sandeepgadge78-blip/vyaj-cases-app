import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  preprocessCourtMarathi,
  offlineCourtMarathiFallback,
  shouldOfferMarathiAssist,
  fetchGoogleTransliterate
} from "../src/ui/marathi-assist.js";

test("Court Marathi Assist: translates legal phrases accurately", () => {
  const out = preprocessCourtMarathi("Hon'ble JMFC, Sessions Court — Non-bailable warrant & Cross examination");
  assert.match(out, /माननीय/);
  assert.match(out, /प्रथम वर्ग न्यायदंडाधिकारी \(JMFC\)/);
  assert.match(out, /सत्र न्यायालय/);
  assert.match(out, /अजामीनपात्र वॉरंट \(NBW\)/);
  assert.match(out, /उलटतपासणी/);
});

test("Court Marathi Assist: offline legal dictionary handles court & mixed Marathi+English notes", () => {
  const out = offlineCourtMarathiFallback("पुढील सुनावणीसाठी accused summons & evidence");
  assert.match(out, /पुढील सुनावणीसाठी/);
  assert.match(out, /आरोपी/);
  assert.match(out, /समन्स/);
  assert.match(out, /पुरावा/);
});

test("Court Marathi Assist: skips CNR, CaseNo, FIR, UPI, IFSC and allows court/party/order fields", () => {
  const mk = (tag, props = {}) => ({
    tagName: tag,
    type: props.type || "text",
    id: props.id || "",
    name: props.name || "",
    disabled: Boolean(props.disabled),
    readOnly: Boolean(props.readOnly),
    getAttribute: (k) => (k === "placeholder" ? (props.placeholder || "") : (props[k] || null))
  });
  assert.equal(shouldOfferMarathiAssist(mk("INPUT", { id: "partyName" })), true);
  assert.equal(shouldOfferMarathiAssist(mk("TEXTAREA", { id: "hearingOrderNote" })), true);
  assert.equal(shouldOfferMarathiAssist(mk("INPUT", { id: "cnrNumber" })), false);
  assert.equal(shouldOfferMarathiAssist(mk("INPUT", { id: "caseNo" })), false);
  assert.equal(shouldOfferMarathiAssist(mk("INPUT", { id: "firNo" })), false);
  assert.equal(shouldOfferMarathiAssist(mk("INPUT", { id: "prUpi", placeholder: "name@okaxis" })), false);
  assert.equal(shouldOfferMarathiAssist(mk("INPUT", { id: "claimAmount", type: "number" })), false);
});

test("Court Marathi Assist: preserves commas, numbers & existing Marathi across Google transliteration", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const q = new URL(String(url)).searchParams.get("text") || "";
    const map = { "Harshad Patel": ["हर्षद पटेल"], "Kurla West": ["कुर्ला वेस्ट"] };
    return { ok: true, json: async () => ["SUCCESS", [[q, map[q] || [q], []]]] };
  };
  try {
    const res = await fetchGoogleTransliterate("वादी Harshad Patel, Kurla West 400070");
    assert.equal(res.source, "google");
    assert.equal(res.primary, "वादी हर्षद पटेल, कुर्ला वेस्ट 400070");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Court Marathi Assist: index.html CSP allows Google Input Tools & MyMemory", () => {
  const html = fs.readFileSync(path.join(process.cwd(), "index.html"), "utf8");
  assert.match(html, /https:\/\/inputtools\.google\.com/);
  assert.match(html, /https:\/\/api\.mymemory\.translated\.net/);
});
