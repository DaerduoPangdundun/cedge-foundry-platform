# TypeScript v1 getting started

The Code Repositories template catalog now includes an official-style
**TypeScript v1 function** starter containing:

- `functions-typescript/src/index.ts` with an exported class and public
  `@Function()` method.
- `@foundry/functions-api` and `@foundry/functions-utils` built-in dependencies.
- Git-tracked version 1 `resources.json`.
- The official `functions.json` legacy capability flags.
- A README that identifies TypeScript v1 as a compatibility path and recommends
  TypeScript v2 for new repositories.

The build pipeline resolves Foundry built-in packages without an external NPM
registry, compiles legacy decorators, discovers immutable
`ClassName.methodName` exports, and publishes the resulting artifact.

Minimal verification built the TypeScript v1, TypeScript v2, and Python starter
repositories through the same immutable artifact publisher.

Remaining gap:

- The complete create-repository, import-resource, build, publish, and invoke
  browser walkthrough has not yet been acceptance-tested.

Official reference:

- [TypeScript v1 getting started](https://www.palantir.com/docs/foundry/functions/typescript-v1-getting-started/)
