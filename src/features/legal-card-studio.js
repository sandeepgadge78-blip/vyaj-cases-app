import { esc, openModal, closeModal, showToast } from "../ui/dom-utils.js";
const PREFS_KEY = "vcp_legal_card_prefs_v1";
const DEFAULT_PREFS = {
    theme: "royal",
    lang: "mr",
    showLicense: true,
    showCourt: true,
    showEmail: true,
    showAddress: true,
    showQr: true,
    showSig: false,
    showBank: true,
    showAdvocate: true
};
const safeImgSrc = (s) => typeof s === "string" && /^data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/.test(s) ? s : "";
function loadPrefs() {
    try {
        const raw = localStorage.getItem(PREFS_KEY);
        if (raw)
            return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
    }
    catch { }
    return { ...DEFAULT_PREFS };
}
function savePrefs(p) {
    try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(p));
    }
    catch { }
}
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
        GF_EXP[i] = x;
        GF_LOG[x] = i;
        x <<= 1;
        if (x & 0x100)
            x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++)
        GF_EXP[i] = GF_EXP[i - 255];
})();
function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}
function rsGeneratorPoly(deg) {
    let poly = [1];
    for (let i = 0; i < deg; i++) {
        const next = new Array(poly.length + 1).fill(0);
        const root = GF_EXP[i];
        for (let j = 0; j < poly.length; j++) {
            next[j] ^= poly[j];
            next[j + 1] ^= gfMul(poly[j], root);
        }
        poly = next;
    }
    return Uint8Array.from(poly);
}
function rsRemainder(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const res = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
        const factor = data[i] ^ res[0];
        for (let j = 0; j < ecLen - 1; j++)
            res[j] = res[j + 1];
        res[ecLen - 1] = 0;
        if (factor !== 0) {
            for (let j = 0; j < ecLen; j++)
                res[j] ^= gfMul(gen[j + 1], factor);
        }
    }
    return res;
}
const QR_SPECS = [
    { ver: 1, size: 21, dataBytes: 19, ecPerBlock: 7, blocks: [19], align: [], verInfo: 0 },
    { ver: 2, size: 25, dataBytes: 34, ecPerBlock: 10, blocks: [34], align: [6, 18], verInfo: 0 },
    { ver: 3, size: 29, dataBytes: 55, ecPerBlock: 15, blocks: [55], align: [6, 22], verInfo: 0 },
    { ver: 4, size: 33, dataBytes: 80, ecPerBlock: 20, blocks: [80], align: [6, 26], verInfo: 0 },
    { ver: 5, size: 37, dataBytes: 108, ecPerBlock: 26, blocks: [108], align: [6, 30], verInfo: 0 },
    { ver: 6, size: 41, dataBytes: 136, ecPerBlock: 18, blocks: [68, 68], align: [6, 34], verInfo: 0 },
    { ver: 7, size: 45, dataBytes: 156, ecPerBlock: 20, blocks: [78, 78], align: [6, 22, 38], verInfo: 0x07c94 },
    { ver: 8, size: 49, dataBytes: 194, ecPerBlock: 24, blocks: [97, 97], align: [6, 24, 42], verInfo: 0x085bc },
    { ver: 9, size: 53, dataBytes: 232, ecPerBlock: 30, blocks: [116, 116], align: [6, 26, 46], verInfo: 0x09a99 },
    { ver: 10, size: 57, dataBytes: 274, ecPerBlock: 18, blocks: [68, 68, 69, 69], align: [6, 28, 50], verInfo: 0x0a4d3 },
    { ver: 11, size: 61, dataBytes: 324, ecPerBlock: 20, blocks: [81, 81, 81, 81], align: [6, 30, 54], verInfo: 0x0bbf6 },
    { ver: 12, size: 65, dataBytes: 370, ecPerBlock: 24, blocks: [92, 92, 93, 93], align: [6, 32, 58], verInfo: 0x0c762 }
];
const QR_FORMAT_L = [0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976];
export function encodeQrMatrix(text) {
    const utf8 = new TextEncoder().encode(text);
    const spec = QR_SPECS.find((s) => {
        const hdrBits = s.ver >= 10 ? 20 : 12;
        return Math.ceil((hdrBits + utf8.length * 8) / 8) <= s.dataBytes;
    });
    if (!spec)
        return null;
    const bits = [];
    const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i--)
            bits.push((val >>> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(utf8.length, spec.ver >= 10 ? 16 : 8);
    for (let i = 0; i < utf8.length; i++)
        pushBits(utf8[i], 8);
    const maxBits = spec.dataBytes * 8;
    for (let i = 0; i < 4 && bits.length < maxBits; i++)
        bits.push(0);
    while (bits.length % 8 !== 0)
        bits.push(0);
    const dataCw = new Uint8Array(spec.dataBytes);
    for (let i = 0; i < bits.length / 8; i++) {
        let b = 0;
        for (let j = 0; j < 8; j++)
            b = (b << 1) | bits[i * 8 + j];
        dataCw[i] = b;
    }
    let padIdx = 0;
    for (let i = bits.length / 8; i < spec.dataBytes; i++) {
        dataCw[i] = padIdx++ % 2 === 0 ? 0xec : 0x11;
    }
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const blen of spec.blocks) {
        const blk = dataCw.slice(offset, offset + blen);
        offset += blen;
        dataBlocks.push(blk);
        ecBlocks.push(rsRemainder(blk, spec.ecPerBlock));
    }
    const finalCw = [];
    const maxDataLen = Math.max(...spec.blocks);
    for (let i = 0; i < maxDataLen; i++) {
        for (const blk of dataBlocks)
            if (i < blk.length)
                finalCw.push(blk[i]);
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
        for (const ec of ecBlocks)
            finalCw.push(ec[i]);
    }
    const n = spec.size;
    const mod = new Uint8Array(n * n);
    const isFunc = new Uint8Array(n * n);
    const setFn = (x, y, dark) => {
        if (x < 0 || y < 0 || x >= n || y >= n)
            return;
        mod[y * n + x] = dark ? 1 : 0;
        isFunc[y * n + x] = 1;
    };
    const drawFinder = (cx, cy) => {
        for (let dy = -4; dy <= 4; dy++) {
            for (let dx = -4; dx <= 4; dx++) {
                const d = Math.max(Math.abs(dx), Math.abs(dy));
                setFn(cx + dx, cy + dy, d !== 2 && d !== 4);
            }
        }
    };
    drawFinder(3, 3);
    drawFinder(n - 4, 3);
    drawFinder(3, n - 4);
    for (let i = 8; i < n - 8; i++) {
        setFn(i, 6, i % 2 === 0);
        setFn(6, i, i % 2 === 0);
    }
    for (const ay of spec.align) {
        for (const ax of spec.align) {
            if ((ax === 6 && ay === 6) || (ax === 6 && ay === n - 7) || (ax === n - 7 && ay === 6))
                continue;
            for (let dy = -2; dy <= 2; dy++) {
                for (let dx = -2; dx <= 2; dx++) {
                    const d = Math.max(Math.abs(dx), Math.abs(dy));
                    setFn(ax + dx, ay + dy, d !== 1);
                }
            }
        }
    }
    for (let i = 0; i <= 8; i++) {
        if (i !== 6) {
            setFn(8, i, false);
            setFn(i, 8, false);
        }
    }
    for (let i = 0; i < 8; i++) {
        setFn(n - 1 - i, 8, false);
        setFn(8, n - 1 - i, false);
    }
    setFn(8, n - 8, true);
    if (spec.verInfo) {
        for (let i = 0; i < 18; i++) {
            const bit = ((spec.verInfo >>> i) & 1) === 1;
            const a = n - 11 + (i % 3);
            const b = Math.floor(i / 3);
            setFn(a, b, bit);
            setFn(b, a, bit);
        }
    }
    let bitIdx = 0;
    const totalBits = finalCw.length * 8;
    for (let right = n - 1; right >= 1; right -= 2) {
        if (right === 6)
            right = 5;
        for (let vert = 0; vert < n; vert++) {
            const y = ((right + 1) & 2) === 0 ? n - 1 - vert : vert;
            for (let j = 0; j < 2; j++) {
                const x = right - j;
                if (isFunc[y * n + x])
                    continue;
                let dark = false;
                if (bitIdx < totalBits) {
                    dark = ((finalCw[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
                    bitIdx++;
                }
                mod[y * n + x] = dark ? 1 : 0;
            }
        }
    }
    const maskCond = (m, x, y) => {
        switch (m) {
            case 0: return (x + y) % 2 === 0;
            case 1: return y % 2 === 0;
            case 2: return x % 3 === 0;
            case 3: return (x + y) % 3 === 0;
            case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
            case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
            case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
            default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
        }
    };
    const applyFormat = (buf, mask) => {
        const f = QR_FORMAT_L[mask];
        const put = (x, y, bit) => { buf[y * n + x] = bit; };
        for (let i = 0; i <= 5; i++)
            put(8, i, (f >>> i) & 1);
        put(8, 7, (f >>> 6) & 1);
        put(8, 8, (f >>> 7) & 1);
        put(7, 8, (f >>> 8) & 1);
        for (let i = 9; i < 15; i++)
            put(14 - i, 8, (f >>> i) & 1);
        for (let i = 0; i < 8; i++)
            put(n - 1 - i, 8, (f >>> i) & 1);
        for (let i = 8; i < 15; i++)
            put(8, n - 15 + i, (f >>> i) & 1);
        put(8, n - 8, 1);
    };
    const penalty = (buf) => {
        let score = 0;
        for (let y = 0; y < n; y++) {
            let runC = buf[y * n], runL = 1;
            for (let x = 1; x < n; x++) {
                const c = buf[y * n + x];
                if (c === runC) {
                    runL++;
                    if (runL === 5)
                        score += 3;
                    else if (runL > 5)
                        score++;
                }
                else {
                    runC = c;
                    runL = 1;
                }
            }
        }
        for (let x = 0; x < n; x++) {
            let runC = buf[x], runL = 1;
            for (let y = 1; y < n; y++) {
                const c = buf[y * n + x];
                if (c === runC) {
                    runL++;
                    if (runL === 5)
                        score += 3;
                    else if (runL > 5)
                        score++;
                }
                else {
                    runC = c;
                    runL = 1;
                }
            }
        }
        for (let y = 0; y < n - 1; y++) {
            for (let x = 0; x < n - 1; x++) {
                const c = buf[y * n + x];
                if (c === buf[y * n + x + 1] && c === buf[(y + 1) * n + x] && c === buf[(y + 1) * n + x + 1])
                    score += 3;
            }
        }
        return score;
    };
    let bestBuf = mod;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
        const cand = new Uint8Array(mod);
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) {
                if (!isFunc[y * n + x] && maskCond(m, x, y))
                    cand[y * n + x] ^= 1;
            }
        }
        applyFormat(cand, m);
        const sc = penalty(cand);
        if (sc < bestScore) {
            bestScore = sc;
            bestBuf = cand;
        }
    }
    return { size: n, modules: bestBuf };
}
export function buildVCardPayload(p, prefs) {
    const name = (p.ownerNameEn || p.ownerNameMr || p.companyName || p.appName || "Legal Office").trim();
    const org = (p.companyName || p.appName || "").trim();
    const addr = [p.officeAddress, p.cityPin].filter(Boolean).join(", ");
    const notes = [
        prefs.showLicense && p.licenseNumbers ? `License: ${p.licenseNumbers}` : "",
        prefs.showCourt && p.defaultCourtName ? `Court: ${p.defaultCourtName}` : ""
    ].filter(Boolean).join(" | ");
    const lines = [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `FN:${name}`,
        org ? `ORG:${org}` : "",
        p.designation ? `TITLE:${p.designation}` : "",
        p.mobile ? `TEL;TYPE=CELL:${p.mobile}` : "",
        p.altMobile ? `TEL;TYPE=WORK:${p.altMobile}` : "",
        prefs.showEmail && p.email ? `EMAIL:${p.email}` : "",
        prefs.showAddress && addr ? `ADR;TYPE=WORK:;;${addr};;;;` : "",
        notes ? `NOTE:${notes}` : "",
        "END:VCARD"
    ].filter(Boolean);
    return lines.join("\n");
}
export function buildUpiUri(p) {
    const pa = (p.upiId || "").trim();
    if (!pa)
        return "";
    const pn = encodeURIComponent((p.companyName || p.ownerNameEn || p.appName || "Legal Office").trim());
    return `upi://pay?pa=${encodeURIComponent(pa)}&pn=${pn}&cu=INR`;
}
function loadImage(src) {
    if (!src)
        return Promise.resolve(null);
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
}
function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}
function drawScales(ctx, cx, cy, s, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3.2 * s;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx, cy - 26 * s);
    ctx.lineTo(cx, cy + 22 * s);
    ctx.moveTo(cx - 16 * s, cy + 22 * s);
    ctx.lineTo(cx + 16 * s, cy + 22 * s);
    ctx.moveTo(cx - 28 * s, cy - 14 * s);
    ctx.lineTo(cx + 28 * s, cy - 14 * s);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy - 27 * s, 3.5 * s, 0, Math.PI * 2);
    ctx.fill();
    for (const dx of [-26, 26]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * s, cy - 14 * s);
        ctx.lineTo(cx + (dx - 9) * s, cy + 4 * s);
        ctx.moveTo(cx + dx * s, cy - 14 * s);
        ctx.lineTo(cx + (dx + 9) * s, cy + 4 * s);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx + dx * s, cy + 4 * s, 10 * s, 0, Math.PI, false);
        ctx.stroke();
    }
    ctx.restore();
}
function drawQrOnCanvas(ctx, payload, x, y, boxSize, fg, bg, borderColor) {
    const qr = encodeQrMatrix(payload);
    ctx.save();
    rrect(ctx, x, y, boxSize, boxSize, 12);
    ctx.fillStyle = bg;
    ctx.fill();
    if (borderColor) {
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 2;
        ctx.stroke();
    }
    if (qr) {
        const quiet = 2;
        const cell = (boxSize - 16) / (qr.size + quiet * 2);
        const ox = x + 8 + quiet * cell;
        const oy = y + 8 + quiet * cell;
        ctx.fillStyle = fg;
        for (let r = 0; r < qr.size; r++) {
            for (let c = 0; c < qr.size; c++) {
                if (qr.modules[r * qr.size + c]) {
                    ctx.fillRect(Math.floor(ox + c * cell), Math.floor(oy + r * cell), Math.ceil(cell), Math.ceil(cell));
                }
            }
        }
    }
    ctx.restore();
}
function drawLogoOrEmblem(ctx, logo, cx, cy, radius, bgColor, accentColor) {
    ctx.save();
    if (logo) {
        rrect(ctx, cx - radius, cy - radius, radius * 2, radius * 2, 16);
        ctx.clip();
        ctx.drawImage(logo, cx - radius, cy - radius, radius * 2, radius * 2);
        ctx.restore();
        ctx.save();
        rrect(ctx, cx - radius, cy - radius, radius * 2, radius * 2, 16);
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 2.5;
        ctx.stroke();
    }
    else {
        ctx.fillStyle = bgColor;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
        drawScales(ctx, cx, cy, radius / 44, accentColor);
    }
    ctx.restore();
}
function drawSignatureBadge(ctx, sig, x, y, w, h, lightBg) {
    if (!sig)
        return;
    ctx.save();
    rrect(ctx, x, y, w, h, 8);
    ctx.fillStyle = lightBg ? "rgba(255,255,255,0.92)" : "rgba(255,255,255,0.95)";
    ctx.fill();
    const pad = 6;
    const sc = Math.min((w - pad * 2) / Math.max(sig.width, 1), (h - pad * 2) / Math.max(sig.height, 1));
    const dw = sig.width * sc;
    const dh = sig.height * sc;
    ctx.drawImage(sig, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
}
const PALETTES = {
    royal: {
        bg1: "#0a1628", bg2: "#112240", title: "#f8fafc", sub: "#f0ce6e", text: "#e2e8f0", muted: "#cbd5e1",
        accent: "#d4af37", pillBg: "rgba(212,175,55,0.16)", pillText: "#f7df94", qrFg: "#0a1628", qrBg: "#f8fafc", isLight: false
    },
    titanium: {
        bg1: "#0f172a", bg2: "#1e293b", title: "#f8fafc", sub: "#93c5fd", text: "#e2e8f0", muted: "#94a3b8",
        accent: "#60a5fa", pillBg: "rgba(16,185,129,0.15)", pillText: "#34d399", qrFg: "#0f172a", qrBg: "#ffffff", isLight: false
    },
    ivory: {
        bg1: "#faf6ef", bg2: "#f3ece0", title: "#1f2937", sub: "#6b1d2f", text: "#1f2937", muted: "#4b5563",
        accent: "#6b1d2f", pillBg: "rgba(107,29,47,0.09)", pillText: "#6b1d2f", qrFg: "#1f2937", qrBg: "#ffffff", isLight: true
    },
    emerald: {
        bg1: "#052e2b", bg2: "#0b443e", title: "#ffffff", sub: "#a7f3d0", text: "#ecfdf5", muted: "#d1fae5",
        accent: "#e5c17b", pillBg: "rgba(229,193,123,0.16)", pillText: "#fde68a", qrFg: "#052e2b", qrBg: "#f8fafc", isLight: false
    },
    split: {
        bg1: "#0f172a", bg2: "#1e3a5f", title: "#0f172a", sub: "#1d4ed8", text: "#0f172a", muted: "#334155",
        accent: "#1d4ed8", pillBg: "#e2e8f0", pillText: "#0f172a", qrFg: "#0f172a", qrBg: "#ffffff", isLight: true
    }
};
function drawThemeBackdrop(ctx, theme, W, H) {
    const pal = PALETTES[theme];
    if (theme === "split") {
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(0, 0, W, H);
        const g = ctx.createLinearGradient(0, 0, 365, H);
        g.addColorStop(0, pal.bg1);
        g.addColorStop(1, pal.bg2);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 365, H);
        ctx.fillStyle = "#d4af37";
        ctx.fillRect(365, 0, 6, H);
        return;
    }
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, pal.bg1);
    g.addColorStop(1, pal.bg2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (theme === "royal") {
        ctx.strokeStyle = "#d4af37";
        ctx.lineWidth = 3;
        rrect(ctx, 22, 22, W - 44, H - 44, 18);
        ctx.stroke();
        ctx.strokeStyle = "rgba(212,175,55,0.35)";
        ctx.lineWidth = 1.5;
        rrect(ctx, 32, 32, W - 64, H - 64, 14);
        ctx.stroke();
    }
    else if (theme === "titanium") {
        const bar = ctx.createLinearGradient(0, 0, 0, H);
        bar.addColorStop(0, "#38bdf8");
        bar.addColorStop(0.5, "#2563eb");
        bar.addColorStop(1, "#f59e0b");
        ctx.fillStyle = bar;
        ctx.fillRect(0, 0, 18, H);
        ctx.fillStyle = "rgba(56,189,248,0.06)";
        ctx.beginPath();
        ctx.arc(930, 90, 210, 0, Math.PI * 2);
        ctx.fill();
    }
    else if (theme === "ivory") {
        ctx.fillStyle = "#6b1d2f";
        ctx.fillRect(0, 0, W, 14);
        ctx.fillRect(0, H - 14, W, 14);
        ctx.strokeStyle = "rgba(107,29,47,0.25)";
        ctx.lineWidth = 2;
        rrect(ctx, 28, 30, W - 56, H - 60, 10);
        ctx.stroke();
    }
    else if (theme === "emerald") {
        ctx.strokeStyle = "#e5c17b";
        ctx.lineWidth = 2.5;
        rrect(ctx, 24, 24, W - 48, H - 48, 16);
        ctx.stroke();
    }
}
export async function renderLegalCardToCanvas(canvas, p, prefs, side) {
    const ctx = canvas.getContext("2d");
    if (!ctx)
        return;
    const W = 1050, H = 600;
    canvas.width = W;
    canvas.height = H;
    ctx.clearRect(0, 0, W, H);
    const [logoImg, sigImg] = await Promise.all([
        loadImage(safeImgSrc(p.logoDataUrl)),
        prefs.showSig ? loadImage(safeImgSrc(p.signatureDataUrl)) : Promise.resolve(null)
    ]);
    const pal = PALETTES[prefs.theme];
    const mr = prefs.lang === "mr";
    drawThemeBackdrop(ctx, prefs.theme, W, H);
    const firm = (p.companyName || p.appName || (mr ? "कायदेशीर कार्यालय" : "Legal Office")).trim();
    const tagline = (p.tagline || (mr ? "अधिकृत सावकारी व न्यायालयीन कामकाज" : "Authorized Legal & Finance Chambers")).trim();
    const owner = [p.ownerNameEn, p.ownerNameMr].filter(Boolean).join(" / ") || firm;
    const ownerLine = p.designation ? `${owner} • ${p.designation}` : owner;
    const phone = [p.mobile, p.altMobile].filter(Boolean).join(" / ");
    const addr = [p.officeAddress, p.cityPin].filter(Boolean).join(", ");
    if (side === "front") {
        const vcard = buildVCardPayload(p, prefs);
        const contactRows = [];
        if (phone)
            contactRows.push([mr ? "मोबाईल" : "MOB", phone]);
        if (prefs.showEmail && p.email)
            contactRows.push([mr ? "ईमेल" : "MAIL", p.email]);
        if (prefs.showCourt && p.defaultCourtName)
            contactRows.push([mr ? "कोर्ट" : "COURT", p.defaultCourtName]);
        if (prefs.showAddress && addr)
            contactRows.push([mr ? "पत्ता" : "ADDR", addr]);
        if (prefs.theme === "split") {
            const leftW = 365;
            drawLogoOrEmblem(ctx, logoImg, leftW / 2, 114, 52, "rgba(212,175,55,0.15)", "#f0ce6e");
            ctx.textAlign = "center";
            ctx.fillStyle = "#f8fafc";
            ctx.font = "800 22px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(mr ? "अधिकृत कार्यालय" : "VERIFIED OFFICE", leftW / 2, 200);
            if (prefs.showLicense && p.licenseNumbers) {
                ctx.fillStyle = "#93c5fd";
                ctx.font = "600 18px 'Segoe UI', system-ui, sans-serif";
                ctx.fillText(p.licenseNumbers, leftW / 2, 232, leftW - 36);
            }
            if (prefs.showQr) {
                drawQrOnCanvas(ctx, vcard, (leftW - 196) / 2, 266, 196, pal.qrFg, pal.qrBg);
                ctx.fillStyle = "#cbd5e1";
                ctx.font = "600 16px 'Segoe UI', system-ui, sans-serif";
                ctx.fillText(mr ? "संपर्क सेव्ह करण्यासाठी स्कॅन करा" : "SCAN TO SAVE CONTACT", leftW / 2, 492);
            }
            const rx = leftW + 42;
            const maxW = W - rx - 36;
            ctx.textAlign = "left";
            ctx.fillStyle = pal.title;
            ctx.font = "800 35px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(firm, rx, 98, maxW);
            ctx.fillStyle = pal.sub;
            ctx.font = "600 22px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(tagline, rx, 136, maxW);
            ctx.fillStyle = pal.muted;
            ctx.font = "700 22px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(ownerLine, rx, 182, maxW);
            ctx.strokeStyle = "#cbd5e1";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(rx, 212);
            ctx.lineTo(W - 42, 212);
            ctx.stroke();
            contactRows.forEach(([lbl, val], i) => {
                const y = 276 + i * 48;
                ctx.font = "700 18px 'Segoe UI', system-ui, sans-serif";
                ctx.fillStyle = pal.accent;
                ctx.fillText(lbl, rx, y);
                ctx.font = "500 22px 'Segoe UI', system-ui, sans-serif";
                ctx.fillStyle = pal.text;
                ctx.fillText(val, rx + 96, y, maxW - 96);
            });
            if (sigImg)
                drawSignatureBadge(ctx, sigImg, W - 210, 484, 168, 66, true);
            rrect(ctx, rx, 496, sigImg ? 410 : 596, 50, 10);
            ctx.fillStyle = pal.pillBg;
            ctx.fill();
            ctx.fillStyle = pal.pillText;
            ctx.font = "700 18px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(mr ? "डिजिटल लीगल व्हिजिटिंग कार्ड" : "Digital Legal Visiting Card", rx + 18, 528);
            return;
        }
        const lx = 60;
        const headMaxW = prefs.showQr ? 640 : 810;
        drawLogoOrEmblem(ctx, logoImg, 100, 104, 42, prefs.theme === "ivory" ? "rgba(107,29,47,0.1)" : "rgba(212,175,55,0.14)", prefs.theme === "ivory" ? "#6b1d2f" : pal.accent);
        ctx.textAlign = "left";
        ctx.fillStyle = pal.title;
        ctx.font = prefs.theme === "ivory" ? "800 37px Georgia, serif" : "800 37px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(firm, 162, 98, headMaxW);
        ctx.fillStyle = pal.sub;
        ctx.font = "600 22px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(tagline, 162, 134, headMaxW);
        if (prefs.theme === "ivory" || prefs.theme === "titanium") {
            ctx.strokeStyle = prefs.theme === "ivory" ? "#c5a059" : "rgba(148,163,184,0.22)";
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(lx, 168);
            ctx.lineTo(prefs.showQr ? 770 : W - 60, 168);
            ctx.stroke();
        }
        ctx.fillStyle = pal.muted;
        ctx.font = "600 23px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(ownerLine, lx, 210, prefs.showQr ? 710 : 900);
        let nextY = 248;
        if (prefs.showLicense && p.licenseNumbers) {
            const licTxt = `${mr ? "परवाना क्र." : "License No."}: ${p.licenseNumbers}`;
            rrect(ctx, lx, 232, Math.min(680, Math.max(360, licTxt.length * 12 + 44)), 42, 21);
            ctx.fillStyle = pal.pillBg;
            ctx.fill();
            ctx.strokeStyle = pal.accent;
            ctx.lineWidth = 1.2;
            ctx.stroke();
            ctx.fillStyle = pal.pillText;
            ctx.font = "700 20px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(licTxt, lx + 20, 260, 640);
            nextY = 326;
        }
        else {
            nextY = 290;
        }
        const rowMaxW = prefs.showQr ? 710 : 920;
        contactRows.forEach(([lbl, val], i) => {
            const y = nextY + i * 48;
            ctx.font = "700 18px 'Segoe UI', system-ui, sans-serif";
            ctx.fillStyle = pal.accent;
            ctx.fillText(lbl, lx, y);
            ctx.font = "500 22px 'Segoe UI', system-ui, sans-serif";
            ctx.fillStyle = pal.text;
            ctx.fillText(val, lx + 94, y, rowMaxW - 94);
        });
        if (prefs.showQr) {
            drawQrOnCanvas(ctx, vcard, 804, 308, 186, pal.qrFg, pal.qrBg, prefs.theme === "ivory" ? "#c5a059" : undefined);
            ctx.textAlign = "center";
            ctx.fillStyle = pal.sub;
            ctx.font = "700 16px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(mr ? "संपर्क सेव्ह QR" : "SCAN vCARD QR", 897, 522);
        }
        if (sigImg) {
            drawSignatureBadge(ctx, sigImg, 814, 72, 172, 68, pal.isLight);
        }
        return;
    }
    const upiUri = prefs.showBank ? buildUpiUri(p) : "";
    const isSplit = prefs.theme === "split";
    const bx = isSplit ? 408 : 60;
    const maxBW = isSplit ? W - bx - 40 : (upiUri ? 690 : 920);
    if (isSplit) {
        ctx.textAlign = "center";
        ctx.fillStyle = "#f0ce6e";
        ctx.font = "800 24px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(mr ? "पेमेंट व कायदेशीर माहिती" : "PAYMENT & LEGAL", 182, 92);
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "600 18px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(firm, 182, 128, 320);
        if (upiUri) {
            drawQrOnCanvas(ctx, upiUri, 84, 178, 198, pal.qrFg, pal.qrBg);
            ctx.fillStyle = "#f8fafc";
            ctx.font = "700 18px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(mr ? "UPI पेमेंटसाठी स्कॅन करा" : "SCAN TO PAY (UPI)", 182, 412);
            ctx.fillStyle = "#93c5fd";
            ctx.font = "600 17px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(p.upiId, 182, 444, 320);
        }
        else {
            drawScales(ctx, 182, 280, 1.35, "#f0ce6e");
            ctx.fillStyle = "#93c5fd";
            ctx.font = "600 17px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(mr ? "UPI ID प्रोफाइलमध्ये जोडा" : "Add UPI ID in Profile", 182, 360);
        }
        if (sigImg)
            drawSignatureBadge(ctx, sigImg, 96, 480, 172, 68, false);
    }
    else {
        ctx.textAlign = "left";
        ctx.fillStyle = pal.sub;
        ctx.font = "700 19px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(mr ? "कायदेशीर व बँक तपशील (मागील बाजू)" : "LEGAL & BANK DETAILS (BACK)", bx, 82);
        ctx.fillStyle = pal.title;
        ctx.font = "800 32px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(firm, bx, 124, maxBW);
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(bx, 148);
        ctx.lineTo(upiUri ? 760 : W - 60, 148);
        ctx.stroke();
        if (upiUri) {
            drawQrOnCanvas(ctx, upiUri, 800, 192, 194, pal.qrFg, pal.qrBg, prefs.theme === "ivory" ? "#c5a059" : undefined);
            ctx.textAlign = "center";
            ctx.fillStyle = pal.sub;
            ctx.font = "700 17px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(mr ? "UPI पेमेंट QR" : "UPI PAYMENT QR", 897, 416);
            ctx.fillStyle = pal.muted;
            ctx.font = "600 16px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(p.upiId, 897, 444, 210);
        }
        if (sigImg)
            drawSignatureBadge(ctx, sigImg, 812, 484, 172, 64, pal.isLight);
    }
    let cy = isSplit ? 96 : 196;
    ctx.textAlign = "left";
    const addSection = (heading, rows) => {
        if (!rows.length)
            return;
        ctx.fillStyle = pal.accent;
        ctx.font = "800 20px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(heading, bx, cy);
        cy += 36;
        for (const [k, v] of rows) {
            ctx.fillStyle = pal.muted;
            ctx.font = "700 18px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(k, bx, cy);
            ctx.fillStyle = pal.text;
            ctx.font = "600 21px 'Segoe UI', system-ui, sans-serif";
            ctx.fillText(v, bx + 130, cy, maxBW - 130);
            cy += 38;
        }
        cy += 16;
    };
    if (prefs.showBank) {
        const bankRows = [];
        if (p.bankName)
            bankRows.push([mr ? "बँक" : "Bank", p.bankName]);
        if (p.bankAccount)
            bankRows.push([mr ? "खाते क्र." : "A/C No.", p.bankAccount]);
        if (p.bankIfsc)
            bankRows.push(["IFSC", p.bankIfsc]);
        if (p.upiId)
            bankRows.push(["UPI ID", p.upiId]);
        addSection(mr ? "बँक व पेमेंट तपशील" : "BANK & PAYMENT DETAILS", bankRows);
    }
    if (prefs.showAdvocate) {
        const advRows = [];
        if (p.defaultAdvocateName)
            advRows.push([mr ? "वकील" : "Advocate", p.defaultAdvocateName]);
        if (p.defaultAdvocateMobile)
            advRows.push([mr ? "मोबाईल" : "Mobile", p.defaultAdvocateMobile]);
        if (p.defaultAdvocateBarReg)
            advRows.push(["Bar Reg.", p.defaultAdvocateBarReg]);
        if (p.gstOrRegNo)
            advRows.push([mr ? "नोंदणी क्र." : "Reg / GST", p.gstOrRegNo]);
        if (p.panNo)
            advRows.push(["PAN", p.panNo]);
        addSection(mr ? "वकील व नोंदणी तपशील" : "LEGAL & REGISTRATION", advRows);
    }
    if (cy === (isSplit ? 96 : 196)) {
        ctx.fillStyle = pal.muted;
        ctx.font = "600 22px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(mr ? "प्रोफाइलमध्ये बँक, UPI किंवा वकील तपशील भरा." : "Add Bank, UPI or Advocate details in Profile.", bx, 260, maxBW);
    }
}
function canvasToBlob(canvas) {
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png", 1));
}
function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}
export function sharePlainWhatsAppCard(p) {
    const lines = [
        `*${p.companyName || p.appName || "Legal Office"}*`,
        p.tagline ? `_${p.tagline}_` : "",
        p.ownerNameEn || p.ownerNameMr ? `👤 ${[p.ownerNameEn, p.ownerNameMr].filter(Boolean).join(" / ")}${p.designation ? ` (${p.designation})` : ""}` : "",
        p.licenseNumbers ? `🪪 परवाना क्र.: ${p.licenseNumbers}` : "",
        p.mobile ? `📞 मोबाईल: ${p.mobile}${p.altMobile ? ` / ${p.altMobile}` : ""}` : "",
        p.email ? `✉️ ईमेल: ${p.email}` : "",
        p.officeAddress ? `📍 पत्ता: ${p.officeAddress}${p.cityPin ? `, ${p.cityPin}` : ""}` : "",
        p.defaultCourtName ? `⚖️ मुख्य कोर्ट: ${p.defaultCourtName}` : ""
    ].filter(Boolean);
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`, "_blank");
}
export function openLegalCardStudioModal(p) {
    const prefs = loadPrefs();
    let side = "front";
    const themes = [
        ["royal", "1. रॉयल गोल्ड"],
        ["titanium", "2. टायटॅनियम"],
        ["ivory", "3. आयव्हरी"],
        ["emerald", "4. एमराल्ड"],
        ["split", "5. स्प्लिट"]
    ];
    const card = openModal("legalCardStudioModal", `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
      <div style="font-weight:800;font-size:.98rem;color:#fbbf24">🪪 प्रोफेशनल लीगल कार्ड स्टुडिओ</div>
      <button type="button" class="sm" id="lcsCloseBtn">✕</button>
    </div>
    <div id="lcsThemeBar" style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px"></div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px">
      <div style="display:flex;gap:4px">
        <button type="button" class="xs" data-lcs-side="front">🪪 समोर (Front)</button>
        <button type="button" class="xs" data-lcs-side="back">🏦 मागे (Back / UPI)</button>
      </div>
      <div style="display:flex;gap:4px">
        <button type="button" class="xs" data-lcs-lang="mr">मराठी</button>
        <button type="button" class="xs" data-lcs-lang="en">English</button>
      </div>
    </div>
    <div style="background:rgba(2,6,23,.55);border:1px solid rgba(148,163,184,.2);border-radius:12px;padding:8px;margin-bottom:8px">
      <canvas id="lcsCanvas" style="width:100%;height:auto;border-radius:9px;display:block"></canvas>
    </div>
    <div id="lcsToggles" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;font-size:.74rem"></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px">
      <button type="button" id="lcsShareOneBtn" class="primary sm" style="padding:9px;font-weight:800">📲 WhatsApp कार्ड शेअर</button>
      <button type="button" id="lcsShareBothBtn" class="sm" style="padding:9px;font-weight:700;background:rgba(16,185,129,.16);border-color:rgba(16,185,129,.45);color:#34d399">🪪 Front + Back शेअर</button>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px">
      <button type="button" id="lcsDownloadBtn" class="xs" style="padding:7px">⬇️ HD PNG</button>
      <button type="button" id="lcsVcfBtn" class="xs" style="padding:7px">👤 .vcf कॉन्टॅक्ट</button>
      <button type="button" id="lcsPlainWaBtn" class="xs" style="padding:7px">💬 टेक्स्ट</button>
    </div>
  `);
    const canvas = card.querySelector("#lcsCanvas");
    const themeBar = card.querySelector("#lcsThemeBar");
    const togglesEl = card.querySelector("#lcsToggles");
    const toggleDefs = [
        ["showLicense", "परवाना"],
        ["showCourt", "कोर्ट"],
        ["showEmail", "ईमेल"],
        ["showAddress", "पत्ता"],
        ["showQr", "vCard QR"],
        ["showSig", "सही/स्टॅम्प"],
        ["showBank", "बँक/UPI"],
        ["showAdvocate", "वकील"]
    ];
    const syncUiAndDraw = async () => {
        savePrefs(prefs);
        themeBar.innerHTML = themes.map(([id, lbl]) => `<button type="button" class="xs" data-lcs-theme="${id}" style="padding:5px 8px;font-weight:700;border-radius:99px;${prefs.theme === id ? "background:#2563eb;color:#fff;border-color:#60a5fa" : "background:rgba(255,255,255,.05);color:#cbd5e1"}">${esc(lbl)}</button>`).join("");
        themeBar.querySelectorAll("[data-lcs-theme]").forEach((b) => b.addEventListener("click", () => {
            prefs.theme = b.getAttribute("data-lcs-theme") || "royal";
            void syncUiAndDraw();
        }));
        card.querySelectorAll("[data-lcs-side]").forEach((b) => {
            const on = b.getAttribute("data-lcs-side") === side;
            b.style.cssText = on ? "background:#d97706;color:#fff;border-color:#fbbf24;font-weight:700" : "background:rgba(255,255,255,.05);color:#cbd5e1";
        });
        card.querySelectorAll("[data-lcs-lang]").forEach((b) => {
            const on = b.getAttribute("data-lcs-lang") === prefs.lang;
            b.style.cssText = on ? "background:#2563eb;color:#fff;border-color:#60a5fa;font-weight:700" : "background:rgba(255,255,255,.05);color:#cbd5e1";
        });
        togglesEl.innerHTML = toggleDefs.map(([k, lbl]) => {
            const on = Boolean(prefs[k]);
            return `<button type="button" class="xs" data-lcs-tog="${k}" style="padding:4px 8px;border-radius:8px;${on ? "background:rgba(16,185,129,.18);border-color:rgba(16,185,129,.5);color:#6ee7b7" : "background:rgba(255,255,255,.04);color:#94a3b8"}">${on ? "✓" : "○"} ${esc(lbl)}</button>`;
        }).join("");
        togglesEl.querySelectorAll("[data-lcs-tog]").forEach((b) => b.addEventListener("click", () => {
            const k = b.getAttribute("data-lcs-tog");
            prefs[k] = !prefs[k];
            void syncUiAndDraw();
        }));
        await renderLegalCardToCanvas(canvas, p, prefs, side);
    };
    const makeCardFile = async (targetSide) => {
        const tmp = document.createElement("canvas");
        await renderLegalCardToCanvas(tmp, p, prefs, targetSide);
        const blob = await canvasToBlob(tmp);
        if (!blob)
            return null;
        const base = (p.companyName || p.ownerNameEn || "legal-card").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase();
        return new File([blob], `${base}-${targetSide}.png`, { type: "image/png" });
    };
    const shareFiles = async (sides) => {
        const files = [];
        for (const s of sides) {
            const f = await makeCardFile(s);
            if (f)
                files.push(f);
        }
        if (!files.length) {
            showToast("कार्ड तयार करता आले नाही.", "err");
            return;
        }
        const caption = `${p.companyName || p.appName || "Legal Office"}${p.mobile ? ` • ${p.mobile}` : ""}`;
        try {
            if (navigator.share && (!navigator.canShare || navigator.canShare({ files }))) {
                await navigator.share({ files, title: caption, text: caption });
                showToast("✅ HD लीगल कार्ड शेअर केले!", "ok");
                return;
            }
        }
        catch (e) {
            if (e?.name === "AbortError")
                return;
        }
        files.forEach((f) => downloadBlob(f, f.name));
        showToast("⬇️ HD कार्ड डाउनलोड झाले — आता WhatsApp वर फोटो म्हणून पाठवा!", "ok");
    };
    card.querySelector("#lcsCloseBtn")?.addEventListener("click", () => closeModal("legalCardStudioModal"));
    card.querySelectorAll("[data-lcs-side]").forEach((b) => b.addEventListener("click", () => { side = b.getAttribute("data-lcs-side") || "front"; void syncUiAndDraw(); }));
    card.querySelectorAll("[data-lcs-lang]").forEach((b) => b.addEventListener("click", () => { prefs.lang = b.getAttribute("data-lcs-lang") || "mr"; void syncUiAndDraw(); }));
    card.querySelector("#lcsShareOneBtn")?.addEventListener("click", () => { void shareFiles([side]); });
    card.querySelector("#lcsShareBothBtn")?.addEventListener("click", () => { void shareFiles(["front", "back"]); });
    card.querySelector("#lcsDownloadBtn")?.addEventListener("click", async () => {
        const f = await makeCardFile(side);
        if (f) {
            downloadBlob(f, f.name);
            showToast(`⬇️ ${f.name} डाउनलोड झाले!`, "ok");
        }
    });
    card.querySelector("#lcsVcfBtn")?.addEventListener("click", async () => {
        const vcf = buildVCardPayload(p, prefs);
        const blob = new Blob([vcf], { type: "text/vcard;charset=utf-8" });
        const fname = `${(p.ownerNameEn || p.companyName || "contact").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}.vcf`;
        const file = new File([blob], fname, { type: "text/vcard" });
        try {
            if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
                await navigator.share({ files: [file], title: fname });
                return;
            }
        }
        catch (e) {
            if (e?.name === "AbortError")
                return;
        }
        downloadBlob(blob, fname);
        showToast("👤 .vcf कॉन्टॅक्ट फाईल डाउनलोड झाली!", "ok");
    });
    card.querySelector("#lcsPlainWaBtn")?.addEventListener("click", () => sharePlainWhatsAppCard(p));
    void syncUiAndDraw();
}
