import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PostgresPlatformPersistenceService } from "../../apps/api/src/core/persistence/postgres/platform_persistence_postgres.js";
import {
  createPlatformSecretStore,
  migratePlatformSecretRootKeyWrapping
} from "../../apps/api/src/platform/secrets/platform_secret_store.js";

const appRoot = resolve(import.meta.dirname, "..", "..");
await loadDotEnv(resolve(appRoot, ".env"));

const databaseUrl = process.env.FOUNDRY_DATABASE_URL ?? process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required");
if (!process.env.PLATFORM_SECRET_MASTER_KEY && !process.env.PLATFORM_IDENTITY_SESSION_SECRET) {
  throw new Error("PLATFORM_SECRET_MASTER_KEY is required (development may use PLATFORM_IDENTITY_SESSION_SECRET for migration)");
}

const persistence = new PostgresPlatformPersistenceService(appRoot, databaseUrl);
try {
  await persistence.ready();
  const result = await migratePlatformSecretRootKeyWrapping(
    { namespace: process.env.PLATFORM_PRESET_ID ?? "foundry-platform" },
    persistence
  );
  const store = createPlatformSecretStore(
    appRoot,
    { namespace: process.env.PLATFORM_PRESET_ID ?? "foundry-platform" },
    persistence
  );
  const secrets = await store.listSecrets();
  for (const secret of secrets) {
    const value = await store.getSecret(secret);
    if (value === null) throw new Error(`Secret ${secret.ref} disappeared during root-key verification`);
  }
  process.stdout.write(`${JSON.stringify({
    kind: "platform_secret_root_key_migration",
    ok: result.wrapped,
    wrapped: result.wrapped,
    keySource: result.keyId.split(":")[0],
    verifiedSecrets: secrets.length
  }, null, 2)}\n`);
  if (!result.wrapped) process.exitCode = 1;
} finally {
  await persistence.close?.();
}

async function loadDotEnv(path: string): Promise<void> {
  let source: string;
  try {
    source = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  for (const line of source.split(/\r?\n/u)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/u.exec(line);
    if (!match || process.env[match[1]!] !== undefined) continue;
    let value = match[2] ?? "";
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]!] = value;
  }
}
