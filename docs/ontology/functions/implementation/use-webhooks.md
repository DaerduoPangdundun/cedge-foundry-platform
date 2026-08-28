# Use webhooks

## Official contract

TypeScript v1 Functions import generated source bindings from
`@foundry/external-systems/sources` and invoke an outbound webhook with:

```ts
const result = await Source.webhooks.Webhook.call(input);
```

The result follows the `FunctionsResult` `ok`/`err` shape used by
`isOk` and `isErr`.

## Current implementation

- `resources.json` source imports resolve against the tenant Data Connection
  registry.
- Builds include only ready outbound webhooks with an execution policy and a
  valid generated API name.
- The source and webhook IDs are embedded in the immutable build artifact;
  endpoints and credentials are never accepted from Function input.
- The isolated child worker sends calls to a parent broker. The broker invokes
  `DataConnectionService.runOperation` with explicit tenant and actor scope.
- Data Connection retains payload validation, rate limiting, allowlisted
  egress, idempotency, timeout, and secret-reference policy.
- JSON/text response bodies are bounded to 1 MiB and returned as
  `FunctionsResult.ok({ output, statusCode })`.
- Start failures and non-2xx responses return named error results. A worker
  without a governed broker fails closed.
- Warm deployed replicas use the short-lived Function runtime credential to
  call the platform broker. The route binds the credential to the Function,
  build ID, artifact digest, tenant, actor, and imported webhook ID.

## Verification

- Source import eligibility and immutable webhook metadata: passed.
- Real compiled TypeScript v1 child-worker broker call and response handling:
  passed.
- Existing live webhook dispatch and SSRF guard smoke tests: passed.
- Digest-pinned, network-disabled Node container broker call: passed.
- Real warm Node Docker replica authenticated webhook callback: passed.
- API TypeScript typecheck: passed.

## Remaining

- Generated declaration files for webhook input/output schemas.
- Credential-backed generic webhook execution.
- Browser authoring, build, publish, and invocation proof.
