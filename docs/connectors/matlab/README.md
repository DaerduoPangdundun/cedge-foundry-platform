# MATLAB Connector

This connector is treated as a heavy connector. The Data Connection UI owns
catalog and setup descriptors. Live MATLAB attachment, workspace inspection,
workspace writeback, script discovery, preview materialization, and artifact
export belong behind the MATLAB connector service and its Python bridge.

Current checkpoint: see `2026-06-23-daily-current-progress.md` for the verified
local platform/API/UI state and `2026-06-23-daily-changelog.md` for the
implementation log.

## Runtime Shape

The connector has three layers:

- Platform API adapter:
  `apps/api/src/data_connection/connectors/matlab`
- TypeScript connector service:
  `apps/connectors/src/vendors/matlab`
- Python data bridge:
  `apps/connectors/python/matlab_bridge`

TypeScript remains the governed control plane. It routes Data Connection
operations, normalizes connector responses, and keeps the source catalog
visible to the platform. Python is the MATLAB data-plane boundary because
MATLAB Engine is a Python-native integration point. The browser never talks to
MATLAB directly.

## Catalog Entries

- Connector id: `platform.matlab`
- Plugin id: `matlab-connector`
- Source type id: `matlab-engine`
- Source id: `source-matlab-engine`
- UI icon: `/assets/data-connection/matlab.png`
- Icon asset path:
  `apps/foundry-web/public/assets/data-connection/matlab.png`
- Plugin registry example:
  `docs/connectors/matlab/platform-plugin-registry.example.json`

The icon asset was sourced from Wikimedia Commons'
`Matlab_icon.png`. Preserve the original file as a static UI asset; MATLAB and
the logo remain trademarks of MathWorks.

The catalog intentionally uses workstation-oriented capabilities:

- Workspace variables
- Workspace writeback
- Controlled computations
- Script discovery
- Simulation outputs
- Schema snapshot
- Preview
- Dry-run sync

## Local Setup

The scaffold bridge works before MATLAB Engine for Python is installed. It is
useful for connector development, UI work, and API-path smoke tests.

```powershell
npm run smoke:matlab:python-bridge -- --variable controllerGain --limit 5
npm run smoke:matlab:connector-service -- --variable controllerGain --limit 5
npm run smoke:matlab:e2e -- --variable controllerGain --limit 5
npm run smoke:matlab:api-e2e -- --variable controllerGain --limit 5
```

To keep the local stack running for manual API or UI work:

```powershell
npm run matlab:connector:start
```

The stack command starts the Python bridge and the TypeScript connector service,
then prints the API environment value. Set that URL before starting or
restarting the platform API:

```powershell
$env:MATLAB_CONNECTOR_SERVICE_URL = "http://127.0.0.1:8875"
```

The API adapter also accepts:

```powershell
$env:PLATFORM_MATLAB_CONNECTOR_SERVICE_URL = "http://127.0.0.1:8875"
```

## Real MATLAB Session

Install MATLAB Engine for Python into the Python environment that runs the
bridge. If MATLAB is installed outside the default path, pass the MATLAB root:

```powershell
npm run matlab:bridge:setup -- --create-venv --install-engine --matlab-root "D:\Program Files\MATLAB\R2025b"
```

The setup helper also reports the bridge command, the MATLAB
`shareEngine(...)` command, and an `apiE2eSmoke` command for the shared desktop
session.

To attach to an already open MATLAB Desktop session, share it from MATLAB:

```matlab
matlab.engine.shareEngine('FoundryDesktop')
```

Then start the bridge in attach mode:

```powershell
$env:MATLAB_BRIDGE_ENGINE_MODE = "attach"
$env:MATLAB_BRIDGE_SESSION = "FoundryDesktop"
$env:MATLAB_BRIDGE_MATLAB_ROOT = "D:\Program Files\MATLAB\R2025b"
npm run matlab:connector:start
```

The same shared desktop session can be smoke-tested directly:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode attach --session FoundryDesktop --variable controllerGain --limit 5 --complex-compute
```

For a self-contained local smoke that starts a MATLAB Engine process and seeds
a workspace variable:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode start --matlab-root "D:\Program Files\MATLAB\R2025b" --startup-script "assignin('base','controllerGain',[1.25 0.80 0.05])" --variable controllerGain --limit 3
```

To validate the live bidirectional path, add `--live-writeback`. The smoke
enables `MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION=true`, writes
`workspace:<variableName>`, and then verifies the exported writeback artifact
through `results:`:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode start --matlab-root "D:\Program Files\MATLAB\R2025b" --startup-script "assignin('base','controllerGain',[1.25 0.80 0.05])" --variable controllerGain --limit 5 --live-writeback
```

To validate governed MATLAB computation loops, add `--complex-compute`. The
smoke writes a matrix to `workspace:foundryInputMatrix`, runs the whitelisted
`matrix_svd_summary` calculation, solves a second `linear_system_solve`
problem from `workspace:foundryLinearSystem`, previews both result variables,
and verifies their computation artifacts through `results:`:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode start --variable controllerGain --limit 5 --complex-compute
```

## Object Refs

- `workspace:` previews the MATLAB workspace variable inventory from `whos`.
- `workspace:<variableName>` previews a bounded, read-only sample of one
  workspace variable.
- `computations:` previews the whitelisted controlled-computation catalog and
  each calculation's input/output contract.
- `scripts:` previews `.m` files under `MATLAB_BRIDGE_SCRIPTS_ROOT`.
- `results:` previews JSON artifacts under `MATLAB_BRIDGE_ARTIFACT_ROOT`.

`writeBackRecords` writes to MATLAB workspace variables. Dry-run writeback is
always available for planning. Live workspace writes require the Python bridge,
a connected MATLAB Engine session, and:

```powershell
$env:MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION = "true"
```

Writeback records should provide `fields.variableName` or target a
`workspace:<variableName>` object ref, and include `fields.value`. Completed
live writes export a result artifact that can be read back through `results:`.
The API e2e smoke can verify that full write-then-read loop with
`--live-writeback`.

For controlled computation, writeback records may include `fields.calculation`
and `fields.resultVariableName`. Supported calculations are
`matrix_svd_summary` and `linear_system_solve`. This writes the input value to
MATLAB, computes a bounded result, stores the result variable in the workspace,
and exports an artifact visible through `results:`.

Dry-run syncs persist preview tables as `matlab_bridge_artifact` JSON files
under the artifact root and return the file URI in sync artifact metadata. This
keeps large MATLAB results behind an artifact reference instead of returning
large inline payloads through the platform API.

## Environment

Connector service:

```powershell
$env:MATLAB_CONNECTOR_SERVICE_HOST = "127.0.0.1"
$env:MATLAB_CONNECTOR_SERVICE_PORT = "8875"
$env:MATLAB_PYTHON_BRIDGE_URL = "http://127.0.0.1:8765"
```

Platform API:

```powershell
$env:MATLAB_CONNECTOR_SERVICE_URL = "http://127.0.0.1:8875"
```

Python bridge:

```powershell
$env:MATLAB_BRIDGE_ENGINE_MODE = "scaffold"
$env:MATLAB_BRIDGE_SESSION = "FoundryDesktop"
$env:MATLAB_BRIDGE_MATLAB_ROOT = "D:\Program Files\MATLAB\R2025b"
$env:MATLAB_BRIDGE_ARTIFACT_ROOT = "D:\foundry_platform\.matlab-bridge-artifacts"
```

`MATLAB_BRIDGE_ENGINE_MODE` values:

- `scaffold`: default; no MATLAB attachment required.
- `auto`: attach to the first shared MATLAB session when one exists.
- `attach`: attach to `MATLAB_BRIDGE_SESSION` or the first shared session.
- `start`: start a new MATLAB Engine process.

Smoke helpers accept `--session <name>` as a CLI equivalent of
`MATLAB_BRIDGE_SESSION`.

## Verification

Full MATLAB connector gate:

```powershell
npm run check:matlab
```

Deployed API scaffold smoke, without attaching MATLAB Engine:

```powershell
$env:PLATFORM_AUTH_DEV_ADMIN_USERNAME = "admin"
$env:PLATFORM_AUTH_DEV_ADMIN_PASSWORD = "<password>"
npm run smoke:matlab:api-scaffold -- --base-url https://foundry.example.com --project-id authorized-project
```

This checks the authenticated Data Connection registry, MATLAB icon asset,
`discoverSources`, `computations:` schema/preview, and `workspace:` schema. It
does not save a Data Connection source and does not execute MATLAB.

Focused backend and registry tests:

```powershell
npx tsx --test apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts apps/api/src/data_connection/connectors/registry_materialization_service.test.ts apps/api/src/data_connection/connectors/platform_connector_adapters.test.ts
```

Frontend source catalog model:

```powershell
npx vitest run apps/foundry-web/src/features/data-connection/source-creation/sourceCreationModel.test.ts
```

Connector and platform type checks:

```powershell
npm run typecheck
npm run foundry:typecheck
npm --prefix apps/connectors run typecheck
```

Browser smoke for the Data Connection card and wizard icon:

```powershell
$env:PLATFORM_AUTH_DEV_ADMIN_USERNAME = "admin"
$env:PLATFORM_AUTH_DEV_ADMIN_PASSWORD = "<local password>"
npx playwright test tests/foundry-data-connection.spec.ts -g "MATLAB Engine" --project=chromium
```

End-to-end scaffold connector smoke:

```powershell
npm run smoke:matlab:api-e2e -- --variable controllerGain --limit 2
```

## Security And Governance

The connector is dry-run-first by default. Workspace previews, dry-run syncs,
writeback dry-runs, and controlled-computation dry-runs are safe for local
development because they do not execute arbitrary MATLAB scripts. Live
workspace writeback and whitelisted controlled computations require explicit
bridge enablement. Live arbitrary script execution should be introduced as a
separate proposal-based operation, not as an implicit side effect of preview or
sync.

The platform stores connector/source metadata and service references. MATLAB
workspace values should remain behind the bridge and should be returned only as
bounded previews or artifact references.

The repository ignores local MATLAB bridge environments and transient artifact
roots:

```text
.venv-matlab-bridge/
.matlab-bridge-artifacts/
```
