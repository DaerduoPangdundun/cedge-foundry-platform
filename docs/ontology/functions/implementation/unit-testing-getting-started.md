# Unit testing getting started

Status: **Verified**.

## Official contract

The official page requires:

1. Jest-style Function unit tests;
2. a default test under `functions-typescript/src/__tests__/index.ts`;
3. test discovery under `__tests__`;
4. a repository-level **Test** action;
5. a Play action beside each test;
6. automatic test execution in **Checks** when committing;
7. a foundation for testing objects, edits, and object searches.

## Implementation

- The TypeScript v1 starter contains the official
  `functions-typescript/src/__tests__/index.ts` Jest-style test.
- TypeScript v2 uses the same `describe`/`test`/`expect` contract, and Python
  discovers standard `test_` functions.
- Tests execute only from the verified immutable build artifact. Relative and
  package imports cannot escape the artifact; Node uses a restricted VM child
  and Python uses isolated mode with a bounded safe import surface.
- The runner discovers `__tests__`, `tests`, `.test`, and `.spec` artifacts,
  reports pass/fail diagnostics as the `Function unit tests` Check, and
  supports selecting one file and test name.
- Code Repository exposes the top-level **Test** action. Test files show a Play
  glyph beside each Jest test or Python `test_` function; clicking it builds
  the current repository and runs that individual test.
- Commit always creates a fresh build and runs Checks first. A failed build or
  test prevents the commit and directs the author to Checks diagnostics.
- `@foundry-platform/sdk/functions/testing` remains the public author harness
  for object, edit, search, log, output, error, and duration evidence.

## Smoke evidence

- The template smoke publishes TypeScript v1, TypeScript v2, and Python
  starters and executes one passing test from each immutable artifact.
- The same smoke selects and executes one TypeScript v2 test by source path and
  test name.
- Code route smokes pass with commit/check routing enabled.
- The full repository TypeScript typecheck covers the runner contracts,
  selected-test API, Monaco Play glyph, and Commit gate.

Official reference:

- [Unit testing getting started](https://www.palantir.com/docs/foundry/functions/unit-test-getting-started/)
