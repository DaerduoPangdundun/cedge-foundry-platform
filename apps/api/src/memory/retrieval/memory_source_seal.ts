import {createHash, createHmac, randomBytes, timingSafeEqual} from "node:crypto";
import {closeSync, openSync, writeFileSync} from "node:fs";
import {platformRuntimeSecretPath, readPlatformRuntimeSecretFile} from "../../core/runtime/security/platform_runtime_secret_file.js";
import type {MemorySourceSeal, MemoryChunkSourceProof, MemoryDocumentSourceProof} from "./memory_runtime_authority.js";
import {MemoryError} from "../memory_errors.js";
const PURPOSE = "cedge-memory-source-proof-v1";
export const memorySourceDigest = (value: unknown): string => {
  const canonical = (item: unknown): unknown => Array.isArray(item) ? item.map(canonical) : item && typeof item === "object"
    ? Object.fromEntries(Object.entries(item).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, entry]) => [key, canonical(entry)])) : item;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
};
function sourceProofKey(appRoot: string): string {
  const path = platformRuntimeSecretPath(appRoot, "memory-source-proof-key");
  const existing = readPlatformRuntimeSecretFile(path);
  if (existing) {if (!/^[A-Za-z0-9_-]{43}$/u.test(existing)) throw new MemoryError("Memory source-proof key is invalid", 503); return existing;}
  const value = randomBytes(32).toString("base64url");
  try {const descriptor = openSync(path, "wx", 0o600); try {writeFileSync(descriptor, `${value}\n`, "utf8");} finally {closeSync(descriptor);} return value;}
  catch (error) {if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; const raced = readPlatformRuntimeSecretFile(path); if (raced && /^[A-Za-z0-9_-]{43}$/u.test(raced)) return raced; throw new MemoryError("Memory source-proof key is unavailable", 503);}
}
/** Dedicated persistent purpose key. Origin proves provenance, never current source/consumer authorization. */
export function createMemorySourceSealer(appRoot: string) {
  let key: string | undefined;
  const signature = (body: MemoryChunkSourceProof | MemoryDocumentSourceProof) => createHmac("sha256", key ??= sourceProofKey(appRoot))
    .update(`${PURPOSE}\0${body.schemaVersion}\0${memorySourceDigest(body)}`).digest("hex");
  return {
    seal<T extends MemoryChunkSourceProof | MemoryDocumentSourceProof>(body: T): MemorySourceSeal<T> {return {body: structuredClone(body), signature: signature(body)};},
    verify<T extends MemoryChunkSourceProof | MemoryDocumentSourceProof>(value: unknown, version: T["schemaVersion"]): value is MemorySourceSeal<T> {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      const seal = value as MemorySourceSeal<T>;
      if (!seal.body || seal.body.schemaVersion !== version || typeof seal.signature !== "string" || !/^[a-f0-9]{64}$/u.test(seal.signature)) return false;
      const expected = signature(seal.body); return timingSafeEqual(Buffer.from(seal.signature), Buffer.from(expected));
    }
  };
}
