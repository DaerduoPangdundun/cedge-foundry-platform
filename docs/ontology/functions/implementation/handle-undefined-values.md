# Handle undefined values

TypeScript v1 object properties that are absent from the governed input remain
JavaScript `undefined`. Function code can:

- test optional properties before use;
- throw `UserFacingError` with a safe message; or
- use the TypeScript non-null assertion operator when the author has an
  external invariant.

A real compiled Function proves both the guarded property path and non-null
assertion compilation. An absent last-name property follows the official
`UserFacingError` path, while a complete object returns the expected value.

Status: **Verified**.
