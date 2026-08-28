# Optimize performance

Status: **Verified**.

## Official contract

The official page requires:

1. compute-cost visibility, including the fixed four compute-second overhead;
2. a Function Performance tab with an operation waterfall;
3. input-efficiency guidance favoring ObjectSets over eager object loads;
4. backend filtering, aggregation, and bulk operations;
5. parallel independent calls without claiming reduced consumption;
6. efficient link traversal, paginated bulk edits, and derived-column guidance.

## Implementation

- Ontology Manager exposes **Performance** as a first-class Function detail
  tab.
- The tab reads tenant/project-authorized persisted Function runs. No run means
  no synthesized waterfall.
- Root, block, model, tool, source, and Ontology spans are placed on a
  millisecond waterfall relative to the persisted root execution span.
- Fixed four compute-second overhead is shown separately from measured elapsed
  execution time and observed external-call counts. Parallelization is
  explicitly described as a latency optimization, not a consumption discount.
- Function signatures are graded using the official ordering: ObjectSet,
  object array, then single object. Guidance is derived from the signature and
  captured operation spans.
- Governed Object aggregation performs filtering/grouping/reduction in the
  backend with bounded buckets. Python iteration/paging and TypeScript
  serverless/deployed paths retain their existing hard limits.
- Runtime configuration exposes bounded timeout and memory controls, while
  deployed workers retain warm, artifact-pinned Node and Python replicas.

## Smoke evidence

- The performance model test proves fixed overhead, measured duration,
  external-call accounting, waterfall offsets/widths, official operation
  labels, input guidance, and the no-fabricated-run state.
- The full repository TypeScript typecheck covers the new navigation, panel,
  telemetry model, localized labels, and runtime types.

Official reference:

- [Optimize performance](https://www.palantir.com/docs/foundry/functions/optimize-performance/)
