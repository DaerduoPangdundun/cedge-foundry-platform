# Cedge Foundry Platform public release notes

See the [installation guide](deployment/en-US/source-deployment.md) and [license](../LICENSE).

## 2026-12-15

- Slow query samples distinguish roles and nested calls. Ranking changes and reset counters no longer inflate measured activity. Per-window mean latency covers the full ranked sample, including statements without historical warnings.

- Retention scans reuse decoded results and group file checks by transaction. Projection checks verify the same scoped ledger and governance records while reading fewer large documents.

- Retention enforcement protects referenced CAD results, mirror proofs and Marketplace history when a successor is blocked or a ledger still needs the evidence. Archive manifest v4 binds pruning to the source database, primary keys and row hashes. Keep v3 archives for recovery and create a fresh v4 export before pruning.

- Published configuration queries skip unrelated draft kinds and projects before decompressing the document. Missing metadata falls back to the full document check.

- Database capacity diagnostics take separate read-only samples and return the connection to the pool during the observation interval. Long observations no longer hold an idle transaction.

- When a scheduled sync updates a published source, the object index uses the verified schedule requester. Paused schedules and revoked access prevent publication. Connector logs retain the scheduler identity.

- The background scheduler resolves project-owned sources in their original projects and rechecks runtime access. Tenant-wide user queries keep their existing visibility limits.

- Rechecking a blocked synchronization schedule keeps the organization and space attached to the source test and its audit record.
- Manual retries validate the original Dataset plan and execution identity before reopening a failed job. Obsolete or altered plans remain blocked.

- The database projection check sorts only ledger keys and decodes each referenced journal payload once. It still checks event identity, scope, timestamps, and row content digests.

- Mirror workers match the complete synchronization identity before resuming a checkpoint. Replaced or ambiguous jobs cannot inherit a bound cursor.
- Concurrent job workers merge only the projects they processed into the latest scheduling history under the same transaction lock.
- Ontology deletion previews and published changes use the same dependency rules. Exact object type IDs take precedence over display names, and replacing a binding retains the deletion marker for the old binding.

- Idle schedulers leave shared project history untouched. Repeated worker polls no longer rewrite identical execution definitions. Explicit timestamp and definition changes still take effect.

- The strict projection check now verifies older mirror events as well as the latest views. It reports missing journal records, unreadable references, and invalid inline events separately.
- Memory operations validate the scoped record and memory version before using or removing a vector. Ontology refreshes compare the complete project scope and leave unchanged projections in place.

- New schema governance records include the review state and evidence in their identifiers. Publications with the same field layout retain independent proof. Existing ledger references remain readable by their original identifiers.

- Object Index publication rejects stale rebuilds for archived projects, including directories removed after retention. Historical replay remains available. File, Logic, action and installation projections can record retirement with the matching project archive event.

- Memory ingestion commits before writing vectors. Memory keys include the resource and tenant. Logic and Workshop use vector hits to rank authorized records and omit stale or mismatched results.

- The projection health command checks event counts even when all mirror references have disappeared. Use `--verify-mirror-replay` with a compiled API to distinguish readable references from blocked history.

- Permanently deleting a project resource now blocks its file projections in the same PostgreSQL transaction as manifest removal. A new ledger entry records the retirement so replay preserves the block. Previous proofs, other providers and other tenants remain unchanged.

- A blocked projection now stops both metadata and full read plans. Delete events use the current snapshot’s schema governance and retain prior row evidence. Saved object-set materialization checks the parent in the same transaction.

- Mirror snapshots now look up the previous rows and event payloads in bounded pages. Duplicate writes check the original digest. A lock timeout can retry twice before staging begins. Conflicting data still aborts the transaction.
- Agent connections now detect a silent peer after three missed heartbeat intervals. An interrupted source transfer raises an error, so a partial result cannot pass as a complete response.
- Sync schedules recheck the selected source when a target changes. A cancelled mirror run no longer advances the committed cursor. Recovery honors the requested replay position.
- The workspace clears obsolete previews on project changes. Bulk runs operate on the visible, due schedules the operator confirmed. Stream monitoring preserves available metrics when a single read fails.
- Build and replay schedulers isolate failures, ignore obsolete timer callbacks and drain in-flight workers during shutdown.
- The electrical design workspace uses shared symbol and drawing contracts. The optional Gmsh and Elmer connector requires a separately configured worker and solver installation.

For a local transfer check, install the public dependencies and run
`node --import tsx --test tools/quality/agent_proxy_roundtrip.test.mjs`.
The test uses ephemeral loopback listeners, cancels an unfinished response and verifies the bytes of 32 transfers in batches of four.

## Standalone Public Edition

- The API, web app and PostgreSQL schema have independent public entry points and migrations.
- The drawing engine supports native PDF rendering, text extraction and indexing. Reusable CAD geometry and DXF functions are available through shared package exports.
- Use **Connection settings** to test a PostgreSQL data source without a manual approval request. Diagnostics report when the connector runtime cannot reach the source.
- For an upgrade from an earlier publish, initialize a separate database and follow the [database migration guide](../apps/api/schema/baseline/README.md).
