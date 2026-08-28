# Open-source CAD bridge

This bridge is the isolated parsing runtime for the Foundry CAD Data Connection.
It reads IFC/STEP/STP through the native streaming STEP-SPF index, binary and
ASCII STL, Wavefront OBJ, ASCII/binary PLY scan data, and structurally validated glTF 2.0/GLB scenes through native modules, reads ASCII and Binary DXF through
`ezdxf`, and, when `dwgread` is configured,
converts DWG to DXF through GNU LibreDWG before parsing. Binary DXF is atomically
canonicalized to a cache-owned ASCII DXF before native indexing. Source drawings
are never modified.

Runtime dependencies:

- Python 3.10 or newer
- `ezdxf==1.4.4` (MIT)
- optional GNU LibreDWG `dwgread` (GPL-3.0-or-later) for DWG input

The bridge communicates over a bounded JSON request/response on stdin/stdout.
Complete extraction results are written as partitioned JSONL artifacts; only a
small manifest and bounded previews cross the connector HTTP boundary.

## Native geometry kernel

High-volume segment spatial indexing, governed straight/curve, curve/curve,
segment overlap, and block-footprint contact evaluation, LibreDWG stream
normalization, and bounded ASCII DXF structural
parsing run in the independent C++20 kernel under
`apps/connectors/native/cad-geometry-kernel`. The bridge communicates with it
through versioned binary protocols and CLI capabilities. The block-footprint
path uses `CADBFP01`/`CADBFR01` and enforces pair, index-cell, and per-instance
contact budgets. Curve topology uses `CADCVP01`/`CADCVR01`, with independent
straight/curve and curve/curve budgets. The DXF v3 parser validates section/EOF
structure, requires exactly one `ENTITIES` section, validates engineering header
values, writes a complete entity index, and emits bounded version, unit-system,
measurement-system, extent, entity-type, layer, handle, and tag-count evidence
into `drawings`. It also validates ACAD proxy class IDs and binary length
declarations; the `proxy_entities` table retains class ownership, binary byte
evidence, object references, raw-tag digests, and bounded virtualization status.
CMake exposes separate static modules for DXF parsing, STEP-SPF parsing/indexing,
STL, OBJ, PLY, and glTF/GLB mesh/point-cloud parsing and indexing, topology,
binary protocols, and stream normalization so native connectors link only the
capability boundary they own. The glTF module decodes sparse accessors and
`KHR_mesh_quantization`, and binds local external buffers/images into cache and
drawing identity.

Installed CMake packages expose `Foundry::cad_geometry_dxf`,
`Foundry::cad_geometry_step`, `Foundry::cad_geometry_mesh`,
`Foundry::cad_geometry_gltf`,
`Foundry::cad_geometry_topology`, `Foundry::cad_geometry_protocols`, and
`Foundry::cad_geometry_stream`. Consumers use `find_package(FoundryCadGeometry
1.2 CONFIG REQUIRED)` and link only the required target.

Set `CAD_NATIVE_GEOMETRY_KERNEL_PATH` to enable it. Once configured, execution
is fail-closed: native process, timeout, protocol, Binary-DXF canonicalization,
or structural validation failures are surfaced and
never silently downgraded to Python. Production additionally sets
`CAD_NATIVE_GEOMETRY_REQUIRED=1`, which rejects topology work if the executable
is missing. Python remains the reference implementation for parity testing and
development environments where the native path was never configured.

## Layout

- `bridge.py`: bounded process entrypoint only
- `cad/`: production code split into owned domain packages
- `tests/`: tests grouped by the same domain boundaries plus `integration`
- `goldens/`: versioned corpus expectations

The package maps are documented in `cad/README.md` and `tests/README.md`. New
runtime modules and tests must be placed in an owned subpackage; the
architecture suite rejects a return to root-level `cad_*.py` or `test_*.py`
files.

Example probe:

```powershell
$request = @{
  operation = "probe"
  sourceRoot = "C:\\drawings"
  artifactRoot = "C:\\foundry-cad-artifacts"
  dwgreadPath = "C:\\tools\\libredwg\\dwgread.exe"
} | ConvertTo-Json -Compress
$request | python bridge.py --json-rpc
```

Run all bridge tests from the repository root:

```powershell
.\.codex-runtime\cad-takeoff\python\Scripts\python.exe -m unittest discover -s apps\connectors\python\cad_bridge -t apps\connectors\python\cad_bridge -p "test_*.py"
```

Do not link LibreDWG into the proprietary platform process. It is executed as a
separate optional program. Distribution and deployment still require a GPL
compliance review and the corresponding source/license notices.
