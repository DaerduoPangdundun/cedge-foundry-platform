# Creo Native Bridge

`creo-native-bridge` is the isolated C++ runtime boundary for the PTC Creo
heavy connector.

Current runtime:

- Reads one connector request JSON document from stdin.
- Emits one Data Connection connector response JSON document to stdout.
- Detects common Creo 9.0 Windows processes (`parametric.exe`, `xtop.exe`,
  `pro_comm_msg.exe`, `creoagent.exe`) for `testConnection`.
- Returns scaffold responses for discovery, schema, preview, four standard
  sync plans, four standard sync artifacts, and governed writeback operations.
- Can optionally compile a Pro/TOOLKIT provider that attaches to a local Creo
  session and reads the active model, parameters, features, assembly BOM,
  mass properties, export surfaces, regeneration operations, and governed
  STEP/IGES/STL export requests.

Future PTC TOOLKIT work should stay behind this executable boundary. The
TypeScript connector service should continue to own platform authentication,
governance, auditing, and protocol normalization.

Runtime structure:

- `protocol.*`: connector JSON request parsing and response helpers.
- `process_probe.*`: Windows process evidence for a running Creo session.
- `runtime_provider.hpp`: provider seam used by the dispatch layer.
- `scaffold_provider.*`: deterministic scaffold provider used today.
- `toolkit_provider.*`: optional PTC TOOLKIT implementation for real active
  session dispatch, model reads, parameters, features, BOM, mass properties,
  regeneration, and live parameter writes.
- `toolkit_export.*`: Toolkit export helper for STEP, IGES, and STL. Keep
  additional export formats here, or split again before any module approaches
  1000 lines.

Standard sync IDs:

- `sync-creo-model-structure`: active model and feature tree
- `sync-creo-parameters`: active model parameters
- `sync-creo-bom`: active assembly BOM
- `sync-creo-derived-results`: mass properties, export refs, and derived
  result summaries

Local Creo 9.0 TOOLKIT files detected on this workstation:

- Headers: `C:\PTC\Creo9.0\Creo 9.0.0.0\Common Files\protoolkit\includes`
- Libraries: `C:\PTC\Creo9.0\Creo 9.0.0.0\Common Files\protoolkit\x86e_win64\obj`

Build:

```powershell
cmake -S apps/connectors/native/creo-bridge -B build/creo-native-bridge
cmake --build build/creo-native-bridge --config Release
```

Run the scaffold provider directly:

```powershell
'{"operation":"discoverSources","connectorId":"platform.creo","sourceTypeId":"ptc-creo","limit":20}' |
  .\build\creo-native-bridge\Release\creo-native-bridge.exe --json-rpc

```

`npm --prefix apps/connectors run test` executes the built scaffold bridge
when `build/creo-native-bridge/Release/creo-native-bridge.exe` exists, and
verifies source refs and mass-property preview. The native bridge deliberately
does not expose `runSync`; service-level synchronization uses the versioned
backpressured NDJSON stream and live bridge sync remains blocked until the
native process implements that transport.

Build with Creo 9.0 Pro/TOOLKIT:

```powershell
cmake -S apps/connectors/native/creo-bridge `
  -B build/creo-native-bridge-toolkit `
  -DCREO_BRIDGE_WITH_TOOLKIT=ON `
  -DCREO_TOOLKIT_ROOT="C:/PTC/Creo9.0/Creo 9.0.0.0/Common Files/protoolkit"
cmake --build build/creo-native-bridge-toolkit --config Release
```

Run the Toolkit provider directly:

```powershell
$root = "C:\PTC\Creo9.0\Creo 9.0.0.0\Common Files"
$env:PATH = "$root\x86e_win64\lib;$root\x86e_win64\obj;$root\protoolkit\x86e_win64\obj;$env:PATH"
$env:CREO_BRIDGE_PROVIDER = "toolkit"
'{"operation":"previewRecords","connectorId":"platform.creo","sourceTypeId":"ptc-creo","objectRef":"model:active","limit":2}' |
  .\build\creo-native-bridge-toolkit\Release\creo-native-bridge.exe --json-rpc
```

Read live mass-property results:

```powershell
$env:CREO_BRIDGE_PROVIDER = "toolkit"
'{"operation":"previewRecords","connectorId":"platform.creo","sourceTypeId":"ptc-creo","objectRef":"mass-properties:active","limit":10}' |
  .\build\creo-native-bridge-toolkit\Release\creo-native-bridge.exe --json-rpc
```

Validate a governed parameter writeback without changing the Creo model:

```powershell
$env:CREO_BRIDGE_PROVIDER = "toolkit"
'{"operation":"writeBackRecords","connectorId":"platform.creo","sourceTypeId":"ptc-creo","objectRef":"parameters:active/DESCRIPTION","action":"update","parameterName":"DESCRIPTION","value":"dry run only","dryRun":true}' |
  .\build\creo-native-bridge-toolkit\Release\creo-native-bridge.exe --json-rpc
```

Run with the connector service:

```powershell
$env:CREO_NATIVE_BRIDGE_PATH = "D:\foundry_platform\build\creo-native-bridge\Release\creo-native-bridge.exe"
$env:CREO_CONNECTOR_ENABLE_WRITEBACK = "true"
npm --prefix apps/connectors run dev:creo
```
