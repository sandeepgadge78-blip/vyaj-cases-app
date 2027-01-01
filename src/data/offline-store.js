const DB_NAME = "vcp_offline_mirror_v1", DB_VERSION = 2, STORE_CASES = "cases", STORE_META = "syncMeta", STORE_BACKUPS = "autoBackups";
let dbPromise = null;
const hasIdb = () => typeof indexedDB !== "undefined" && typeof indexedDB.open === "function";
function openOfflineDb() {
    if (!hasIdb())
        return Promise.resolve(null);
    if (dbPromise)
        return dbPromise;
    dbPromise = new Promise((resolve) => {
        try {
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE_CASES))
                    db.createObjectStore(STORE_CASES, { keyPath: "pk" }).createIndex("by_uid", "uid", { unique: false });
                if (!db.objectStoreNames.contains(STORE_META))
                    db.createObjectStore(STORE_META, { keyPath: "uid" });
                if (!db.objectStoreNames.contains(STORE_BACKUPS))
                    db.createObjectStore(STORE_BACKUPS, { keyPath: "pk" }).createIndex("by_uid", "uid", { unique: false });
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
        }
        catch {
            resolve(null);
        }
    });
    return dbPromise;
}
export function computeMaxUpdatedAt(cases) {
    let maxIso = "";
    for (const c of cases) {
        const u = String(c?.updatedAt || "");
        if (u && u > maxIso)
            maxIso = u;
    }
    return maxIso;
}
export async function saveCasesSnapshotToIdb(uid, cases, lastSyncIso) {
    const db = await openOfflineDb();
    if (!db || !uid)
        return false;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction([STORE_CASES, STORE_META], "readwrite");
            const st = tx.objectStore(STORE_CASES);
            const curReq = st.index("by_uid").openKeyCursor(IDBKeyRange.only(uid));
            curReq.onsuccess = () => {
                const cursor = curReq.result;
                if (cursor) {
                    st.delete(cursor.primaryKey);
                    cursor.continue();
                }
                else {
                    for (const c of cases)
                        if (c?.id)
                            st.put({ pk: `${uid}:${c.id}`, uid, id: c.id, updatedAt: String(c.updatedAt || ""), payload: c });
                    tx.objectStore(STORE_META).put({ uid, lastSyncIso: lastSyncIso || computeMaxUpdatedAt(cases) || new Date().toISOString(), caseCount: cases.length, updatedAt: Date.now() });
                }
            };
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
        }
        catch {
            resolve(false);
        }
    });
}
export async function upsertCaseInIdb(uid, item) {
    const db = await openOfflineDb();
    if (!db || !uid || !item?.id)
        return false;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction([STORE_CASES], "readwrite");
            tx.objectStore(STORE_CASES).put({ pk: `${uid}:${item.id}`, uid, id: item.id, updatedAt: String(item.updatedAt || new Date().toISOString()), payload: item });
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
        }
        catch {
            resolve(false);
        }
    });
}
export async function deleteCaseFromIdb(uid, caseId) {
    const db = await openOfflineDb();
    if (!db || !uid || !caseId)
        return false;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction([STORE_CASES], "readwrite");
            tx.objectStore(STORE_CASES).delete(`${uid}:${caseId}`);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
        }
        catch {
            resolve(false);
        }
    });
}
export async function upsertCasesBatchInIdb(uid, changed, deletedIds = [], lastSyncIso, totalCaseCount) {
    const db = await openOfflineDb();
    if (!db || !uid)
        return false;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction([STORE_CASES, STORE_META], "readwrite");
            const st = tx.objectStore(STORE_CASES);
            for (const id of deletedIds)
                if (id)
                    st.delete(`${uid}:${id}`);
            for (const c of changed) {
                if (!c?.id)
                    continue;
                if (c.isDeleted || c.deletedAt)
                    st.delete(`${uid}:${c.id}`);
                else
                    st.put({ pk: `${uid}:${c.id}`, uid, id: c.id, updatedAt: String(c.updatedAt || ""), payload: c });
            }
            const syncIso = lastSyncIso || computeMaxUpdatedAt(changed) || new Date().toISOString();
            tx.objectStore(STORE_META).put({ uid, lastSyncIso: syncIso, caseCount: typeof totalCaseCount === "number" ? totalCaseCount : changed.length, updatedAt: Date.now() });
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
        }
        catch {
            resolve(false);
        }
    });
}
export async function loadCasesFromIdb(uid) {
    const db = await openOfflineDb();
    if (!db || !uid)
        return [];
    return new Promise((resolve) => {
        try {
            const tx = db.transaction([STORE_CASES], "readonly");
            const req = tx.objectStore(STORE_CASES).index("by_uid").getAll(IDBKeyRange.only(uid));
            req.onsuccess = () => resolve((req.result || []).map((r) => r.payload).filter(Boolean));
            req.onerror = () => resolve([]);
        }
        catch {
            resolve([]);
        }
    });
}
export async function getLastSyncMeta(uid) {
    const db = await openOfflineDb();
    if (!db || !uid)
        return null;
    return new Promise((resolve) => {
        try {
            const req = db.transaction([STORE_META], "readonly").objectStore(STORE_META).get(uid);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
        }
        catch {
            resolve(null);
        }
    });
}
export function mergeDeltaCases(existing, delta, deletedIds = []) {
    const map = new Map();
    for (const c of existing)
        if (c?.id)
            map.set(c.id, c);
    for (const id of deletedIds)
        if (id)
            map.delete(id);
    for (const d of delta) {
        if (!d?.id)
            continue;
        if (d.isDeleted || d.deletedAt)
            map.delete(d.id);
        else
            map.set(d.id, d);
    }
    return Array.from(map.values()).sort((a, b) => a.status !== b.status ? (a.status === "active" ? -1 : 1) : (a.nextHearingDate || "9999-12-31").localeCompare(b.nextHearingDate || "9999-12-31"));
}
export async function saveRollingBackupToIdb(uid, dateIso, cases, sha256 = "", maxDays = 7) {
    const db = await openOfflineDb();
    if (!db || !uid || !dateIso || !cases.length)
        return false;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction([STORE_BACKUPS], "readwrite");
            const st = tx.objectStore(STORE_BACKUPS);
            st.put({ pk: `${uid}:${dateIso}`, uid, dateIso, caseCount: cases.length, sha256, createdAt: Date.now(), cases });
            const req = st.index("by_uid").getAll(IDBKeyRange.only(uid));
            req.onsuccess = () => {
                const all = (req.result || []).sort((a, b) => b.dateIso.localeCompare(a.dateIso));
                for (const old of all.slice(maxDays))
                    st.delete(old.pk);
            };
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
        }
        catch {
            resolve(false);
        }
    });
}
export async function listRollingBackupsFromIdb(uid) {
    const db = await openOfflineDb();
    if (!db || !uid)
        return [];
    return new Promise((resolve) => {
        try {
            const req = db.transaction([STORE_BACKUPS], "readonly").objectStore(STORE_BACKUPS).index("by_uid").getAll(IDBKeyRange.only(uid));
            req.onsuccess = () => resolve((req.result || []).map(({ pk, uid: u, dateIso, caseCount, sha256, createdAt }) => ({ pk, uid: u, dateIso, caseCount, sha256, createdAt })).sort((a, b) => b.dateIso.localeCompare(a.dateIso)));
            req.onerror = () => resolve([]);
        }
        catch {
            resolve([]);
        }
    });
}
export async function loadRollingBackupFromIdb(uid, dateIso) {
    const db = await openOfflineDb();
    if (!db || !uid || !dateIso)
        return null;
    return new Promise((resolve) => {
        try {
            const req = db.transaction([STORE_BACKUPS], "readonly").objectStore(STORE_BACKUPS).get(`${uid}:${dateIso}`);
            req.onsuccess = () => resolve(req.result?.cases ?? null);
            req.onerror = () => resolve(null);
        }
        catch {
            resolve(null);
        }
    });
}
