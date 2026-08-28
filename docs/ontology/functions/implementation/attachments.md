# Attachments

## Current implementation

- TypeScript v1 exposes `Attachment.readAsync()` and
  `Attachments.uploadFile()`.
- TypeScript v2 exposes the re-exported Attachment runtime type.
- Attachment inputs are hydrated only from parent-injected, invocation-scoped
  binary resources; Function code cannot select an arbitrary platform blob
  reference.
- Reads return standard `Blob` values.
- Uploads are staged in invocation memory and returned separately from the
  Function output. They are not committed from the isolated worker.
- Python artifacts expose the official Attachment type but Python binary broker
  transport remains fail-closed.

## Smoke evidence

- Real compiled Function attachment read and upload staging: passed.
- Attachment and Media values execute together in the same isolated child.
- API TypeScript typecheck: passed.

## Remaining

- Governed commit of staged uploads into attachment storage after successful
  Action application, plus rollback/discard proof.
- Existing object attachment-property hydration and authorization.
- Python transport, container/deployed broker, size-limit tests, and browser
  proof.
