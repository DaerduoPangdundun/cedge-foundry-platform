# Language models in TypeScript v2 and Python functions

## Official contract

TypeScript v2 uses `openai`, model aliases, and
`@osdk/language-models`. Python uses `openai`, model aliases, and
`foundry_sdk.v2.language_models`. Platform-managed tokens, base URLs, and HTTP
transports must be used instead of provider credentials embedded in code.

## Current implementation

- TypeScript v2 artifacts generate the official OpenAI-compatible and
  `@osdk/language-models` modules.
- Model aliases remain immutable RID bindings in the build artifact.
- The isolated worker sends chat-completion and embedding requests to a parent
  model broker.
- The broker resolves the model through tenant-scoped AIP Control and the Model
  Resource Registry, enforces model access, resolves the calling principal's
  Secret Store credential, and calls the configured provider.
- Function code receives completion/embedding payloads, never the provider
  secret or mutable provider endpoint.
- Python artifacts generate the official imports and model-alias surface;
  network-disabled Python containers use the stdin/stdout model broker.
- Network-disabled Node containers use a stdin/stdout broker; a missing broker
  fails closed.
- Warm Node and Python replicas call the same governed model broker through an
  authenticated platform callback. Model IDs must be immutable aliases in the
  exact deployed artifact; arbitrary model IDs fail closed.

## Smoke evidence

- Real compiled TypeScript v2 OpenAI-compatible completion call: passed.
- Digest-pinned, network-disabled Node container model call: passed.
- Digest-pinned, network-disabled Python container OpenAI-compatible call:
  passed.
- Real warm Node and Python Docker replica model callbacks: passed.
- The same broker also handles current TypeScript v1 and legacy clients.
- API TypeScript typecheck: passed.

## Remaining

- Full streaming/tool-call usage.
- Vision/audio content parity and usage accounting.
- Model Catalog alias availability validation and browser proof.
