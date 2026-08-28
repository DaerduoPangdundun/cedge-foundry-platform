# Debug functions

Status: **Verified**.

## Official contract

The official TypeScript v1 page requires:

1. an authoring debugger in Code Repositories;
2. faded margin targets and multiple breakpoints across files;
3. **Run and debug** for Function live preview and **Run test** for tests;
4. resume, step-over, step-into, step-out, stop, remove-breakpoints, and
   debugger enablement controls;
5. call-frame navigation and local/global variable inspection;
6. console evaluation in the selected frame;
7. captured console logs for tests and timestamped logs for live preview.

## Implementation

- Code Repository source margins expose persistent repository breakpoints. Test
  lines retain their Play action and support breakpoint selection.
- Every debug launch creates a fresh immutable build with embedded original
  TypeScript sources and source maps. Breakpoints translate from source to
  generated locations before launch; paused frames translate back to source.
- The test debugger executes the selected Jest-compatible test in the
  artifact-only VM child.
- **Run and debug** opens a live-preview launcher for the active TypeScript
  entrypoint, Function export, and JSON input, then executes that exact
  immutable entrypoint.
- Both paths use the loopback Node Inspector behind server APIs. The UI exposes
  paused frames, local and closure variables, active source line, frame-scoped
  console evaluation, all official stepping controls, result diagnostics, and
  timestamped `console.log`/`warn`/`error` output.
- Every session is bound to the creating organization, space, and verified
  principal. Cross-tenant/principal lookup fails closed; sessions expire after
  30 minutes and terminate their child.

## Smoke evidence

- A real test debug run paused in an imported Function at
  `src/index.ts:2`, inspected `value = 41`, evaluated `value + 1`, resumed,
  and completed with one passing test.
- A real Function live-preview debug run paused in `src/index.ts:2`, exposed
  its input frame, resumed, returned `{ "doubled": 42 }`, and captured the
  timestamped `live value 21` console log.
- The focused immutable worker suite passed 21 executable tests with six
  intentionally skipped Docker cases, and the full TypeScript typecheck passed.

Official reference:

- [Debug functions](https://www.palantir.com/docs/foundry/functions/debug/)
