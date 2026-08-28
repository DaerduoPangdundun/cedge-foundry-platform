# Verify Ontology edits

Status: **Verified**.

## Official contract

The official page requires `verifyOntologyEditFunction()` from
`@foundry/functions-testing-lib` to verify:

1. created and multiply created objects;
2. property modifications;
3. object deletion;
4. added and removed links, including multiple links and created objects;
5. synchronous and asynchronous edit Functions;
6. chained assertions and strict `hasNoMoreEdits()`;
7. optional ignore flags for each extra edit category.

## Implementation

- The official testing package is generated into the immutable artifact when
  imported by test source.
- Verification snapshots the generated Ontology API edit state immediately
  before invocation and derives new edits, property changes to existing stubs,
  deletion of existing stubs, and link changes after invocation.
- Fluent assertions resolve generated object-type IDs, object primary keys,
  properties, link type/source/target references, and created objects by type.
- `hasNoMoreEdits()` rejects every unconsumed edit unless the corresponding
  official create/modify/delete/link/unlink ignore flag is explicitly enabled.
- Promises return an awaited verification object. Test edits remain local to
  the isolated test artifact and are never submitted to governed write paths.

## Smoke evidence

A real immutable Function test artifact executed five Jest-compatible tests
covering creation, property modification, link addition/removal, deletion, and
an asynchronous modification. All five passed with strict no-extra-edit
assertions.

Official reference:

- [Verify Ontology edits](https://www.palantir.com/docs/foundry/functions/unit-test-ontology-edits/)
