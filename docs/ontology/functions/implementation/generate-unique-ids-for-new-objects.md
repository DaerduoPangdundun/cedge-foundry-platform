# Generate unique IDs for new objects

The TypeScript v1 build runtime provides the official
`@foundry/functions-utils` package surface and `Uuid.random()` implementation.
It uses the operating-system-backed Node cryptographic UUID generator and is
available in both isolated child execution and immutable container artifacts.

Minimal verification executed a compiled Function importing
`@foundry/functions-utils`, returned a generated ID, and proved the result is an
RFC 4122 version 4 UUID.

Official reference:

- [Generate unique IDs for new objects](https://www.palantir.com/docs/foundry/functions/edits-generate-id/)
