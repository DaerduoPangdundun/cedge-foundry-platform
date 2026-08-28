# Query functions

Official contract implemented:

- TypeScript v1 `@Query({ apiName })`, TypeScript v2 exported
  `config.apiName`, and Python `@function(api_name=...)` declarations are
  discovered with language parsers during Code Repository builds.
- Query identity, compiled entrypoint, named export, runtime generation, and API
  name are stored in the digest-verified immutable build artifact.
- Publication fails closed for invalid API names, write-capable definitions,
  missing Ontology imports, runtime/source mismatches, and API-name collisions
  across imported Ontology scopes.
- Named TypeScript and Python exports execute exactly; a multi-query entrypoint
  requires an immutable `functionName` selection.
- `POST /api/v2/ontologies/:ontologySpaceId/queries/:apiName/execute` requires
  the caller's Logic permission, project access, tenant scope, and application
  restriction. It forces read-only execution and returns the latest published
  query value plus immutable run identity.
- `PlatformClient.executeOntologyQuery` and generated TypeScript/Python OSDK
  packages expose API-named query clients.
- Streaming query declarations use the separate `executeStreaming` gateway and
  generated typed `stream` clients; the buffered query route fails closed for
  streaming definitions.

Current verification:

- Query discovery and invalid/duplicate declaration tests: 4 passed.
- Query publication, imported-scope uniqueness, and immutable binding tests:
  6 passed.
- Query gateway route tests include buffered, streaming, and fail-closed route
  contracts.
- Named TypeScript/Python execution tests: passed.
- Platform SDK tests and build: passed.
- OSDK generator tests and build: 4 passed.
