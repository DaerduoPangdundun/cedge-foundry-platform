# Source aliases

Implemented contract:

- Repository source aliases bind a portable key to a Data Connection source
  RID.
- Every source alias must reference a source imported by RID in
  `resources.json`; publication otherwise fails closed.
- The normalized mapping is embedded in the immutable artifact.
- TypeScript v2 resolves `Aliases.source(key).rid`; Python artifacts generate
  `functions.aliases.source(key).rid`.
- Alias keys are unique across custom, model, and source aliases.

Minimal verification:

- Focused tests reject an unimported source and duplicate repository keys.
- A compiled TypeScript v2 artifact resolved an imported source alias in the
  isolated worker.

Still required for full official parity:

- Preconfigured source HTTP clients, certificates, secrets, OAuth session
  credentials, and governed egress.
- Marketplace installation-time source remapping and browser proof.

Official reference:

- [Source aliases](https://www.palantir.com/docs/foundry/functions/source-aliases/)

Data Connection enforcement:

- Every imported source is resolved against the active tenant registry.
- The source must be ready, advertise `use_in_code`, enable exports and Code
  Repository import, expose HTTPS, and declare a complete certificate chain.
- The immutable source import manifest stores only identity, endpoint,
  authentication mode, and permitted secret names; secret values are never
  embedded in build artifacts.
