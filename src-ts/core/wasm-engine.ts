// WebCrypto helper with Node 18 fallback + SHA-256 hex digest
let _cachedCrypto: Crypto | null = null;
export async function getWebCrypto(): Promise<Crypto> {
  if (_cachedCrypto) return _cachedCrypto;
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto?.subtle) { _cachedCrypto = globalThis.crypto; return _cachedCrypto; }
  const modName = "node:crypto";
  const nodeCrypto = (await import(modName)) as { webcrypto?: Crypto };
  if (nodeCrypto?.webcrypto?.subtle) { _cachedCrypto = nodeCrypto.webcrypto; return _cachedCrypto; }
  throw new Error("WebCrypto API unavailable");
}
export async function sha256HexFast(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const wc = await getWebCrypto();
  const buf = await wc.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
