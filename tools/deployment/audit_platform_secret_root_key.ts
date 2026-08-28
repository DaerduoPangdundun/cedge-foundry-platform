import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";
import { PostgresPlatformSecretPersistence } from "../../apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_secrets.js";
import { auditPlatformSecretRootKeyContinuity } from "../../apps/api/src/platform/secrets/platform_secret_store.js";

const appRoot = resolve(import.meta.dirname, "..", "..");
await loadDotEnv(resolve(appRoot, ".env"));

const databaseUrl = process.env.FOUNDRY_DATABASE_URL ?? process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required");

const pool = new pg.Pool({
  connectionString: databaseUrl,
  max: 1,
  application_name: "foundry-platform-secret-root-key-audit"
});
const persistence = {
  secrets: new PostgresPlatformSecretPersistence(pool, async () => undefined)
};
try {
  const audit = await auditPlatformSecretRootKeyContinuity(
    { namespace: process.env.PLATFORM_PRESET_ID ?? "foundry-platform" },
    persistence
  );
  process.stdout.write(`${JSON.stringify({
    kind: "platform_secret_root_key_continuity",
    ok: audit.status === "ready" || audit.status === "empty",
    status: audit.status,
    reason: audit.reason,
    rootPresent: audit.rootPresent,
    rootWrapped: audit.rootWrapped,
    encryptedSecrets: audit.encryptedSecrets,
    matchingSecrets: audit.matchingSecrets,
    mismatchedSecrets: audit.mismatchedSecrets,
    mismatchedKeyVersions: audit.mismatchedKeyIds.length
  }, null, 2)}\n`);
  if (audit.status === "blocked") process.exitCode = 1;
} finally {
  await pool.end();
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
