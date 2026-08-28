# Object identifiers

Ontology object values are invocation-local wrappers. Two separately resolved
wrappers for the same object are not equal by JavaScript reference (`==` and
`===` are both false).

The runtime exposes:

- the imported primary-key property unchanged;
- generic `typeId`; and
- generic `primaryKey`.

Portable identity comparison therefore uses `typeId` plus `primaryKey`, while
same-type code may compare the imported primary-key property.

A real compiled Function verifies two distinct wrappers with the same identity:
reference comparisons are false, property and generic identity comparisons are
true, and the expected type ID and primary key are returned.

Status: **Verified**.
