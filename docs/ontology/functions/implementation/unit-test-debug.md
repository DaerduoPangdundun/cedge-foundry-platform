# Debug

Status: **Verified**.

## Official contract

The official Unit testing **Debug** page requires the Code Repositories
debugger to run a unit test with breakpoints and expose the same breakpoint,
execution, and variable inspection behavior as Function debugging.

## Implementation

- The Monaco editor exposes faded breakpoint targets in the line-number margin
  and persists selected breakpoints across files for the repository.
- A test-line Play action starts ordinary test execution when there are no
  breakpoints and starts an Inspector debug session when breakpoints exist.
- Every debug run creates a fresh immutable build. TypeScript artifacts embed
  their original sources and source maps; source breakpoints are translated to
  generated locations before execution and paused locations are translated
  back to the TypeScript file and line.
- The Node test runs in the restricted artifact-only VM child with the Inspector
  bound to loopback on an ephemeral port. The browser never connects to that
  port directly.
- Debug sessions expose call frames, local and closure variables, selected-frame
  expression evaluation, captured console logs, test diagnostics, and the
  official resume, step-over, step-into, step-out, stop, and remove-breakpoints
  controls.
- Session lookup and every command require the same explicit organization,
  space, and verified principal that created the session. Sessions expire and
  terminate their child process after 30 minutes.

## Smoke evidence

- A real immutable TypeScript test build paused on a TypeScript source
  breakpoint inside an imported Function.
- The smoke verified source-map recovery of `src/index.ts:2`, inspected the
  local `value` variable, evaluated `value + 1` in the paused frame, resumed,
  and completed with one passing test.
- Function template and Code route smokes remained green with source maps and
  debugger routes enabled.

Official reference:

- [Debug](https://www.palantir.com/docs/foundry/functions/unit-test-debugging/)
