# Stub object searches and aggregations

Status: **Verified**.

## Official contract

The official page requires:

1. deterministic ObjectSet filter expressions;
2. `whenObjectSet(expression).thenReturn(value)` for aggregation results;
3. stubbed ordered/taken object searches;
4. multiple independently stubbed ObjectSets distinguished by seed objects.

## Implementation

- Generated Ontology bindings construct immutable ObjectSet expressions for
  filters, ordering, `takeAsync`, `all`, `count`, and `sum`, while preserving
  the existing backend custom-aggregation builder.
- Expression identity includes the imported object type, seed object type/key
  references, ordered operation chain, selectors, direction, and limits.
- `@foundry/functions-testing-lib` validates the expression and stores its
  canned result in the invocation-local test context.
- Awaiting an expression returns its exact canned scalar or a shallow copy of
  its canned object array, preserving stub-object identity and preventing any
  governed Object API call.
- Separate seed sets produce separate keys even when they use the same
  operations.

## Smoke evidence

A real immutable test artifact:

- stubbed a `sum` expression to return `55`;
- stubbed two ordered/taken searches over different Employee seed objects and
  received distinct results;
- compared independently constructed filter expressions for equality.

All three Jest-compatible tests passed.

Official reference:

- [Stub object searches and aggregations](https://www.palantir.com/docs/foundry/functions/unit-test-object-searches/)
