# TypeScript error types

TypeScript v1 immutable builds implement the official error-result contract:

- `FunctionsError<Name, Value = {}>` and unions of named errors;
- `FunctionsResult<Output, Error>`;
- `FunctionsResult.ok`, `FunctionsResult.err`, `isOk`, and `isErr`;
- automatic CPU timeout, wall timeout, out-of-memory, and runtime error
  variants; and
- typed Result responses through published Ontology queries and generated
  TypeScript OSDK clients.

Build discovery resolves local error aliases and unions from the declared
Function return type. It records custom names and portable value types in the
digest-verified artifact, carries them into the published Function definition,
and generates client unions containing both custom and infrastructure errors.
Primitive, object-literal, Ontology object, array, and ObjectSet value types are
preserved; unresolved repository-local types fail to `unknown` instead of
fabricating a schema.

Execution validates author-returned error names against the immutable
declaration. Synchronous CPU exhaustion is interrupted inside the Node VM,
while the parent worker enforces wall time. Runtime failures are classified and
returned as sanitized `err` values for Result-declaring Functions; internal
worker details are not exposed.

Focused verification covers source extraction, immutable publication metadata,
generated-client compilation, custom `ok`/`err` propagation, all four
infrastructure variants, CPU interruption, query-gateway transport, and type
guards.

Status: **Verified**.

Official reference:

- [TypeScript error types](https://www.palantir.com/docs/foundry/functions/typescript-error-types/)
