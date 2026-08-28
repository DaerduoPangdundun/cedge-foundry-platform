import { test } from "node:test";
import assert from "node:assert/strict";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const schema = readConsolidatedBaselineModule("83_marketplace_storage_convergence.sql");
const indexNameRepair = schema;

test("Marketplace installation pagination has a tenant-scoped global keyset index", () => {
  assert.match(
    schema,
    /create index if not exists platform_marketplace_installations_installed_idx[\s\S]*?\(organization_id, space_id, namespace, installed_at desc, installation_id desc\)/u
  );
  assert.match(
    schema,
    /create index if not exists platform_marketplace_installations_status_installed_idx[\s\S]*?\(organization_id, space_id, namespace, status, installed_at desc, installation_id desc\)/u
  );
  assert.match(
    schema,
    /create index if not exists platform_marketplace_installations_product_installed_idx[\s\S]*?\(organization_id, space_id, namespace, product_id, installed_at desc, installation_id desc\)/u
  );
  assert.match(
    schema,
    /create index if not exists platform_marketplace_installations_project_product_installed_idx[\s\S]*?\(organization_id, space_id, namespace, project_id, product_id, installed_at desc, installation_id desc\)/u
  );
});

test("Marketplace project-plus-product cursor index uses a PostgreSQL-safe canonical name", () => {
  assert.match(
    indexNameRepair,
    /alter index platform_marketplace_installations_project_product_installed_id\s+rename to platform_marketplace_installations_project_product_idx/u
  );
  assert.ok("platform_marketplace_installations_project_product_idx".length <= 63);
});
