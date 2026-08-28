import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  MARKETPLACE_PUBLICATION_SOURCE_ARCHIVE_SCHEMA,
  MARKETPLACE_PUBLICATION_SOURCE_KIND,
  MARKETPLACE_PUBLICATION_SOURCE_PAYLOAD_KEYS,
  buildMarketplacePublicationSourceQuery,
  loadMarketplacePublicationSourceArchiveAuthority,
  marketplacePublicationSourceArchiveDeleteSql,
  marketplacePublicationSourceArchivePreflightSql,
  marketplacePublicationSourceArchiveResidualSql
} from "./archive_marketplace_published_source_history.mjs";

test("Marketplace publication source scan is tenant-aware, bounded, and fail-closed", () => {
  const query = buildMarketplacePublicationSourceQuery({
    now: new Date("2026-08-07T00:00:00.000Z"),
    retentionDays: 730,
    scanLimit: 50,
    resultLimit: 51,
    tenantScope: {
      organizationId: "org-one",
      spaceId: "space-one",
      namespace: "runtime"
    }
  });

  assert.equal(query.cutoffAt.toISOString(), "2024-08-07T00:00:00.000Z");
  assert.equal(query.params[0], MARKETPLACE_PUBLICATION_SOURCE_KIND);
  assert.deepEqual(query.params.slice(4, 7), ["org-one", "space-one", "runtime"]);
  assert.match(query.sql, /target\.body -> 'payload' \?\| \$3::text\[\]/);
  assert.match(query.sql, /target\.updated_at < \$2::timestamptz/);
  assert.match(query.sql, /platform_marketplace_catalog_projection_state/);
  assert.match(query.sql, /projection_state\.ready = true/);
  assert.match(query.sql, /platform_marketplace_catalog_projection current_projection/);
  assert.match(query.sql, /platform_marketplace_installations installation/);
  assert.match(query.sql, /platform\.foundry-config\.published-from/);
  assert.match(query.sql, /limit \$8/);
  assert.match(query.sql, /limit \$9/);
});

test("Marketplace publication archive SQL snapshots and protects cascade children", () => {
  const preflight = marketplacePublicationSourceArchivePreflightSql();
  const deletion = marketplacePublicationSourceArchiveDeleteSql();
  const residual = marketplacePublicationSourceArchiveResidualSql();

  assert.match(preflight, /jsonb_to_recordset\(\$1::jsonb\)/);
  assert.match(preflight, /to_jsonb\(target\) = item\.resource_json/);
  assert.match(preflight, /platform_resource_versions/);
  assert.match(preflight, /platform_resource_relations/);
  assert.match(preflight, /for update of target/);
  assert.match(preflight, /current_projection\.source_record_id/);
  assert.match(preflight, /installation\.status = any\(\$5::text\[\]\)/);
  assert.match(deletion, /delete from platform_resources target/);
  assert.match(deletion, /limit \$6/);
  assert.match(deletion, /platform\.foundry-config\.published-from/);
  assert.match(residual, /source_rows/);
  assert.match(residual, /version_rows/);
  assert.match(residual, /relation_rows/);
});

test("Marketplace publication archive authority verifies exact evidence file", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-marketplace-publication-"));
  try {
    const item = {
      schema: MARKETPLACE_PUBLICATION_SOURCE_ARCHIVE_SCHEMA,
      organizationId: "org-one",
      spaceId: "space-one",
      namespace: "runtime",
      resourceId: "foundry-config/published/product-v1",
      sourceRecordId: "product-v1",
      sourceKind: "product",
      cutoffAt: "2024-08-07T00:00:00.000Z",
      archivedAt: "2026-08-07T00:00:00.000Z",
      resource: {
        organization_id: "org-one",
        space_id: "space-one",
        namespace: "runtime",
        resource_id: "foundry-config/published/product-v1",
        kind_id: MARKETPLACE_PUBLICATION_SOURCE_KIND
      },
      versions: [],
      relations: []
    };
    const content = `${JSON.stringify(item)}\n`;
    const dataPath = join(root, "marketplace-published-sources.jsonl");
    await writeFile(dataPath, content, "utf8");
    const manifestPath = join(root, "manifest.json");
    const manifest = {
      schema: MARKETPLACE_PUBLICATION_SOURCE_ARCHIVE_SCHEMA,
      mode: "export",
      status: "ok",
      dryRun: false,
      checkedAt: "2026-08-07T00:00:00.000Z",
      archiveRoot: root,
      policy: {
        retentionDays: 730,
        cutoffAt: "2024-08-07T00:00:00.000Z",
        resourceKind: MARKETPLACE_PUBLICATION_SOURCE_KIND,
        payloadKeys: [...MARKETPLACE_PUBLICATION_SOURCE_PAYLOAD_KEYS],
        protectedInstallationStatuses: ["installing", "installed", "uninstalling", "failed", "superseded"]
      },
      exportedRows: 1,
      archive: {
        fileName: "marketplace-published-sources.jsonl",
        file: dataPath,
        exportedRows: 1,
        bytes: Buffer.byteLength(content, "utf8"),
        sha256: createHash("sha256").update(content, "utf8").digest("hex"),
        complete: true
      }
    };
    await writeFile(manifestPath, `${JSON.stringify(manifest)}\n`, "utf8");

    const authority = await loadMarketplacePublicationSourceArchiveAuthority(manifestPath);
    assert.equal(authority.items.length, 1);
    assert.equal(authority.items[0].resourceId, item.resourceId);
    assert.equal(authority.sha256, manifest.archive.sha256);
    assert.equal((await readFile(dataPath, "utf8")), content);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
