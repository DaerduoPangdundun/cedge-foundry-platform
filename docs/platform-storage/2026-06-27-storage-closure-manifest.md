# Platform Storage Closure Manifest - 2026-06-27

Date: 2026-06-27

Purpose: make the current storage optimization worktree separable. The storage
proof work is verified, but it is still mixed with Simulation/Sandbox,
Data Connection UI, plugin tooling, temporary probe files, and local document
lock noise. This manifest is the staging boundary to use before any storage
commit.

Snapshot before writing this manifest:

- `git status --short`: 165 entries
- tracked files with diffs: 79
- untracked files: 130
- consolidated gates were green before this manifest was added

## Stage: Storage Closure Core

These files are part of the storage slice and should be staged together after a
final re-run of the verification commands below.

### Code Repository DatasetKernel Provider

```text
apps/api/src/code/providers/postgres_code.ts
apps/api/src/code/providers/postgres_code.test.ts
apps/api/src/routes/code.test.ts
packages/shared/src/code.ts
packages/shared/src/index.ts
packages/shared/src/platform_dataset_kernel_code.ts
packages/shared/src/platform_dataset_kernel_registry.ts
packages/shared/src/platform_dataset_kernel_contract/_contract_helpers.ts
packages/shared/src/platform_dataset_kernel_contract/catalog_coverage.test.ts
packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts
packages/shared/src/platform_dataset_kernel_architecture/_architecture_helpers.ts
```

### Data Connection Storage Convergence

```text
apps/api/src/data_connection/connectors/codebeamer/adapter.ts
apps/api/src/data_connection/connectors/codebeamer/codebeamer_connector.test.ts
apps/api/src/data_connection/connectors/service.test.ts
apps/api/src/data_connection/connectors/windchill/adapter.ts
apps/api/src/data_connection/connectors/windchill/windchill_connector.test.ts
apps/api/src/data_connection/resources/project_source_resources.ts
apps/api/src/data_connection/resources/project_source_resources.test.ts
apps/api/src/data_connection/sync/mirror_projection.ts
apps/api/src/data_connection/sync/mirror_projection.test.ts
apps/api/src/routes/data_connection.ts
apps/api/src/routes/data_connection.test.ts
apps/api/src/routes/data_connection.test_support.ts
packages/shared/src/platform_dataset_kernel_data_connection.ts
```

Stage the Data Connection frontend files only if the commit explicitly includes
the visible source-resource workflow. Otherwise keep them for a separate
product/UI slice.

### Persistence And Repair Control

```text
apps/api/src/core/persistence/platform_dataset_kernel_projection_writer.ts
apps/api/src/core/persistence/platform_persistence_helpers.ts
apps/api/src/core/persistence/platform_persistence_helpers.test.ts
apps/api/src/routes/persistence.ts
apps/api/src/routes/persistence_dataset_kernel_repair_review.test.ts
apps/foundry-web/src/features/control-panel/ControlPanelResponsive.css
apps/foundry-web/src/features/control-panel/panels/PersistencePanel.tsx
apps/foundry-web/src/features/control-panel/panels/PersistencePanelModel.ts
apps/foundry-web/src/features/control-panel/panels/PersistencePanelModel.test.ts
apps/foundry-web/src/features/control-panel/panels/PersistencePanel.test.tsx
apps/foundry-web/src/features/control-panel/styles/control-panel-home/plugins-runtime-resources.css
apps/foundry-web/src/i18n/locales/de-DE/control-panel/persistence.ts
apps/foundry-web/src/i18n/locales/en-US/control-panel.ts
apps/foundry-web/src/i18n/locales/ja-JP/control-panel.ts
apps/foundry-web/src/i18n/locales/zh-CN/control-panel.ts
```

### Ontology Promotion Compatibility

```text
apps/api/src/ontology/promotion/platform_ontology_promotion_validation.ts
apps/api/src/ontology/promotion/platform_ontology_promotion_validation.test.ts
apps/api/src/ontology/promotion/platform_ontology_promotion_validation_payload.ts
```

### Locale Gate Cleanup

These are needed if the storage commit claims a green repository i18n gate.

```text
apps/foundry-web/src/i18n/locales/de-DE/data-connection/explore-sync.ts
apps/foundry-web/src/i18n/locales/en-US/data-connection.ts
apps/foundry-web/src/i18n/locales/ja-JP/data-connection.ts
apps/foundry-web/src/i18n/locales/zh-CN/data-connection.ts
```

### Storage Evidence Documents

```text
docs/platform-storage/2026-06-27-daily-plan.md
docs/platform-storage/2026-06-27-storage-closure-manifest.md
```

## Stage Separately: Gate Unblocker

This is intentionally not storage logic. Stage separately if the storage closure
needs to carry a fully green `npm run foundry:typecheck` proof in the same PR or
change set.

```text
apps/foundry-web/src/features/simulation/clients/simulationResourceNetworkKernel.test.ts
apps/foundry-web/src/features/simulation/clients/simulationResourceNetworkPlanner.test.ts
apps/foundry-web/src/features/simulation/clients/simulationResourceNetworkRecoveryPlanner.test.ts
apps/foundry-web/src/features/simulation/clients/simulationResourceNetworkRobustPlanner.test.ts
apps/foundry-web/src/features/simulation/clients/simulationResourceNetworkShock.test.ts
```

## Do Not Stage In Storage Closure

### Simulation And Sandbox Product Work

Keep these out of the storage commit unless the next task explicitly switches to
simulation delivery.

```text
apps/api/src/core/runtime/platform_runtime_object_services.ts
apps/api/src/platform/simulation/
apps/api/src/presets/core/platform_core_runtime_services.ts
apps/api/src/routes/simulation.ts
apps/api/src/routes/simulation.test.ts
apps/foundry-web/src/features/simulation/
apps/sim-sandbox-web/
package.json
packages/shared/src/simulation.ts
```

### Data Connection UI Product Slice

These are likely valid product work, but they should not be hidden inside a
storage proof-chain commit unless the commit explicitly describes the visible
workflow.

```text
apps/foundry-web/src/features/data-connection/
```

### Plugin Tooling

```text
apps/api/src/core/plugins/platform_plugin_registry.ts
```

### Local Probe Or Workspace Noise

```text
.tmp_platform_cookie.txt
.tmp_windchill_c_root.txt
.tmp_windchill_d_root.txt
.tmp_windchill_java_cmds.txt
.tmp_windchill_ptc_entries.txt
.tmp_windchill_services.txt
.tmp_windchill_start_copy.txt
.tmp_windchill_tasklist.txt
DEV-SPEC-V2.md
BP plan PowerPoint temporary lock file under BP plan folder
```

## Verification Before Commit

Run these after staging only the intended storage files:

```powershell
npx tsx --test apps/api/src/code/providers/postgres_code.test.ts apps/api/src/routes/code.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/catalog_coverage.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime_product_reads.test.ts packages/shared/src/platform_dataset_kernel_architecture/storage_facade.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts
npx tsx --test apps/api/src/data_connection/sync/mirror_projection.test.ts
npx tsx --test apps/api/src/data_connection/connectors/codebeamer/codebeamer_connector.test.ts apps/api/src/data_connection/connectors/service.test.ts apps/api/src/data_connection/resources/project_source_resources.test.ts apps/api/src/routes/data_connection.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime_product_reads.test.ts
npx tsx --test packages/shared/src/platform_storage_kernel/database_read_plans.test.ts packages/shared/src/platform_storage_kernel/database_read_results.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/storage_catalog_contract_governance.test.ts
npx tsx --test packages/shared/src/platform_storage_kernel/database_integrity.test.ts packages/shared/src/platform_storage_kernel/database_graph.test.ts packages/shared/src/platform_storage_kernel/trust_gates.test.ts
npx tsx --test apps/api/src/routes/persistence_dataset_kernel_repair_review.test.ts apps/api/src/routes/persistence_dataset_kernel_repair_review_transitions.test.ts
npx tsx --test apps/api/src/core/persistence/platform_dataset_kernel_repair_review_external_reference.test.ts apps/api/src/core/persistence/platform_dataset_kernel_repair_review_lifecycle.test.ts
npx tsx --test apps/api/src/core/persistence/platform_persistence_helpers.test.ts apps/api/src/ontology/promotion/platform_ontology_promotion_validation.test.ts
npx vitest run --config vitest.config.ts apps/foundry-web/src/features/control-panel/panels/PersistencePanel.test.tsx apps/foundry-web/src/features/control-panel/panels/PersistencePanelModel.test.ts
npm --prefix packages/shared run build
npm --prefix packages/shared run typecheck
npm --prefix apps/api run typecheck
npm run foundry:typecheck
npm run i18n:check
git diff --check
```

If the gate-unblocker Simulation test fixture files are not staged with the
storage closure, replace `npm run foundry:typecheck` with a filtered
Persistence/Control Panel typecheck check and state that the full frontend gate
depends on the separate gate-unblocker.
