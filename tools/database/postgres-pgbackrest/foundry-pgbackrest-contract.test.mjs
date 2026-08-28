import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../../..");

test("pgBackRest image pins the PostgreSQL base digest and package version", async () => {
  const dockerfile = await readFile(resolve(root, "tools/database/postgres-pgbackrest/Dockerfile"), "utf8");
  assert.match(dockerfile, /postgis\/postgis:18-3\.6-alpine@sha256:[a-f0-9]{64}/u);
  assert.match(dockerfile, /PGBACKREST_PACKAGE_VERSION=2\.58\.0-r0/u);
  assert.match(dockerfile, /apk add --no-cache "pgbackrest=\$\{PGBACKREST_PACKAGE_VERSION\}"/u);
  assert.match(dockerfile, /pgbackrest version/u);
  assert.match(dockerfile, /FOUNDRY_PITR_CONTRACT_SHA256/u);
  assert.match(dockerfile, /io\.foundry\.postgres-pitr\.contract-sha256/u);
});

test("pgBackRest entrypoint keeps repository credentials private and configuration fail-closed", async () => {
  const entrypoint = await readFile(resolve(root, "tools/database/postgres-pgbackrest/foundry-pgbackrest-entrypoint.sh"), "utf8");
  for (const token of [
    "/run/secrets/platform_pgbackrest_s3_key",
    "/run/secrets/platform_pgbackrest_s3_key_secret",
    "/run/secrets/platform_pgbackrest_cipher_pass",
    "repo1-type=s3",
    "pg1-user=%s",
    "repo1-storage-verify-tls=y",
    "repo1-cipher-type=aes-256-cbc",
    "archive-async=y",
    "repo1-bundle=y",
    "repo1-block=y",
    "repo1-retention-archive-type=full",
    "repo1-retention-archive=%s",
    "chmod 0600",
    "install -d -o postgres -g postgres -m 0700",
    "exec su-exec postgres",
    "[ -s \"$pg_path/PG_VERSION\" ]",
    "--no-online",
    "stanza-create"
  ]) assert.ok(entrypoint.includes(token), token);
  assert.doesNotMatch(entrypoint, /set -x|printenv|env >|echo \$s3_key/u);
});

test("PITR recovery drill uses disposable isolated resources and proves cleanup before evidence", async () => {
  const runtime = await readFile(resolve(root, "tools/database/platform_postgres_pitr_recovery_drill_runtime.mjs"), "utf8");
  const runner = await readFile(resolve(root, "tools/database/run_foundry_platform_postgres_pitr_recovery_drill.mjs"), "utf8");
  for (const token of [
    "foundry.platform.purpose=pitr-recovery-drill",
    "--target-action=promote",
    "--type=time",
    "listen_addresses=",
    "publishedPorts: 0",
    "cleanupIsolatedResources",
    "verifyCleanup"
  ]) assert.ok(`${runtime}\n${runner}`.includes(token), token);
  assert.match(runner, /--apply requires --acknowledge-source-probe/u);
  assert.match(runner, /write evidence only after|Writes evidence only after/u);
  assert.doesNotMatch(runtime, /PLATFORM_POSTGRES_PITR_S3_KEY=.*config\.secrets/u);
});

test("PITR Compose overlay is opt-in, persistent, encrypted, and restart-explicit", async () => {
  const compose = await readFile(resolve(root, "compose.postgres-pitr.yaml"), "utf8");
  for (const token of [
    "archive_mode=on",
    "archive_command=pgbackrest",
    "restore_command=pgbackrest",
    "archive_timeout=${PLATFORM_POSTGRES_PITR_ARCHIVE_TIMEOUT_SECONDS:-3600}",
    "foundry_platform_pgbackrest_spool:/var/spool/pgbackrest",
    "platform_pgbackrest_s3_key",
    "platform_pgbackrest_s3_key_secret",
    "platform_pgbackrest_cipher_pass"
  ]) assert.ok(compose.includes(token), token);
  assert.doesNotMatch(compose, /PLATFORM_POSTGRES_PITR_S3_KEY:\s*\$\{/u);
  assert.doesNotMatch(compose, /PLATFORM_POSTGRES_PITR_CIPHER_PASS:\s*\$\{/u);
});
