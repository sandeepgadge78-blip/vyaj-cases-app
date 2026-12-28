const SKIP_TYPES = new Set([
    "number", "tel", "email", "password", "date", "time", "datetime-local",
    "month", "week", "url", "search", "color", "file", "range", "hidden", "checkbox", "radio"
]);
const SKIP_FIELD_RE = /\b(cnr|case\s*no|caseno|fir|upi|ifsc|email|mail|pan|aadhaar|aadhar|mobile|mob|phone|tel|pin|pass|password|cheque|chq|ref|utr|acc|account|lic|license|rate|amt|amount|date|qr|code|uid|search|filter|url|webhook|gst|cin|micr|otp|bar\s*no|enrollment)\b/i;
const LEGAL_PHRASE_RULES = [
    [/\bCO\.?\s*OP\.?\s*HOU(?:S(?:ING)?)?\.?\s*SOC(?:IETY)?\.?\b/gi, "को-ऑप. हाऊसिंग सोसायटी"],
    [/\bCO-?OP\.?\s*HSG\.?\s*SOC(?:IETY)?\.?\b/gi, "को-ऑप. हाऊसिंग सोसायटी"],
    [/\bOFFICE\s*NO\.?\s*/gi, "ऑफिस क्र. "],
    [/\bFLAT\s*NO\.?\s*/gi, "फ्लॅट क्र. "],
    [/\bROOM\s*NO\.?\s*/gi, "रूम क्र. "],
    [/\bSHOP\s*NO\.?\s*/gi, "दुकान क्र. "],
    [/\bPLOT\s*NO\.?\s*/gi, "प्लॉट क्र. "],
    [/\bSR\.?\s*NO\.?\s*/gi, "सर्व्हे क्र. "],
    [/\bH\.?\s*NO\.?\s*/gi, "घर क्र. "],
    [/\bHON'?BLE\b/gi, "माननीय"],
    [/\bADV\.?\s+/gi, "अ‍ॅड. "],
    [/\bNON[\s-]?BAILABLE\s+WARRANT\b/gi, "अजामीनपात्र वॉरंट (NBW)"],
    [/\bNBW\b/g, "अजामीनपात्र वॉरंट (NBW)"],
    [/\bJMFC\b/gi, "प्रथम वर्ग न्यायदंडाधिकारी (JMFC)"],
    [/\bCROSS[\s-]?EXAMINATION\b/gi, "उलटतपासणी"],
    [/\bSESSIONS\s+COURT\b/gi, "सत्र न्यायालय"],
    [/\bDISTRICT\s+COURT\b/gi, "जिल्हा न्यायालय"],
    [/\bHIGH\s+COURT\b/gi, "उच्च न्यायालय"],
    [/\bSUPREME\s+COURT\b/gi, "सर्वोच्च न्यायालय"],
    [/\bCIVIL\s+COURT\b/gi, "दिवाणी न्यायालय"],
    [/\bCIVIL\s+JUDGE\b/gi, "दिवाणी न्यायाधीश"],
    [/\bLOK\s+ADALAT\b/gi, "लोकअदालत"],
    [/\bCHEQUE\s+BOUNCE\b/gi, "चेक बाऊन्स"],
    [/\bSUMMARY\s+SUIT\b/gi, "समरी दावा"],
    [/\bNEXT\s+HEARING\b/gi, "पुढील सुनावणी"],
    [/\bPOWER\s+OF\s+ATTORNEY\b/gi, "मुखत्यारपत्र"],
    [/\bBLDG\.?\b/gi, "इमारत"],
    [/\bNR\.?\b/gi, "जवळ"],
    [/\bOPP\.?\b/gi, "समोर"],
    [/\bRD\.?\b/gi, "रोड"],
    [/\bDIST\.?\b/gi, "जिल्हा"],
    [/\bTAL\.?\b/gi, "तालुका"]
];
const LEGAL_OFFLINE_DICT = {
    plaintiff: "वादी", complainant: "फिर्यादी", defendant: "प्रतिवादी",
    accused: "आरोपी", respondent: "प्रतिवादी", petitioner: "याचिकाकर्ता",
    advocate: "अ‍ॅडव्होकेट", court: "न्यायालय", judge: "न्यायाधीश",
    magistrate: "दंडाधिकारी", summons: "समन्स", warrant: "वॉरंट",
    bailable: "जामीनपात्र", bail: "जामीन", adjourned: "पुढे ढकलले",
    hearing: "सुनावणी", evidence: "पुरावा", arguments: "युक्तिवाद",
    judgment: "निकाल", order: "आदेश", decree: "हुकूमनामा",
    execution: "अंमलबजावणी", darkhast: "दरखास्त", affidavit: "प्रतिज्ञापत्र",
    vakalatnama: "वकीलपत्र", notice: "नोटीस", settlement: "तडजोड",
    compromise: "समझोता", appeal: "अपील", revision: "पुनरीक्षण",
    injunction: "मनाई हुकूम", stay: "स्थगिती", witness: "साक्षीदार",
    guarantor: "जामीनदार", borrower: "कर्जदार", recovery: "वसुली",
    claim: "दावा", suit: "दावा", petition: "याचिका", complaint: "तक्रार",
    mumbai: "मुंबई", pune: "पुणे", thane: "ठाणे", navi: "नवी", kurla: "कुर्ला",
    bandra: "वांद्रे", andheri: "अंधेरी", dadar: "दादर", borivali: "बोरिवली",
    kalyan: "कल्याण", nashik: "नाशिक", nagpur: "नागपूर", solapur: "सोलापूर",
    kolhapur: "कोल्हापूर", satara: "सातारा", maharashtra: "महाराष्ट्र",
    west: "पश्चिम", east: "पूर्व", north: "उत्तर", south: "दक्षिण",
    road: "रोड", colony: "कॉलनी", society: "सोसायटी", nagar: "नगर",
    finance: "फायनान्स", gold: "सोने", silver: "चांदी", loan: "कर्ज",
    bank: "बँक", cheque: "चेक", cash: "रोख", interest: "व्याज",
    principal: "मुद्दल", amount: "रक्कम", office: "ऑफिस", shop: "दुकान",
    shiv: "शिव", narayan: "नारायण", shri: "श्री", ganesh: "गणेश", laxmi: "लक्ष्मी"
};
const MAX_CACHE = 300;
const translitCache = new Map();
const meaningCache = new Map();
let chromeTranslatorPromise = null;
let initialized = false;
function cacheSet(map, key, val) {
    if (map.size >= MAX_CACHE) {
        const first = map.keys().next().value;
        if (first !== undefined)
            map.delete(first);
    }
    map.set(key, val);
}
export function hasLatinWords(text) {
    return /[A-Za-z]{2,}/.test(text || "");
}
export function hasDevanagari(text) {
    return /[\u0900-\u097F]/.test(text || "");
}
export function preprocessCourtMarathi(text) {
    let out = String(text || "");
    for (const [re, rep] of LEGAL_PHRASE_RULES)
        out = out.replace(re, rep);
    return out.replace(/\s{2,}/g, " ").trim();
}
export function offlineCourtMarathiFallback(text) {
    const pre = preprocessCourtMarathi(text);
    let replaced = 0;
    const out = pre.replace(/[A-Za-z]+/g, (word) => {
        const hit = LEGAL_OFFLINE_DICT[word.toLowerCase()];
        if (hit) {
            replaced++;
            return hit;
        }
        return word;
    });
    return replaced > 0 || hasDevanagari(out) ? out : "";
}
export function shouldOfferMarathiAssist(el) {
    if (!el)
        return false;
    const tag = el.tagName?.toUpperCase();
    if (tag !== "INPUT" && tag !== "TEXTAREA")
        return false;
    const inp = el;
    if (inp.disabled || inp.readOnly)
        return false;
    if (inp.getAttribute("data-no-mr-assist") === "1")
        return false;
    if (tag === "INPUT") {
        const t = String(inp.type || "text").toLowerCase();
        if (SKIP_TYPES.has(t))
            return false;
    }
    const splitCamel = (s) => s.replace(/([a-z])([A-Z])/g, "$1 $2");
    const idName = splitCamel(`${inp.id || ""} ${inp.name || ""}`);
    const ph = splitCamel(inp.getAttribute("placeholder") || "");
    if (ph.includes("@"))
        return false;
    if (SKIP_FIELD_RE.test(idName))
        return false;
    if (/\b(name|addr|address|place|city|purpose|note|remark|witness|guarantor|party|court|judge|stage|order|advocate|subject|title|desc|biz|lender|borrower|summary|hearing)\b/i.test(idName)) {
        return true;
    }
    if (SKIP_FIELD_RE.test(ph))
        return false;
    return true;
}
async function fetchGoogleInputToolsChunk(chunk, signal) {
    const clean = chunk.trim();
    if (!clean || !hasLatinWords(clean))
        return [chunk];
    const key = clean.toLowerCase();
    const cached = translitCache.get(key);
    if (cached)
        return cached;
    const url = `https://inputtools.google.com/request?text=${encodeURIComponent(clean)}&itc=mr-t-i0-und&num=4&cp=0&cs=1&ie=utf-8&oe=utf-8&app=demopage`;
    const res = await fetch(url, { signal });
    if (!res.ok)
        throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (Array.isArray(data) && data[0] === "SUCCESS" && Array.isArray(data[1]?.[0]?.[1])) {
        const cands = data[1][0][1]
            .map((s) => String(s || "").trim())
            .filter((s) => s.length > 0 && hasDevanagari(s));
        if (cands.length > 0) {
            const unique = Array.from(new Set(cands)).slice(0, 4);
            cacheSet(translitCache, key, unique);
            return unique;
        }
    }
    return [];
}
export async function fetchGoogleTransliterate(rawText, signal) {
    const pre = preprocessCourtMarathi(rawText);
    if (!hasLatinWords(pre)) {
        return { primary: hasDevanagari(pre) ? pre : "", alternates: [], source: "offline" };
    }
    const tokens = pre.split(/([^A-Za-z ]+)/);
    const latinIndices = [];
    for (let i = 0; i < tokens.length; i++) {
        if (hasLatinWords(tokens[i]))
            latinIndices.push(i);
    }
    try {
        const results = await Promise.all(latinIndices.map((idx) => fetchGoogleInputToolsChunk(tokens[idx], signal)));
        const rebuilt = [...tokens];
        let anyHit = false;
        for (let k = 0; k < latinIndices.length; k++) {
            const idx = latinIndices[k];
            const cands = results[k];
            if (cands.length > 0) {
                anyHit = true;
                const orig = tokens[idx];
                const lead = orig.match(/^\s*/)?.[0] || "";
                const trail = orig.match(/\s*$/)?.[0] || "";
                rebuilt[idx] = `${lead}${cands[0]}${trail}`;
            }
        }
        if (anyHit) {
            const primary = rebuilt.join("").replace(/\s{2,}/g, " ").trim();
            const alternates = [];
            if (latinIndices.length === 1 && results[0].length > 1) {
                const idx = latinIndices[0];
                const orig = tokens[idx];
                const lead = orig.match(/^\s*/)?.[0] || "";
                const trail = orig.match(/\s*$/)?.[0] || "";
                for (const alt of results[0].slice(1, 3)) {
                    const altTokens = [...tokens];
                    altTokens[idx] = `${lead}${alt}${trail}`;
                    const built = altTokens.join("").replace(/\s{2,}/g, " ").trim();
                    if (built && built !== primary && !alternates.includes(built))
                        alternates.push(built);
                }
            }
            return { primary, alternates, source: "google" };
        }
    }
    catch (err) {
        if (err?.name === "AbortError")
            throw err;
    }
    return { primary: offlineCourtMarathiFallback(rawText), alternates: [], source: "offline" };
}
async function getChromeTranslator() {
    if (chromeTranslatorPromise)
        return chromeTranslatorPromise;
    chromeTranslatorPromise = (async () => {
        try {
            const g = globalThis;
            if (!g.Translator || typeof g.Translator.availability !== "function")
                return null;
            const avail = await g.Translator.availability({ sourceLanguage: "en", targetLanguage: "mr" });
            if (avail !== "available")
                return null;
            return await g.Translator.create({ sourceLanguage: "en", targetLanguage: "mr" });
        }
        catch {
            return null;
        }
    })();
    return chromeTranslatorPromise;
}
export async function fetchMarathiMeaning(rawText, signal) {
    const clean = String(rawText || "").trim();
    if (!hasLatinWords(clean) || clean.length < 3 || clean.length > 260)
        return "";
    const key = clean.toLowerCase();
    const cached = meaningCache.get(key);
    if (cached !== undefined)
        return cached;
    const dictHit = offlineCourtMarathiFallback(clean);
    if (dictHit && !hasLatinWords(dictHit) && hasDevanagari(dictHit)) {
        cacheSet(meaningCache, key, dictHit);
        return dictHit;
    }
    try {
        const tr = await getChromeTranslator();
        if (tr) {
            const out = String((await tr.translate(clean)) || "").trim();
            if (out && hasDevanagari(out) && out.toLowerCase() !== key) {
                cacheSet(meaningCache, key, out);
                return out;
            }
        }
    }
    catch { }
    try {
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=en|mr`;
        const res = await fetch(url, { signal });
        if (!res.ok)
            return "";
        const data = await res.json();
        const text = String(data?.responseData?.translatedText || "").trim();
        const matchScore = Number(data?.responseData?.match ?? 0);
        if (text && matchScore >= 0.45 && hasDevanagari(text) && !/MYMEMORY WARNING|INVALID|QUERY LENGTH/i.test(text) && text.toLowerCase() !== key) {
            cacheSet(meaningCache, key, text);
            return text;
        }
    }
    catch (err) {
        if (err?.name === "AbortError")
            throw err;
    }
    return "";
}
export async function getMarathiSuggestions(rawText, signal) {
    const [tr, mean] = await Promise.all([
        fetchGoogleTransliterate(rawText, signal),
        fetchMarathiMeaning(rawText, signal).catch(() => "")
    ]);
    const cleanMean = mean && mean !== tr.primary && !tr.alternates.includes(mean) ? mean : "";
    return { primary: tr.primary, alternates: tr.alternates, meaning: cleanMean, source: tr.source };
}
function getSpeechRecognitionCtor() {
    const w = globalThis;
    return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}
function isAssistEnabled() {
    try {
        return localStorage.getItem("vcp_mr_assist") !== "off";
    }
    catch {
        return true;
    }
}
export function setMarathiAssistEnabled(on) {
    try {
        localStorage.setItem("vcp_mr_assist", on ? "on" : "off");
    }
    catch { }
}
export function initMarathiAssist() {
    if (initialized || typeof document === "undefined")
        return;
    initialized = true;
    let activeEl = null;
    let barEl = null;
    let debounceTimer = null;
    let undoTimer = null;
    let abortCtrl = null;
    let activeRec = null;
    let seq = 0;
    let dismissedForEl = new WeakSet();
    const stopVoice = () => { try {
        activeRec?.stop?.();
    }
    catch { } activeRec = null; };
    const removeBar = () => {
        stopVoice();
        if (debounceTimer) {
            clearTimeout(debounceTimer);
            debounceTimer = null;
        }
        if (undoTimer) {
            clearTimeout(undoTimer);
            undoTimer = null;
        }
        if (abortCtrl) {
            abortCtrl.abort();
            abortCtrl = null;
        }
        if (barEl) {
            barEl.remove();
            barEl = null;
        }
    };
    const ensureBar = (target) => {
        if (!barEl) {
            barEl = document.createElement("div");
            barEl.className = "mrAssistBar";
            barEl.setAttribute("role", "region");
            barEl.setAttribute("aria-label", "मराठी कायदेशीर भाषांतर सूचना");
        }
        if (barEl.previousElementSibling !== target)
            target.insertAdjacentElement("afterend", barEl);
        return barEl;
    };
    const startVoiceInput = (target, btn) => {
        const Ctor = getSpeechRecognitionCtor();
        if (!Ctor)
            return;
        if (activeRec) {
            stopVoice();
            btn.textContent = "🎤 बोला";
            return;
        }
        try {
            const rec = new Ctor();
            rec.lang = "mr-IN";
            rec.interimResults = false;
            rec.maxAlternatives = 1;
            activeRec = rec;
            btn.textContent = "🔴 ऐकत आहे...";
            rec.onresult = (ev) => {
                const spoken = String(ev?.results?.[0]?.[0]?.transcript || "").trim();
                if (spoken) {
                    const cur = String(target.value || "").trim();
                    target.value = cur ? `${cur} ${spoken}` : spoken;
                    target.dispatchEvent(new Event("input", { bubbles: true }));
                    target.dispatchEvent(new Event("change", { bubbles: true }));
                    target.focus();
                }
            };
            rec.onerror = () => { activeRec = null; btn.textContent = "🎤 बोला"; };
            rec.onend = () => { activeRec = null; btn.textContent = "🎤 बोला"; };
            rec.start();
        }
        catch {
            activeRec = null;
            btn.textContent = "🎤 बोला";
        }
    };
    const applyChoice = (target, chosen, original) => {
        target.value = chosen;
        target.dispatchEvent(new Event("input", { bubbles: true }));
        target.dispatchEvent(new Event("change", { bubbles: true }));
        target.focus();
        const bar = ensureBar(target);
        bar.innerHTML = "";
        const okSpan = document.createElement("span");
        okSpan.className = "mrAssistTag";
        okSpan.textContent = "✓ मराठी भरले";
        bar.appendChild(okSpan);
        const undoBtn = document.createElement("button");
        undoBtn.type = "button";
        undoBtn.className = "mrAssistUndo";
        undoBtn.textContent = "↩️ English परत";
        undoBtn.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            target.value = original;
            target.dispatchEvent(new Event("input", { bubbles: true }));
            target.dispatchEvent(new Event("change", { bubbles: true }));
            target.focus();
            scheduleSuggest(target, 60);
        });
        bar.appendChild(undoBtn);
        if (undoTimer)
            clearTimeout(undoTimer);
        undoTimer = setTimeout(() => { if (barEl && activeEl === target)
            removeBar(); }, 5500);
    };
    const renderSuggestions = (target, original, sug) => {
        if (activeEl !== target)
            return;
        if (!sug.primary && !sug.meaning) {
            removeBar();
            return;
        }
        const bar = ensureBar(target);
        bar.innerHTML = "";
        const tag = document.createElement("span");
        tag.className = "mrAssistTag";
        tag.textContent = sug.source === "google" ? "अ मराठी:" : "अ ऑफलाइन:";
        bar.appendChild(tag);
        const makeChip = (label, value, cls) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = cls;
            btn.textContent = label;
            btn.addEventListener("pointerdown", (e) => { e.preventDefault(); applyChoice(target, value, original); });
            return btn;
        };
        if (sug.primary)
            bar.appendChild(makeChip(sug.primary, sug.primary, "mrAssistChip"));
        for (const alt of sug.alternates)
            bar.appendChild(makeChip(alt, alt, "mrAssistChip mrAssistChipAlt"));
        if (sug.meaning)
            bar.appendChild(makeChip(`🌐 अर्थ: ${sug.meaning}`, sug.meaning, "mrAssistChip mrAssistChipMean"));
        if (getSpeechRecognitionCtor()) {
            const micBtn = document.createElement("button");
            micBtn.type = "button";
            micBtn.className = "mrAssistVoice";
            micBtn.textContent = "🎤 बोला";
            micBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); startVoiceInput(target, micBtn); });
            bar.appendChild(micBtn);
        }
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "mrAssistClose";
        closeBtn.textContent = "✕";
        closeBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); dismissedForEl.add(target); removeBar(); });
        bar.appendChild(closeBtn);
    };
    const scheduleSuggest = (target, delayMs = 220) => {
        if (!isAssistEnabled() || dismissedForEl.has(target))
            return;
        const val = String(target.value || "").trim();
        if (!val || !hasLatinWords(val)) {
            removeBar();
            return;
        }
        if (debounceTimer)
            clearTimeout(debounceTimer);
        if (undoTimer) {
            clearTimeout(undoTimer);
            undoTimer = null;
        }
        debounceTimer = setTimeout(async () => {
            if (activeEl !== target)
                return;
            const curVal = String(target.value || "").trim();
            if (!curVal || !hasLatinWords(curVal)) {
                removeBar();
                return;
            }
            if (abortCtrl)
                abortCtrl.abort();
            abortCtrl = new AbortController();
            const mySeq = ++seq;
            try {
                const sug = await getMarathiSuggestions(curVal, abortCtrl.signal);
                if (mySeq !== seq || activeEl !== target)
                    return;
                renderSuggestions(target, curVal, sug);
            }
            catch (err) {
                if (err?.name === "AbortError")
                    return;
            }
        }, delayMs);
    };
    document.addEventListener("focusin", (ev) => {
        const t = ev.target;
        if (!shouldOfferMarathiAssist(t)) {
            if (activeEl && t && barEl && !barEl.contains(t)) {
                activeEl = null;
                removeBar();
            }
            return;
        }
        activeEl = t;
        dismissedForEl = new WeakSet();
        if (hasLatinWords(t.value))
            scheduleSuggest(t, 120);
        else
            removeBar();
    }, true);
    document.addEventListener("input", (ev) => {
        const t = ev.target;
        if (!shouldOfferMarathiAssist(t))
            return;
        activeEl = t;
        dismissedForEl.delete(t);
        scheduleSuggest(t, 220);
    }, true);
    document.addEventListener("focusout", (ev) => {
        const next = ev.relatedTarget;
        if (next && barEl && barEl.contains(next))
            return;
        const prev = activeEl;
        setTimeout(() => { if (activeEl === prev && document.activeElement !== prev) {
            activeEl = null;
            removeBar();
        } }, 180);
    }, true);
    document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && barEl)
        removeBar(); }, true);
}
