# Cedge Foundry Platform public release notes

This repository is maintained as a standalone, source-available distribution.
See the [license](../LICENSE) and [Docker quick start](../README.md#fastest-start-complete-docker-stack).

## 2026-12-10

- PostgreSQL data sources can be tested from **Connection settings** without a
  manual approval request. Connection diagnostics report when the runtime has no
  active network route to the source.
- The shared package now exports reusable CAD modules for region and spline
  geometry, affine DXF transforms, DXF text, camera paths, model previews,
  profile and revolution schemas, and imported STEP frame decoding.
  Import these through the `@foundry-platform/shared/cad-*` package subpaths.

Build the shared package from the repository root with
`npm --prefix packages/shared run build`. The CAD test cases use synthetic
geometry and do not require external drawing files.
