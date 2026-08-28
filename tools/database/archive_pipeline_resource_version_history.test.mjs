import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  PIPELINE_RESOURCE_HISTORY_ARCHIVE_SCHEMA,
  PIPELINE_RESOURCE_KIND,
  buildPipelineResourceHistoryQuery,
  loadPipelineResourceHistoryAuthority,
  pipelineResourceHistoryDeleteSql,
  pipelineResourceHistoryPreflightSql,
  writePipelineResourceHistoryArchive
} from "./archive_pipeline_resource_version_history.mjs";

test("Pipeline history scan is tenant scoped, bounded, and verifies normalized state", () => {
  const query = buildPipelineResourceHistoryQuery({
    tenantScope: { organizationId: "org", spaceId: "space", namespace: "runtime" }, resultLimit: 101
  });
  assert.deepEqual(query.params.slice(0, 4), [PIPELINE_RESOURCE_KIND, "org", "space", "runtime"]);
  assert.equal(query.params.at(-1), 101);
  assert.match(query.sql, /version\.revision < current_resource\.revision/);
  assert.match(query.sql, /not \(latest\.current_body -> 'metadata' \? 'pipelineVersionControl'\)/);
  assert.match(query.sql, /platform_pipeline_version_control_heads/);
  assert.match(query.sql, /revision_ids_match/);
  assert.match(query.sql, /branch_ids_match/);
  assert.match(query.sql, /normalized\.branch_name=item ->> 'name'/);
  assert.match(query.sql, /proposal_ids_match/);
});

test("Pipeline history archive writer streams deterministic JSONL", async () => {
  const root = await mkdtemp(join(tmpdir(), "pipeline-history-stream-"));
  try {
    const path = join(root, "archive.jsonl");
    const items = [{ id: 1 }, { id: 2 }];
    const result = await writePipelineResourceHistoryArchive(path, items);
    const expected = `${JSON.stringify(items[0])}\n${JSON.stringify(items[1])}\n`;
    assert.equal(result.bytes, Buffer.byteLength(expected));
    assert.equal(result.sha256, createHash("sha256").update(expected).digest("hex"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Pipeline history apply protects exact rows and current heads", () => {
  const preflight = pipelineResourceHistoryPreflightSql();
  const deletion = pipelineResourceHistoryDeleteSql();
  assert.match(preflight, /jsonb_to_recordset\(\$1::jsonb\)/);
  assert.match(preflight, /to_jsonb\(version\)=item\.version_json/);
  assert.match(preflight, /version\.revision < current_resource\.revision/);
  assert.match(preflight, /for update of version, current_resource, head/);
  assert.match(deletion, /delete from platform_resource_versions/);
  assert.doesNotMatch(deletion, /delete from platform_resources/);
  assert.match(deletion, /limit \$2/);
});

test("Pipeline history archive authority verifies exact SHA-256 evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "pipeline-history-"));
  try {
    const version = { organization_id: "org", space_id: "space", namespace: "runtime", resource_id: "project-resource/p/r", revision: 2, kind_id: PIPELINE_RESOURCE_KIND };
    const item = { schema: PIPELINE_RESOURCE_HISTORY_ARCHIVE_SCHEMA, organizationId: "org", spaceId: "space", namespace: "runtime", projectId: "p", resourceId: version.resource_id, pipelineResourceId: "r", revision: 2, currentRevisionAtArchive: 3, version };
    const content = `${JSON.stringify(item)}\n`;
    const dataPath = join(root, "pipeline-resource-versions.jsonl");
    await writeFile(dataPath, content, "utf8");
    const manifestPath = join(root, "manifest.json");
    await writeFile(manifestPath, JSON.stringify({
      schema: PIPELINE_RESOURCE_HISTORY_ARCHIVE_SCHEMA, mode: "export", status: "ok", dryRun: false,
      plan: { complete: true }, exportedRows: 1,
      policy: { resourceKind: PIPELINE_RESOURCE_KIND, resourceType: "data-pipeline" },
      archive: { file: dataPath, exportedRows: 1, bytes: Buffer.byteLength(content), sha256: createHash("sha256").update(content).digest("hex"), complete: true }
    }), "utf8");
    const authority = await loadPipelineResourceHistoryAuthority(manifestPath);
    assert.equal(authority.items.length, 1);
    assert.equal(authority.items[0].revision, 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
