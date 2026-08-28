# PTC Creo Heavy Connector

The Creo connector follows the platform heavy-connector boundary:

- API adapter: `apps/api/src/data_connection/connectors/creo`
- Connector service: `apps/connectors/src/vendors/creo`
- Native runtime bridge: `apps/connectors/native/creo-bridge`

The TypeScript service owns the platform connector protocol. The C++ bridge is
the isolated runtime boundary for Creo 9.0 process attachment, PTC TOOLKIT
calls, model reads, parameter writes, regeneration, and artifact export.

Current native Toolkit coverage:

- active Creo process detection through the native bridge
- active model metadata
- active model parameters
- active feature tree
- recursive active-assembly BOM preview with quantity aggregation
- active model mass properties
- discoverable governed export surface (`exports:`)
- governed parameter writeback dry-runs, with live writes gated by environment
- governed active-model regeneration dry-runs, with live regeneration gated by
  environment
- governed active-model STEP/IGES/STL export dry-runs, with live exports gated by
  environment

Standard sync coverage:

- `sync-creo-model-structure`: active model and feature tree artifacts
- `sync-creo-parameters`: active model parameter artifacts
- `sync-creo-bom`: active assembly BOM artifacts
- `sync-creo-derived-results`: mass properties, export refs, regeneration refs,
  and derived result summaries

The scaffold C++ bridge and the Toolkit C++ bridge both use these same sync IDs.
The connector service smoke now requests all four IDs and expects four completed
runs, so the platform-facing catalog, service runtime, and native bridge stay
aligned.

`bom:active` requires the current Creo model to be an assembly. If the active
model is a part, the bridge returns BOM fields with zero rows and a
`creo.toolkit.bom.requires_assembly` diagnostic instead of falling back to fake
BOM data. Assembly BOM traversal visits direct components and nested
subassemblies up to a bounded recursion depth, then aggregates equal
component/material pairs into quantities while preserving the first occurrence
path.

Local development:

```powershell
npm --prefix apps/connectors run dev:creo
```

Live writeback requires both:

- `CREO_NATIVE_BRIDGE_PATH`
- `CREO_CONNECTOR_ENABLE_WRITEBACK=true`

Regeneration uses the writeback surface with `action: "compute"` and a record
field of `operation: "regenerate"`. Dry-runs validate that the current Creo
model is a part or assembly. Live regeneration calls `ProSolidRegenerate` only
when writeback is explicitly enabled.

STEP/IGES/STL export uses the writeback surface with `action: "create"` and
record fields such as `operation: "export"`, `format: "STEP"`, and optional
`outputPath`. Dry-runs validate the active model and target file name. Live
STEP/IGES exports call `ProOutputFileMdlnameWrite`; live STL exports call
`ProIntfSliceFileWithOptionsMdlnameExport` with Creo default facet quality
controls. If `outputPath` includes a directory, the bridge temporarily changes
the Creo working directory and then restores it.

Native Toolkit smoke:

```powershell
$root = 'C:\PTC\Creo9.0\Creo 9.0.0.0\Common Files'
$env:PATH = "$root\x86e_win64\lib;$root\x86e_win64\obj;$root\protoolkit\x86e_win64\obj;$env:PATH"
$env:CREO_BRIDGE_PROVIDER = 'toolkit'
$env:CREO_NATIVE_BRIDGE_TIMEOUT_MS = '45000'
npm --prefix apps/connectors run smoke:creo -- --native-bridge-path D:/foundry_platform/build/creo-native-bridge-toolkit/Release/creo-native-bridge.exe --limit 5
```

The smoke verifies active model, parameters, features, BOM diagnostics, mass
properties, export catalog rows, four dry-run sync artifacts, parameter
writeback dry-run, regeneration dry-run, and STEP/IGES/STL/STL-ASCII export
dry-runs.

Native scaffold guardrail:

```powershell
cmake --build build/creo-native-bridge --config Release
npm --prefix apps/connectors run test
```

When the scaffold executable exists, the Creo unit tests launch it directly and
validate source discovery, mass-property preview, and the four standard sync
runs. This catches C++ JSON protocol drift before a Toolkit session is needed.

To verify live export writes without changing the Creo model, pass an output
directory. The smoke runner temporarily enables the writeback gate for the
native child process, exports STEP and STL files, and reports file-size
evidence:

```powershell
npm --prefix apps/connectors run smoke:creo -- --native-bridge-path D:/foundry_platform/build/creo-native-bridge-toolkit/Release/creo-native-bridge.exe --limit 5 --live-export-dir D:/foundry_platform/.tmp/creo-live-export
```

`--live-export-dir` always verifies STEP and STL. Add extra formats with
repeatable `--live-export-format` flags:

```powershell
npm --prefix apps/connectors run smoke:creo -- --native-bridge-path D:/foundry_platform/build/creo-native-bridge-toolkit/Release/creo-native-bridge.exe --limit 5 --live-export-dir D:/foundry_platform/.tmp/creo-live-export --live-export-format IGES --live-export-format STL-ASCII
```
