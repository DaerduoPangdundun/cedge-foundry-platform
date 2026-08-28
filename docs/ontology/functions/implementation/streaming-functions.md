# Streaming functions

Official contract currently implemented:

- Python generator functions use `yield`; TypeScript v2 streaming functions use
  async generators and `AsyncIterable<T>`. TypeScript v1 streaming declarations
  fail publication validation because the official capability does not support
  that runtime.
- Code Repository builds discover streaming exports and persist the streaming
  bit, API name, compiled entrypoint, named export, and artifact digest as one
  immutable query identity.
- Serverless Node and Python workers emit newline-delimited chunks while the
  Function is still running. Hardened containers enforce ordered indexes,
  response-size limits, timeouts, runtime isolation, and awaited consumer
  callbacks for backpressure.
- Deployed Node and Python repositories keep warm replicas and expose the same
  ordered stream protocol through the authenticated worker control plane.
- Every chunk is validated against the Function's single declared output before
  it is exposed to the caller. Invalid chunks terminate the invocation, and the
  persisted run never records a successful output.
- Completed runs persist the ordered chunk array under the declared output ID,
  together with the exact build, artifact digest, entrypoint, named export, and
  stream chunk count.
- Published query Functions use
  `POST /api/v2/ontologies/:ontologySpaceId/queries/:apiName/executeStreaming`.
  The route sends `chunk`, `complete`, or sanitized `error` SSE events, waits for
  socket drain, and aborts execution after client disconnect.
- The buffered `execute` route rejects streaming Functions. Likewise, the
  streaming route rejects a non-streaming query rather than silently changing
  its response contract.
- `PlatformClient.executeStreamingOntologyQuery` returns an async iterable.
  Generated TypeScript and Python OSDK query clients expose a typed `stream`
  operation and verify the immutable completion identity.

Current executable evidence:

- Real child-worker TypeScript v2 and Python streaming: passed.
- Real hardened serverless Docker execution with digest-pinned Node 22 and
  Python 3.12 images: passed.
- Real warm deployed Docker replicas for Node and Python, including ordered
  callbacks and tenant environment injection: passed.
- Isolated execution chunk validation, early rejection, and persisted ordered
  output: passed.
- Worker control plane, deployment HTTP runtime, SSE route, Platform SDK, and
  generated TypeScript/Python OSDK tests and builds: passed.

Remaining official-page gap:

- A deployed TypeScript v2 Function now receives a governed Foundry Platform
  SDK client, but the injected client does not yet expose a real-time nested SSE
  iterator. Streaming invocation from another Function is therefore not yet
  proven end to end.

Official reference:

- [Streaming functions](https://www.palantir.com/docs/foundry/functions/streaming-functions/)
