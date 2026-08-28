# TypeScript v1 Ontology edits

Implemented runtime contract:

- Published `@OntologyEditFunction()` methods are identified from immutable
  decorator metadata and must return `void`.
- Generated `@foundry/ontology-api` bindings expose `Objects.create()` for
  imported object types.
- Created objects, property changes, object deletion, and link
  `add`/`set`/`remove` operations are captured invocation-locally.
- Multiple property assignments collapse into one create or update edit.
- Existing serialized Ontology object arguments are wrapped so property
  assignments and `.delete()` produce edits without writing inside the worker.
- The worker returns `{ version: "1", edits }`, which is consumed by the
  existing governed Action edit-plan path for authorization, approval,
  idempotency, and atomic application.

Minimal verification:

- A decorated TypeScript v1 Function imported `Employee` and `Objects`, created
  an employee, assigned a property, and returned one collapsed create edit.
- The same immutable artifact passed in both the isolated child runtime and a
  digest-pinned, network-disabled Node 22 container.
- API TypeScript checking passes.

Still required for full official parity:

- `Objects.search()` and edit-aware materialization through the governed
  Ontology read binding.
- Clearing pre-existing links when their prior target was not materialized.
- Full positional object-parameter hydration and browser Action execution
  proof.

Official reference:

- [Ontology edits](https://www.palantir.com/docs/foundry/functions/api-ontology-edits/)
