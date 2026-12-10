import { createHash, randomBytes, scrypt as scryptCallback, type ScryptOptions } from "node:crypto";
import type { PlatformAuthPasswordRisk } from "#shared/identity";
import { constantTimeStringEqual } from "../sessions/platform_auth_session_model.js";
import {
  PASSWORD_ALGORITHM,
  PASSWORD_MIN_LENGTH,
  PlatformAuthError
} from "../model/platform_auth_model.js";
import {
  PLATFORM_AUTH_PWNED_RANGE_MAX_BYTES,
  platformAuthExternalRequest,
  readPlatformAuthExternalText
} from "../login/platform_auth_external_http.js";

const BLOCKED_PASSWORDS = new Set([
  "password",
  "password1",
  "password12",
  "password123",
  "password1234",
  "password123!",
  "adminpassword",
  "adminpassword123",
  "administrator",
  "administrator123",
  "changeme",
  "changeme123",
  "letmein",
  "letmein123",
  "qwerty123",
  "qwerty12345",
  "welcome123",
  "welcome123!",
  "foundry123",
  "foundrypassword"
]);

const PWNED_PASSWORD_CHECK_ENV = "PLATFORM_AUTH_PWNED_PASSWORD_CHECK";
const LEGACY_PASSWORD_ALGORITHM = "scrypt_sha256_v1";
const LEGACY_SCRYPT_OPTIONS = { N: 2 ** 14, r: 8, p: 1, maxmem: 32 * 1024 * 1024 } as const;
const SCRYPT_OPTIONS = { N: 2 ** 15, r: 8, p: 3, maxmem: 48 * 1024 * 1024 } as const;

export interface PlatformAuthPasswordPolicyOptions {
  /**
   * Administrator provisioning may accept a weak password, but the account
   * must retain a visible password-risk marker. This never permits an absent
   * password and is deliberately opt-in at the caller.
   */
  allowWeak?: boolean;
  pwnedRangeLookup?: (prefix: string) => Promise<string>;
}

function scrypt(password: string, salt: string, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, 64, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPlatformAuthPassword(
  password: string,
  options: PlatformAuthPasswordPolicyOptions = {}
): Promise<string> {
  if (!password) throw new PlatformAuthError("password is required", 400);
  if (!options.allowWeak) await assertPlatformAuthPasswordPolicy(password, options);
  return hashPlatformAuthSecret(password);
}

export async function hashPlatformAuthRecoveryAnswer(answer: string): Promise<string> {
  return hashPlatformAuthSecret(answer);
}

async function hashPlatformAuthSecret(secret: string): Promise<string> {
  const salt = randomBytes(16).toString("base64url");
  const hash = (await scrypt(secret, salt, SCRYPT_OPTIONS)).toString("base64url");
  return `${PASSWORD_ALGORITHM}$${salt}$${hash}`;
}

export async function assertPlatformAuthPasswordPolicy(
  password: string,
  options: PlatformAuthPasswordPolicyOptions = {}
): Promise<void> {
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw new PlatformAuthError(`password must be at least ${PASSWORD_MIN_LENGTH} characters`, 400);
  }
  assertPasswordNotBlocked(password);
  await assertPasswordNotPwned(password, options);
}

export function platformAuthPasswordPolicyRisk(password: string, detectedAt = new Date().toISOString()): PlatformAuthPasswordRisk | undefined {
  if (password.length >= PASSWORD_MIN_LENGTH && !isPasswordBlocked(password)) return undefined;
  return {
    changeRequired: true,
    reason: "legacy_weak_password",
    detectedAt,
    message: `This account uses a weak password. Change it to a unique password of at least ${PASSWORD_MIN_LENGTH} characters before production use.`
  };
}

export async function verifyPlatformAuthPassword(password: string, stored: string): Promise<boolean> {
  const [algorithm, salt, hash, extra] = stored.split("$");
  if (!salt || !hash || extra !== undefined) return false;
  const options = algorithm === PASSWORD_ALGORITHM
    ? SCRYPT_OPTIONS
    : algorithm === LEGACY_PASSWORD_ALGORITHM ? LEGACY_SCRYPT_OPTIONS : undefined;
  if (!options) return false;
  const actual = (await scrypt(password, salt, options)).toString("base64url");
  return constantTimeStringEqual(actual, hash);
}

export function platformAuthPasswordNeedsRehash(stored: string): boolean {
  return stored.startsWith(LEGACY_PASSWORD_ALGORITHM + "$");
}

export async function verifyPlatformAuthRecoveryAnswer(answer: string, stored: string): Promise<boolean> {
  return verifyPlatformAuthPassword(answer, stored);
}

function assertPasswordNotBlocked(password: string): void {
  if (!isPasswordBlocked(password)) return;
  throw new PlatformAuthError("password is too common or has appeared in breach corpuses", 400);
}

function isPasswordBlocked(password: string): boolean {
  const normalized = password.toLowerCase().replace(/[^a-z0-9]+/g, "");
  if (BLOCKED_PASSWORDS.has(normalized)) {
    return true;
  }
  if (/^(.)\1{11,}$/.test(password)) {
    return true;
  }
  if (/^(?:1234|abcd|qwer|asdf|zxcv)/i.test(normalized)) {
    return true;
  }
  return false;
}

async function assertPasswordNotPwned(password: string, options: PlatformAuthPasswordPolicyOptions): Promise<void> {
  const mode = (process.env[PWNED_PASSWORD_CHECK_ENV] ?? "").trim().toLowerCase();
  const lookup = options.pwnedRangeLookup ?? (mode === "online" || mode === "required" ? hibpRangeLookup : undefined);
  if (!lookup) return;
  const sha1 = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  let range: string;
  try {
    range = await lookup(prefix);
  } catch (error) {
    if (mode === "required") {
      throw new PlatformAuthError("password breach check is unavailable", 503);
    }
    return;
  }
  for (const line of range.split(/\r?\n/)) {
    const [candidate] = line.trim().split(":");
    if (candidate?.toUpperCase() === suffix) {
      throw new PlatformAuthError("password is too common or has appeared in breach corpuses", 400);
    }
  }
}

async function hibpRangeLookup(prefix: string): Promise<string> {
  const response = await fetch(`https://api.pwnedpasswords.com/range/${encodeURIComponent(prefix)}`, platformAuthExternalRequest({
    headers: {
      "Add-Padding": "true",
      "User-Agent": "foundry-platform-password-policy"
    }
  }));
  if (!response.ok) throw new Error(`pwned password range lookup failed: ${response.status}`);
  return readPlatformAuthExternalText(response, PLATFORM_AUTH_PWNED_RANGE_MAX_BYTES, "pwned password range lookup");
}
