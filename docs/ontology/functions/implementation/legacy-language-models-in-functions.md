# Legacy language models in functions

## Current implementation

- Builds generate the compatibility module
  `@foundry/models-api/language-models`.
- Legacy `createChatCompletion`, `createChatVisionCompletion`, and
  `createEmbeddings` calls translate to the same governed model broker used by
  current Function APIs.
- No legacy provider credential or unrestricted network path is reintroduced.
- A real compiled legacy chat-completion smoke test passes.
- Network-disabled child/container execution and a real warm Node Docker
  replica use the governed broker transport.

## Remaining

- Complete legacy model-name catalog and response-shape parity.
- Migration diagnostics and browser invocation proof.
