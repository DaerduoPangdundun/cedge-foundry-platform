# Custom aliases

Implemented contract:

- Repository `aliases.json` stores versioned custom alias keys and string
  values, with optional descriptions and installer presets.
- Alias keys are portable identifiers and must be unique across the repository.
- Immutable build artifacts include the normalized alias manifest.
- TypeScript v2 resolves values through `Aliases.custom(key)` from
  `@osdk/functions`; Python artifacts generate `functions.aliases.custom`.
- Unknown aliases fail at runtime instead of returning fabricated values.
- The Resource imports `Platform SDK` tab is exposed only for detected
  TypeScript v2 and Python repositories. It supports creating, editing,
  renaming, describing, presetting, and deleting custom aliases.
- Alias updates use optimistic concurrency against `aliases.json`; a stale
  editor cannot overwrite newer alias configuration.

Minimal verification:

- A compiled TypeScript v2 artifact resolved an immutable custom alias through
  the isolated worker.
- Focused parsing/catalog tests cover normalized values, presets, duplicate-key
  rejection, and the create/edit/remove lifecycle.
- API TypeScript checking and the full web production build passed.

Still required for full official parity:

- Marketplace input descriptions, preset selection, and installation-time
  overrides.
- Browser alias-authoring, publication, and installation proof.

Official reference:

- [Custom aliases](https://www.palantir.com/docs/foundry/functions/custom-aliases/)
