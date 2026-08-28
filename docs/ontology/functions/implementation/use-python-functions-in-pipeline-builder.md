# Use Python functions in Pipeline Builder

## Official contract

Published Python Functions can be imported as Pipeline Builder UDF transforms.
They execute as dynamically scaled Python sidecar containers, do not require a
deployed Function, accept column/parameter bindings, and support preview.
External sources used by the Function must explicitly allow pipeline imports.

## Current implementation

- Stable/beta Python Functions publish an immutable Pipeline UDF descriptor.
- Publication requires the exact successful build ID, artifact SHA-256,
  entrypoint, and Python export recorded by the published Function version.
- Streaming and unsupported non-column value types fail closed.
- Imported Data Connection sources must set
  `codeImport.allowPipelineImport`; missing tenant registry state or an
  ineligible source blocks publication.
- The transform contract maps each Function input to either a dataset column or
  a constant parameter and maps each Function output to a named output column.
- Preview creates row-wise, digest-pinned execution requests and returns
  original plus generated columns.
- Sidecar metadata explicitly records dynamic scaling and
  `deployedFunctionRequired: false`.

## Smoke evidence

- Immutable publication and pipeline-source eligibility: passed.
- Two-row column/parameter binding and sidecar handoff: passed.
- API TypeScript typecheck: passed.

## Remaining

- Pipeline graph import/search and transform-picker API/UI.
- Partition-level batching, sidecar lifecycle, backpressure, retry, and
  cancellation wiring to the deployed worker service.
- Materialized pipeline output and browser preview proof.
- Executable external-source broker transport inside the Python sidecar.
