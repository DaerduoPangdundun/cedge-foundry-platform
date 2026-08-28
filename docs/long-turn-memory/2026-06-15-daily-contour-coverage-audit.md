# Long-Turn Memory Frame Coverage Audit

Generated: 2026-06-15T10:52:25.012Z

## Status

- Overall: pass
- Manifest frames: 2272 (221s-2492s source frame numbering)
- Ten-second groups: 228
- Contact sheets: 228
- Ingest payload documents: 228
- Vector evidence mode: any (present)
- Detailed implementation slice coverage: not required for this audit

## Evidence Inputs

- Manifest: `D:\foundry_platform\.platform\long-turn-memory\contour-frame-index\manifest.json`
- Ingest payload: `D:\foundry_platform\.platform\long-turn-memory\contour-frame-index\ingest-payload.json`
- Progress doc: `D:\foundry_platform\docs\project\2026-06-19-daily-current-progress.md`
- Tail contact sheet: `movie/contour_frame_sheets/contour_2491_2500.jpg` (41:31-41:40)

## Vector Group Coverage

Vector evidence mode is `any`: evidence present.

## Functional Slice Coverage

Detailed implementation slice coverage is not required for this audit.

This audit covers generated frame-group data and retrieval evidence rather than a frame-by-frame UI replica log.

## Tail Closure

- The tail frame group is included in the generated ingest payload; this audit does not require a UI tail handoff.
- Retrieval/vector evidence is checked through the configured vector evidence mode.
