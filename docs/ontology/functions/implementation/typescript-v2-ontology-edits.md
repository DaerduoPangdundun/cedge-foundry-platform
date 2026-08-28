# Ontology edits

Implemented TypeScript v2 edit contract:

- The built-in `@osdk/functions` runtime exposes `createEditBatch`.
- Batches support object create, update, and delete plus link create and delete.
- Edit IDs are deterministic within one invocation and the batch returns a
  detached snapshot from `getEdits()`.
- No Ontology mutation occurs inside the Function worker.
- Isolated execution normalizes the returned edit array into the existing
  immutable `ActionFunctionOntologyEditPlan` version `1` contract.
- The governed Function-backed Action executor then validates Function version,
  object provenance, edit shape, unique edit IDs, Action permissions,
  idempotency, approval, and authoritative created-object identities before an
  applier can commit anything.

Minimal verification compiled and executed a real TypeScript v2 repository,
staged an object update, and proved that isolated execution produced the exact
governed Action edit plan without writing during Function execution.

Remaining official parity:

- Generated OSDK object/interface compile-time types.
- Interface creates/updates/deletes and struct-property edit helpers.
- Complete generated link helper ergonomics.

This regular edit-batch contract is intentionally distinct from the official
beta **Staged writes** lifecycle, which requires atomic read-after-write and
does not require returning edits.

Official reference:

- [Ontology edits](https://www.palantir.com/docs/foundry/functions/typescript-v2-ontology-edits/)
