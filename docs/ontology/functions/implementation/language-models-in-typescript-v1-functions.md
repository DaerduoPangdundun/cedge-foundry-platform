# Language models in TypeScript v1 functions

## Current implementation

- Builds generate `@foundry/languagemodelservice/models` symbols from immutable
  model bindings.
- `createChatCompletion`, `createChatVisionCompletion`, and
  `createEmbeddings` use the governed parent model broker.
- Results use the official `FunctionsResult` `ok`/`err` shape.
- Model access and credentials are resolved by AIP Control for the explicit
  tenant and calling actor.
- A real compiled TypeScript v1 completion smoke test passes.
- Network-disabled child/container execution and a real warm Node Docker
  replica use the governed broker transport.
- Resource Imports now lists enabled tenant-scoped Model Registry assets,
  derives collision-safe TypeScript symbols, persists exact model RIDs, and
  refreshes Code Assist with generated declarations after selection.

## Remaining

- Full vision and embeddings integration tests.
- Browser proof.
