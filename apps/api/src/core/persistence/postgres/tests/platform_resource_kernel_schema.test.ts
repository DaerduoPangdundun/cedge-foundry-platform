import assert from "node:assert/strict";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const schema = readConsolidatedBaselineModule("24_platform_resource_kernel.sql");
const resourceKernelConvergence = readConsolidatedBaselineModule("63_resource_kernel_aip_settings_convergence.sql");
const aipConvergence = resourceKernelConvergence;
const memoryConvergence = resourceKernelConvergence;
const modelRegistryConvergence = resourceKernelConvergence;
const sqlStudioConvergence = resourceKernelConvergence;
const applicationWorkbenchConvergence = resourceKernelConvergence;
const workshopConvergence = resourceKernelConvergence;
const foundryConfigConvergence = resourceKernelConvergence;
const formerSingletonOwners = [
  "30_ai_memory_code_apps.sql",
  "80_storage_parameters.sql",
  "99_row_level_security.sql"
].map(readConsolidatedBaselineModule);

test("resource kernel schema owns governed kinds, current resources, versions, and relations", () => {
  for (const table of [
    "platform_resource_kinds",
    "platform_resources",
    "platform_resource_versions",
    "platform_resource_relations"
  ]) {
    assert.match(schema, new RegExp(`create table ${table}\\b`));
    assert.match(schema, new RegExp(`alter table ${table} force row level security`));
  }
  assert.match(schema, /foreign key \(organization_id, space_id, namespace, kind_id\)/);
  assert.match(schema, /body jsonb not null/);
});

test("AIP Control legacy settings converge into the resource kernel before the old table is removed", () => {
  assert.match(aipConvergence, /to_regclass\('public\.platform_aip_control_settings'\)/);
  assert.match(aipConvergence, /insert into platform_resource_kinds/);
  assert.match(aipConvergence, /insert into platform_resources/);
  assert.match(aipConvergence, /insert into platform_resource_versions/);
  assert.match(aipConvergence, /unmatched legacy rows/);
  assert.match(aipConvergence, /drop table platform_aip_control_settings/);
  for (const formerOwner of formerSingletonOwners) {
    assert.doesNotMatch(formerOwner, /platform_aip_control_settings/);
  }
});

test("Memory legacy settings converge into the resource kernel before the old table is removed", () => {
  assert.match(memoryConvergence, /to_regclass\('public\.platform_memory_settings'\)/);
  assert.match(memoryConvergence, /insert into platform_resource_kinds/);
  assert.match(memoryConvergence, /insert into platform_resources/);
  assert.match(memoryConvergence, /insert into platform_resource_versions/);
  assert.match(memoryConvergence, /unmatched legacy rows/);
  assert.match(memoryConvergence, /drop table platform_memory_settings/);
  for (const formerOwner of formerSingletonOwners) {
    assert.doesNotMatch(formerOwner, /platform_memory_settings/);
  }
});

test("Model resource registry converges into the resource kernel before the old table is removed", () => {
  assert.match(modelRegistryConvergence, /to_regclass\('public\.platform_model_resource_registries'\)/);
  assert.match(modelRegistryConvergence, /insert into platform_resource_kinds/);
  assert.match(modelRegistryConvergence, /insert into platform_resources/);
  assert.match(modelRegistryConvergence, /insert into platform_resource_versions/);
  assert.match(modelRegistryConvergence, /unmatched legacy rows/);
  assert.match(modelRegistryConvergence, /drop table platform_model_resource_registries/);
  for (const formerOwner of formerSingletonOwners) {
    assert.doesNotMatch(formerOwner, /platform_model_resource_registries/);
  }
});

test("SQL Studio workspace state converges into project-scoped resources before the old table is removed", () => {
  assert.match(sqlStudioConvergence, /to_regclass\('public\.platform_sql_studio_workspace_state'\)/);
  assert.match(sqlStudioConvergence, /without a governed project/);
  assert.match(sqlStudioConvergence, /insert into platform_resource_kinds/);
  assert.match(sqlStudioConvergence, /insert into platform_resources/);
  assert.match(sqlStudioConvergence, /insert into platform_resource_versions/);
  assert.match(sqlStudioConvergence, /unmatched legacy rows/);
  assert.match(sqlStudioConvergence, /drop table platform_sql_studio_workspace_state/);
  for (const filename of [
    "00_reset_and_schema_status.sql",
    "30_ai_memory_code_apps.sql",
    "46_notepad_collaboration.sql",
    "80_storage_parameters.sql",
    "99_row_level_security.sql"
  ]) {
    const cleanBaselineOwner = readConsolidatedBaselineModule(filename);
    assert.doesNotMatch(cleanBaselineOwner, /platform_sql_studio_workspace_state/);
  }
});

test("Application Workbench apps converge into project-scoped versioned resources", () => {
  assert.match(applicationWorkbenchConvergence, /to_regclass\('public\.platform_application_workbench_apps'\)/);
  assert.match(applicationWorkbenchConvergence, /without a governed project/);
  assert.match(applicationWorkbenchConvergence, /insert into platform_resource_kinds/);
  assert.match(applicationWorkbenchConvergence, /insert into platform_resources/);
  assert.match(applicationWorkbenchConvergence, /insert into platform_resource_versions/);
  assert.match(applicationWorkbenchConvergence, /unmatched legacy rows/);
  assert.match(applicationWorkbenchConvergence, /drop table platform_application_workbench_apps/);
  for (const filename of [
    "00_reset_and_schema_status.sql",
    "30_ai_memory_code_apps.sql",
    "80_storage_parameters.sql",
    "99_row_level_security.sql"
  ]) {
    const cleanBaselineOwner = readConsolidatedBaselineModule(filename);
    assert.doesNotMatch(cleanBaselineOwner, /platform_application_workbench_apps/);
  }
});

test("Workshop drafts and published apps converge into related project-scoped resources", () => {
  assert.match(workshopConvergence, /to_regclass\('public\.platform_workshop_drafts'\)/);
  assert.match(workshopConvergence, /to_regclass\('public\.platform_workshop_published_apps'\)/);
  assert.match(workshopConvergence, /without a governed project/);
  assert.match(workshopConvergence, /without a source draft/);
  assert.match(workshopConvergence, /insert into platform_resource_kinds/);
  assert.match(workshopConvergence, /insert into platform_resources/);
  assert.match(workshopConvergence, /insert into platform_resource_versions/);
  assert.match(workshopConvergence, /insert into platform_resource_relations/);
  assert.match(workshopConvergence, /platform\.workshop\.published-from/);
  assert.match(workshopConvergence, /unmatched legacy rows/);
  assert.match(workshopConvergence, /drop table platform_workshop_published_apps/);
  assert.match(workshopConvergence, /drop table platform_workshop_drafts/);
  for (const filename of [
    "00_reset_and_schema_status.sql",
    "30_ai_memory_code_apps.sql",
    "80_storage_parameters.sql",
    "99_row_level_security.sql"
  ]) {
    const cleanBaselineOwner = readConsolidatedBaselineModule(filename);
    assert.doesNotMatch(cleanBaselineOwner, /platform_workshop_(drafts|published_apps)/);
  }
});

test("Foundry Config mutable state converges into platform resources while fact tables remain dedicated", () => {
  assert.match(foundryConfigConvergence, /to_regclass\('public\.platform_foundry_config_drafts'\)/);
  assert.match(foundryConfigConvergence, /to_regclass\('public\.platform_foundry_config_published_drafts'\)/);
  assert.match(foundryConfigConvergence, /to_regclass\('public\.platform_foundry_config_workspace'\)/);
  assert.match(foundryConfigConvergence, /insert into platform_resource_kinds/);
  assert.match(foundryConfigConvergence, /insert into platform_resources/);
  assert.match(foundryConfigConvergence, /insert into platform_resource_versions/);
  assert.match(foundryConfigConvergence, /insert into platform_resource_relations/);
  assert.match(foundryConfigConvergence, /platform\.foundry-config\.published-from/);
  assert.match(foundryConfigConvergence, /platform\.foundry-config\.latest-published/);
  assert.match(foundryConfigConvergence, /unmatched legacy rows/);
  assert.match(foundryConfigConvergence, /drop table platform_foundry_config_workspace/);
  assert.match(foundryConfigConvergence, /drop table platform_foundry_config_published_drafts/);
  assert.match(foundryConfigConvergence, /drop table platform_foundry_config_drafts/);
  for (const filename of [
    "00_reset_and_schema_status.sql",
    "20_foundry_config.sql",
    "80_storage_parameters.sql",
    "99_row_level_security.sql"
  ]) {
    const cleanBaselineOwner = readConsolidatedBaselineModule(filename);
    assert.doesNotMatch(cleanBaselineOwner, /platform_foundry_config_(drafts|published_drafts|workspace)/);
  }
  const factOwner = readConsolidatedBaselineModule("20_foundry_config.sql");
  assert.match(factOwner, /create table platform_foundry_config_audit_events/);
  assert.match(factOwner, /create table platform_foundry_config_overlay_approvals/);
});
