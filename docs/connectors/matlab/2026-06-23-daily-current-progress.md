# MATLAB Connector Current Progress

Last updated: 2026-06-23

## Short Answer

The MATLAB heavy connector skeleton is now wired through the Data Connection
catalog, API adapter, connector service, Python bridge, plugin registry, UI
source picker, icon asset, local smoke tooling, and connector documentation.

The current implementation is a bidirectional, service-hosted connector slice.
It supports `testConnection`, `discoverSources`, `inspectSchema`,
`previewRecords`, `planSync`, dry-run `runSync`, and governed
`writeBackRecords` through the same connector protocol used by other heavy
connectors. Workspace writeback dry-runs are always available. Live MATLAB
workspace writes require the Python bridge, a connected MATLAB Engine session,
and explicit `MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION=true`. The API e2e smoke now
has an opt-in `--live-writeback` mode for proving the real write-then-read
artifact loop against a connected MATLAB Engine session, plus
`--complex-compute` for sending a matrix into MATLAB, running a whitelisted
linear algebra computation, and reading the computed result back.

## Current Runtime Boundary

- API adapter: `apps/api/src/data_connection/connectors/matlab`
- API plugin descriptor: `apps/api/src/plugins/matlab_connector.ts`
- Connector service: `apps/connectors/src/vendors/matlab`
- Python bridge: `apps/connectors/python/matlab_bridge`
- UI icon asset: `apps/foundry-web/public/assets/data-connection/matlab.png`
- Runbook: `docs/connectors/matlab/README.md`
- Plugin registry example:
  `docs/connectors/matlab/platform-plugin-registry.example.json`

TypeScript owns the platform control plane and connector service lifecycle.
Python owns MATLAB Engine attachment, workspace inspection, variable previews,
and artifact export. The browser and platform API do not import MATLAB runtime
dependencies directly.

## Verified Connector Behavior

- `platform.matlab` / `matlab-engine` is registered as a built-in Data
  Connection connector source.
- The MATLAB plugin descriptor can be loaded through the documented platform
  plugin registry example.
- Core runtime adapter composition de-duplicates the MATLAB plugin adapter
  against the built-in MATLAB scaffold, so installing the plugin does not
  create duplicate registry gaps.
- Source picker cards and the source-creation wizard render the downloaded
  MATLAB icon asset.
- The Python bridge can run in scaffold mode without MATLAB Engine installed or
  attached.
- The Python bridge reports MATLAB Engine availability and can attach/start
  MATLAB when configured with a compatible local MATLAB Engine environment.
- Dry-run syncs write sample artifacts to a configured artifact root and expose
  those artifacts through `results:` previews.
- `computations:` previews the supported controlled-computation catalog,
  including `matrix_svd_summary` and `linear_system_solve` input/output
  contracts. The real MATLAB Engine complex-compute smoke confirms this object
  ref is discoverable before running both calculations.
- `writeBackRecords` can plan MATLAB workspace variable writes and can execute
  live workspace writes through the Python bridge when live execution is
  explicitly enabled.
- Unknown MATLAB sync ids are rejected with
  `matlab.sync.unknown_sync_id` instead of being silently treated as result
  snapshots.
- When a Python bridge URL is configured but the bridge returns an invalid
  response, connector operations return `ok: false`; `testConnection` reports
  `status: blocked` instead of a misleading ready state.
- Local smoke artifacts are written to temporary smoke roots; repository-local
  `.matlab-bridge-artifacts/` and `.venv-matlab-bridge/` are ignored.

## Verified Commands

Full MATLAB connector gate:

```powershell
npm run check:matlab
```

Backend connector and registry tests:

```powershell
npx tsx --test apps/api/src/plugins/matlab_connector.test.ts apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts apps/api/src/data_connection/connectors/registry_materialization_service.test.ts
```

Runtime adapter de-duplication:

```powershell
npx tsx --test apps/api/src/presets/core/platform_core_runtime_data_connections.test.ts apps/api/src/plugins/matlab_connector.test.ts apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts
```

Connector service tests:

```powershell
npx tsx --test apps/connectors/src/vendors/matlab/service.test.ts apps/connectors/src/vendors/matlab/server.test.ts apps/connectors/src/index.test.ts
```

Python bridge tests:

```powershell
python -m unittest apps.connectors.python.matlab_bridge.test_provider apps.connectors.python.matlab_bridge.test_server
```

Full API-to-service-to-bridge smoke:

```powershell
npm run smoke:matlab:api-e2e -- --variable controllerGain --limit 2
```

Live MATLAB Engine writeback/readback smoke:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode start --variable controllerGain --limit 5 --live-writeback
```

The live smoke established a MATLAB Engine connection, wrote
`workspace:controllerGain`, previewed the written variable values, and confirmed
the exported writeback artifact was visible through `results:`.

Live MATLAB Engine complex-compute smoke:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode start --variable controllerGain --limit 5 --complex-compute
```

This sends a matrix to `workspace:foundryInputMatrix`, computes
`workspace:foundryMatrixSummary` in MATLAB through the whitelisted
`matrix_svd_summary` calculation, solves a second `linear_system_solve` problem
through `workspace:foundryLinearSolution`, previews both output variables, and
confirms both computation artifacts are visible through `results:`.
The verified linear solve returned solution values approximately `[1, 2, 3]`
with residual norm near machine precision.

Shared MATLAB Desktop attach smoke:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode attach --session FoundryDesktop --variable controllerGain --limit 5 --complex-compute
```

Run this after sharing the open MATLAB Desktop session with
`matlab.engine.shareEngine('FoundryDesktop')`.

Type checks and whitespace guard:

```powershell
npm run typecheck
npm run foundry:typecheck
npm --prefix apps/connectors run typecheck
git diff --check
```

Browser source-picker proof:

```powershell
npx playwright test tests/foundry-data-connection.spec.ts -g "MATLAB Engine" --project=chromium
```

## Current Limitations

- Live arbitrary MATLAB script execution is blocked by design. The current live
  write path is scoped to workspace variable writeback and whitelisted
  controlled computations such as `matrix_svd_summary` and
  `linear_system_solve`.
- MATLAB Engine attachment requires a compatible local Python and MATLAB Engine
  setup; scaffold mode remains the default developer path.
- Large MATLAB result payloads should stay behind artifact references rather
  than inline API responses.

## Next Useful Work

- Run the shared-desktop-session smoke against the user's already-open MATLAB
  Desktop when we want proof against that exact interactive session rather than
  a transient `--engine-mode start` engine.
- Add domain-specific controlled computations after the desired engineering
  contracts are chosen.
- Add governed execution proposal design before enabling arbitrary script
  execution.
- Add deployment packaging notes once the connector service is included in the
  next cloud artifact flow.
