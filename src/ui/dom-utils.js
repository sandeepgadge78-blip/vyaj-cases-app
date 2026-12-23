import { getIstParts } from "../core/ledger-v16.js";
const overlayStack = [];
const onCloseCallbacks = new Map();
const modalFocusMap = new Map();
let modalEscBound = false;
let popstateClosing = false;
export function esc(str) {
    const map = {
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    };
    return String(str ?? "").replace(/[&<>"']/g, (m) => map[m] ?? m);
}
export function isSafeImageDataUrl(url) {
    const s = String(url || "").trim();
    return /^data:image\/(png|jpe?g|webp|gif);base64,[a-zA-Z0-9+/=\s]+$/i.test(s);
}
export function cleanMobile(raw) {
    const d = String(raw || "").replace(/\D/g, "");
    if (d.length === 12 && d.startsWith("91"))
        return d.slice(2);
    if (d.length === 11 && d.startsWith("0"))
        return d.slice(1);
    return d.length >= 10 ? d.slice(-10) : d;
}
export function fmtDateShort(val) {
    if (!val)
        return "-";
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
        return fmtDateShort(getIstParts(val).isoDate);
    }
    if (typeof val === "object" && typeof val.toDate === "function") {
        return fmtDateShort(getIstParts(val.toDate()).isoDate);
    }
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
        const dt = new Date(s);
        if (!Number.isNaN(dt.getTime()))
            return fmtDateShort(getIstParts(dt).isoDate);
    }
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso)
        return `${iso[3]}/${iso[2]}/${iso[1]}`;
    return s || "-";
}
function marathiToRomanSkeleton(str) {
    if (!str)
        return "";
    const preConjuncts = String(str)
        .toLowerCase()
        .replace(/gyan/g, "dnyan")
        .replace(/क्ष/g, "ksh")
        .replace(/ज्ञ/g, "dny")
        .replace(/त्र/g, "tr")
        .replace(/श्र/g, "shr");
    const map = {
        "अ": "a", "आ": "a", "इ": "i", "ई": "i", "उ": "u", "ऊ": "u", "ऋ": "ri",
        "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au",
        "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n",
        "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
        "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
        "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
        "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
        "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh", "ष": "sh", "स": "s", "ह": "h", "ळ": "l",
        "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "ri",
        "ॅ": "e", "े": "e", "ै": "ai", "ॉ": "o", "ो": "o", "ौ": "au",
        "ं": "n", "ँ": "n", "ः": "h", "्": "", "़": "",
        "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9"
    };
    let out = "";
    for (const ch of preConjuncts)
        out += map[ch] !== undefined ? map[ch] : ch;
    return out.replace(/f/g, "ph").replace(/w/g, "v").replace(/[aeiou\s\-_.,]/g, "");
}
const searchIndex = new WeakMap();
export function prepareSmartSearch(query) {
    const q = String(query || "").toLowerCase().trim();
    if (!q)
        return () => true;
    const needle = marathiToRomanSkeleton(q);
    return (b) => {
        const rec = b;
        const text = [rec.name, rec.loanLabel, rec.mobile, rec.companyDept, rec.guarantor, rec.extraGuarantors, rec.note]
            .map(v => String(v || "")).join(" ").toLowerCase();
        if (text.includes(q))
            return true;
        if (!needle)
            return false;
        let entry = searchIndex.get(b);
        if (!entry || entry.text !== text) {
            entry = { text, skeleton: marathiToRomanSkeleton(text) };
            searchIndex.set(b, entry);
        }
        return entry.skeleton.includes(needle);
    };
}
export function matchesSmartSearch(b, query) {
    return prepareSmartSearch(query)(b);
}
export function showToast(msg, type = "info", durationMs = 2600) {
    let host = document.getElementById("vyajToastHost");
    if (!host) {
        host = document.createElement("div");
        host.id = "vyajToastHost";
        document.body.appendChild(host);
    }
    const el = document.createElement("div");
    el.className = `vyaj-toast ${type === "err" ? "err" : type === "ok" ? "ok" : ""}`;
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => el.remove(), durationMs);
}
export function triggerCall(mobile) {
    const num = cleanMobile(mobile);
    if (num.length < 10) {
        showToast("या खात्याचा वैध १० अंकी मोबाईल नंबर सेव्ह नाही.", "err");
        return;
    }
    const a = document.createElement("a");
    a.href = `tel:${num}`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 250);
}
export function openWhatsApp(mobile, text) {
    const num = cleanMobile(mobile);
    const target = num.length === 10 ? `91${num}` : num;
    const cleanText = String(text || "").trim();
    if (target.length < 10 && !cleanText)
        return false;
    const url = target.length >= 10
        ? `https://wa.me/${target}?text=${encodeURIComponent(text)}`
        : `https://wa.me/?text=${encodeURIComponent(text)}`;
    try {
        const win = window.open(url, "_blank", "noopener,noreferrer");
        void win;
        return true;
    }
    catch {
        return false;
    }
}
export function compressImageFileToDataUrl(file, { maxDim = 600, quality = 0.7, maxChars = 240000 } = {}) {
    return new Promise((resolve, reject) => {
        if (!file) {
            reject(new Error("कोणतीही इमेज फाईल निवडलेली नाही."));
            return;
        }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("फाईल वाचता आली नाही."));
        reader.onload = (e) => {
            const img = new Image();
            img.onerror = () => reject(new Error("अवैध फोटो फॉरमॅट."));
            img.onload = () => {
                try {
                    const longest = Math.max(img.width || 1, img.height || 1);
                    const scale = Math.min(1, maxDim / longest);
                    const c = document.createElement("canvas");
                    c.width = Math.max(1, Math.round(img.width * scale));
                    c.height = Math.max(1, Math.round(img.height * scale));
                    const ctx = c.getContext("2d");
                    if (!ctx)
                        throw new Error("Canvas context उपलब्ध नाही");
                    ctx.drawImage(img, 0, 0, c.width, c.height);
                    const qualities = [quality, Math.min(quality, 0.52), 0.38];
                    const tryEncode = (mime, q) => {
                        try {
                            return c.toDataURL(mime, q);
                        }
                        catch {
                            return "";
                        }
                    };
                    let best = "";
                    for (const mime of ["image/webp", "image/jpeg"]) {
                        for (const q of qualities) {
                            const out = tryEncode(mime, q);
                            if (out.startsWith(`data:${mime}`) && out.length <= maxChars) {
                                resolve(out);
                                return;
                            }
                            if (out.startsWith("data:image/") && (!best || out.length < best.length)) {
                                best = out;
                            }
                        }
                    }
                    if (best && best.length <= maxChars) {
                        resolve(best);
                        return;
                    }
                    reject(new Error("फोटो खूप मोठा आहे — कृपया छोटा किंवा कमी रिझोल्यूशन फोटो निवडा."));
                }
                catch (err) {
                    reject(err instanceof Error ? err : new Error(String(err || "Image compress error")));
                }
            };
            img.src = String(e.target?.result || "");
        };
        reader.readAsDataURL(file);
    });
}
export function openModal(modalId, htmlContent, { maxWidth = "660px", onAfterRender, onClose } = {}) {
    const prevClose = onCloseCallbacks.get(modalId);
    if (typeof prevClose === "function" && prevClose !== onClose) {
        onCloseCallbacks.delete(modalId);
        try {
            prevClose();
        }
        catch { }
    }
    const safeMaxWidth = /^\d{1,4}(?:\.\d+)?(?:px|%|rem|em|vw|ch)$/i.test(String(maxWidth || "").trim())
        ? String(maxWidth).trim()
        : "660px";
    let modal = document.getElementById(modalId);
    if (!modal) {
        modal = document.createElement("div");
        modal.id = modalId;
        modal.className = "modal-backdrop hidden";
        modal.setAttribute?.("role", "dialog");
        modal.setAttribute?.("aria-modal", "true");
        modal.innerHTML = `<div class="modal-card" style="max-width:${safeMaxWidth};" tabindex="-1"></div>`;
        document.body.appendChild(modal);
        modal.addEventListener?.("click", (ev) => {
            if (ev.target === modal)
                closeModal(modalId);
        });
    }
    else {
        modal.setAttribute?.("role", "dialog");
        modal.setAttribute?.("aria-modal", "true");
        const existingCard = modal.querySelector?.(".modal-card");
        if (existingCard?.style)
            existingCard.style.maxWidth = safeMaxWidth;
    }
    if (!modalEscBound && typeof window !== "undefined" && typeof window.addEventListener === "function") {
        modalEscBound = true;
        window.addEventListener("keydown", (ev) => {
            if (ev.key !== "Escape")
                return;
            if (document.getElementById("vyajPinOverlay"))
                return;
            const topId = overlayStack[overlayStack.length - 1];
            if (topId) {
                ev.preventDefault();
                closeModal(topId);
            }
        });
    }
    overlayStack.forEach((id) => {
        if (id !== modalId)
            document.getElementById(id)?.classList.add("hidden");
    });
    const alreadyOpen = overlayStack.includes(modalId);
    if (!alreadyOpen &&
        typeof document !== "undefined" &&
        typeof HTMLElement !== "undefined" &&
        document.activeElement instanceof HTMLElement) {
        modalFocusMap.set(modalId, document.activeElement);
    }
    const card = modal.querySelector(".modal-card");
    if (card && htmlContent !== undefined) {
        card.style.maxWidth = safeMaxWidth;
        card.innerHTML = htmlContent;
    }
    modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    const idx = overlayStack.indexOf(modalId);
    if (idx !== -1)
        overlayStack.splice(idx, 1);
    overlayStack.push(modalId);
    if (typeof onClose === "function")
        onCloseCallbacks.set(modalId, onClose);
    else
        onCloseCallbacks.delete(modalId);
    if (!alreadyOpen && (typeof history === "undefined" || !history.state?.vyajHomeGuard)) {
        try {
            history.pushState({ vyajModal: modalId, ts: Date.now() }, "");
        }
        catch { }
    }
    if (typeof onAfterRender === "function")
        onAfterRender(card, modal);
    const containsActive = typeof modal.contains === "function"
        && modal.contains(document.activeElement);
    if (!alreadyOpen && card && !containsActive && typeof card.querySelector === "function") {
        const firstFocus = card.querySelector("button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])");
        try {
            (firstFocus || card).focus?.({ preventScroll: true });
        }
        catch { }
    }
    return modal;
}
export function openConfirmDialog({ title = "खात्री करा", message = "", confirmText = "हो, पुढे जा", cancelText = "रद्द करा", danger = false } = {}) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (val) => {
            if (settled)
                return;
            settled = true;
            onCloseCallbacks.delete("vyajConfirmDialog");
            closeModal("vyajConfirmDialog");
            resolve(val);
        };
        openModal("vyajConfirmDialog", `
      <div class="modal-head">
        <h3>${esc(title)}</h3>
        <button type="button" class="sm" id="vcdCloseBtn">✕</button>
      </div>
      <div class="meta-box" style="margin-bottom:11px; white-space:pre-line; line-height:1.5; font-size:0.84rem;">${esc(message)}</div>
      <div class="row" style="gap:8px;">
        <button type="button" class="sm" style="flex:1;" id="vcdCancelBtn">${esc(cancelText)}</button>
        <button type="button" class="${danger ? "danger" : "success"} sm" style="flex:1.2;" id="vcdOkBtn">${esc(confirmText)}</button>
      </div>
    `, {
            maxWidth: "430px",
            onClose: () => finish(false),
            onAfterRender: (card) => {
                card?.querySelector("#vcdCloseBtn")?.addEventListener("click", () => finish(false));
                card?.querySelector("#vcdCancelBtn")?.addEventListener("click", () => finish(false));
                card?.querySelector("#vcdOkBtn")?.addEventListener("click", () => finish(true));
                setTimeout(() => card?.querySelector("#vcdOkBtn")?.focus(), 40);
            }
        });
    });
}
export function openPromptDialog({ title = "माहिती टाका", message = "", label = "", defaultValue = "", placeholder = "", inputType = "text", inputMode = "", min = "", step = "", presets = [], confirmText = "सेव्ह करा", cancelText = "रद्द करा", required = true, checkboxLabel = "", checkboxDefault = false, selectLabel = "", selectOptions = [] } = {}) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (val) => {
            if (settled)
                return;
            settled = true;
            closeModal("vyajPromptDialog");
            resolve(val);
        };
        const presetHtml = Array.isArray(presets) && presets.length
            ? `<div class="row" style="gap:5px; margin-top:6px;">${presets.map((p) => `<button type="button" class="xs" data-vpd-preset="${esc(p.value)}">${esc(p.label)}</button>`).join("")}</div>`
            : "";
        const selectHtml = Array.isArray(selectOptions) && selectOptions.length
            ? `
        <div class="field" style="margin-top:8px;">
          <label>${esc(selectLabel || "पर्याय")}</label>
          <select id="vpdSel">${selectOptions.map((o) => `<option value="${esc(o.value)}" ${o.selected ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>
        </div>
      `
            : "";
        const checkHtml = checkboxLabel
            ? `
        <label class="row" style="gap:8px; margin-top:9px; font-size:0.78rem; cursor:pointer;">
          <input type="checkbox" id="vpdChk" ${checkboxDefault ? "checked" : ""} />
          <span>${esc(checkboxLabel)}</span>
        </label>
      `
            : "";
        openModal("vyajPromptDialog", `
      <div class="modal-head">
        <h3>${esc(title)}</h3>
        <button type="button" class="sm" id="vpdCloseBtn">✕</button>
      </div>
      ${message ? `<div class="muted" style="margin-bottom:8px; white-space:pre-line; font-size:0.78rem;">${esc(message)}</div>` : ""}
      <div class="meta-box" style="margin-bottom:10px;">
        <div class="field">
          ${label ? `<label>${esc(label)}</label>` : ""}
          <input
            type="${esc(inputType)}"
            ${inputMode ? `inputmode="${esc(inputMode)}"` : ""}
            ${min !== "" ? `min="${esc(min)}"` : ""}
            ${step !== "" ? `step="${esc(step)}"` : ""}
            id="vpdInp"
            value="${esc(defaultValue)}"
            placeholder="${esc(placeholder)}"
          />
        </div>
        ${presetHtml}
        ${selectHtml}
        ${checkHtml}
      </div>
      <div class="row" style="gap:8px;">
        <button type="button" class="sm" style="flex:1;" id="vpdCancelBtn">${esc(cancelText)}</button>
        <button type="button" class="success sm" style="flex:1.2;" id="vpdOkBtn">${esc(confirmText)}</button>
      </div>
    `, {
            maxWidth: "440px",
            onClose: () => finish(null),
            onAfterRender: (card) => {
                const inp = card?.querySelector("#vpdInp");
                const submit = () => {
                    const val = String(inp?.value ?? "");
                    if (required && !val.trim()) {
                        showToast("कृपया वैध माहिती भरा.", "err");
                        inp?.focus();
                        return;
                    }
                    const extra = {};
                    if (selectOptions.length)
                        extra.selected = card?.querySelector("#vpdSel")?.value || "";
                    if (checkboxLabel)
                        extra.checked = Boolean(card?.querySelector("#vpdChk")?.checked);
                    onCloseCallbacks.delete("vyajPromptDialog");
                    finish({ value: val, ...extra });
                };
                card?.querySelector("#vpdCloseBtn")?.addEventListener("click", () => finish(null));
                card?.querySelector("#vpdCancelBtn")?.addEventListener("click", () => finish(null));
                card?.querySelector("#vpdOkBtn")?.addEventListener("click", submit);
                card?.querySelectorAll("[data-vpd-preset]").forEach((btn) => {
                    btn.addEventListener("click", () => {
                        if (inp) {
                            inp.value = btn.getAttribute("data-vpd-preset") || "";
                            inp.focus();
                        }
                    });
                });
                inp?.addEventListener("keydown", (ev) => {
                    if (ev.key === "Enter") {
                        ev.preventDefault();
                        submit();
                    }
                });
                setTimeout(() => { inp?.focus(); try {
                    inp?.select();
                }
                catch { } }, 40);
            }
        });
    });
}
export function closeModal(modalId) {
    const el = document.getElementById(modalId);
    if (el)
        el.classList.add("hidden");
    const idx = overlayStack.indexOf(modalId);
    if (idx !== -1)
        overlayStack.splice(idx, 1);
    if (!popstateClosing && typeof history !== "undefined") {
        try {
            if (history.state?.vyajModal === modalId && typeof history.replaceState === "function") {
                history.replaceState(null, "");
            }
        }
        catch { }
    }
    const cb = onCloseCallbacks.get(modalId);
    if (typeof cb === "function") {
        onCloseCallbacks.delete(modalId);
        try {
            cb();
        }
        catch { }
    }
    const prevFocus = modalFocusMap.get(modalId);
    modalFocusMap.delete(modalId);
    const topId = overlayStack[overlayStack.length - 1];
    if (topId) {
        document.getElementById(topId)?.classList.remove("hidden");
    }
    else {
        document.body.style.overflow = "";
        if (prevFocus && typeof document.body?.contains === "function" && document.body.contains(prevFocus)) {
            try {
                prevFocus.focus?.({ preventScroll: true });
            }
            catch { }
        }
    }
}
export function closeAllModals() {
    const toClose = [...overlayStack];
    overlayStack.length = 0;
    if (typeof history !== "undefined") {
        try {
            if (history.state?.vyajModal && typeof history.replaceState === "function") {
                history.replaceState(null, "");
            }
        }
        catch { }
    }
    toClose.forEach((id) => {
        document.getElementById(id)?.classList.add("hidden");
        modalFocusMap.delete(id);
        const cb = onCloseCallbacks.get(id);
        if (typeof cb === "function") {
            onCloseCallbacks.delete(id);
            try {
                cb();
            }
            catch { }
        }
    });
    for (const [id, cb] of Array.from(onCloseCallbacks.entries())) {
        onCloseCallbacks.delete(id);
        modalFocusMap.delete(id);
        try {
            cb();
        }
        catch { }
    }
    document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
    document.body.style.overflow = "";
}
if (typeof window !== "undefined") {
    window.addEventListener("popstate", (event) => {
        if (overlayStack.length > 0) {
            const topId = overlayStack[overlayStack.length - 1];
            event.stopImmediatePropagation();
            if (!history.state?.vyajHomeGuard) {
                history.pushState({ vyajHomeGuard: true }, "");
            }
            popstateClosing = true;
            try {
                closeModal(topId);
            }
            finally {
                popstateClosing = false;
            }
        }
    });
}
export function printPureWhiteA4(htmlContent, immediate = false) {
    let printArea = document.getElementById("printArea");
    if (!printArea) {
        printArea = document.createElement("div");
        printArea.id = "printArea";
        document.body.appendChild(printArea);
    }
    printArea.innerHTML = htmlContent;
    const oldScheme = document.documentElement.style.colorScheme;
    const wasLight = document.body.classList.contains("light-mode");
    document.documentElement.style.colorScheme = "light";
    if (!wasLight)
        document.body.classList.add("light-mode");
    let restored = false;
    const restoreTheme = () => {
        if (restored)
            return;
        restored = true;
        window.removeEventListener("afterprint", restoreTheme);
        document.documentElement.style.colorScheme = oldScheme;
        if (!wasLight)
            document.body.classList.remove("light-mode");
    };
    window.addEventListener("afterprint", restoreTheme, { once: true });
    const launchPrint = () => {
        try {
            window.print();
        }
        catch {
            showToast("प्रिंट उघडता आली नाही. पुन्हा प्रयत्न करा.", "err");
        }
        finally {
            setTimeout(restoreTheme, 1800);
        }
    };
    if (immediate)
        launchPrint();
    else
        setTimeout(launchPrint, 60);
}
const RING_CIRC = 113.1;
export function buildRingSvg(pct, colorHex) {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(pct || 0))));
    const offset = (RING_CIRC * (1 - clamped / 100)).toFixed(1);
    return `
    <div class="ring-box">
      <svg viewBox="0 0 44 44" class="ring-svg">
        <circle cx="22" cy="22" r="18" class="ring-track"></circle>
        <circle cx="22" cy="22" r="18" class="ring-fill"
          style="stroke:${colorHex}; stroke-dasharray:${RING_CIRC}; stroke-dashoffset:${offset};"></circle>
      </svg>
      <span class="ring-txt" style="color:${colorHex};">${clamped}%</span>
    </div>
  `;
}
