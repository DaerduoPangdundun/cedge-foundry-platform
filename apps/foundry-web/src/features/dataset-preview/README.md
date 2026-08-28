# Dataset Preview

Dataset Preview is an independent product surface. Its information architecture follows Palantir's current Dataset Preview model: a dataset header, About/Columns/Schedules information views, Preview/History/Details/Health/Compare main views, and downstream Analyze/Build actions.

Official reference: <https://www.palantir.com/docs/foundry/dataset-preview/overview>

## Module boundaries

- `app/`: product composition and context actions only.
- `controllers/`: async orchestration and UI-facing resource state.
- `clients/`: Dataset Preview transport calls.
- `domain/`: source-neutral parsing, profiling, comparison, and selection rules.
- `surfaces/`: independently testable information, tab, and table UI.
- `integrations/`: explicit outbound handoffs to Agent Studio, Ontology, and SQL Studio.
- `routing/`: URL state owned by Dataset Preview.
- `shared/`: presentation-only helpers.
- `styles/`: the product stylesheet entry and layout/control styles.

There are intentionally no root barrels or legacy root modules. Callers import the owning layer directly.

## Evidence boundaries

- History renders persisted Data Connection sync runs; current metadata is never converted into synthetic history.
- Health describes only checks supported by the loaded preview and resource evidence. It does not claim monitoring-rule coverage.
- Row comparison runs only when a compatible schema and verifiable stable row identity are available; otherwise only schema and row-count differences are shown.
- Unsupported actions stay disabled until an authoritative backend capability exists.
