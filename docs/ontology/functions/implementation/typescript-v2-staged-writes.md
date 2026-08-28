# TypeScript v2 staged writes

Implemented Beta execution contract:

- Build discovery requires an async default export whose first parameter is
  `WriteableClient<T>` from `@osdk/functions/experimental`.
- `T` must declare explicit `Edits.Object` or `Edits.Link` entity types; the
  immutable build manifest records the edited types.
- The injected client supports object create, update, delete and many-to-many
  link/unlink operations.
- Creates and updates are visible through the same invocation's client before
  the Function returns.
- The Function may return an ordinary business value; staged edits are carried
  separately as a governed version-1 Ontology edit plan.
- Logic attaches the hidden edit plan for the existing Action validation,
  approval, idempotency, and atomic application path.
- A thrown Function never returns staged edits, so the Action path has nothing
  to commit or retry from the failed attempt.

Minimal verification:

- A real TypeScript v2 Function created an Employee, read it, updated it, read
  the updated value, returned that value, and emitted the two staged edits.
- The same immutable artifact passed in the isolated child worker and a
  digest-pinned, network-disabled Node 22 container.
- A Logic execution test proves the normal return value and hidden atomic edit
  plan coexist.

Still required for full official parity:

- Ontology search and aggregation overlays backed by the complete current
  snapshot plus staged edits.
- Nested staged-write Function, query, and AIP Logic calls sharing one session.
- One-to-many foreign-key semantics and interface-edit diagnostics.
- End-to-end Action commit/rollback and browser live-preview proof.

Official reference:

- [Staged writes](https://www.palantir.com/docs/foundry/functions/typescript-v2-staged-writes/)
