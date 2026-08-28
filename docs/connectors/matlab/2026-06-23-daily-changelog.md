# MATLAB Connector Changelog

## 2026-06-23

- Added the API-side MATLAB connector adapter under
  `apps/api/src/data_connection/connectors/matlab`.
- Registered MATLAB as a built-in Data Connection connector source with
  connector id `platform.matlab` and source type id `matlab-engine`.
- Added catalog metadata for MATLAB workspace variables, script discovery,
  simulation outputs, schema snapshot, preview, and dry-run sync.
- Downloaded and installed the MATLAB icon asset at
  `apps/foundry-web/public/assets/data-connection/matlab.png`.
- Updated Data Connection source-card and wizard coverage so MATLAB renders the
  icon asset like other connector cards.
- Added the MATLAB connector service under
  `apps/connectors/src/vendors/matlab`.
- Added the Python MATLAB bridge under
  `apps/connectors/python/matlab_bridge`.
- Added bridge support for scaffold mode, MATLAB Engine diagnostics,
  workspace discovery, variable preview, result artifact export, and dry-run
  sync artifacts.
- Added smoke helpers and scripts:
  `smoke:matlab:python-bridge`, `smoke:matlab:connector-service`,
  `smoke:matlab:e2e`, `smoke:matlab:api-e2e`,
  `matlab:bridge:setup`, and `matlab:connector:start`.
- Added connector package exports for MATLAB service startup and smoke entry
  points.
- Added MATLAB plugin descriptor
  `apps/api/src/plugins/matlab_connector.ts`.
- Added documented plugin registry example
  `docs/connectors/matlab/platform-plugin-registry.example.json`.
- Added core runtime coverage proving the MATLAB plugin adapter replaces the
  built-in MATLAB scaffold without duplicate connector registry gaps.
- Added strict sync-id handling so unknown MATLAB sync ids return
  `matlab.sync.unknown_sync_id` instead of silently running as result snapshots.
- Hardened TypeScript service dispatch so invalid Python bridge responses
  return `ok: false`.
- Hardened `testConnection` fallback so bridge failures report
  `status: blocked`.
- Added bidirectional MATLAB workspace writeback through `writeBackRecords`.
  Dry-run writes plan updates to `workspace:<variableName>`; live writes require
  the Python bridge, a connected MATLAB Engine session, and
  `MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION=true`.
- Added Python bridge live writeback export so completed workspace writes also
  appear as result artifacts readable through `results:`.
- Expanded connector service bridge coverage so a workspace writeback can be
  followed by a `results:` preview of the exported writeback artifact.
- Expanded `smoke:matlab:api-e2e` to verify both the successful dry-run sync
  path and the expected unknown-sync-id failure path.
- Added opt-in `smoke:matlab:api-e2e -- --live-writeback` support for real
  MATLAB sessions so the smoke can prove live workspace writeback followed by
  `results:` readback without changing the default scaffold gate.
- Added controlled MATLAB `matrix_svd_summary` computation support through
  writeback records and an opt-in `--complex-compute` smoke that sends a matrix
  into MATLAB, computes a workspace result, and reads the exported artifact
  through `results:`.
- Added `linear_system_solve` to the controlled-computation whitelist and
  expanded `--complex-compute` to verify a second MATLAB solve/result readback
  path.
- Added the `computations:` object ref so API, connector service, and Python
  bridge previews can discover supported controlled computations and their
  input/output contracts.
- Updated MATLAB connector catalog metadata and governance policy to expose
  controlled computation and governed writeback instead of the earlier read-only
  scaffold wording.
- Added `--session <name>` support to MATLAB smoke helpers so API e2e smoke and
  the connector stack can attach to a shared MATLAB Desktop session.
- Added the `check:matlab` verification gate for the MATLAB API adapter,
  connector service, Python bridge, API smoke, root typecheck, and diff
  whitespace checks.
- Added repository hygiene rules for Python cache files, local bridge virtual
  environments, and local MATLAB bridge artifact roots.
- Added the MATLAB connector runbook at `docs/connectors/matlab/README.md`.
- Added the MATLAB connector to the root documentation connector index.
