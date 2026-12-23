import { db, getUserPaths } from "../core/firebase.js";
import { getIstTodayIso } from "../core/ledger-v16.js";
export async function syncBooksFundsToCloud(uid, rows) {
    if (!uid || (typeof navigator !== "undefined" && !navigator.onLine))
        return false;
    try {
        const ref = getUserPaths(uid).capitalLedger;
        const srcMap = { Cash: "Cash", UPI: "UPI", Bank: "Bank", Cheque: "Bank" };
        const mapped = rows.filter((f) => Number(f?.amount) > 0).map((f) => ({
            id: String(f.id || `bf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
            booksFund: true,
            type: f.kind === "udhari_repay" ? "withdraw" : "add",
            amount: Math.max(1, Number(f.amount) || 1),
            source: srcMap[String(f.mode || "Bank")] || "Bank",
            date: String(f.date || getIstTodayIso(0)),
            note: String(f.particulars || f.personName || "Books Fund").slice(0, 480),
            licenseNo: String(f.licenseNo || ""),
            kind: String(f.kind || "udhari"),
            personName: String(f.personName || ""),
            mode: String(f.mode || "Bank"),
            refNo: String(f.refNo || ""),
            particulars: String(f.particulars || ""),
            folio: String(f.folio || "")
        }));
        await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const data = snap.exists ? snap.data() : {};
            const prev = Array.isArray(data.entries) ? data.entries : [];
            const nonBook = prev.filter((e) => !e?.booksFund);
            const next = [...mapped, ...nonBook].slice(0, 4900);
            tx.set(ref, { entries: next, docVersion: Number(data.docVersion || 0) + 1, updatedAt: new Date().toISOString() }, { merge: true });
        });
        return true;
    }
    catch (err) {
        console.warn("Books Cloud Push:", err?.message || err);
        return false;
    }
}
export async function fetchBooksFundsFromCloud(uid) {
    if (!uid || (typeof navigator !== "undefined" && !navigator.onLine))
        return [];
    try {
        const snap = await getUserPaths(uid).capitalLedger.get();
        if (!snap.exists)
            return [];
        const entries = Array.isArray(snap.data()?.entries) ? snap.data().entries : [];
        return entries.filter((e) => e?.booksFund && Number(e.amount) > 0);
    }
    catch (err) {
        console.warn("Books Cloud Pull:", err?.message || err);
        return [];
    }
}
