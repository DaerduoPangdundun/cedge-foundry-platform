# Use platform APIs with the Foundry platform SDK

Implemented first-class authentication contract:

- TypeScript v2 query discovery recognizes a first `Client` or
  `PlatformClient` parameter imported from `@osdk/client`.
- Published Functions record the Platform SDK requirement in their immutable
  definition. TypeScript v1 is rejected because the official contract does not
  support first-class authentication for that runtime.
- The API issues a maximum five-minute Function runtime credential bound to the
  invoking user, organization, space, Function ID, and invocation ID.
- Runtime credentials contain exactly the six official API scopes and are
  cryptographically signed with a token purpose distinct from interactive
  sessions and API keys.
- Authentication resolves the stored active user on every call and attenuates
  effective platform permission to the runtime allowlist. It never falls back
  to the user's broader roles or `platform.admin` permission.
- The credential and ordered Function arguments cross the TLS worker control
  plane only for that execution. They are not persisted in Function history,
  deployment configuration, artifacts, logs, or container environment files.
- Warm TypeScript v2 deployed replicas receive an injected client as their
  first argument. The client restricts requests to `/api/` on the configured
  platform origin, rejects redirects, and attaches the short-lived credential.
- Python deployed replicas expose the same per-invocation credential through
  the standard `FOUNDRY_HOSTNAME` and `FOUNDRY_TOKEN` initialization contract,
  then restore the previous environment after execution.
- If first-class authentication cannot be issued, the Function fails closed
  before execution.

Minimal executable evidence:

- Token issue, tenant binding, fixed scope set, signature verification, and
  tamper rejection passed.
- The authentication service accepted the runtime principal and proved that an
  administrator's permissions were attenuated to `logic.run`.
- A real digest-pinned Node 22 warm Docker replica received the injected client,
  called a host Platform API, propagated its short-lived bearer credential, and
  returned the response.

Remaining official parity:

- Serverless container transport needs a broker that preserves `--network
  none`; Platform SDK Functions therefore currently require a deployed
  repository.
- The Python `foundry-platform-sdk` dependency installation path and a real
  Python SDK API call still need executable proof.
- The complete `@osdk/foundry` generated API namespace and media-set binary
  response surface remain broader than the injected client's current request
  and Ontology-query operations.

Official reference:

- [Use platform APIs with the Foundry platform SDK](https://www.palantir.com/docs/foundry/functions/platform-sdk/)
