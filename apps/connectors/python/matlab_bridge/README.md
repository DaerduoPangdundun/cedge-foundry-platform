# MATLAB Python Bridge

This bridge is the Python data-plane boundary for the MATLAB heavy connector.
The TypeScript connector service remains the governed control-plane adapter;
this process owns MATLAB Engine attachment, workspace inspection, preview
materialization, and artifact export.

The first implementation intentionally uses only the Python standard library so
it can run on a workstation before MATLAB Engine for Python is installed. When
`matlab.engine` is available, the provider can attach to a shared session in the
same service boundary without changing the Foundry connector protocol.

## Local smoke

```powershell
python -m apps.connectors.python.matlab_bridge.server --host 127.0.0.1 --port 8765
```

Then configure the TypeScript connector service with:

```powershell
$env:MATLAB_PYTHON_BRIDGE_URL = "http://127.0.0.1:8765"
$env:MATLAB_CONNECTOR_SERVICE_PORT = "8875"
npm --prefix apps/connectors run dev:matlab
```

Or smoke-test the TypeScript dispatch layer without starting its HTTP server:

```powershell
$env:MATLAB_PYTHON_BRIDGE_URL = "http://127.0.0.1:8765"
npm run smoke:matlab:connector-service -- --variable controllerGain --limit 5
```

To start a transient Python bridge, smoke-test it, and stop it automatically:

```powershell
npm run smoke:matlab:python-bridge -- --variable controllerGain --limit 5
```

To start a transient Python bridge and smoke-test the TypeScript connector
service through it:

```powershell
npm run smoke:matlab:e2e -- --variable controllerGain --limit 5
```

To start a transient Python bridge, a transient MATLAB connector service, and
smoke-test the API connector adapter through both:

```powershell
npm run smoke:matlab:api-e2e -- --variable controllerGain --limit 5
```

To keep the MATLAB connector stack running for local development or an API
server session:

```powershell
npm run matlab:connector:start
```

The stack command starts the Python bridge and the TypeScript connector service,
prints the service URL, and keeps both processes running until Ctrl+C. Set the
printed URL before starting the API server:

```powershell
$env:MATLAB_CONNECTOR_SERVICE_URL = "http://127.0.0.1:8875"
```

The bridge keeps live script execution disabled by default. Large results should
be exported as artifacts and referenced by URI instead of being returned inline.

## Real MATLAB session smoke

Install MATLAB Engine API for Python into the same Python environment that runs
the bridge. MathWorks' documented flow is to share a running MATLAB session and
then connect to it from Python with `matlab.engine.connect_matlab`.

MATLAB R2025b Engine for Python supports Python 3.9 through 3.12. If your shell
uses Python 3.13, create a 3.12 environment for the bridge before installing
the engine package.

On a workstation with MATLAB installed outside the default path, point the
bridge at the MATLAB root. The health payload will include the exact install
command if `matlab.engine` is not importable:

```powershell
$env:MATLAB_BRIDGE_MATLAB_ROOT = "D:\Program Files\MATLAB\R2025b"
python -m apps.connectors.python.matlab_bridge.server --host 127.0.0.1 --port 8765
Invoke-RestMethod -Uri http://127.0.0.1:8765/health
```

The repo setup helper creates an ignored local bridge environment and installs
MATLAB Engine into it:

```powershell
npm run matlab:bridge:setup -- --create-venv --install-engine --matlab-root "D:\Program Files\MATLAB\R2025b"
```

The setup helper emits a ready-to-run `apiE2eSmoke` command for attach-mode
verification after the MATLAB Desktop session is shared.

Alternatively, install into the active Python environment with the command
reported by health, or run the equivalent command directly:

```powershell
python -m pip install "D:\Program Files\MATLAB\R2025b\extern\engines\python"
```

In MATLAB:

```matlab
matlab.engine.shareEngine('FoundryDesktop')
```

In PowerShell:

```powershell
$env:MATLAB_BRIDGE_ENGINE_MODE = "attach"
$env:MATLAB_BRIDGE_SESSION = "FoundryDesktop"
python -m apps.connectors.python.matlab_bridge.server --host 127.0.0.1 --port 8765
```

Or run the full platform API smoke directly against the shared desktop session:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode attach --session FoundryDesktop --variable controllerGain --limit 5 --complex-compute
```

Health should report `engine.available = true`, `engine.connected = true`, and
include the shared session in `engine.sessions`:

```powershell
python -m apps.connectors.python.matlab_bridge.smoke --url http://127.0.0.1:8765 --variable controllerGain --limit 5
```

The smoke command checks `/health`, previews `workspace:`, and previews
`workspace:<variable>`. It returns a JSON summary suitable for shell scripts.
When attached to a real but empty MATLAB session, previews return `rowCount: 0`
rather than scaffold sample rows.
If you need the raw health payload:

```powershell
Invoke-RestMethod -Uri http://127.0.0.1:8765/health
```

## Object refs

- `workspace:` previews the MATLAB workspace variable inventory from `whos`.
- `workspace:<variableName>` previews a bounded, read-only sample of a single
  MATLAB workspace variable.
- `computations:` previews the whitelisted controlled-computation catalog and
  each calculation's input/output contract.
- `scripts:` previews `.m` files under `MATLAB_BRIDGE_SCRIPTS_ROOT`.
- `results:` previews JSON artifacts under `MATLAB_BRIDGE_ARTIFACT_ROOT`.

`writeBackRecords` writes MATLAB workspace variables. Dry-run writeback plans
the variable write without mutating MATLAB. Live writes require a connected
Engine session and explicit enablement:

```powershell
$env:MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION = "true"
```

Each writeback record should include `fields.variableName` or target
`workspace:<variableName>`, plus `fields.value`. Completed live writes export a
result artifact so the written value can be read through `results:`. The
platform API smoke can prove that full loop with `--live-writeback`, which
sets `MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION=true` for the transient bridge.
For controlled MATLAB computation, records may also include
`fields.calculation` and `fields.resultVariableName`. Supported calculations
are `matrix_svd_summary` and `linear_system_solve`; both compute bounded MATLAB
results and export them through the same artifact path.

Dry-run syncs persist their preview tables as `matlab_bridge_artifact` JSON
files under the artifact root and return the file URI in the sync artifact
metadata. This keeps large MATLAB results behind an artifact reference instead
of requiring inline payloads.

## MATLAB Engine modes

The bridge never starts MATLAB by default. Set `MATLAB_BRIDGE_ENGINE_MODE` only
when the workstation is ready for a real MATLAB Engine attachment:

- `scaffold`: default; expose protocol and sample rows without attaching.
- `auto`: attach to the first shared MATLAB session when one exists.
- `attach`: attach to `MATLAB_BRIDGE_SESSION` or the first shared session.
- `start`: start a new MATLAB Engine process.

Optional path overrides:

- `MATLAB_BRIDGE_MATLAB_ROOT`: MATLAB installation root used for diagnostics and
  install hints.
- `MATLAB_BRIDGE_ENGINE_PYTHONPATH`: explicit path to prepend to Python
  `sys.path` before importing `matlab.engine`.
- `MATLAB_BRIDGE_STARTUP_SCRIPT`: optional operator-supplied MATLAB statement
  evaluated once after Engine connection. Use this only for local smoke setup or
  a governed workstation bootstrap; it is empty by default.

For a desktop session, share MATLAB first and then run:

```powershell
$env:MATLAB_BRIDGE_ENGINE_MODE = "attach"
$env:MATLAB_BRIDGE_SESSION = "FoundryDesktop"
python -m apps.connectors.python.matlab_bridge.server --host 127.0.0.1 --port 8765
```

The stack and smoke helpers also accept `--session FoundryDesktop` to set
`MATLAB_BRIDGE_SESSION`.

For a self-contained local smoke that starts a fresh Engine and seeds one
workspace variable:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode start --matlab-root "D:\Program Files\MATLAB\R2025b" --startup-script "assignin('base','controllerGain',[1.25 0.80 0.05])" --variable controllerGain --limit 5
```

For a live writeback/readback proof against MATLAB Engine, add:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode start --matlab-root "D:\Program Files\MATLAB\R2025b" --startup-script "assignin('base','controllerGain',[1.25 0.80 0.05])" --variable controllerGain --limit 5 --live-writeback
```

For a controlled complex-compute proof:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode start --variable controllerGain --limit 5 --complex-compute
```

To increase the compute payload while keeping the same write/compute/readback
loop:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode start --variable controllerGain --limit 5 --complex-compute --complex-matrix-size 24 --linear-system-size 18
```

For the same proof against an already-shared desktop session:

```powershell
npm run smoke:matlab:api-e2e -- --engine-mode attach --session FoundryDesktop --variable controllerGain --limit 5 --complex-compute
```

References:

- MathWorks: Connect Python to a running MATLAB session
  https://www.mathworks.com/help/matlab/matlab_external/connect-python-to-running-matlab-session.html
- MathWorks: MATLAB Engine API for Python
  https://www.mathworks.com/help/matlab/matlab-engine-for-python.html
