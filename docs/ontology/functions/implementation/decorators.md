# Decorators

Status: **Verified**.

Implemented TypeScript v1 decorator contract:

- Build discovery inspects exported classes and publishes only public methods
  carrying exactly one of `@Function()`, `@OntologyEditFunction()`, or
  `@Query({ apiName })`.
- Private and protected decorated methods fail publication; undecorated helper
  methods remain private to the repository.
- A method cannot combine `@Query` and `@Function` or otherwise declare multiple
  publication decorators.
- `@Edits(ObjectType)` object provenance is captured on Ontology edit Function
  metadata.
- Immutable identity is the official `ClassName.methodName` pair plus compiled
  entrypoint and artifact digest.
- The immutable build artifact stores generic, Ontology edit, and query Function
  exports separately from source files.
- The built-in `@foundry/functions-api` runtime provides the decorators in
  isolated child and container execution.
- Local and cross-file `index.ts` named/star re-exports are resolved to the
  public compiled entrypoint. The isolated child runtime loads only relative
  JavaScript modules present in the verified immutable artifact.
- When `@Edits` is omitted, build discovery derives edited object-type
  provenance from typed parameters and `Objects.create()` calls.

Minimal verification discovered all three official decorator kinds, ignored an
undecorated helper, inferred edit provenance, persisted the Function manifest,
and executed a real compiled decorated class method through an `index.ts`
cross-file re-export by exact `ClassName.methodName`.

Official reference:

- [Decorators](https://www.palantir.com/docs/foundry/functions/decorators/)
