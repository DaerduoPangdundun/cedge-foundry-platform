import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";

const image = "foundry-platform-postgres-pgbackrest:18.4-2.58.0";

async function docker(args, options = {}) {
  return await new Promise((resolvePromise) => {
    const child = spawn("docker", args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { if (stdout.length < 64 * 1024) stdout += chunk; });
    child.stderr.on("data", (chunk) => { if (stderr.length < 64 * 1024) stderr += chunk; });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, options.timeoutMs ?? 120_000);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolvePromise({ exitCode: -1, stdout, stderr, timedOut, error: error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ exitCode: code ?? -1, stdout, stderr, timedOut });
    });
  });
}

test("pinned PostgreSQL image contains the expected pgBackRest version", async () => {
  const result = await docker(["run", "--rm", image, "pgbackrest", "version"]);
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(result.timedOut, false);
  assert.match(result.stdout, /pgBackRest 2\.58\.0/u);
});

test("pgBackRest entrypoint creates a private encrypted S3 repository configuration", async () => {
  const directory = await mkdtemp(join(tmpdir(), "foundry-pgbackrest-secrets-"));
  try {
    const secrets = {
      platform_pgbackrest_s3_key: "dedicated-key",
      platform_pgbackrest_s3_key_secret: "dedicated-secret",
      platform_pgbackrest_cipher_pass: "0123456789abcdef0123456789abcdef"
    };
    for (const [name, value] of Object.entries(secrets)) await writeFile(join(directory, name), value, { encoding: "utf8", mode: 0o600 });
    const args = ["run", "--rm",
      "-e", "PLATFORM_POSTGRES_PITR_ENABLED=true",
      "-e", "PLATFORM_POSTGRES_PITR_SOURCE_ID=foundry-test-01",
      "-e", "PLATFORM_POSTGRES_PITR_S3_BUCKET=off-host-test",
      "-e", "PLATFORM_POSTGRES_PITR_S3_REGION=ap-east-1",
      "-e", "PLATFORM_POSTGRES_PITR_S3_ENDPOINT=s3.ap-east-1.amazonaws.com"
    ];
    for (const name of Object.keys(secrets)) {
      args.push("--mount", `type=bind,src=${join(directory, name)},dst=/run/secrets/${name},readonly`);
    }
    args.push(image, "sh", "-ec", [
      "test \"$(stat -c %a /etc/pgbackrest/pgbackrest.conf)\" = 600",
      "test \"$(stat -c %U \"$PGDATA\")\" = postgres",
      "test \"$(stat -c %a \"$PGDATA\")\" = 700",
      "grep -qx 'repo1-type=s3' /etc/pgbackrest/pgbackrest.conf",
      "grep -qx 'pg1-user=postgres' /etc/pgbackrest/pgbackrest.conf",
      "grep -qx 'repo1-cipher-type=aes-256-cbc' /etc/pgbackrest/pgbackrest.conf",
      "grep -qx 'repo1-retention-diff=14' /etc/pgbackrest/pgbackrest.conf",
      "grep -qx 'repo1-retention-archive-type=full' /etc/pgbackrest/pgbackrest.conf",
      "grep -qx 'repo1-retention-archive=7' /etc/pgbackrest/pgbackrest.conf",
      "grep -qx 'repo1-storage-verify-tls=y' /etc/pgbackrest/pgbackrest.conf",
      "grep -qx 'archive-async=y' /etc/pgbackrest/pgbackrest.conf",
      "grep -qx 'repo1-path=/foundry/postgres-pitr/foundry-test-01' /etc/pgbackrest/pgbackrest.conf"
    ].join(" && "));
    const result = await docker(args);
    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(result.stdout, "");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("pgBackRest entrypoint rejects incomplete or local repository configuration", async () => {
  const result = await docker(["run", "--rm",
    "-e", "PLATFORM_POSTGRES_PITR_ENABLED=true",
    "-e", "PLATFORM_POSTGRES_PITR_SOURCE_ID=foundry-test-01",
    "-e", "PLATFORM_POSTGRES_PITR_S3_BUCKET=off-host-test",
    "-e", "PLATFORM_POSTGRES_PITR_S3_REGION=ap-east-1",
    "-e", "PLATFORM_POSTGRES_PITR_S3_ENDPOINT=http://localhost:9000",
    image, "true"
  ]);
  assert.notEqual(result.exitCode, 0);
  assert.match(result.stderr, /configuration error/u);
  assert.doesNotMatch(result.stderr, /dedicated-secret|0123456789abcdef/u);
});

test("pgBackRest entrypoint rejects direct PITR startup on an empty data directory", async () => {
  const directory = await mkdtemp(join(tmpdir(), "foundry-pgbackrest-empty-data-"));
  try {
    const secrets = {
      platform_pgbackrest_s3_key: "dedicated-key",
      platform_pgbackrest_s3_key_secret: "dedicated-secret",
      platform_pgbackrest_cipher_pass: "0123456789abcdef0123456789abcdef"
    };
    for (const [name, value] of Object.entries(secrets)) await writeFile(join(directory, name), value, { encoding: "utf8", mode: 0o600 });
    const args = ["run", "--rm",
      "-e", "PLATFORM_POSTGRES_PITR_ENABLED=true",
      "-e", "PLATFORM_POSTGRES_PITR_SOURCE_ID=foundry-test-01",
      "-e", "PLATFORM_POSTGRES_PITR_S3_BUCKET=off-host-test",
      "-e", "PLATFORM_POSTGRES_PITR_S3_REGION=ap-east-1",
      "-e", "PLATFORM_POSTGRES_PITR_S3_ENDPOINT=s3.ap-east-1.amazonaws.com"
    ];
    for (const name of Object.keys(secrets)) {
      args.push("--mount", `type=bind,src=${join(directory, name)},dst=/run/secrets/${name},readonly`);
    }
    args.push(image, "postgres");
    const result = await docker(args);
    assert.notEqual(result.exitCode, 0);
    assert.match(result.stderr, /PITR activation requires an initialized PostgreSQL data directory/u);
    assert.doesNotMatch(result.stderr, /dedicated-secret|0123456789abcdef/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
