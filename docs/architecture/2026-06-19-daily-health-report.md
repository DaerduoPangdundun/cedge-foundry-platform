# Architecture Health Report

Date: 2026-06-19
Workspace: `D:\foundry_platform`

## Verdict

The macro architecture is strong, and the current executable quality gates are green.

The project has the shape of a real platform: a platform API, React/Vite shell, shared DTO package, agent runtime package, connector contracts, SDK, plugin registry, persistence layer, governed writes, architecture checks, business-capability validation, and many focused tests.

The current risk is not lack of architecture or failing governance checks. The risk is that a large dirty worktree is still open, and several productization backlogs remain intentionally explicit. Treat the current state as a checked integration checkpoint, not a release freeze.

## Current Verification

Commands run during the 2026-06-19 review:

```powershell
npm run check
npm run typecheck
npm run foundry:typecheck
npm run foundry:responsive:check
npm run architecture:check
npm run architecture:check:test
npm run i18n:check
npm run business-capabilities:check
npx tsx --test apps/api/src/data_connection/credentials/source_credentials.test.ts apps/api/src/data_connection/registry/registry.test.ts apps/api/src/data_connection/routes/route_controller.test.ts apps/api/src/routes/data_connection.test.ts
npx tsx --test apps/api/src/data_connection/operations/operations.test.ts apps/api/src/data_connection/connectors/operation_executor.test.ts apps/api/src/data_connection/connectors/platform_connector_adapters.test.ts apps/api/src/data_connection/registry/registry.test.ts
npx tsx --test apps/api/src/data_connection/resources/project_source_resources.test.ts
npx vitest run apps/foundry-web/src/features/data-connection/shared/dataConnectionClient.test.ts apps/foundry-web/src/features/data-connection/shared/useSourceLivePageController.test.tsx
npm run foundry:data-connection:smoke:isolated
git diff --check
```

Results:

- `npm run check`: passed after adding the missing zh-CN Pipeline KNN/image-embedding locale keys and a Workshop object-list nullability guard.
- `npm run typecheck`: passed.
- `npm run foundry:typecheck`: passed.
- `npm run foundry:responsive:check`: passed.
- `npm run architecture:check`: passed.
- `npm run architecture:check:test`: passed.
- `npm run i18n:check`: passed.
- `npm run business-capabilities:check`: passed.
- Focused Data Connection backend credential tests: passed, 14 tests.
- Focused Data Connection backend webhook execution tests: passed, 16 tests.
- Focused Data Connection project source resource tests: passed, covering source/sync/agent/webhook projection and scoped webhook execution policy preservation.
- Focused Data Connection frontend credential tests: passed, 11 tests.
- Authenticated isolated Data Connection smoke: passed, covering save-discovered REST/S3 project sources, schedule upsert/drain, persisted last-run metadata, Source Live credential rotation without secret echo, and webhook dry-run operation audit persistence.
- `git diff --check`: no whitespace errors; Git reported CRLF normalization warnings in existing touched files.

This means the current repository-level quality gate is coherent for TypeScript, frontend TypeScript, responsive contract, architecture boundaries, i18n completeness, and strict business-capability references.

## What Is Architecturally Good

- Repository ownership is clear: `apps/api`, `apps/foundry-web`, `packages/shared`, `packages/agent`, `packages/sdk`, `packages/connectors`, `apps/connectors`, and `tools`.
- The API uses a platform route registry and runtime capability lookup instead of direct route sprawl.
- The frontend shell uses feature sections and lazy loading rather than a single monolithic UI module.
- Shared contracts live in `packages/shared/src/*` and are consumed through `#shared/*` imports.
- Agent runtime contracts include harness runs, runtime budgets, resume recovery, context compaction, dynamic subplans, dynamic-node queue diagnostics, and runner handoff evidence.
- Architecture checks are executable, not just prose.
- Persistence is moving toward explicit PostgreSQL-backed control-plane extensions with filesystem fallback treated as a compatibility path.

## Current Residual Risks

No repository-wide quality gate is red in this checkpoint. The remaining risks are product and release-readiness items:

- The worktree is broad and dirty, so this should not be treated as a release freeze or clean merge boundary.
- Data Connection authenticated smoke is now covered for project source save, schedule upsert/drain, refreshed last-run state, source credential rotation, and webhook dry-run operation records; keep this smoke in the regression path when those flows change.
- Production live webhook dispatch should remain reviewed endpoint-by-endpoint even though generic dry-run validation and audit are now backend-owned.
- Bundle size remains worth watching even though the production build completed in the current checkpoint.

## Worktree Context

The worktree is dirty during this review. The largest architectural movement remains the Data Connection reorganization from a flat module layout into responsibility-based directories such as:

- `agents`
- `catalog`
- `config`
- `connectors`
- `manufacturing_seed`
- `operations`
- `registry`
- `resources`
- `routes`
- `scope`
- `storage`
- `sync`
- `writeback`

The current checks now agree with the intended ownership shape. The remaining caution is change volume, not a failing architecture contract.

## Priority Fix Order

1. Keep `npm run foundry:data-connection:smoke:isolated` green after Data Connection UI/API changes; it is now the authenticated release smoke for schedule creation, due drain, refreshed last-run state, source credential rotation, and webhook dry-run operation records.
2. Keep live outbound webhook dispatch opt-in and reviewed per endpoint; default generic connector policies should continue to prefer dry-run validation.
3. Continue treating heavy connector work as service/package/plugin-owned runtime code, with Data Connection as the control plane.
4. Preserve `npm run check` as the repository quality gate after any large cross-cutting change.

## Stable Framing

Use this phrasing for the current checkpoint:

> Foundry Platform has a mature platform architecture and a strong harness foundation. The current integration checkpoint passes the full repository quality gate, and Data Connection now has authenticated release smoke for its scheduler, credential, and webhook flows; the worktree remains broad and active, so release readiness still needs explicit gate tracking.
