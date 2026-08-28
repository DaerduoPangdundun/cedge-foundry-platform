# Create stub objects

Status: **Verified**.

## Official contract

The official page requires tests to create a mock Ontology object through
`Objects.create().<objectType>(primaryKey)`, assign its properties, and pass it
to ordinary Function code.

## Implementation

- `resources.json` object imports resolve against the current project-scoped
  Ontology by immutable RID.
- The build generates `@foundry/ontology-api` object exports and lower-camel
  `Objects.create()` factories from verified API names, primary keys,
  properties, and links.
- Test-created objects retain their imported object type and primary key,
  expose mutable properties and link operations, and remain local to the
  isolated artifact execution.
- The test runner loads both the Function and Ontology bindings exclusively
  from the verified build artifact.

## Smoke evidence

A real immutable Code test imported `Employee` and `Objects`, created
`Objects.create().employee("employee-one")`, assigned
`displayName = "Ada Lovelace"`, passed the stub to the Function, and completed
with one passing Jest-compatible test.

Official reference:

- [Create stub objects](https://www.palantir.com/docs/foundry/functions/unit-test-stub-objects/)
