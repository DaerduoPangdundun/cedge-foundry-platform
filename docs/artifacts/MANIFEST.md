# Artifact Tracking Manifest

Generated screenshots, videos, extracted frames, document inspection traces,
local logs, and one-off output bundles should not be tracked in git. Keep them
in local artifact directories or external storage, and record only durable
evidence or reproduction notes in source-controlled docs.

## Local Artifact Directories

These directories are intentionally ignored:

- `movie/`: videos, extracted frame sheets, frame indexes, and ingest payloads.
- `outputs/`: screenshots, comparison reports, one-off generated documents, and
  local verification bundles.
- `artifacts/`: transient build, test, or export artifacts.
- `backups/`: local database dumps and restore checkpoints.
- `docs/**/rendered/`: generated previews for source documents.
- `tmp-*.png`: root-level verification screenshots.

## Cleanup Checkpoint

The July 2026 repository hygiene pass removed these generated files from the git
index while keeping local files on disk:

- `movie/`: 8253 tracked files before cleanup.
- `outputs/`: 1428 tracked files before cleanup.
- `apps/model-runtime-for-model-studio/__pycache__/`: 2 tracked Python cache
  files before cleanup.

## Preservation Rule

If an artifact becomes long-lived product evidence, move a small, reviewed copy
or a concise Markdown summary into `docs/`, `examples/fixtures/`, or another
source-owned location. Do not re-add bulk screenshots, videos, frame sheets, or
machine cache files to git.
