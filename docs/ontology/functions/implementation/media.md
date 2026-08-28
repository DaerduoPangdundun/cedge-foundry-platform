# Media

## Current implementation

- TypeScript v2 Function inputs hydrate Media references with
  `fetchContents()`, `fetchMetadata()`, and `getMediaReference()`.
- `uploadMedia(client, { data, fileName })` accepts a standard `Blob` and stages
  a Media upload separately from ordinary Function output.
- Binary inputs are invocation-scoped parent resources, not arbitrary blob
  paths.
- Failed invocations do not return staged binary uploads for commit.
- Python artifacts expose the official Media type but Python binary broker
  transport remains fail-closed.

## Smoke evidence

- Real compiled Media content read and `uploadMedia` staging: passed.
- Combined Attachment/Media output and staged bytes were verified.
- API TypeScript typecheck: passed.

## Remaining

- Media-set persistence and post-success governed commit.
- Full metadata variants, transformations, OCR, async Python transport,
  container/deployed broker, and browser proof.
