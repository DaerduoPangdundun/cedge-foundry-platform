# Python: Create a custom aggregation

Status: **Verified**.

## Official contract

Python Functions load governed Ontology aggregations through:

- `FoundryClient().ontology.objects.<Type>`;
- one or two `group_by(...)` dimensions;
- a reducer such as `sum(...)`;
- `compute()`;
- `OneDimensionalAggregation`, `TwoDimensionalAggregation`, or
  `ThreeDimensionalAggregation.from_osdk(...)`.

Authors can manipulate the returned `SingleBucket`, `NestedBucket`, and
`Range` values and return a new aggregation for Workshop charts.

## Implementation

- Generated `ontology_sdk` property expressions support `exact()`,
  `top_values()`, `by_month()`, and `by_months()`.
- The Python aggregation builder sends the object type, grouping dimensions,
  reducer, and property IDs to the governed `/api/objects/aggregate` endpoint
  using the invocation-scoped Platform credential.
- Generated `functions.api` provides generic-compatible `Range`,
  `SingleBucket`, `NestedBucket`, and one-, two-, and three-dimensional
  aggregation types.
- `from_osdk()` converts scalar, grouped, and segmented platform aggregation
  responses into the official author-facing bucket model.
- Aggregation return values serialize as ordinary governed Function output;
  no raw provider credential or direct database access is exposed.

## Smoke evidence

A real warm Python Docker replica:

1. grouped `Expense` by exact department;
2. segmented expense dates by month;
3. summed the amount property through `/api/objects/aggregate`;
4. converted the response with `ThreeDimensionalAggregation.from_osdk()`;
5. appended a projected `Range` bucket; and
6. returned the expected nested aggregation JSON.

The focused Docker smoke and repository TypeScript typecheck pass.

A digest-pinned, network-disabled serverless Python container also executed
the same governed two-dimensional aggregation through its parent broker.
