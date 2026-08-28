import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;

export function createTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpOtpauthUrl(options: { issuer: string; accountName: string; secret: string }): string {
  const label = `${options.issuer}:${options.accountName}`;
  const params = new URLSearchParams({
    secret: options.secret,
    issuer: options.issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS)
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`;
}

export function verifyTotpCode(secret: string, code: string | undefined, now = Date.now()): boolean {
  return matchingTotpCounter(secret, code, now) !== null;
}

export function matchingTotpCounter(secret: string, code: string | undefined, now = Date.now()): number | null {
  const normalized = code?.replace(/\s+/g, "") ?? "";
  if (!/^\d{6}$/.test(normalized)) return null;
  const supplied = Buffer.from(normalized, "ascii");
  for (const offset of [-1, 0, 1]) {
    const candidateTime = now + offset * TOTP_STEP_SECONDS * 1000;
    const candidate = Buffer.from(totpCode(secret, candidateTime), "ascii");
    if (candidate.length === supplied.length && timingSafeEqual(candidate, supplied)) {
      return Math.floor(candidateTime / 1000 / TOTP_STEP_SECONDS);
    }
  }
  return null;
}

export function totpCode(secret: string, now = Date.now()): string {
  const counter = Math.floor(now / 1000 / TOTP_STEP_SECONDS);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", base32Decode(secret)).update(buffer).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const value = ((hmac[offset] & 0x7f) << 24)
    | ((hmac[offset + 1] & 0xff) << 16)
    | ((hmac[offset + 2] & 0xff) << 8)
    | (hmac[offset + 3] & 0xff);
  return String(value % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/=+$/g, "").replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}
