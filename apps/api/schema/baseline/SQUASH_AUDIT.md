# PostgreSQL baseline squash audit

Last reviewed: 2026-08-11

This directory is a clean-rebuild baseline, not an append-only migration
history. The 2026-07-28 squash preserves the previous module execution order
inside a smaller set of phase anchors:

| Anchor | Absorbed range | Purpose |
| --- | --- | --- |
| `46_notepad_collaboration.sql` | 46-57 | Collaboration, approvals, SQL history, Data Connection access, and ontology constraints |
| `58_dataset_kernel_projection_head_index.sql` | 58-60 | Dataset Kernel governed-read indexes |
| `61_governed_external_tasks.sql` | 61-62 | Governed external-task schema and queue indexes |
| `63_resource_kernel_aip_settings_convergence.sql` | 63-69 | Resource Kernel convergence |
| `72_execution_kernel_logic_convergence.sql` | 72-79 | Execution, project-resource, Notepad AI, and storage-primitive convergence |
| `81_database_hardening.sql` | 81-89 | Hardening and later domain extensions |
| `82_data_execution_storage_convergence.sql` | active Data Connection, Dataset Kernel, execution payload, and logic-history modules | Bounded data and execution storage convergence |
| `83_marketplace_storage_convergence.sql` | active Marketplace modules | Marketplace projection, pagination, digest, retention, and blob indexes |
| `84_object_index_query_convergence.sql` | active Object Index query and delta modules | Tenant query functions, active candidates, and project delta layers |
| `85_object_index_storage_convergence.sql` | active Object Index physical-storage modules | Vacuum policy, references, narrow lookup, effective locations, and immutable seals |
| `86_pipeline_project_search_convergence.sql` | active pipeline, project-directory, search, and spatial-policy modules | Pipeline replay/versioning and project/search convergence |
| `87_transaction_integrity_convergence.sql` | active tool-result and transaction modules | Content-addressed transaction storage, retention, and projection integrity |
| `88_foreign_key_access_path_convergence.sql` | post-squash storage audit | Tenant-scoped Auth constraint convergence and referencing-side foreign-key access paths |

`99_zz_data_connection_mirror_storage_v2.sql` was canonicalized into
`23_data_connection_mirror.sql`, `80_storage_parameters.sql`, and
`99_row_level_security.sql` rather than copied into an anchor.

On 2026-08-11, 41 late additive modules were absorbed in their exact prior
execution order into six bounded domain anchors. Active SQL count fell from 67
to 32, then the independently deployable foreign-key convergence brought the
reviewed baseline to 33 modules; each new anchor remains below 1,000 lines. The late logic-history digest
metadata module was absorbed into its final RLS owner, `99_row_level_security.sql`.
The deterministic plan/apply tool is
`tools/database/squash_foundry_platform_db_baseline.mjs`.

Removed modules that had been applied to a live database retain their exact
applied checksum in `manifest.json.retiredModules`. Anchor checksums change,
so an existing database fails closed on schema-status/apply checks and must be
rebuilt or migrated through a separately reviewed data-preserving procedure.
The consolidated baseline must never be applied as an incremental migration.
