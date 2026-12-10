import { randomBytes } from "node:crypto";
import { closeSync, openSync, writeFileSync } from "node:fs";
import {
  platformRuntimeSecretPath,
  readPlatformRuntimeSecretFile
} from "../../core/runtime/security/platform_runtime_secret_file.js";

export function configurePlatformNotepadCollaborationSecret(appRoot?: string): string {
  const configured = process.env.PLATFORM_NOTEPAD_COLLABORATION_SECRET?.trim();
  if (configured) {
    if (Buffer.byteLength(configured, "utf8") < 32) {
      throw new Error("PLATFORM_NOTEPAD_COLLABORATION_SECRET must contain at least 32 bytes");
    }
    return configured;
  }
  const secret = appRoot
    ? persistedPlatformNotepadCollaborationSecret(appRoot)
    : randomBytes(32).toString("base64url");
  process.env.PLATFORM_NOTEPAD_COLLABORATION_SECRET = secret;
  return secret;
}

function persistedPlatformNotepadCollaborationSecret(appRoot: string): string {
  const secretPath = platformRuntimeSecretPath(appRoot, "notepad-collaboration-secret");
  const existing = readPlatformRuntimeSecretFile(secretPath);
  if (existing) return existing;
  const generated = randomBytes(32).toString("base64url");
  try {
    const descriptor = openSync(secretPath, "wx", 0o600);
    try {
      writeFileSync(descriptor, `${generated}\n`, "utf8");
    } finally {
      closeSync(descriptor);
    }
    return generated;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const raced = readPlatformRuntimeSecretFile(secretPath);
    if (raced) return raced;
    throw new Error("Persisted Notepad collaboration secret is empty");
  }
}
