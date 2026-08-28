# Migrate from TypeScript v1 to TypeScript v2

Implemented migration contract:

- `GET /api/code/repos/:repoId/migrations/typescript-v2` provides an
  authenticated, project-scoped, read-only migration preview.
- Exported TypeScript v1 classes and `@Function`, `@Query`, and
  `@OntologyEditFunction` methods are discovered from the repository AST.
- Compatible scalar Functions receive deterministic standalone TypeScript v2
  default-export source, `@osdk/functions` primitive imports, and
  `Uuid.random()` to `randomUUID()` conversion.
- Query conversions retain an immutable API-name configuration.
- Ontology edits, `Objects` queries, class-helper calls, generic signatures,
  and temporal APIs are reported as explicit manual blockers. The migration
  service does not fabricate behavior-changing conversions.
- The response includes a source digest, output paths, per-Function issues,
  and generated/manual counts so a preview can be reviewed before any files
  are changed.

Minimal verification:

- A compatible decorated Function generated executable-style TypeScript v2
  source without legacy decorators.
- A v1 Ontology edit Function produced explicit blockers and no unsafe
  generated source.
- API TypeScript checking passes.

Still required for full official parity:

- A reviewed apply/commit workflow in the Code Repositories UI.
- Automated Ontology SDK query and edit-batch conversions.
- Temporal API conversions and full generated-source build acceptance.

Official reference:

- [Migrate from TypeScript v1 to TypeScript v2](https://www.palantir.com/docs/foundry/functions/typescript-v2-migration/)
