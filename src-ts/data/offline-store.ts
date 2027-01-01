// Vyaj Cases Pro — Offline-First IndexedDB Mirror & Delta Sync Store (UID-Isolated)
import type { CourtCase } from "./cases-repo.js";

const DB_NAME = "vcp_offline_mirror_v1", DB_VERSION = 2, STORE_CASES = "cases", STORE_META = "syncMeta", STORE_BACKUPS = "autoBackups";
export interface RollingBackupMeta { pk: string; uid: string; dateIso: string; caseCount: number; sha256: string; createdAt: number; }
interface RollingBackupRow extends RollingBackupMeta { cases: CourtCase[]; }
export interface SyncMetaRecord { uid: string; lastSyncIso: string; caseCount: number; updatedAt: number; }
interface StoredCaseRow { pk: string; uid: string; id: string; updatedAt: string; payload: CourtCase; }

let dbPromise: Promise<IDBDatabase | null> | null = null;
const hasIdb = () => typeof indexedDB !== "undefined" && typeof indexedDB.open === "function";

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!hasIdb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CASES)) db.createObjectStore(STORE_CASES, { keyPath: "pk" }).createIndex("by_uid", "uid", { unique: false });
        if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META, { keyPath: "uid" });
        if (!db.objectStoreNames.contains(STORE_BACKUPS)) db.createObjectStore(STORE_BACKUPS, { keyPath: "pk" }).createIndex("by_uid", "uid", { unique: false });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbPromise;
}

export function computeMaxUpdatedAt(cases: CourtCase[]): string {
  let maxIso = "";
  for (const c of cases) { const u = String(c?.updatedAt || ""); if (u && u > maxIso) maxIso = u; }
  return maxIso;
}

export async function saveCasesSnapshotToIdb(uid: string, cases: CourtCase[], lastSyncIso?: string): Promise<boolean> {
  const db = await openOfflineDb();
  if (!db || !uid) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction([STORE_CASES, STORE_META], "readwrite");
      const st = tx.objectStore(STORE_CASES);
      const curReq = st.index("by_uid").openKeyCursor(IDBKeyRange.only(uid));
      curReq.onsuccess = () => {
        const cursor = curReq.result;
        if (cursor) { st.delete(cursor.primaryKey); cursor.continue(); }
        else {
          for (const c of cases) if (c?.id) st.put({ pk: `${uid}:${c.id}`, uid, id: c.id, updatedAt: String(c.updatedAt || ""), payload: c } as StoredCaseRow);
          tx.objectStore(STORE_META).put({ uid, lastSyncIso: lastSyncIso || computeMaxUpdatedAt(cases) || new Date().toISOString(), caseCount: cases.length, updatedAt: Date.now() } as SyncMetaRecord);
        }
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}

export async function upsertCaseInIdb(uid: string, item: CourtCase): Promise<boolean> {
  const db = await openOfflineDb();
  if (!db || !uid || !item?.id) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction([STORE_CASES], "readwrite");
      tx.objectStore(STORE_CASES).put({ pk: `${uid}:${item.id}`, uid, id: item.id, updatedAt: String(item.updatedAt || new Date().toISOString()), payload: item } as StoredCaseRow);
      tx.oncomplete = () => resolve(true); tx.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}

export async function deleteCaseFromIdb(uid: string, caseId: string): Promise<boolean> {
  const db = await openOfflineDb();
  if (!db || !uid || !caseId) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction([STORE_CASES], "readwrite");
      tx.objectStore(STORE_CASES).delete(`${uid}:${caseId}`);
      tx.oncomplete = () => resolve(true); tx.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}

export async function upsertCasesBatchInIdb(uid: string, changed: CourtCase[], deletedIds: string[] = [], lastSyncIso?: string, totalCaseCount?: number): Promise<boolean> {
  const db = await openOfflineDb();
  if (!db || !uid) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction([STORE_CASES, STORE_META], "readwrite");
      const st = tx.objectStore(STORE_CASES);
      for (const id of deletedIds) if (id) st.delete(`${uid}:${id}`);
      for (const c of changed) {
        if (!c?.id) continue;
        if ((c as any).isDeleted || (c as any).deletedAt) st.delete(`${uid}:${c.id}`);
        else st.put({ pk: `${uid}:${c.id}`, uid, id: c.id, updatedAt: String(c.updatedAt || ""), payload: c } as StoredCaseRow);
      }
      const syncIso = lastSyncIso || computeMaxUpdatedAt(changed) || new Date().toISOString();
      tx.objectStore(STORE_META).put({ uid, lastSyncIso: syncIso, caseCount: typeof totalCaseCount === "number" ? totalCaseCount : changed.length, updatedAt: Date.now() } as SyncMetaRecord);
      tx.oncomplete = () => resolve(true); tx.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}

export async function loadCasesFromIdb(uid: string): Promise<CourtCase[]> {
  const db = await openOfflineDb();
  if (!db || !uid) return [];
  return new Promise<CourtCase[]>((resolve) => {
    try {
      const tx = db.transaction([STORE_CASES], "readonly");
      const req = tx.objectStore(STORE_CASES).index("by_uid").getAll(IDBKeyRange.only(uid));
      req.onsuccess = () => resolve(((req.result || []) as StoredCaseRow[]).map((r) => r.payload).filter(Boolean));
      req.onerror = () => resolve([]);
    } catch { resolve([]); }
  });
}

export async function getLastSyncMeta(uid: string): Promise<SyncMetaRecord | null> {
  const db = await openOfflineDb();
  if (!db || !uid) return null;
  return new Promise<SyncMetaRecord | null>((resolve) => {
    try {
      const req = db.transaction([STORE_META], "readonly").objectStore(STORE_META).get(uid);
      req.onsuccess = () => resolve((req.result as SyncMetaRecord) || null);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

export function mergeDeltaCases(existing: CourtCase[], delta: CourtCase[], deletedIds: string[] = []): CourtCase[] {
  const map = new Map<string, CourtCase>();
  for (const c of existing) if (c?.id) map.set(c.id, c);
  for (const id of deletedIds) if (id) map.delete(id);
  for (const d of delta) {
    if (!d?.id) continue;
    if ((d as any).isDeleted || (d as any).deletedAt) map.delete(d.id);
    else map.set(d.id, d);
  }
  return Array.from(map.values()).sort((a, b) => a.status !== b.status ? (a.status === "active" ? -1 : 1) : (a.nextHearingDate || "9999-12-31").localeCompare(b.nextHearingDate || "9999-12-31"));
}

export async function saveRollingBackupToIdb(uid: string, dateIso: string, cases: CourtCase[], sha256 = "", maxDays = 7): Promise<boolean> {
  const db = await openOfflineDb();
  if (!db || !uid || !dateIso || !cases.length) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction([STORE_BACKUPS], "readwrite");
      const st = tx.objectStore(STORE_BACKUPS);
      st.put({ pk: `${uid}:${dateIso}`, uid, dateIso, caseCount: cases.length, sha256, createdAt: Date.now(), cases } as RollingBackupRow);
      const req = st.index("by_uid").getAll(IDBKeyRange.only(uid));
      req.onsuccess = () => {
        const all = ((req.result || []) as RollingBackupRow[]).sort((a, b) => b.dateIso.localeCompare(a.dateIso));
        for (const old of all.slice(maxDays)) st.delete(old.pk);
      };
      tx.oncomplete = () => resolve(true); tx.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}

export async function listRollingBackupsFromIdb(uid: string): Promise<RollingBackupMeta[]> {
  const db = await openOfflineDb();
  if (!db || !uid) return [];
  return new Promise<RollingBackupMeta[]>((resolve) => {
    try {
      const req = db.transaction([STORE_BACKUPS], "readonly").objectStore(STORE_BACKUPS).index("by_uid").getAll(IDBKeyRange.only(uid));
      req.onsuccess = () => resolve(((req.result || []) as RollingBackupRow[]).map(({ pk, uid: u, dateIso, caseCount, sha256, createdAt }) => ({ pk, uid: u, dateIso, caseCount, sha256, createdAt })).sort((a, b) => b.dateIso.localeCompare(a.dateIso)));
      req.onerror = () => resolve([]);
    } catch { resolve([]); }
  });
}

export async function loadRollingBackupFromIdb(uid: string, dateIso: string): Promise<CourtCase[] | null> {
  const db = await openOfflineDb();
  if (!db || !uid || !dateIso) return null;
  return new Promise<CourtCase[] | null>((resolve) => {
    try {
      const req = db.transaction([STORE_BACKUPS], "readonly").objectStore(STORE_BACKUPS).get(`${uid}:${dateIso}`);
      req.onsuccess = () => resolve((req.result as RollingBackupRow | undefined)?.cases ?? null);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
