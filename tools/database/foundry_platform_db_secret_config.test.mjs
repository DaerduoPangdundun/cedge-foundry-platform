import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";

import {
  postgresConnectionString,
  readRequiredSecretFile,
  resolveMigrationDatabaseConfig
} from "./foundry_platform_db_secret_config.mjs";

test("migration config reads separate password files and safely encodes PostgreSQL credentials", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-db-secret-"));
  try {
    const migrationPasswordFile = join(root, "migration-password");
    const runtimePasswordFile = join(root, "runtime-password");
    await writeFile(migrationPasswordFile, "migration:p@ss/?#%value");
    await writeFile(runtimePasswordFile, "runtime-password-at-least-24-chars");
    const config = await resolveMigrationDatabaseConfig({
      PLATFORM_POSTGRES_HOST: "postgres",
      PLATFORM_POSTGRES_PORT: "5432",
      PLATFORM_POSTGRES_DB: "foundry/platform",
      PLATFORM_POSTGRES_USER: "foundry-migrator",
      PLATFORM_POSTGRES_PASSWORD_FILE: migrationPasswordFile,
      PLATFORM_POSTGRES_APP_USER: "foundry_platform_app",
      PLATFORM_POSTGRES_APP_PASSWORD_FILE: runtimePasswordFile
    });
    const url = new URL(config.connectionString);
    assert.equal(url.hostname, "postgres");
    assert.equal(url.port, "5432");
    assert.equal(decodeURIComponent(url.username), "foundry-migrator");
    assert.equal(decodeURIComponent(url.password), "migration:p@ss/?#%value");
    assert.equal(decodeURIComponent(url.pathname.slice(1)), "foundry/platform");
    assert.equal(config.runtimePassword, "runtime-password-at-least-24-chars");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("migration config preserves explicit URL compatibility without accepting ambiguous credentials", async () => {
  const direct = await resolveMigrationDatabaseConfig({
    FOUNDRY_MIGRATION_DATABASE_URL: "postgresql://migrator:secret@db:5432/platform"
  });
  assert.equal(direct.connectionString, "postgresql://migrator:secret@db:5432/platform");
  await assert.rejects(
    resolveMigrationDatabaseConfig({
      FOUNDRY_MIGRATION_DATABASE_URL: "postgresql://migrator:secret@db:5432/platform",
      PLATFORM_POSTGRES_PASSWORD_FILE: "/run/secrets/password"
    }),
    /mutually exclusive/u
  );
});

test("secret files reject directories, multiline values, and missing migration configuration", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-db-secret-invalid-"));
  try {
    const multiline = join(root, "multiline");
    const directory = join(root, "directory");
    await writeFile(multiline, "line-one\nline-two");
    await mkdir(directory);
    await assert.rejects(readRequiredSecretFile(multiline, "test secret"), /single-line/u);
    await assert.rejects(readRequiredSecretFile(directory, "test secret"), /regular non-symbolic-link/u);
    await assert.rejects(resolveMigrationDatabaseConfig({}), /required/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("PostgreSQL URL construction rejects unsafe host and port values", () => {
  const base = {
    host: "postgres",
    port: "5432",
    database: "platform",
    user: "migrator",
    password: "secret"
  };
  assert.throws(() => postgresConnectionString({ ...base, host: "postgres/path" }), /host/u);
  assert.throws(() => postgresConnectionString({ ...base, port: "70000" }), /port/u);
});
