# Create a custom aggregation

Status: **Verified**.

## Official contract

TypeScript v1 Functions create custom aggregations by:

1. loading an imported object type through `Objects.search()`;
2. grouping with property expressions such as `topValues()`;
3. optionally segmenting temporal values with `byMonths()`;
4. applying a reducer such as `sum()`; and
5. returning a manipulated `{ buckets }` aggregation.

## Implementation

- Generated `@foundry/ontology-api` bindings expose imported object types
  through singular and plural `Objects.search()` accessors.
- Imported properties provide `topValues()`, `exactValues()`, `byMonth()`, and
  `byMonths()` aggregation expressions.
- `groupBy().segmentBy().sum()` sends only immutable object/property IDs and a
  bounded bucket limit to the governed Object aggregation service.
- Both the platform callback and serverless parent broker revalidate the
  Function build ID, artifact digest, imported object type, imported grouping
  properties, imported metric property, reducer, and tenant/principal scope.
- Backend aggregation buckets are converted to the official nested
  `{ key, value }` author-facing representation before Function code
  manipulates or returns them.

## Smoke evidence

- A digest-pinned, network-disabled Node container grouped imported employees
  by brand, segmented by capacity, summed capacity, and returned the expected
  nested buckets.
- A real warm Node Docker replica used the official
  `Objects.search().expenses().groupBy().segmentBy().sum()` shape and appended
  a projected range bucket.
- The authenticated callback rejects mismatched Function/artifact/import
  identity.
- Repository TypeScript typecheck passes.
