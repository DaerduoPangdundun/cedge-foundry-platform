import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  projectFileManifestRetentionId,
  projectFileSharedContentArchive,
  projectFileSharedContentArchiveAvailable,
  projectFileSharedContentArchiveRow,
  projectFileSharedContentReference,
  projectFileSharedContentSignature,
  retentionProjectFileSharedContentGcSql,
  retentionProjectFileSharedContentSelectSql
} from "./foundry_platform_db_retention_project_files.mjs";

const scope = {
  organization_id: "fixture-org",
  space_id: "fixture-space",
  namespace: "fixture-namespace",
  project_id: "fixture-project",
  resource_id: "fixture-resource"
};
const maxBytes = 2 * 1024 * 1024;
const content = Buffer.from([0, 171, 255]);
const archiveRow = (bytes) => ({
  ...scope,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  content: `\\x${bytes.toString("hex")}`
});
const { content: encoded, ...rowKey } = archiveRow(content);
const manifest = {
  ...rowKey,
  storage_kind: "postgres-bytea",
  shared_content_sha256: rowKey.sha256,
  size_bytes: content.length,
  blob_ref: null,
  blob_metadata: { mimeType: "application/octet-stream" }
};

test("manifest references use the full migration 96 key and accept PostgreSQL bigint text", () => {
  assert.equal(projectFileManifestRetentionId, "project-file-manifests");
  assert.deepEqual(projectFileSharedContentArchive, {
    kind: "shared-file-contents",
    table: "platform_project_resource_file_contents",
    keyColumns: [...Object.keys(scope), "sha256"]
  });
  assert.equal(projectFileSharedContentReference({}), undefined);
  assert.equal(projectFileSharedContentReference({ ...manifest, shared_content_sha256: null }), undefined);
  assert.deepEqual(projectFileSharedContentReference(manifest), { rowKey, sizeBytes: 3 });
  assert.deepEqual(projectFileSharedContentReference({ ...manifest, size_bytes: "3" }), { rowKey, sizeBytes: 3 });
  assert.equal(projectFileSharedContentReference({ ...manifest, size_bytes: maxBytes }).sizeBytes, maxBytes);
});

test("manifest references reject inconsistent storage, legacy inline bytes and invalid scope or size", () => {
  for (const changes of [
    { storage_kind: "blob-ref" }, { sha256: "0".repeat(64) }, { blob_ref: "fixture-blob" }, { content: encoded },
    { blob_metadata: { inlineContentBase64: null } }, { blob_metadata: ["inlineContentBase64"] },
    { blob_metadata: "inlineContentBase64" }
  ]) {
    assert.throws(() => projectFileSharedContentReference({ ...manifest, ...changes }), /inconsistent/u);
  }
  for (const size_bytes of [-1, 1.5, maxBytes + 1, "", " 3", "3e0", null, true]) {
    assert.throws(() => projectFileSharedContentReference({ ...manifest, size_bytes }), /size_bytes/u);
  }
  assert.throws(() => projectFileSharedContentReference({ ...manifest, namespace: null }), /namespace/u);
  const uppercase = rowKey.sha256.toUpperCase();
  assert.throws(() => projectFileSharedContentReference({
    ...manifest, sha256: uppercase, shared_content_sha256: uppercase
  }), /lowercase SHA-256/u);
});

test("archive content validation checks canonical bytea, the exact size limit and the sealed digest", () => {
  assert.deepEqual(projectFileSharedContentArchiveRow({ ...rowKey, content: encoded }), { rowKey, sizeBytes: 3 });
  assert.equal(projectFileSharedContentArchiveRow(archiveRow(Buffer.alloc(0))).sizeBytes, 0);
  assert.equal(projectFileSharedContentArchiveRow(archiveRow(Buffer.alloc(maxBytes))).sizeBytes, maxBytes);
  for (const invalid of [content, "\\X00abff", "\\x00ABFF", "\\x0", "\\xzz", "\\x00\n\n", "\\000"]) {
    assert.throws(() => projectFileSharedContentArchiveRow({ ...rowKey, content: invalid }), /bytea/u);
  }
  assert.throws(() => projectFileSharedContentArchiveRow(archiveRow(Buffer.alloc(maxBytes + 1))), /2 MiB/u);
  assert.throws(() => projectFileSharedContentArchiveRow({ ...rowKey, content: "\\x00abfe" }), /SHA-256/u);
});

test("shared-content signatures preserve each exact scope component and the digest", () => {
  const signature = projectFileSharedContentSignature(rowKey);
  const reordered = Object.fromEntries(Object.entries(rowKey).reverse());
  assert.equal(projectFileSharedContentSignature({ ...reordered, content: encoded }), signature);
  for (const column of Object.keys(scope)) {
    assert.notEqual(projectFileSharedContentSignature({ ...rowKey, [column]: "other" }), signature);
  }
  assert.notEqual(projectFileSharedContentSignature({ ...rowKey, sha256: "0".repeat(64) }), signature);
  assert.notEqual(
    projectFileSharedContentSignature({ ...rowKey, organization_id: "a:b", space_id: "c" }),
    projectFileSharedContentSignature({ ...rowKey, organization_id: "a", space_id: "b:c" })
  );
});

test("the SQL accepts flat keys in one JSONB parameter and checks every reference on the scoped key", () => {
  const select = retentionProjectFileSharedContentSelectSql("fixture_schema");
  const gc = retentionProjectFileSharedContentGcSql("fixture_schema");
  for (const [buildSql, sql] of [
    [retentionProjectFileSharedContentSelectSql, select], [retentionProjectFileSharedContentGcSql, gc]
  ]) {
    assert.throws(() => buildSql('public"; drop schema fixture_schema;--'), /schema name/u);
    assert.match(sql, /jsonb_to_recordset\(\$1::jsonb\)/u);
    assert.match(sql, /"fixture_schema"\."platform_project_resource_file_contents"/u);
    assert.doesNotMatch(sql, /row_key|\$2/u);
  }
  assert.match(select, /to_jsonb\(stored\)::text as row_json/u);
  assert.match(select, /sha256\(pg_catalog.convert_to\(pg_catalog.to_jsonb\(stored\)::text, 'UTF8'\)\)/u);
  for (const table of ["platform_project_resource_files", "platform_project_resource_file_manifests"]) {
    assert.ok(gc.includes(`and not exists (select 1 from "fixture_schema"."${table}"`));
  }
  const refKey = [...Object.keys(scope), "shared_content_sha256"].map((column) => `ref.${column}`).join(", ");
  const storedKey = Object.keys(rowKey).map((column) => `stored.${column}`).join(", ");
  assert.equal(gc.split(`where (${refKey}) = (${storedKey})`).length - 1, 2);
});

test("availability is a catalog-only check for both scoped, validated RESTRICT keys in current_schema", async () => {
  for (const available of [false, true]) {
    const client = {
      async query(sql, values) {
        assert.match(sql, /pg_catalog.current_schema\(\)/u);
        assert.match(sql, /pg_catalog.pg_constraint/u);
        assert.match(sql, /fk.convalidated and fk.confdeltype = 'r'/u);
        assert.match(sql, /count\(distinct source.relname\) = 2/u);
        assert.doesNotMatch(sql, /from (public\.)?platform_project_resource/u);
        assert.deepEqual(values, [
          projectFileSharedContentArchive.table,
          ["platform_project_resource_files", "platform_project_resource_file_manifests"],
          [...Object.keys(scope), "shared_content_sha256"], Object.keys(rowKey)
        ]);
        return { rows: [{ available }] };
      }
    };
    assert.equal(await projectFileSharedContentArchiveAvailable(client), available);
  }
});
