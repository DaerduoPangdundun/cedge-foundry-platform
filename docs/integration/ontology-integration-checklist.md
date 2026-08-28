# Ontology Integration Checklist

Last updated: 2026-05-24 on `task/agent-integration`.

Baseline: `96fdda8 docs: add ontology collaboration workflow`.

## Scope

- Work only from `D:\windchill\foundry_platform_agent_integration`.
- Merge one source branch at a time.
- Do not merge an agent branch until that agent has a committed handoff and the branch has no required uncommitted work.
- Do not change UI/API business implementation while resolving integration issues; record blockers and send them back to the owning branch unless a conflict fix is strictly integration-only.

## Environment Setup

Run these before the first merge attempt in a fresh integration worktree:

```powershell
git status --short --branch
git worktree list
npm ci
npm --prefix apps/foundry-web install --no-package-lock
npm run packages:build
```

Notes:

- Root `npm ci` does not install `apps/foundry-web` package-local dev dependencies such as `vitest`.
- `apps/api` typecheck resolves `#shared`, `#agent`, and `#windchill` through generated package declarations, so `npm run packages:build` is required first.

## Source Branch Readiness

For each source branch:

```powershell
git rev-list --left-right --count main...<branch>
git log --oneline main..<branch>
git diff --stat main...<branch>
```

Ready means:

- The right-side ahead count is greater than zero.
- The owning agent has committed the intended handoff.
- The change scope matches the branch ownership.
- There is no known uncommitted work required for the handoff.

Current scan:

| Branch | Ahead of `main` | Latest known commit | Merge now? |
| --- | ---: | --- | --- |
| `task/agent-ontology-api` | 1 | `d05a6c4 ontology-api: normalize creation preview lists` | Wait for API handoff confirmation, then first candidate |
| `task/agent-ontology-ui` | 0 | `96fdda8 docs: add ontology collaboration workflow` | Not ready |
| `task/agent-ontology-tests` | 0 | `96fdda8 docs: add ontology collaboration workflow` | Not ready |
| `task/agent-architecture` | 1 | `3dcfc35 architecture: guard ontology creation boundaries` | Hold until API/UI/tests or explicit architecture-only handoff |

## Recommended Merge Order

Default order:

1. API
2. UI
3. tests
4. architecture

Rationale:

- API contract changes should land before UI/test expectations are reconciled.
- UI follows API so conflicts around request/response shapes are visible early.
- tests should land after the behavior they assert.
- architecture checks should land last unless the branch is purely documentation or the owning agent asks for an earlier guardrail merge.

## Per-Branch Validation

Before every merge:

```powershell
git status --short --branch
git diff --check
```

After resolving a merge:

```powershell
git diff --check
npm run architecture:check
npm run i18n:check
```

API branch:

```powershell
npm run packages:build
npm --prefix apps/api run typecheck
npm --prefix apps/api run test
```

UI branch:

```powershell
npm run foundry:typecheck
npm --prefix apps/foundry-web run test
npm run foundry:responsive:check
```

tests branch:

```powershell
npm --prefix apps/foundry-web run test
npm run foundry:ontology
```

architecture branch:

```powershell
npm run architecture:check
npm run i18n:check
npm run check
```

If Playwright or external services are unavailable, record the exact missing prerequisite and run the closest deterministic subset.

## Current Baseline Results

Passing on 2026-05-24 after dependency setup:

```powershell
npm run architecture:check
npm run i18n:check
npm run typecheck
npm run foundry:typecheck
npm --prefix apps/api run typecheck
npm run foundry:responsive:check
```

Resolved gate:

```powershell
npm run check
```

Previous failure location: `business-capabilities:check`.

Previous errors: the Foundry platform business capability manifest referenced these data connection sources before matching ontology data sources existed:

- `manufacturing-erp-seed`
- `manufacturing-mes-seed`
- `manufacturing-wms-seed`
- `manufacturing-qms-seed`
- `manufacturing-eam-seed`
- `manufacturing-iot-seed`
- `manufacturing-supplier-seed`
- `manufacturing-event-seed`

Resolution: `task/agent-integration` now registers the manufacturing seed provider's ontology data source definitions in the Foundry Platform runtime. Full `npm run check` passes.

## Final Integration Gate

Before merging `task/agent-integration` back to `main`:

```powershell
git status --short --branch
git log --oneline --decorate --graph main..task/agent-integration
git diff --check
npm run check
```

If this gate fails again before promotion, treat it as a new regression and compare the output against the resolved list above.

## Round 1 Merge Result

Date: 2026-05-24.

Merged into `task/agent-integration` without conflicts:

- `task/agent-ontology-api`: `d05a6c4 ontology-api: normalize creation preview lists`
- `task/agent-ontology-ui`: `fbf5e3c ontology-ui: prevent cleared api names from preview refill`
- `task/agent-ontology-tests`: `781ce74 ontology-test: cover object detail model regressions`
- `task/agent-architecture`: `3dcfc35 architecture: guard ontology creation boundaries`

Post-merge checks passed:

```powershell
npm --prefix apps/api run test
npm --prefix apps/api run typecheck
node node_modules/vitest/vitest.mjs run src/features/ontology/create-object-type
npm --prefix apps/foundry-web run test -- src/features/ontology/object-detail/ObjectTypeDetailModel.test.ts
npm --prefix apps/foundry-web run test
npm run typecheck
npm run foundry:typecheck
npm run foundry:responsive:check
npm run architecture:check
npm run i18n:check
git diff --check
```

Promotion note: full `npm run check` was rerun after the manufacturing seed ontology data source fix and passes. The previous 8 missing manufacturing ontology data source errors are resolved.
