export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyD963uuKu5LIOqedljQkl3K4fG2Q7bL8Es",
  authDomain: "vyaj-cases-pro.firebaseapp.com",
  projectId: "vyaj-cases-pro",
  storageBucket: "vyaj-cases-pro.firebasestorage.app",
  messagingSenderId: "176351267648",
  appId: "1:176351267648:web:03e29b7f1e9dedcdcd88a5",
  measurementId: "G-B5BQ4NNDKR"
} as const;

const g = globalThis as unknown as { window?: { firebase?: any } };
const sdk = g.window?.firebase;
if (!sdk) throw new Error("Firebase SDK लोड झालेले नाही.");
if (!sdk.apps.length) sdk.initializeApp(FIREBASE_CONFIG);

export const firebaseApp: any = sdk.app();
export const auth: any = sdk.auth();
export const db: any = sdk.firestore();
export const Timestamp: any = sdk.firestore.Timestamp;
export const FieldValue: any = sdk.firestore.FieldValue;

let persistenceEnabled = false;
export async function initOfflinePersistence(): Promise<boolean> {
  if (persistenceEnabled) return true;
  try {
    await db.enablePersistence({ synchronizeTabs: true });
    persistenceEnabled = true;
    return true;
  } catch {
    return false;
  }
}

export function getUserPaths(uid: string) {
  if (!uid || uid.includes("/")) throw new Error("लॉगिन आवश्यक आहे.");
  const root = db.collection("users").doc(uid);
  return {
    root,
    auditLogs: root.collection("auditLogs"),
    courtCases: root.collection("courtCases"),
    capitalLedger: root.collection("meta").doc("capitalLedger")
  };
}
