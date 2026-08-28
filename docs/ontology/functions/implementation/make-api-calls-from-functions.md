# Make API calls from functions

## Official contracts

- TypeScript v1 uses an imported generated source, `@ExternalSystems`, the
  source's `getHttpsConnection()`, and its preconfigured `fetch`.
- TypeScript v2 resolves a source alias with
  `@palantir/functions-sources`, then uses `getHttpsConnection()` and
  `getFetch()`.
- Python resolves an alias with `functions.sources.get_source()` and uses the
  HTTPS connection client.

Direct unrestricted network access is not the supported portable contract.

## Current implementation

- Source imports are resolved against the tenant Data Connection registry and
  require ready status, `use_in_code`, import/export enablement, HTTPS, and a
  complete certificate chain.
- TypeScript v1 artifacts generate
  `@foundry/external-systems/sources`, including `getHttpsConnection()`,
  preconfigured `fetch`, declared secret names, and webhooks.
- TypeScript v1 recognizes `@ExternalSystems` as a source-access decorator,
  independently from Function-interface decorators.
- TypeScript v2 artifacts generate
  `@palantir/functions-sources` with `getSource()`,
  `getHttpsConnection()`, `getFetch()`, and a fail-closed third-party-agent
  method.
- Python artifacts generate the official `functions.sources` lookup and
  connection surface; network-disabled Python containers use the same governed
  stdin/stdout source broker.
- Node child workers send HTTP requests to the parent broker. The broker calls
  the tenant-scoped Data Connection operation service.
- Data Connection permits only the imported source's exact HTTPS origin,
  applies its external-address/SSRF checks, strips authorization, cookie,
  proxy, host, and connection headers supplied by Function code, and bounds
  request and response bodies to 1 MiB.
- Sources requiring credentials or OAuth currently fail closed rather than
  exposing unresolved or fabricated secrets.
- Hardened container networking remains closed; Node containers use the
  stdin/stdout parent broker and an unavailable broker fails closed.
- Warm deployed Node and Python replicas receive only a maximum-five-minute
  Function runtime credential and immutable Function/build identity. They call
  the authenticated platform broker, which rechecks tenant scope, calling
  principal, artifact digest, and imported source ID before Data Connection
  executes the request.

## Smoke evidence

- Real compiled TypeScript v1 generated-source call: passed.
- Real compiled TypeScript v2 source-alias call: passed.
- Data Connection same-origin dispatch, sensitive-header stripping, JSON
  response parsing, and cross-origin rejection: passed.
- Digest-pinned, network-disabled Node container source call: passed.
- Digest-pinned, network-disabled Python container source call: passed.
- Real warm Node and Python Docker replica source calls through the
  authenticated platform callback: passed.
- API TypeScript typecheck: passed.

## Remaining

- Secret Store resolution, certificate/client-certificate material, OAuth
  calling-user sessions, and deployed-mode expiration behavior.
- Generated input types and live browser preview/publication proof.
