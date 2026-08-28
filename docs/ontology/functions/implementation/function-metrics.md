# Function metrics

Status: **Verified**.

## Official contract

Function metrics provide:

1. near-real-time success and failure counts over 30 days;
2. p95 execution duration;
3. seven-day run history;
4. the ten official Function failure categories;
5. viewer-authorized access; and
6. embedding through Workshop's Observability Chart.

## Implementation

- Tenant- and project-scoped persisted Function executions are the only metric
  source; missing runs remain missing rather than synthesized.
- The monitoring API accepts bounded windows up to 30 days and returns run,
  completion, failure, p95, latest-run, and per-version summaries.
- Failed executions are classified as runtime, resource limit, user-facing,
  invalid input, invalid output, disallowed data loading, undeclared edited
  object type, structured, deployment, or consistent snapshot errors.
- Ontology Manager displays the aggregate metrics, all failure categories,
  version breakdowns, and seven-day run history.
- Workshop exposes a first-class Observability Chart widget. It binds a
  Function ID and reads the same 30-day monitoring API under the current
  Workshop project and signed-in viewer.

## Smoke evidence

- A focused monitoring test covers p95, time-window filtering, empty persisted
  data, version summaries, and every official failure category.
- Workshop model tests accept the Observability Chart as a persisted widget,
  and the repository TypeScript typecheck covers its API and inspector wiring.
- The monitoring route already enforces authenticated project read access.
