# Ontology edits

Implemented Python edit contract:

- Immutable Python artifacts include the official `functions.api` and
  `ontology_sdk` runtime modules when imported by source.
- `FoundryClient().ontology.edits()` creates an invocation-local edits
  container.
- `objects.<ObjectType>.create`, `edit`, and `delete` stage object changes.
- Editable property reads reflect values assigned earlier in the same
  invocation while the original input object remains unchanged.
- Single- and multi-link helpers stage set, clear, add, and remove operations.
- `get_edits()` returns a detached edit array; the Function worker performs no
  Ontology write.
- Isolated execution converts the array to the same governed Function-backed
  Action edit-plan contract used by TypeScript v2.

Minimal verification built and ran a real Python artifact in a digest-pinned
Python 3.12 hardened container, edited an Employee property, and returned the
expected immutable update operation.

Remaining official parity:

- Generated Python OSDK object classes and primary-key metadata.
- Complete link target typing and interface edit support.
- A full Function-backed Action application smoke with Python-generated edits.

Official reference:

- [Python Ontology edits](https://www.palantir.com/docs/foundry/functions/python-ontology-edits/)
