# CAD runtime packages

The CAD bridge is grouped by ownership rather than file size:

- `application`: request orchestration and row routing
- `backend`: canonical ezdxf adapters
- `core`: dependency-light shared primitives
- `document`: loading, conversion, validation, audit, and governed paths
- `extraction`: durable artifacts, promotion, reuse, and caches
- `geometry`: backend-independent geometry algorithms
- `native`: strict protocol bridges to independently built C++ kernels
- `quantity`: primitive quantities, insert expansion, coverage, and summaries
- `raster`: governed image references and OCR
- `scene`: direct-display scene compilation and transport
- `schema`: versioned table contracts
- `semantics`: engineering meaning and evidence
- `topology`: connectivity and network analysis

`bridge.py` remains at the parent directory as the process entrypoint. Domain
packages must not import it.
