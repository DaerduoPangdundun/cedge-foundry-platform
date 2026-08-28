import assert from "node:assert/strict";
import { mkdtemp, open, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  POSTGRES_SCHEMA_ERROR_LIMIT,
  POSTGRES_SCHEMA_MANIFEST_MAX_BYTES,
  POSTGRES_SCHEMA_MODULE_MAX_BYTES,
  PostgresSchemaBaselineRunner,
  advisoryLockKey,
  loadPostgresSchemaFiles,
  schemaChecksum,
  schemaErrorMessage,
  schemaVersion
} from "../platform_persistence_postgres_schema_model.js";

describe("platform persistence postgres schema model", () => {
  it("derives stable schema metadata", () => {
    assert.equal(schemaVersion("00_reset_and_schema_status.sql"), "00_reset_and_schema_status");
    assert.equal(schemaVersion("00_reset_and_schema_status"), "00_reset_and_schema_status");
    assert.equal(schemaChecksum("select 1;").length, 64);
    assert.deepEqual(advisoryLockKey("persistence"), advisoryLockKey("persistence"));
    assert.notDeepEqual(advisoryLockKey("persistence"), advisoryLockKey("other"));
  });

  it("loads only ordered sql schema files with checksums", async () => {
    const dir = await mkdtemp(join(tmpdir(), "postgres-schema-"));
    try {
      await writeFile(join(dir, "10_core_runtime.sql"), "select 2;", "utf8");
      await writeFile(join(dir, "00_reset_and_schema_status.sql"), "select 1;", "utf8");
      await writeFile(
        join(dir, "manifest.json"),
        JSON.stringify({
          kind: "postgres_schema_baseline_manifest",
          version: 1,
          modules: ["00_reset_and_schema_status.sql", "10_core_runtime.sql"],
          retiredModules: [{
            version: "05_retired",
            filename: "05_retired.sql",
            checksum: "a".repeat(64),
            retiredAt: "2026-07-15",
            reason: "Historical module retained for provenance."
          }]
        }),
        "utf8"
      );
      await writeFile(join(dir, "readme.md"), "ignored", "utf8");
      await writeFile(join(dir, "_bad.sql"), "ignored", "utf8");

      const schemas = await loadPostgresSchemaFiles(dir);

      assert.deepEqual(schemas.map((schema) => schema.filename), [
        "00_reset_and_schema_status.sql",
        "10_core_runtime.sql"
      ]);
      assert.deepEqual(schemas.map((schema) => schema.version), [
        "00_reset_and_schema_status",
        "10_core_runtime"
      ]);
      assert.equal(schemas[0]?.checksum, schemaChecksum("select 1;"));
      assert.equal(schemas[1]?.sql, "select 2;");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects schema directories that drift from the manifest", async () => {
    const dir = await mkdtemp(join(tmpdir(), "postgres-schema-"));
    try {
      await writeFile(join(dir, "00_reset_and_schema_status.sql"), "select 1;", "utf8");
      await writeFile(
        join(dir, "manifest.json"),
        JSON.stringify({
          kind: "postgres_schema_baseline_manifest",
          version: 1,
          modules: ["00_reset_and_schema_status.sql", "10_core_runtime.sql"]
        }),
        "utf8"
      );

      await assert.rejects(
        () => loadPostgresSchemaFiles(dir),
        /PostgreSQL schema baseline module mismatch/
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects oversized schema manifests and modules before parsing or loading them", async () => {
    const manifestDir = await mkdtemp(join(tmpdir(), "postgres-schema-large-manifest-"));
    const moduleDir = await mkdtemp(join(tmpdir(), "postgres-schema-large-module-"));
    try {
      const manifestPath = join(manifestDir, "manifest.json");
      await writeFile(manifestPath, "{}");
      const manifestHandle = await open(manifestPath, "r+");
      try {
        await manifestHandle.truncate(POSTGRES_SCHEMA_MANIFEST_MAX_BYTES + 1);
      } finally {
        await manifestHandle.close();
      }
      await assert.rejects(
        () => loadPostgresSchemaFiles(manifestDir),
        new RegExp(`manifest\\.json must be between 1 and ${POSTGRES_SCHEMA_MANIFEST_MAX_BYTES} bytes`)
      );

      const filename = "00_oversized.sql";
      await writeFile(
        join(moduleDir, "manifest.json"),
        JSON.stringify({
          kind: "postgres_schema_baseline_manifest",
          version: 1,
          modules: [filename]
        })
      );
      const modulePath = join(moduleDir, filename);
      await writeFile(modulePath, "select 1;");
      const moduleHandle = await open(modulePath, "r+");
      try {
        await moduleHandle.truncate(POSTGRES_SCHEMA_MODULE_MAX_BYTES + 1);
      } finally {
        await moduleHandle.close();
      }
      await assert.rejects(
        () => loadPostgresSchemaFiles(moduleDir),
        new RegExp(`${filename} must be between 1 and ${POSTGRES_SCHEMA_MODULE_MAX_BYTES} bytes`)
      );
    } finally {
      await rm(manifestDir, { recursive: true, force: true });
      await rm(moduleDir, { recursive: true, force: true });
    }
  });

  it("rejects schema modules reached through symbolic links", async (context) => {
    const dir = await mkdtemp(join(tmpdir(), "postgres-schema-link-"));
    const externalDir = await mkdtemp(join(tmpdir(), "postgres-schema-external-"));
    const filename = "00_linked.sql";
    try {
      const externalPath = join(externalDir, filename);
      await writeFile(externalPath, "select 1;");
      await writeFile(
        join(dir, "manifest.json"),
        JSON.stringify({
          kind: "postgres_schema_baseline_manifest",
          version: 1,
          modules: [filename]
        })
      );
      try {
        await symlink(externalPath, join(dir, filename), "file");
      } catch (error) {
        if ((error as { code?: string }).code === "EPERM") {
          context.skip("creating file symlinks requires an unavailable Windows privilege");
          return;
        }
        throw error;
      }

      await assert.rejects(
        () => loadPostgresSchemaFiles(dir),
        /00_linked\.sql must not be a symbolic link/
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(externalDir, { recursive: true, force: true });
    }
  });

  it("rejects invalid or active retired schema provenance", async () => {
    const dir = await mkdtemp(join(tmpdir(), "postgres-schema-"));
    try {
      await writeFile(join(dir, "00_reset_and_schema_status.sql"), "select 1;", "utf8");
      await writeFile(
        join(dir, "manifest.json"),
        JSON.stringify({
          kind: "postgres_schema_baseline_manifest",
          version: 1,
          modules: ["00_reset_and_schema_status.sql"],
          retiredModules: [{
            version: "00_reset_and_schema_status",
            filename: "00_reset_and_schema_status.sql",
            checksum: "not-a-checksum",
            retiredAt: "today",
            reason: "Invalid overlap."
          }]
        }),
        "utf8"
      );

      await assert.rejects(
        () => loadPostgresSchemaFiles(dir),
        /Invalid retired PostgreSQL schema baseline module/
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("verifies an applied schema baseline using only a read query", async () => {
    const fixture = await createSchemaFixture();
    try {
      const { client, queries } = schemaVerificationClient([{
        version: fixture.version,
        filename: fixture.filename,
        checksum: fixture.checksum,
        status: "applied"
      }]);

      const state = await new PostgresSchemaBaselineRunner(fixture.dir).verify(client);

      assert.deepEqual(state.schemas.map((schema) => schema.filename), [fixture.filename]);
      assert.equal(queries.length, 1);
      assert.match(queries[0]?.sql ?? "", /^select version, filename, checksum, status/i);
      assert.doesNotMatch(queries[0]?.sql ?? "", /\b(?:alter|begin|commit|create|delete|insert|update)\b/i);
      assert.deepEqual(queries[0]?.params, [[fixture.version]]);
    } finally {
      await rm(fixture.dir, { recursive: true, force: true });
    }
  });

  it("rejects a database missing an active schema baseline module", async () => {
    const fixture = await createSchemaFixture();
    try {
      const { client } = schemaVerificationClient([]);

      await assert.rejects(
        () => new PostgresSchemaBaselineRunner(fixture.dir).verify(client),
        /Schema baseline module 00_current\.sql is missing from platform_schema_baseline/
      );
    } finally {
      await rm(fixture.dir, { recursive: true, force: true });
    }
  });

  it("rejects a schema baseline module whose database status is failed", async () => {
    const fixture = await createSchemaFixture();
    try {
      const { client } = schemaVerificationClient([{
        version: fixture.version,
        filename: fixture.filename,
        checksum: fixture.checksum,
        status: "failed"
      }]);

      await assert.rejects(
        () => new PostgresSchemaBaselineRunner(fixture.dir).verify(client),
        /Schema baseline module 00_current\.sql has status failed; expected applied/
      );
    } finally {
      await rm(fixture.dir, { recursive: true, force: true });
    }
  });

  it("rejects schema baseline checksum drift without repairing it", async () => {
    const fixture = await createSchemaFixture();
    try {
      const databaseChecksum = "a".repeat(64);
      const { client, queries } = schemaVerificationClient([{
        version: fixture.version,
        filename: fixture.filename,
        checksum: databaseChecksum,
        status: "applied"
      }]);

      await assert.rejects(
        () => new PostgresSchemaBaselineRunner(fixture.dir).verify(client),
        new RegExp(`Schema baseline checksum mismatch for 00_current\\.sql; database has ${databaseChecksum}, file has ${fixture.checksum}`)
      );
      assert.equal(queries.length, 1);
    } finally {
      await rm(fixture.dir, { recursive: true, force: true });
    }
  });

  it("bounds persisted schema application errors", () => {
    const message = schemaErrorMessage(new Error("x".repeat(POSTGRES_SCHEMA_ERROR_LIMIT + 20)));
    assert.equal(message.length, POSTGRES_SCHEMA_ERROR_LIMIT);
    assert.equal(schemaErrorMessage("plain"), "plain");
  });
});

async function createSchemaFixture() {
  const dir = await mkdtemp(join(tmpdir(), "postgres-schema-"));
  const filename = "00_current.sql";
  const version = schemaVersion(filename);
  const sql = "select 1;";
  await writeFile(join(dir, filename), sql, "utf8");
  await writeFile(
    join(dir, "manifest.json"),
    JSON.stringify({
      kind: "postgres_schema_baseline_manifest",
      version: 1,
      modules: [filename]
    }),
    "utf8"
  );
  return { dir, filename, version, checksum: schemaChecksum(sql) };
}

function schemaVerificationClient(rows: Array<{
  version: string;
  filename: string | null;
  checksum: string | null;
  status: string;
}>) {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql: sql.trim(), params });
      return { rows, rowCount: rows.length };
    }
  } as unknown as Parameters<PostgresSchemaBaselineRunner["verify"]>[0];
  return { client, queries };
}
