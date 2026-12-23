import { auth, FieldValue, getUserPaths } from "../core/firebase.js";

export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map((k) => [k, (item as Record<string, unknown>)[k]]));
  });
}

export function requireAccount(uid: string): void {
  if (!uid || auth.currentUser?.uid !== uid) {
    throw new Error("खाते बदलले आहे किंवा लॉगिन नाही. कृपया पुन्हा लॉगिन करा.");
  }
}

export function writeAtomicAuditLog(tx: any, uid: string, action: string, details: unknown, userEmail = "", auditId?: string) {
  if (!uid) return null;
  const id = auditId || (typeof crypto?.randomUUID === "function"
    ? `aud_${crypto.randomUUID()}`
    : `aud_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
  const safeDetails = String(details || "");
  const payload = {
    action,
    detail: safeDetails,
    details: safeDetails,
    ts: new Date().toISOString(),
    recordedAt: FieldValue.serverTimestamp(),
    by: uid,
    ...(userEmail ? { byEmail: userEmail } : {})
  };
  tx.set(getUserPaths(uid).auditLogs.doc(id), payload);
  return payload;
}
