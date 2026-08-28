# Open-source CAD Data Connection

The CAD connector is a read-only heavy Data Connection for DWG, DXF, IFC, STEP, STP, and STL project
drawings. It keeps parsing outside the API process and materializes normalized,
versioned tables for later takeoff Logic and Ontology workflows.

## Runtime layout

```text
Foundry API thin adapter
  -> connector-service HTTP protocol
  -> TypeScript CAD connector service
  -> isolated Python JSON process
     -> ezdxf 1.4.4 for ASCII DXF and governed Binary DXF -> ASCII canonicalization
     -> GNU LibreDWG dwgread external process for DWG -> DXF
     -> C++20 modular kernel for topology, bounded-memory DXF stream normalization,
        v3 structural/header/proxy DXF scanning, a v2 binary entity directory,
        and streaming ISO-10303-21 STEP-SPF structural/entity indexing
        plus binary/ASCII STL facet geometry indexing
  -> partitioned JSONL + manifest + normalized DXF artifacts
```

The source root is constrained and symlinks are not followed during discovery.
Absolute source paths are not embedded in object refs. Source files are never
overwritten. Full extraction output does not travel through the connector JSON
response; `runSync` returns a bounded manifest table with artifact URI, byte
size, SHA-256, and row counts.

## Normalized tables

- `drawings`: source identity, SHA-256, format/version, units, extents and counts;
  C++ v2 evidence independently parses `$INSUNITS`, `$MEASUREMENT`, `$EXTMIN`,
  `$EXTMAX`, and enforces exactly one `ENTITIES` section
- `layers`: visual and state properties
- `blocks`: definitions, flags, XREF state and entity counts
- `entities`: stable identity, source handle, layer, geometry JSON, bounds,
  length/area hints, text and geometry fingerprint
- `native_entity_index`: C++-parsed raw entity ordinal, exact source byte range,
  section/block container, type, handle/owner, layer, and tag count, bound to the
  source scan by size and SHA-256 and backed by an O(1) random-access directory
- `proxy_entities`: ACAD proxy class identity, owning application/C++ class,
  capability flags, declared and observed graphics/entity-data bytes, object
  references, original DWG/data formats, bounded virtual-geometry decode status,
 - `exchange_entities`: IFC/STEP instance IDs, entity types, exact source byte
  ranges, reference counts, nesting depth, and statement hashes.
- `exchange_entity_references`: resolved IFC/STEP source-to-target instance edges
  with stable per-source reference ordinals; dangling targets fail extraction.
- `mesh_facets`: STL triangle coordinates, source byte ranges, area, attribute
  bytes, degeneracy status, and supplied-normal consistency evidence.
  raw-tag digest, and a machine-readable completeness gate
- `texts`: TEXT/MTEXT/ATTRIB/ATTDEF plus embedded MULTILEADER content and placement
- `dimensions`: measurement, type, definition points and overrides
- `inserts`: block placement, scale, rotation, array shape and attributes
- `xrefs`: referenced drawing definitions and source paths

Derived evidence tables include `semantic_profile`, `spatial_evidence`,
`topology_evidence`, `quantity_primitives`, `quantity_coverage`,
`takeoff_summary`, typed annotation/leader evidence, spaces, walls, raster
references, governed `raster_texts`, door/window `openings` plus bounded
`opening_types` schedules, and the chunked canonical scene. Opening instances
exclude block-definition templates, retain INSERT-array multiplicity, and
require a linked tag or a door/window layer role; block names alone never
promote arbitrary INSERTs. Dimensions are explicitly reported as axis-aligned
insert extents and retain their tag evidence source for engineering review. Raster OCR
is optional and ezdxf-only: referenced image files must resolve inside the
configured `sourceRoot`; unavailable OCR runtimes are reported as degraded
evaluation diagnostics rather than silently opening arbitrary host paths.

Native SDK installation exports a versioned `FoundryCadGeometry` CMake package
with `Foundry::cad_geometry_dxf`, `Foundry::cad_geometry_topology`,
`Foundry::cad_geometry_protocols`, and `Foundry::cad_geometry_stream` targets.
This keeps future CAD connectors from linking the full service executable or
duplicating native source ownership.

Quantity method v4 expands INSERT definitions recursively. It composes every
nested XY scale and rotation as a 2x2 affine transform, multiplies array
multiplicity, applies layer-0 inheritance at each nesting boundary, and emits a
count primitive for each nested block instance. First-level definition geometry
remains entity-addressable. Deeper length/area primitives are summed into
deterministic rollups keyed by root instance, container, layer, entity type,
definition, metric and calculation; the rollup evidence retains bounded source
entity IDs, definition paths, source-primitive count and depth range.

`quantity_coverage` separates computed source primitives from emitted rows and
reports maximum/reached depth, missing definitions, cycles, definition
truncation, insert-reference budget, source-primitive budget and output-row
budget. A quantity result is complete only when all corresponding exhausted or
truncated indicators are false and no definition, cycle, or unsupported affine
geometry gap remains. `quantityExpansionComplete` is the machine-readable gate;
`quantityIncompleteReasonsJson` names every failed condition. Block templates
are never counted directly. Specification takeoff v3 preserves governed count
multiplicity, so an annotated 2x3 INSERT array contributes six items rather than
one quantity row.

Geometry is intentionally kept in Dataset-style JSONL artifacts. High-volume
LINE/POLYLINE rows should not be promoted one-for-one into Ontology objects.
The native directory follows `CADDXI02` / `native-dxf-entity-index.v2`; Python
validates every record, section/type/layer distribution, byte count, and the
scan/index cross-field contract before any governed row is emitted. Binary DXF
sources are never edited: ezdxf atomically materializes a parser-version-bound
ASCII canonical form, which then passes the same native v2 scan and index gate.

## Install and run

The installer defaults to plan mode:

```powershell
powershell -ExecutionPolicy Bypass -File tools/integrations/cad-takeoff/install_open_source_cad_runtime.ps1
powershell -ExecutionPolicy Bypass -File tools/integrations/cad-takeoff/install_open_source_cad_runtime.ps1 -Apply
powershell -ExecutionPolicy Bypass -File tools/integrations/cad-takeoff/start_cad_connector_supervised.ps1
```

Configure the API process with the printed connector service URL:

```text
CAD_CONNECTOR_SERVICE_URL=http://127.0.0.1:<port>
```

Optional shared-secret authentication: set the same value on both sides and
every request without it is rejected with HTTP 401.

```text
CAD_CONNECTOR_SERVICE_TOKEN=<secret>   # API process and connector service
```

Enable the plugin using `platform-plugin-registry.example.json`, adjusted for
the active registry rather than replacing unrelated plugin entries.

## Scale-out rollout

The connector is batch-ready end to end. Recommended sequence for onboarding a
new corpus or project at scale:

1. **Connector-side capacity matrix** (no platform writes; verifies discovery,
   schema, preview, deterministic extraction, artifact hashes, optional summary
   syncs, resumable state, JSON reports):

   ```powershell
   npm run smoke:cad-takeoff:scale-matrix -- --concurrency 4 --repeat --with-summary --resume
   # attach to an already-running service instead of spawning one:
   $env:CAD_SCALE_SERVICE_URL="http://127.0.0.1:62239"; npm run smoke:cad-takeoff:scale-matrix
   ```

2. **Platform-side governed ingestion** (plans/runs `sync-cad-takeoff-summary`
   per drawing through the authenticated API, verifies single-artifact contract,
   healthy mirrors, row parity, resumable, JSON report):

   ```powershell
   npm run engineering-cost:cad:summary-all            # dry run by default
   npm run engineering-cost:cad:summary-all -- --apply --include "8.3" --limit 20 --concurrency 2
   ```

   Authentication uses the shared session helper: set `PLATFORM_API_KEY` for a
   service-account key session (recommended for unattended batches), or provide
   `PLATFORM_AUTH_DEV_ADMIN_PASSWORD` matching the deployed instance for an
   interactive admin session. A `401 invalid username or password` means the
   configured password no longer matches the persisted admin account.

3. **Single-drawing verification** stays available via
   `npm run engineering-cost:cad:summary -- --drawing <relative/path.dxf>`.

Multi-project onboarding checklist:

- Point `CAD_CONNECTOR_SOURCE_ROOT` at the new approved drawing root (or pass
  `--source-root`); discovery never follows symlinks and stays inside the root.
- Parameterize project targeting through `ENGINEERING_COST_PROJECT_ID` and
  `ENGINEERING_COST_CAD_SOURCE_ID`; defaults keep the original fixture project.
- Copy the mapping-blueprint drafts from the fixture project folder and adjust
  include/exclude layer rules per drawing convention before deploying pipelines;
  unmatched layers land in the review gate by design.
- For LAN or container deployments use HTTPS in front of the connector service
  (the transport refuses plaintext HTTP except loopback) plus
  `CAD_CONNECTOR_SERVICE_TOKEN`.
- Scale limits today: platform batches use bounded per-drawing concurrency
  (default 2, hard cap 8), failure isolation, and size/mtime-aware resume state;
  the 200-row preview cap, bounded discovery, and manual sync mode remain.

Agent-facing evidence now includes `scene_manifest` (drawing scene integrity
metadata) in the `agent.cad` query whitelist. Binary `scene_chunks` rows stay
connector/dataset-only and are intentionally not LLM-queryable.

## License and reliability boundary

- ezdxf is MIT licensed.
- GNU LibreDWG is GPL-3.0-or-later and runs as a separate optional executable.
- Distributing a runtime bundle that contains LibreDWG still requires GPL
  notices, corresponding source availability, and legal/compliance approval.
- LibreDWG may skip advanced R2010+ or custom/proxy entities. The connector
  retains parser diagnostics plus class/byte/reference evidence in
  `proxy_entities`, and rejects any DWG that cannot
  become canonical readable DXF; it does not substitute a weaker backend.

This first connector is therefore production-shaped but remains experimental
until the golden drawing corpus proves entity, text, block, unit, XREF and
quantity invariants across representative projects.

## Reliability posture

- **Crash-safe service boundary**: a failed or aborted request (oversized
  body, client disconnect) never takes down the connector service process.
- **Deep `/health`**: by default the health endpoint runs a cached (30 s TTL)
  runtime probe — ezdxf importability, `dwgread` availability/version, and
  artifact-root writability — instead of a static contract check. Set
  `CAD_CONNECTOR_HEALTH_PROBE_DISABLED=1` for liveness-only mode.
- **C++ scale path**: independently linkable DXF, topology, protocol, and stream
  modules handle high-volume segment
  topology, exact straight/curve and curve/curve intersection candidates,
  transformed block-footprint contact analysis, LibreDWG CRCRLF normalization,
  and ASCII DXF v3 structural/header/proxy parsing plus complete entity indexing in
  bounded 1 MiB streaming chunks. The parser records header version, section,
  entity-type, layer, handle, group-pair, proxy-class and proxy-byte evidence in
  each `drawings` row;
  malformed input fails closed, while Binary DXF is first canonicalized into a
  source-hash-bound ASCII artifact and then passes the identical v2 gate. When
  `CAD_NATIVE_GEOMETRY_REQUIRED=1`, a missing capability or protocol mismatch
  blocks readiness instead of claiming production-scale operation.
- **Bounded bridge concurrency**: at most
  `CAD_CONNECTOR_MAX_CONCURRENT_BRIDGES` (default 3) live interpreter
  processes; extra requests queue FIFO so concurrent previews of large DWGs
  cannot exhaust workstation memory.
- **No orphaned LibreDWG processes**: the python-side `dwgread` timeout fires
  before the TS kill switch (5 s margin), so conversions unwind gracefully and
  clean their temp files.
- **Transient file-lock tolerance**: artifact publication (`JSONL`, manifest,
  normalized DXF cache) retries `os.replace` on Windows AV/backup locks
  (WinError 5/32) with short backoff; manifests are fsynced before rename.
- **Fault-tolerant discovery**: unreadable directories/files are skipped and
  reported as `cad.discovery.entry_failed` warnings; ordering is UTF-8 byte
  order (locale-independent); walk depth is capped at 32 levels.
- **Deadline everywhere**: API-side JSON responses now enforce an inactivity
  timeout on the body phase (previously only headers were deadline-guarded).
- **Validated DWG conversion cache**: normalized DXF output is verified with a
  full ezdxf (then `ezdxf.recover`) read-back before it enters the cache and is
  structurally scanned by the native DXF tag parser, and stored as `<sha>.v5.dxf`;
  poisoned, truncated, and legacy conversion output
  is rejected rather than routed through a degraded document backend.
- **Transient source-lock tolerance**: opening drawings and hashing sources
  retries through brief AutoCAD/AV exclusive locks, and one ezdxf load retry
  runs before the canonical DXF repair reader; no alternate document backend
  is available.
- **Spawn-transient retry**: bridge invocations that fail to start due to
  resource exhaustion (`EAGAIN`/`EMFILE`/`ENFILE`) are retried once after a
  short delay; config errors and extraction failures are never masked.
- **Case-safe containment on Windows**: artifact-root and source-root escape
  checks compare paths case-insensitively on win32 (Python canonicalizes path
  casing via `Path.resolve()`, Node does not).
- **Batch-runner state locks**: scale-matrix and platform summary batches take
  an O_EXCL state lock with dead-pid/expiry takeover so concurrent runs cannot
  erase each other's resume progress.
- **Honest cursors**: snapshots for blocked syncs no longer fabricate a
  plausible-looking `sourceCursor` from `finishedAt`.
- **Supervised availability**: `start_cad_connector_supervised.ps1` restarts
  the service with exponential backoff (health-check driven; gives up after 5
  consecutive never-healthy exits so broken configs do not restart-storm).
- **Disk-pressure guard**: the deep health probe reports artifact-volume free
  bytes and fails health below `CAD_CONNECTOR_MIN_FREE_BYTES` (default 512 MiB);
  stale conversion `.tmp` files older than 24h are swept at startup.
- **Predictive timeout advisory**: `planSync` warns (`cad.timeout.predicted_exceeded`)
  when a drawing's size will likely exceed `CAD_CONNECTOR_TIMEOUT_MS`, instead
  of failing opaquely mid-run.
- **Idempotent transport retry**: read-only dispatches retry once on transient
  socket errors; `runSync` is never retried.
- **Mid-stream failure isolation**: a crash inside artifact streaming travels
  as an in-band `sync_stream_error` frame and never takes down the service.
