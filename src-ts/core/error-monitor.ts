// Vyaj Cases Pro — Centralized Privacy-Safe Error & Crash Ring-Buffer Monitor
export interface AppErrorRecord { at: string; source: string; message: string; }
const MAX_RECORDS = 30;
const STORAGE_KEY = "vcp_err_log_v1";
const memRing: AppErrorRecord[] = [];
let installed = false;

export function sanitizeErrorMessage(raw: unknown): string {
  return String(raw instanceof Error ? `${raw.name}: ${raw.message}` : raw || "Unknown error")
    .replace(/[\r\n]+/g, " ")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, "[phone]")
    .replace(/(?:₹|Rs\.?)\s*\d[\d,]*(?:\.\d+)?/gi, "[amt]")
    .replace(/\b[A-Z]{4}\d{12}\b/gi, "[cnr]")
    .trim().slice(0, 220);
}

export function recordAppError(source: string, err: unknown): AppErrorRecord {
  const rec: AppErrorRecord = { at: new Date().toISOString(), source: String(source || "app").slice(0, 40), message: sanitizeErrorMessage(err) };
  memRing.push(rec);
  if (memRing.length > MAX_RECORDS) memRing.splice(0, memRing.length - MAX_RECORDS);
  try { if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, JSON.stringify(memRing)); } catch {}
  return rec;
}

export function getRecentErrors(): AppErrorRecord[] {
  if (memRing.length) return [...memRing];
  try {
    if (typeof localStorage !== "undefined") {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (Array.isArray(parsed)) return parsed.slice(-MAX_RECORDS);
    }
  } catch {}
  return [];
}

export function clearRecentErrors(): void {
  memRing.length = 0;
  try { if (typeof localStorage !== "undefined") localStorage.removeItem(STORAGE_KEY); } catch {}
}

export function installErrorMonitor(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (ev: ErrorEvent) => { recordAppError("window.error", ev?.error || ev?.message || "Script error"); });
  window.addEventListener("unhandledrejection", (ev: PromiseRejectionEvent) => { recordAppError("unhandledrejection", ev?.reason || "Unhandled rejection"); });
}
