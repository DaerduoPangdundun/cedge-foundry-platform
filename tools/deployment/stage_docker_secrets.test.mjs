import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { deriveDockerSecrets, dockerSecretFileNames, parseDotEnv, stageDockerSecrets } from "./stage_docker_secrets.mjs";

test("Docker secret staging derives bounded service-specific files without exposing env names", () => {
  const values = parseDotEnv([
    "PLATFORM_POSTGRES_PASSWORD=primary-secret",
    "PLATFORM_POSTGRES_APP_PASSWORD=runtime-role-secret",
    "PLATFORM_MAP_POSTGRES_PASSWORD=map-secret",
    "PLATFORM_REDIS_PASSWORD=redis-secret",
    "MILVUS_MINIO_ACCESS_KEY=minio-user",
    "MILVUS_MINIO_SECRET_KEY=minio-secret",
    "PLATFORM_SUPPORT_ORGANIZATION_ID=org-support",
    "PLATFORM_SUPPORT_SPACE_ID=space-support"
  ].join("\n"));
  const secrets = deriveDockerSecrets(values);
  assert.equal(secrets.get(dockerSecretFileNames.postgresPassword), "primary-secret");
  assert.equal(secrets.get(dockerSecretFileNames.postgresAppPassword), "runtime-role-secret");
  assert.equal(secrets.get(dockerSecretFileNames.redisConfig), 'appendonly yes\nrequirepass "redis-secret"\n');
  assert.equal(
    secrets.get(dockerSecretFileNames.martinDatabaseUrl),
    "postgresql://foundry_gotham_gis:map-secret@map-postgis:5432/foundry_gotham_gis"
  );
  assert.match(
    secrets.get(dockerSecretFileNames.appRuntimeEnv),
    /FOUNDRY_DATABASE_URL="postgresql:\/\/foundry_platform_app:runtime-role-secret@postgres:5432\/foundry_platform"/u
  );
  assert.match(
    secrets.get(dockerSecretFileNames.appRuntimeEnv),
    /PLATFORM_REDIS_URL="redis:\/\/:redis-secret@redis:6379\/0"/u
  );
  assert.match(
    secrets.get(dockerSecretFileNames.appRuntimeEnv),
    /PLATFORM_SUPPORT_ORGANIZATION_ID="org-support"\nPLATFORM_SUPPORT_SPACE_ID="space-support"/u
  );
  assert.equal(secrets.size, 10);
});

test("Docker secret staging adds pgBackRest credentials only for explicit PITR enablement", () => {
  const values = parseDotEnv([
    "PLATFORM_POSTGRES_PASSWORD=primary-secret",
    "PLATFORM_POSTGRES_APP_PASSWORD=runtime-role-secret",
    "PLATFORM_MAP_POSTGRES_PASSWORD=map-secret",
    "PLATFORM_REDIS_PASSWORD=redis-secret",
    "MILVUS_MINIO_ACCESS_KEY=minio-user",
    "MILVUS_MINIO_SECRET_KEY=minio-secret",
    "PLATFORM_POSTGRES_PITR_ENABLED=true",
    "PLATFORM_POSTGRES_PITR_S3_KEY=dedicated-pitr-key",
    "PLATFORM_POSTGRES_PITR_S3_KEY_SECRET=dedicated-pitr-secret",
    "PLATFORM_POSTGRES_PITR_CIPHER_PASS=0123456789abcdef0123456789abcdef"
  ].join("\n"));
  const secrets = deriveDockerSecrets(values);
  assert.equal(secrets.get(dockerSecretFileNames.pgBackRestS3Key), "dedicated-pitr-key");
  assert.equal(secrets.get(dockerSecretFileNames.pgBackRestS3KeySecret), "dedicated-pitr-secret");
  assert.equal(secrets.get(dockerSecretFileNames.pgBackRestCipherPass), "0123456789abcdef0123456789abcdef");
  assert.equal(secrets.size, 13);
});

test("Docker secret staging rejects empty, multiline, or unsafe inputs", () => {
  const base = new Map([
    ["PLATFORM_POSTGRES_PASSWORD", "primary-secret"],
    ["PLATFORM_POSTGRES_APP_PASSWORD", "runtime-role-secret"],
    ["PLATFORM_MAP_POSTGRES_PASSWORD", "map-secret"],
    ["PLATFORM_REDIS_PASSWORD", "redis-secret"],
    ["MILVUS_MINIO_ACCESS_KEY", "minio-user"],
    ["MILVUS_MINIO_SECRET_KEY", "minio-secret"]
  ]);
  for (const [name, value] of [
    ["PLATFORM_REDIS_PASSWORD", ""],
    ["MILVUS_MINIO_SECRET_KEY", "line\nbreak"],
    ["PLATFORM_MAP_POSTGRES_USER", "unsafe/user"],
    ["PLATFORM_DATABASE_URL", "https://not-postgres.example/database"],
    ["DATA_CONNECTION_AGENT_PROXY_CLAIM_TOKEN_SHA256_BY_AGENT_ID_JSON", "[]"],
    ["PLATFORM_SUPPORT_ORGANIZATION_ID", "org-support"]
  ]) {
    const candidate = new Map(base);
    candidate.set(name, value);
    assert.throws(() => deriveDockerSecrets(candidate));
  }

  for (const [name, value] of [
    ["PLATFORM_POSTGRES_PITR_ENABLED", "yes"],
    ["PLATFORM_POSTGRES_PITR_ENABLED", "true"]
  ]) {
    const candidate = new Map(base);
    candidate.set(name, value);
    if (value === "true") {
      candidate.set("PLATFORM_POSTGRES_PITR_S3_KEY", "key");
      candidate.set("PLATFORM_POSTGRES_PITR_S3_KEY_SECRET", "secret");
      candidate.set("PLATFORM_POSTGRES_PITR_CIPHER_PASS", "too-short");
    }
    assert.throws(() => deriveDockerSecrets(candidate));
  }
});

test("Docker secret staging removes stale optional PITR credentials when PITR is disabled", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-docker-secrets-"));
  const envFile = join(root, "compose.env");
  const outputDirectory = join(root, "secrets");
  const base = [
    "PLATFORM_POSTGRES_PASSWORD=primary-secret",
    "PLATFORM_POSTGRES_APP_PASSWORD=runtime-role-secret",
    "PLATFORM_MAP_POSTGRES_PASSWORD=map-secret",
    "PLATFORM_REDIS_PASSWORD=redis-secret",
    "MILVUS_MINIO_ACCESS_KEY=minio-user",
    "MILVUS_MINIO_SECRET_KEY=minio-secret"
  ];
  try {
    await writeFile(envFile, [...base,
      "PLATFORM_POSTGRES_PITR_ENABLED=true",
      "PLATFORM_POSTGRES_PITR_S3_KEY=dedicated-key",
      "PLATFORM_POSTGRES_PITR_S3_KEY_SECRET=dedicated-secret",
      "PLATFORM_POSTGRES_PITR_CIPHER_PASS=0123456789abcdef0123456789abcdef"
    ].join("\n"), "utf8");
    const enabled = await stageDockerSecrets({ envFile, outputDirectory });
    assert.equal(enabled.files.length, 13);
    assert.equal(await readFile(join(outputDirectory, dockerSecretFileNames.pgBackRestCipherPass), "utf8"), "0123456789abcdef0123456789abcdef");

    await writeFile(envFile, [...base, "PLATFORM_POSTGRES_PITR_ENABLED=false"].join("\n"), "utf8");
    const disabled = await stageDockerSecrets({ envFile, outputDirectory });
    assert.equal(disabled.files.length, 10);
    await assert.rejects(readFile(join(outputDirectory, dockerSecretFileNames.pgBackRestCipherPass), "utf8"), { code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
