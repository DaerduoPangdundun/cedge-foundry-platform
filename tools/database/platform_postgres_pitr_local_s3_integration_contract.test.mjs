import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");

test("local S3 PITR runtime pins images and requires trusted TLS plus client-side repository encryption", async () => {
  const runtime = await readFile(resolve(root, "tools/database/platform_postgres_pitr_local_s3_integration_runtime.mjs"), "utf8");
  for (const token of [
    "minio/minio@sha256:",
    "minio/mc@sha256:",
    "repo1-storage-ca-file=/etc/pgbackrest/minio-ca.crt",
    "repo1-storage-verify-tls=y",
    "repo1-cipher-type=aes-256-cbc",
    "--type=time",
    "--target-action=promote",
    "listen_addresses=",
    "repositoryVolume: `foundry-pitr-int-repository-${suffix}`",
    "type=volume,source=${names.repositoryVolume},target=/data",
    "[names.recoveryVolume, names.sourceVolume, names.repositoryVolume]",
    "zero_published_ports",
    "last_replay_before_target"
  ]) assert.ok(runtime.includes(token), token);
  assert.doesNotMatch(runtime, /-p\s+\$|--publish/u);
  assert.doesNotMatch(runtime, /max_connections=/u);
});

test("local S3 PITR runner cannot be interpreted as off-host or production readiness evidence", async () => {
  const runner = await readFile(resolve(root, "tools/database/run_foundry_platform_postgres_pitr_local_s3_integration.mjs"), "utf8");
  for (const token of [
    "platform_postgres_pitr_local_s3_integration_evidence",
    "establishesOffHostReadiness: false",
    "establishesProductionReadiness: false",
    "Local S3-compatible evidence is test-only",
    "cleanupVerified: true"
  ]) assert.ok(runner.includes(token), token);
});
