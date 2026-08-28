# Function interfaces

Implemented TypeScript v1 contract:

- `resources.json` imports a Function interface by immutable RID and version.
- A public exported class method may publish through an interface decorator
  such as `@ChatCompletion()` without a second `@Function()` decorator.
- The immutable build artifact records the interface RID, version, decorator,
  ordered input names, explicit output type, entrypoint, and function name.
- Interface implementations are executable through the same isolated
  positional-argument runtime as ordinary published Functions.
- Publication fails closed when the interface import is missing or ambiguous,
  when more than one interface decorator is present, or when the signature
  lacks named inputs or an explicit output type.
- `ChatCompletion` additionally enforces the official ordered `messages` and
  `params` input names.
- The Logic registry publishes `ChatCompletion` as a first-class platform
  Function-interface resource with an exact RID, version, decorator package,
  API package, inputs, output, errors, and value-type dependency list.
- Resource imports can select the registered interface and generate
  `@palantir/languagemodelservice/contracts` plus
  `@palantir/languagemodelservice/api` Code Assist declarations.
- Repository publication resolves the selected interface schema rather than
  inferring an implementation from the decorator name alone. The immutable
  implementation metadata is copied into the published Logic Function for
  downstream discovery.

Minimal verification:

- A real compiled `@ChatCompletion()` TypeScript v1 class was published with
  its supplied RID and version, discovered from the immutable artifact, and
  executed in the isolated child runtime with positional arguments.
- Focused extractor tests cover successful discovery and invalid-signature
  rejection.

Still required for full official parity:

- Structural input/output compatibility checking for custom types.
- AIP Logic discovery and registered-model selection using the published
  interface metadata.
- Browser publication and selection proof.

Official reference:

- [Function interfaces](https://www.palantir.com/docs/foundry/functions/function-interfaces/)
