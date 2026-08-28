# Long-Turn Memory Frame Coverage Audit

Generated: 2026-06-14T20:38:38.238Z

## Status

- Overall: pass
- Manifest frames: 1238 (1s-1238s source frame numbering)
- Ten-second groups: 124 expected 124
- Contact sheets: 124 expected 124
- Ingest payload documents: 124 expected 124
- Vector import summary coverage: 124/124 groups
- Detailed implementation slice coverage: 0-1237s

## Evidence Inputs

- Manifest: `D:\foundry_platform\.platform\long-turn-memory\video-frame-index\manifest.json`
- Ingest payload: `D:\foundry_platform\.platform\long-turn-memory\video-frame-index\ingest-payload.json`
- Progress doc: `D:\foundry_platform\docs\project\2026-06-19-daily-current-progress.md`
- Tail contact sheet: `movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_123_1230-1237s.jpg` (20:30-20:37)

## Vector Group Coverage

All 124 frame groups have batch vector-import summary coverage.

## Functional Slice Coverage

Detailed implementation slices cover every second from 0s through 1237s.

Detailed implementation slices are expected to cover the full source video from the opening frame through the tail closure.

## Tail Closure

- The final 1230-1237s contact sheet is represented by the published-agent handoff panel rather than a static brand card.
- The tail group is included in `vector-120-123-summary.md` and `ingest-payload.json`.
