import assert from "node:assert/strict";
import test from "node:test";

import {
  checkPitrConfiguration,
  readPitrImageStatus,
  readPitrConfig
} from "./check_foundry_platform_postgres_pitr_config.mjs";
import { postgresPitrImageContractSha256 } from "./platform_postgres_pitr_image_contract.mjs";

const validEnvironment = {
  PLATFORM_POSTGRES_PITR_ENABLED: "true",
  PLATFORM_POSTGRES_PITR_STANZA: "foundry-platform",
  PLATFORM_POSTGRES_PITR_SOURCE_ID: "foundry-dev-01",
  PLATFORM_POSTGRES_PITR_S3_BUCKET: "foundry-off-host",
  PLATFORM_POSTGRES_PITR_S3_REGION: "ap-east-1",
  PLATFORM_POSTGRES_PITR_S3_ENDPOINT: "s3.ap-east-1.amazonaws.com",
  PLATFORM_POSTGRES_PITR_S3_URI_STYLE: "host",
  PLATFORM_POSTGRES_PITR_S3_KEY: "dedicated-key",
  PLATFORM_POSTGRES_PITR_S3_KEY_SECRET: "dedicated-secret",
  PLATFORM_POSTGRES_PITR_CIPHER_PASS: "0123456789abcdef0123456789abcdef"
};

test("PITR configuration is opt-in and never infers enablement", () => {
  assert.deepEqual(readPitrConfig({}), { enabled: false });
  assert.deepEqual(readPitrConfig({ PLATFORM_POSTGRES_PITR_ENABLED: "false" }), { enabled: false });
  assert.throws(() => readPitrConfig({ PLATFORM_POSTGRES_PITR_ENABLED: "yes" }), /true or false/);
});

test("PITR configuration requires an off-host TLS S3 identity and bounded controls", () => {
  const config = readPitrConfig(validEnvironment);
  assert.equal(config.archiveTimeoutSeconds, 3600);
  assert.equal(config.retentionFull, 7);
  assert.equal(config.retentionDiff, 14);
  assert.equal(config.processMax, 2);
  assert.equal(config.secrets.cipherPass.length, 32);
  assert.throws(() => readPitrConfig({ ...validEnvironment, PLATFORM_POSTGRES_PITR_S3_ENDPOINT: "http://localhost:9000" }), /TLS host/);
  assert.throws(() => readPitrConfig({ ...validEnvironment, PLATFORM_POSTGRES_PITR_S3_ENDPOINT: "s3.example.com:443" }), /TLS host/);
  assert.throws(() => readPitrConfig({ ...validEnvironment, PLATFORM_POSTGRES_PITR_S3_ENDPOINT: "localhost" }), /must not resolve/);
  assert.throws(() => readPitrConfig({ ...validEnvironment, PLATFORM_POSTGRES_PITR_ARCHIVE_TIMEOUT_SECONDS: "1" }), /between 300 and 86400/);
  assert.throws(() => readPitrConfig({ ...validEnvironment, PLATFORM_POSTGRES_PITR_RETENTION_DIFF: "1" }), /between 2 and 128/);
  assert.throws(() => readPitrConfig({ ...validEnvironment, PLATFORM_POSTGRES_PITR_CIPHER_PASS: "short" }), /at least 32 bytes/);
});

test("PITR preflight distinguishes disabled, stale secrets, and enable-ready state", async () => {
  const disabled = await checkPitrConfiguration({}, {
    root: process.cwd(),
    environment: {},
    loadEnvironment: async () => undefined
  });
  assert.equal(disabled.status, "attention");
  assert.equal(disabled.summary.enableReady, false);

  const stale = await checkPitrConfiguration({}, {
    root: process.cwd(),
    environment: { ...validEnvironment },
    loadEnvironment: async () => undefined,
    readSecrets: async () => ({ ready: false }),
    readImage: async () => ({ ready: true, image: "test" }),
    readFiles: async () => ({ ready: true })
  });
  assert.equal(stale.status, "critical");
  assert.ok(stale.summary.findings.some((item) => item.code === "pitr_secrets_not_staged"));

  const ready = await checkPitrConfiguration({}, {
    root: process.cwd(),
    environment: { ...validEnvironment },
    loadEnvironment: async () => undefined,
    readSecrets: async () => ({ ready: true }),
    readImage: async () => ({ ready: true, image: "test" }),
    readFiles: async () => ({ ready: true })
  });
  assert.equal(ready.status, "ok");
  assert.equal(ready.summary.enableReady, true);
  assert.equal(ready.summary.repositoryEncryption, "aes-256-cbc");
  assert.equal(ready.summary.retentionArchiveType, "full");
  assert.equal(ready.summary.retentionArchive, ready.summary.retentionFull);
});

test("PITR preflight never exposes credential values", async () => {
  const report = await checkPitrConfiguration({}, {
    root: process.cwd(),
    environment: { ...validEnvironment },
    loadEnvironment: async () => undefined,
    readSecrets: async () => ({ ready: true }),
    readImage: async () => ({ ready: true, image: "test" }),
    readFiles: async () => ({ ready: true })
  });
  const output = JSON.stringify(report);
  assert.doesNotMatch(output, /dedicated-key|dedicated-secret|0123456789abcdef/u);
});

test("PITR image readiness binds the mutable local tag to the current source contract", async () => {
  const root = process.cwd();
  const contractSha256 = await postgresPitrImageContractSha256(root);
  const imageId = `sha256:${"a".repeat(64)}`;
  const inspected = (label) => async () => ({
    exitCode: 0,
    timedOut: false,
    overflow: false,
    stdout: JSON.stringify({ Id: imageId, Config: { Labels: { "io.foundry.postgres-pitr.contract-sha256": label } } })
  });
  const current = await readPitrImageStatus(root, undefined, inspected(contractSha256));
  assert.equal(current.ready, true);
  assert.equal(current.imageId, imageId);
  const stale = await readPitrImageStatus(root, undefined, inspected("b".repeat(64)));
  assert.equal(stale.ready, false);
  assert.equal(stale.reason, "contract_mismatch");
});
