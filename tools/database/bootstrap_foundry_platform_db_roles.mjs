import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import pg from "pg";

import { bootstrapFoundryPlatformRuntimeRole } from "./foundry_platform_db_roles.mjs";
import { resolveMigrationDatabaseConfig } from "./foundry_platform_db_secret_config.mjs";

const { Pool } = pg;
const root = resolve(process.cwd());

async function loadDotEnv(path) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (!process.env[key]) process.env[key] = value;
    }
  } catch {
    return;
  }
}

await loadDotEnv(join(root, ".env"));
const {
  connectionString,
  runtimeRole,
  runtimePassword
} = await resolveMigrationDatabaseConfig(process.env);
if (!runtimeRole || !runtimePassword) throw new Error("Runtime database role credentials are required.");

const pool = new Pool({ connectionString, max: 1, application_name: "foundry-db-role-bootstrap" });
const client = await pool.connect();
try {
  const posture = await bootstrapFoundryPlatformRuntimeRole(client, { runtimeRole, runtimePassword });
  console.log(JSON.stringify({
    ok: true,
    runtimeRole: posture.rolname,
    superuser: posture.rolsuper,
    bypassRls: posture.rolbypassrls,
    ownedPlatformRelations: posture.owned_platform_relations
  }));
} finally {
  client.release();
  await pool.end();
}
