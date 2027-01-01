// Vyaj Cases Pro — Lightweight Performance Telemetry Ring-Buffer (Zero-Dependency)
export interface PerfSummaryRow { name: string; count: number; p50Ms: number; maxMs: number; lastMs: number; }
const MAX_SAMPLES = 100;
const buckets = new Map<string, number[]>();

export function recordPerfMetric(name: string, durationMs: number): void {
  if (!name || !Number.isFinite(durationMs) || durationMs < 0) return;
  const key = String(name).slice(0, 48);
  let arr = buckets.get(key);
  if (!arr) { arr = []; buckets.set(key, arr); }
  arr.push(Math.round(durationMs * 100) / 100);
  if (arr.length > MAX_SAMPLES) arr.splice(0, arr.length - MAX_SAMPLES);
}

export async function measureAsync<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  try { return await fn(); } finally {
    const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
    recordPerfMetric(name, Math.max(0, t1 - t0));
  }
}

export function getPerfSummary(): PerfSummaryRow[] {
  const out: PerfSummaryRow[] = [];
  for (const [name, arr] of buckets) {
    if (!arr.length) continue;
    const sorted = [...arr].sort((a, b) => a - b);
    out.push({ name, count: arr.length, p50Ms: sorted[Math.floor((sorted.length - 1) * 0.5)], maxMs: sorted[sorted.length - 1], lastMs: arr[arr.length - 1] });
  }
  return out.sort((a, b) => b.maxMs - a.maxMs);
}

export function clearPerfMetrics(): void { buckets.clear(); }
