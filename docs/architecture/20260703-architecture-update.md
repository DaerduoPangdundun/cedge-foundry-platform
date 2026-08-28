# 20260703 Architecture Update Log

Date: 2026-07-03
Workspace: `D:\foundry_platform`

## Summary

This update records the platform-scale cleanup work done around persistence reads, projection fallbacks, and executable architecture guards.

The main architectural direction is unchanged: platform control-plane state should be read through explicit, tenant-scoped persistence APIs with cursor pagination where the result can grow beyond one operational page. Fixed-size list calls are acceptable as internal page sizes, but they must not be used as a global answer when a route, registry, resolver, or active view claims to inspect all relevant state.

## Changes Recorded

### Cursor-paged control-plane reads

- Data Connection connector agent registry, sync schedules, mirror checkpoints, source mirror projection rows, fallback summaries, and writeback proposal active views were moved away from fixed-window reads.
- Marketplace installation current-state reads and Model Studio persistent workspace reads were tightened to drain cursor-paged persistence APIs.
- Code build filters now push filtering into persistence instead of reading a fixed global window and filtering afterward.
- ObjectSet policy registry now drains saved ObjectSets and custom ObjectSet policies through cursor-paged persistence before building the registry response.
- Agent Studio published function registry now pages published draft records instead of reusing a bounded draft list that can miss older published functions behind newer drafts.
- Foundry Config ontology overlay import approval resolution now pages overlay approval history when no explicit approval id is provided, so a valid matching approval beyond the first page is not falsely treated as missing.
- Application Workbench list records now use a cursor-paged persistence contract instead of a fixed workbench-app page, with PostgreSQL keyset pagination and memory parity.
- Platform Secret metadata listings now drain cursor-paged secret persistence before hiding platform-managed root-key records, avoiding a fixed 500-secret metadata window.
- S3 connector schema, preview, and health paths now label bounded object listings as samples when S3 returns a continuation token, instead of presenting a 1000-object sample as a complete bucket/prefix count.

### Persistence API shape

- New page contracts were added where the read path needed full traversal:
  - ObjectSet saved set and ObjectSet policy page APIs.
  - Foundry Config overlay approval page API.
  - Agent Studio draft page API.
  - Application Workbench app page API.
  - Platform Secret metadata page API.
- Memory persistence and PostgreSQL persistence implement the new page contracts with stable ordering and keyset cursors.
- Cursor loops include repeated-cursor guards to avoid accidental infinite scans if a persistence implementation regresses.

### Architecture checks

- The architecture checks now reject the known fixed-window regressions for:
  - ObjectSet policy registry reads.
  - Foundry Config overlay approval resolution.
  - Agent Studio published function registry scans.
  - Application Workbench fixed-page list scans.
  - Platform Secret fixed-page metadata scans.
  - S3 connector bounded object samples reported as complete schema or health counts.
  - Earlier Data Connection, Marketplace, Model Studio, Code, Logic, Memory, and project-resource fixed-window patterns.
- The check direction is intentionally concrete: each guard names the owning file and the expected page API or helper token. This keeps the rule executable and makes future regressions fail close to the architectural boundary they violate.

## Verification Run

The following checks were run during this update:

```powershell
npx tsx --test apps/api/src/platform/objects/platform_object_index.test.ts apps/api/src/platform/objects/platform_object_set_access.test.ts
npx tsx --test apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_object_index.test.ts
npx tsx --test apps/api/src/platform/foundry-config/foundry_config_storage.test.ts
npx tsx --test apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_foundry_config.test.ts
npx tsx --test apps/api/src/platform/agents/platform_agents_persistence_scope.test.ts
npx tsx --test apps/api/src/platform/applications/platform_application_workbench.test.ts
npx tsx --test apps/api/src/platform/secrets/platform_secret_store.test.ts
npx tsx --test apps/api/src/data_connection/connectors/s3/s3_connector.test.ts
npx tsx --test apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_domains.test.ts
node --test tools/architecture_checks/persistence_checks.test.mjs
node --test tools/architecture_checks/connector_runtime_checks.test.mjs
node --test tools/architecture_checks/platform_feature_agent_checks.test.mjs
npm --prefix apps/api run typecheck
npm run architecture:check
git diff --check
```

Observed result: the listed checks passed at the time this log was written.

## Architectural Reading

The repository is moving from "bounded list call is probably enough for the demo" toward "bounded calls are page primitives only." This is the right direction for L4-style platform behavior because registries, approval histories, source mirrors, writeback proposals, builds, schedules, and ObjectSet metadata are all control-plane datasets that can grow independently of a single user session.

The important improvement is not just replacing `500` with a loop. The stronger property is now:

- the owning module exposes a page contract;
- PostgreSQL performs tenant-scoped keyset pagination;
- memory persistence mirrors the same semantics for tests;
- product paths drain pages only where they need global knowledge;
- architecture checks reject the old fixed-window shortcut.

## Page Contract Completion Standard

A new page API should not be considered architecturally complete just because it returns a cursor-shaped object. The expected contract is:

- normalize `limit` consistently across PostgreSQL and memory persistence, including invalid, negative, and non-finite values;
- over-fetch `limit + 1` rows to distinguish "full page with more data" from "last page exactly equals the requested limit";
- emit `nextCursor` only when another page exists;
- use the same stable keyset ordering in PostgreSQL and memory implementations;
- include a behavior test that crosses the cursor boundary, not only a test where filtering makes the target appear on the first page.

This matters because a false `nextCursor` is not as dangerous as a missed record, but it still leaks implementation noise into callers and can train future loops to accept extra empty reads as normal.

Review follow-up in the same update tightened the implementation evidence:

- Foundry Config overlay approval paging now over-fetches before emitting `nextCursor`.
- Agent Studio published function registry regression coverage now places the target function beyond a page of `published` drafts that have no function binding.
- Application Workbench published record listing coverage now requires cursor-paged persistence instead of the legacy fixed-window list API.
- Platform Secret metadata coverage now requires cursor-paged persistence instead of the legacy fixed-window list API.
- Memory persistence page helpers for overlay approvals and Agent drafts now normalize invalid limits consistently with the PostgreSQL providers.
- Application Workbench paging now has behavior coverage past the first page and SQL-level evidence for keyset cursor predicates.
- Platform Secret paging now has behavior coverage past the first page and SQL-level evidence for keyset cursor predicates.
- S3 connector tests now assert truncated `ListObjectsV2` samples carry truncation metadata, and connector architecture checks reject schema or health paths that turn bounded samples into full-count claims.

## Follow-up Watch List

- Continue scanning registry, resolver, current-state, and active-view code paths for fixed-window reads that still imply global completeness.
- Prefer exact lookup APIs for id-based reads; use paged drains only when the business question is actually a scan.
- When adding a new page API, add memory support, PostgreSQL support, a behavior test past the first page, and an architecture guard if the old failure pattern is likely to return.
