# Import object, interface, and link types

Implemented repository contract:

- TypeScript v1 builds resolve `resources.json` object and link RIDs against
  the current tenant-scoped Ontology registry.
- Project repository bindings contribute object, link, and interface imports,
  including interfaces which are not represented by a separate
  `resources.json` collection.
- Every imported type must have a real RID and valid API name. Missing,
  ambiguous, or unavailable imports fail the build closed.
- The build generates the official `@foundry/ontology-api` package inside the
  immutable artifact. Object, interface, link, property, primary-key,
  cardinality, and implementation metadata are bound to the artifact digest.
- The same generated bindings execute in isolated child workers and hardened
  containers; execution never resolves a newer Ontology definition implicitly.

Minimal verification:

- A resolver smoke covers object, link, and interface generation.
- A negative smoke proves an unknown RID blocks publication.
- A real TypeScript artifact imported `Employee` from
  `@foundry/ontology-api` and executed the exact immutable binding.
- API TypeScript checking passes after rebuilding the shared declarations.

Still required for full official parity:

- Multi-Ontology selection and overwrite behavior. The Resource Imports
  sidebar, search/cart workflow, generated declarations, and automatic Code
  Assist restart are implemented.
- Private-Ontology subpath packages such as
  `@foundry/ontology-api/<ontology-api-name>`.
- Browser proof for project import selection and generated-editor navigation.

Official reference:

- [Import object, interface, and link types](https://www.palantir.com/docs/foundry/functions/ontology-imports/)
