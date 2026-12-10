import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { platformSecretCredentialKey } from "../../secrets/platform_secret_store.js";
import { PlatformAuthError, type PlatformAuthStoredMfaTotpState, type PlatformAuthStoredUser } from "../model/platform_auth_model.js";

type TotpSecretPurpose = "active" | "pending";
const VERSION = "v1";

function associatedData(userId: string, purpose: TotpSecretPurpose): Buffer {
  return Buffer.from(JSON.stringify(["foundry-auth-totp", VERSION, userId, purpose]));
}

export function encryptPlatformAuthTotpSecret(
  userId: string, purpose: TotpSecretPurpose, secret: string, developmentSessionSecret: string
): string {
  try {
    const wrappingKey = platformSecretCredentialKey("auth-totp-v1", { developmentSessionSecret });
    if (!wrappingKey) throw new Error("missing key");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", wrappingKey.key, iv);
    cipher.setAAD(associatedData(userId, purpose));
    const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
    return [VERSION, wrappingKey.keyId, iv.toString("base64url"),
      cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
  } catch {
    throw new PlatformAuthError("multi-factor credential protection is unavailable", 503);
  }
}

export function readPlatformAuthTotpSecret(
  user: PlatformAuthStoredUser, purpose: TotpSecretPurpose, developmentSessionSecret: string
): string | undefined {
  const totp = user.mfa.totp;
  const envelope = purpose === "active" ? totp?.encryptedSecret : totp?.encryptedPendingSecret;
  if (envelope === undefined) return purpose === "active" ? totp?.secret : totp?.pendingSecret;
  try {
    const [version, keyId, nonce, digest, ciphertext, extra] = envelope.split(".");
    if (version !== VERSION || !keyId || !nonce || !digest || !ciphertext || extra !== undefined) {
      throw new Error("invalid envelope");
    }
    const wrappingKey = platformSecretCredentialKey("auth-totp-v1", { keyId, developmentSessionSecret });
    const iv = Buffer.from(nonce, "base64url");
    const tag = Buffer.from(digest, "base64url");
    if (!wrappingKey || iv.length !== 12 || tag.length !== 16) throw new Error("invalid key or envelope");
    const decipher = createDecipheriv("aes-256-gcm", wrappingKey.key, iv);
    decipher.setAAD(associatedData(user.userId, purpose));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new PlatformAuthError("multi-factor credential protection is unavailable", 503);
  }
}

export function protectPlatformAuthTotpState(
  userId: string, totp: PlatformAuthStoredMfaTotpState, developmentSessionSecret: string
): PlatformAuthStoredMfaTotpState {
  const { secret, pendingSecret, ...protectedState } = totp;
  if (secret && protectedState.encryptedSecret === undefined) {
    protectedState.encryptedSecret = encryptPlatformAuthTotpSecret(userId, "active", secret, developmentSessionSecret);
  }
  if (pendingSecret && protectedState.encryptedPendingSecret === undefined) {
    protectedState.encryptedPendingSecret = encryptPlatformAuthTotpSecret(userId, "pending", pendingSecret, developmentSessionSecret);
  }
  return protectedState;
}
