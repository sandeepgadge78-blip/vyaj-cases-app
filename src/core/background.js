const MAX_POOL_SIZE = 2, poolWorkers = [], idleWorkers = [], taskQueue = [];
const workerTimers = new WeakMap();
function dispatchNext() {
    if (!taskQueue.length)
        return;
    let w = idleWorkers.pop();
    if (!w && poolWorkers.length < MAX_POOL_SIZE) {
        try {
            w = new Worker(new URL("./pixels-worker.js", import.meta.url), { type: "module" });
            poolWorkers.push(w);
        }
        catch {
            w = undefined;
        }
    }
    if (!w)
        return;
    const task = taskQueue.shift(), worker = w;
    const cleanup = () => { const t = workerTimers.get(worker); if (t) {
        clearTimeout(t);
        workerTimers.delete(worker);
    } worker.onmessage = null; worker.onerror = null; };
    workerTimers.set(worker, setTimeout(() => { cleanup(); const i = poolWorkers.indexOf(worker); if (i >= 0)
        poolWorkers.splice(i, 1); try {
        worker.terminate();
    }
    catch { } task.reject(new Error("Image worker timed out")); dispatchNext(); }, 30000));
    worker.onmessage = (e) => { cleanup(); idleWorkers.push(worker); task.resolve(e.data); dispatchNext(); };
    worker.onerror = (err) => { cleanup(); const i = poolWorkers.indexOf(worker); if (i >= 0)
        poolWorkers.splice(i, 1); try {
        worker.terminate();
    }
    catch { } task.reject(err); dispatchNext(); };
    const buf = task.data.byteOffset === 0 && task.data.byteLength === task.data.buffer.byteLength ? task.data.buffer : task.data.slice().buffer;
    const payload = new Uint8ClampedArray(buf);
    worker.postMessage({ data: payload, opts: task.opts }, [payload.buffer]);
}
export function terminateImageWorkerPool() {
    while (taskQueue.length)
        taskQueue.shift()?.reject(new Error("Worker pool terminated"));
    idleWorkers.length = 0;
    while (poolWorkers.length) {
        const w = poolWorkers.pop();
        const t = workerTimers.get(w);
        if (t) {
            clearTimeout(t);
            workerTimers.delete(w);
        }
        try {
            w.terminate();
        }
        catch { }
    }
}
export async function processPixels(data, opts) {
    if (typeof document !== "undefined" && typeof Worker !== "undefined" && data.length > 200000) {
        try {
            return await new Promise((resolve, reject) => { taskQueue.push({ data, opts, resolve, reject }); dispatchNext(); });
        }
        catch { }
    }
    return processPixelsSync(data, opts);
}
export function processPixelsSync(data, opts) {
    const len = data.length;
    const w = opts?.width || 0;
    const h = opts?.height || 0;
    const deep = Boolean(opts?.deep && w > 16 && h > 16 && w * h * 4 === len);
    if (!deep) {
        const out = new Uint8ClampedArray(len);
        let sum = 0;
        const count = len / 4;
        for (let i = 0; i < len; i += 4) {
            sum += (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
        }
        const avg = count > 0 ? sum / count : 180;
        const thresh = Math.max(115, Math.min(205, avg * 0.88));
        for (let i = 0; i < len; i += 4) {
            const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
            const v = lum < thresh
                ? Math.max(0, Math.round(lum * 0.55))
                : Math.min(255, Math.round(lum + (255 - lum) * 0.72));
            out[i] = v;
            out[i + 1] = v;
            out[i + 2] = v;
            out[i + 3] = 255;
        }
        return out;
    }
    const n = w * h;
    const gray = new Uint8Array(n);
    for (let p = 0, i = 0; p < n; p++, i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const lum = (r * 77 + g * 150 + b * 29) >> 8;
        const minCh = r < g ? (r < b ? r : b) : (g < b ? g : b);
        gray[p] = (lum * 3 + minCh) >> 2;
    }
    const sharp = new Uint8Array(n);
    for (let y = 0; y < h; y++) {
        const row = y * w;
        if (y === 0 || y === h - 1) {
            for (let x = 0; x < w; x++)
                sharp[row + x] = gray[row + x];
            continue;
        }
        sharp[row] = gray[row];
        sharp[row + w - 1] = gray[row + w - 1];
        for (let x = 1; x < w - 1; x++) {
            const idx = row + x;
            const center = gray[idx];
            const blur = (gray[idx - w - 1] + gray[idx - w] + gray[idx - w + 1] +
                gray[idx - 1] + center + gray[idx + 1] +
                gray[idx + w - 1] + gray[idx + w] + gray[idx + w + 1]) / 9;
            const v = Math.round(center + (center - blur) * 1.15);
            sharp[idx] = v < 0 ? 0 : (v > 255 ? 255 : v);
        }
    }
    const integral = new Float64Array((w + 1) * (h + 1));
    const iw = w + 1;
    for (let y = 1; y <= h; y++) {
        let rowSum = 0;
        const sRow = (y - 1) * w;
        const iRow = y * iw;
        const prevRow = (y - 1) * iw;
        for (let x = 1; x <= w; x++) {
            rowSum += sharp[sRow + x - 1];
            integral[iRow + x] = integral[prevRow + x] + rowSum;
        }
    }
    const radius = Math.max(10, Math.min(24, Math.round(w / 48)));
    const out = new Uint8ClampedArray(len);
    for (let y = 0; y < h; y++) {
        const y1 = y - radius < 0 ? 0 : y - radius;
        const y2 = y + radius >= h ? h - 1 : y + radius;
        const iY1 = y1 * iw;
        const iY2 = (y2 + 1) * iw;
        const sRow = y * w;
        for (let x = 0; x < w; x++) {
            const x1 = x - radius < 0 ? 0 : x - radius;
            const x2 = x + radius >= w ? w - 1 : x + radius;
            const area = (x2 - x1 + 1) * (y2 - y1 + 1);
            const localSum = integral[iY2 + x2 + 1] - integral[iY1 + x2 + 1] - integral[iY2 + x1] + integral[iY1 + x1];
            const localMean = localSum / area;
            const pix = sharp[sRow + x];
            let v;
            if (pix < localMean * 0.87 && pix < 215) {
                v = Math.max(0, Math.round(pix * 0.35));
            }
            else if (pix < localMean * 0.94 && pix < 195) {
                v = Math.max(0, Math.round(pix * 0.68));
            }
            else {
                v = 255;
            }
            const oIdx = (sRow + x) * 4;
            out[oIdx] = v;
            out[oIdx + 1] = v;
            out[oIdx + 2] = v;
            out[oIdx + 3] = 255;
        }
    }
    return out;
}
