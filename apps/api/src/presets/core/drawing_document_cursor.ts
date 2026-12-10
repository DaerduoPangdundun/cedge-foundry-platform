import {createHmac, randomBytes, timingSafeEqual} from "node:crypto";

// A session signing secret survives configured restarts. Standalone/local test processes
// use a private random epoch: a restart invalidates only pagination, never native evidence.
const processEpochKey = randomBytes(32);
function key(): Buffer {
  const configured = process.env.PLATFORM_IDENTITY_SESSION_SECRET;
  return configured && Buffer.byteLength(configured) >= 32 ? createHmac("sha256", configured).update("pdf-native-cursor-key.v2").digest() : processEpochKey;
}
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
function signature(purpose: string, bindingSha256: string, body: string): Buffer {
  if (!/^[a-f0-9]{64}$/u.test(bindingSha256) || !["native-index", "native-revision"].includes(purpose)) throw new Error("Invalid server PDF cursor scope.");
  return createHmac("sha256", key()).update(`${purpose}\0${bindingSha256}\0${body}`).digest();
}
export function sealDrawingDocumentCursor(purpose: "native-index" | "native-revision", bindingSha256: string, payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url"), mac = signature(purpose, bindingSha256, body).toString("hex");
  const token = Buffer.from(JSON.stringify({version: 2, body, mac})).toString("base64url");
  if (token.length > 2048) throw new Error("The sealed PDF cursor exceeds its metadata limit."); return token;
}
export function openDrawingDocumentCursor(purpose: "native-index" | "native-revision", bindingSha256: string, token: string): Record<string, unknown> {
  try {
    if (!token || token.length > 2048 || !/^[A-Za-z0-9_-]+$/u.test(token)) throw new Error();
    const envelope = object(JSON.parse(Buffer.from(token, "base64url").toString("utf8")));
    if (Object.keys(envelope).sort().join(",") !== "body,mac,version" || envelope.version !== 2 || typeof envelope.body !== "string" || !/^[A-Za-z0-9_-]+$/u.test(envelope.body)
      || typeof envelope.mac !== "string" || !/^[a-f0-9]{64}$/u.test(envelope.mac)) throw new Error();
    const expected = signature(purpose, bindingSha256, envelope.body), supplied = Buffer.from(envelope.mac, "hex");
    if (!timingSafeEqual(expected, supplied)) throw new Error();
    return object(JSON.parse(Buffer.from(envelope.body, "base64url").toString("utf8")));
  } catch {throw new Error("Invalid or expired PDF cursor binding; start a fresh query against the same authorized index.");}
}
