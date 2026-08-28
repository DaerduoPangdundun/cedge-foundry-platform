# Python functions in Workshop

Implemented runtime contract:

- Python Function parameters accept generated Ontology object and ObjectSet
  annotations using the same ordered inputs used by Workshop Logic bindings.
- Function-backed-column return values such as
  `dict[MyObjectType, Integer]` are serialized into deterministic
  primary-key-to-value maps.
- Dataclass values are recursively serialized, supporting multi-column return
  structures.
- Workshop's existing governed Function invocation remains language-neutral,
  so the same immutable Python artifact can be selected as the backing
  Function.

Minimal verification:

- A real Python container consumed an `EmployeeObjectSet` and returned
  `{employeeId: columnValue}` for two objects.
- ObjectSet DataFrame aggregation and object input hydration passed in the same
  runtime.

Still required for full official parity:

- A browser-level Workshop function-backed-column configuration and render
  proof.
- Large selection pagination and partial-column error presentation.

Official reference:

- [Python functions in Workshop](https://www.palantir.com/docs/foundry/functions/python-functions-workshop/)
