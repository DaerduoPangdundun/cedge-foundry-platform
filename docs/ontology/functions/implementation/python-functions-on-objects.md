# Python functions on objects

Implemented Python Ontology SDK contract:

- Immutable builds generate imported object classes and matching
  `<Type>ObjectSet` classes under `ontology_sdk.ontology`.
- Official `@function` and `@function(...)` decorator forms are supported.
- Positional Function inputs are hydrated from governed object records using
  Python annotations.
- ObjectSet inputs are iterable and provide `all()` plus a bounded lightweight
  `to_dataframe()` projection with column reducers.
- `FoundryClient().ontology.objects.<Type>.where(...)` translates Python
  comparison expressions into the platform Object query contract.
- Deployed Functions use invocation-scoped `FOUNDRY_HOSTNAME` and
  `FOUNDRY_TOKEN`; no repository credential is embedded in the artifact.
- Objects and ObjectSets are normalized back into JSON-safe Ontology
  references and records.

Minimal verification:

- A real Python 3.12 hardened container hydrated object and ObjectSet inputs,
  read properties, aggregated a DataFrame-style column, and serialized
  object-keyed output.
- A real warm Python deployment called the host Object API with the
  invocation bearer token, applied `capacity > 100`, and materialized the
  returned `Aircraft`.
- API TypeScript checking passes.

Still required for full official parity:

- Complete Python expression, link traversal, aggregation, and DataFrame API
  coverage.
- Large ObjectSet pagination/streaming and consistent snapshot sessions.
- Browser publication and live preview proof.

Official reference:

- [Python functions on objects](https://www.palantir.com/docs/foundry/functions/python-functions-on-objects/)
