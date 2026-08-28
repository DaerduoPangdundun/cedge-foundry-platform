# Interfaces

Official module:
<https://www.palantir.com/docs/foundry/interfaces/interface-overview>

Use this directory for interface properties, inheritance, link type
constraints, action type constraints, implementation mappings, and their
cross-application support evidence.

Implementation logs:

- [2026-07-28 official UI closeout](implementation/2026-07-28-official-ui-closeout.md)

Contract validation note:

- Interface property Value Types are selected from the registry using normalized
  physical types; registered mismatches are blocked in the editor and rejected
  during promotion. Explicit implementation mappings also verify the effective
  Value Type and Shared Property supplied by the mapped Object Type property.
