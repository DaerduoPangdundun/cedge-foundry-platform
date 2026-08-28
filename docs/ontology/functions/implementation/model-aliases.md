# Model aliases

Implemented contract:

- Repository model aliases bind a unique key to an immutable model RID.
- The model RID is embedded in the verified build artifact without embedding
  provider credentials.
- TypeScript v2 resolves `Aliases.model(key).rid`; Python artifacts generate
  `functions.aliases.model(key).rid`.
- Missing or duplicate aliases fail closed.

Minimal verification:

- A real compiled artifact resolved a model alias through the isolated
  TypeScript v2 worker.

Still required for full official parity:

- Model Catalog selection and tenant availability validation.
- Language-model client injection using the resolved RID.
- Marketplace target-environment availability checks and browser proof.

Official reference:

- [Model aliases](https://www.palantir.com/docs/foundry/functions/model-aliases/)
