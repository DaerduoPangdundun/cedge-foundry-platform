# Native mobile backend contract

The Foundry API is the single business backend for browser, iOS, Android, and
other trusted clients. Mobile clients do not get a separate user database,
tenant model, object store, or authorization path. They resolve the same user,
organization, space, project, ontology, object, Action, and file policies as
the browser.

## Trust boundary

- Browser sessions continue to use the existing HttpOnly session cookie and
  CSRF token. Native support does not weaken or replace that path.
- Native apps use short-lived `Bearer ph1...` access tokens. They must never
  embed a service-account key, API key, application signing secret, or database
  credential.
- Each refresh token is bound to one stable installation `deviceId`, stored as
  a hash on the server, rotated on every use, and invalidated with the entire
  device session when reuse or a device mismatch is detected.
- The native app stores only the refresh credential in an OS-backed secure
  store such as iOS Keychain or Android Keystore. Access tokens stay in memory.
- Server authorization remains tenant-, project-, object-, and policy-scoped.
  A valid mobile login does not imply access to every project or object.

Default access lifetime is 15 minutes and default rolling refresh inactivity
lifetime is 30 days.
Operators can set `PLATFORM_AUTH_NATIVE_ACCESS_TTL_MINUTES` and
`PLATFORM_AUTH_NATIVE_REFRESH_TTL_DAYS`; server-side bounds prevent access
tokens longer than 60 minutes and refresh tokens longer than 90 days.

## Authentication endpoints

All paths below are externally versioned.

| Operation | Endpoint | Contract |
| --- | --- | --- |
| Login | `POST /api/v1/auth/native/login` | Existing login fields plus `device`; returns access and refresh tokens without cookies. |
| Start enterprise SSO | `POST /api/v1/auth/native/sso/{sourceId}/start` | Uses an exact allowlisted app/universal-link redirect and S256 PKCE challenge. |
| Exchange SSO code | `POST /api/v1/auth/native/sso/exchange` | Exchanges the five-minute opaque code plus verifier; rotates the initial device refresh credential. |
| Rotate | `POST /api/v1/auth/native/refresh` | Accepts the current refresh token and exact device ID; returns a replacement token pair. |
| Current identity | `GET /api/v1/auth/session` | Send the access token in `Authorization: Bearer ...`. |
| Logout | `POST /api/v1/auth/logout` | Send the access token; revokes the server session and then clear local secure storage. |

Login and refresh responses are `Cache-Control: no-store`. Access tokens carry
an independent token ID, and the server verifies the presented token against
the current stored session hash, so refresh invalidates the previous access
token immediately.

## TypeScript client

`@foundry-platform/sdk/native-auth` contains a runtime-neutral auth manager. It
depends only on `fetch` and a caller-provided secure storage adapter, so React
Native, Expo development builds, Swift/JavaScript bridges, and desktop native
shells can use the same contract.

```ts
import { PlatformClient } from "@foundry-platform/sdk";
import { PlatformNativeAuth } from "@foundry-platform/sdk/native-auth";

const nativeAuth = new PlatformNativeAuth({
  baseUrl: "https://foundry.example",
  device: {
    deviceId: installationId,
    deviceName: "Operations phone",
    platform: "ios",
    appId: "operations-mobile",
    appVersion: "1.0.0"
  },
  storage: keychainStorage
});

await nativeAuth.login({ username, password, totpCode });

const foundry = new PlatformClient({
  baseUrl: "https://foundry.example",
  tokenProvider: () => nativeAuth.getAccessToken()
});
```

The manager deduplicates concurrent refresh calls, replaces the stored refresh
credential after every successful rotation, and clears rejected or expired
credentials. The storage adapter must finish its durable save before resolving.
It also exposes typed helpers for SSO, push registration, resumable uploads, and
the bounded offline mutation batch. App-specific clients can use
`workspaceProvisioningStatus()` and `provisionWorkspace()`; neither method
accepts a product, version, project, or tenant override.

## App-entitled workspace provisioning

An app-bound native Bearer session may read and start its configured workspace
entitlement through:

- `GET /api/v1/mobile/workspace-provisioning`
- `POST /api/v1/mobile/workspace-provisioning` with an empty JSON object

This is deliberately separate from public account registration. Registration
creates an identity with no implicit project permissions. The provisioning
boundary verifies the native `appId` against server configuration, verifies the
published Marketplace product before creating anything, creates a project owned
by the authenticated user, and installs the configured product with a
project-scoped service elevation. Clients cannot select another product.

The durable identity is derived from organization, space, user, app, and
product. Execution is serialized with a persistence advisory lock and the same
identity is reused as the Marketplace idempotency key. Retries therefore resume
the existing project and installation. A missing/unpublished product is stored
as `blocked` without creating an orphan project; Marketplace preflight blockers
retain their public issue codes for operator remediation.

Configure the entitlement with
`PLATFORM_MOBILE_WORKSPACE_PROVISIONING_ENABLED`,
`PLATFORM_MOBILE_WORKSPACE_PROVISIONING_APP_ID`,
`PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PRODUCT_ID`,
`PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PRODUCT_VERSION`, and the optional
project name/portfolio variables documented in `.env.example`.

After authentication and entitlement resolution, the Mainland China Shrimp
client reads its project-scoped business projection through
`POST /api/v1/objects/query`. It requests the published aquaculture object types
with both `projectId` and `scope=project`, follows bounded cursors, and projects
the returned farms, culture units, batches, readings, feeding events, health
events, and work orders into the mobile view model. An authenticated project
never falls back to the local demonstration workspace when the Object API is
empty or unavailable. Until corresponding Action Types are published, business
mutations fail explicitly instead of writing a divergent local substitute.

## Native SSO and verified links

Configure `PLATFORM_AUTH_NATIVE_REDIRECT_URIS` as a comma-separated, exact
allowlist, for example `foundry://auth/callback,https://mobile.example.com/auth/callback`.
Redirect URIs containing credentials, query strings, or fragments are rejected.
The identity-provider callback never places access or refresh tokens in a URL.
It returns an AES-GCM-protected, five-minute authorization code that is bound to
the original device and S256 challenge. Successful exchange rotates the initial
refresh credential; replay is handled as refresh-token reuse and revokes the
device session.

## Push registration

Device-bound Bearer sessions can manage their own registrations through:

- `PUT /api/v1/mobile/push-registrations`
- `GET /api/v1/mobile/push-registrations`
- `DELETE /api/v1/mobile/push-registrations/{registrationId}`

The request device and application IDs must match the authenticated native
session. Registration metadata is tenant- and user-scoped; APNs/FCM tokens are
encrypted in the platform Secret Store and responses expose only a digest
fingerprint. Updates are idempotent for one user/device/app/provider/environment
tuple, and revocation requires the last observed `updatedAt` version.

This is the delivery-address lifecycle, not evidence that APNs or FCM provider
credentials have been installed or that a production notification was accepted
by either provider.

## Resumable background uploads

The generic native upload protocol is:

- `POST /api/v1/mobile/uploads` to declare name, MIME type, byte size, complete SHA-256, and optional chunk size.
- `PUT /api/v1/mobile/uploads/{uploadId}/chunks/{index}` with raw bytes and `X-Content-SHA256`.
- `GET /api/v1/mobile/uploads/{uploadId}` to restore progress after app or server restart.
- `POST /api/v1/mobile/uploads/{uploadId}/complete` to stream chunks into the configured Blob Store and verify the complete digest before atomic publication.
- `DELETE /api/v1/mobile/uploads/{uploadId}` to cancel an incomplete upload.

Chunks are ordered and retry-idempotent. The default chunk is 1 MiB, the HTTP
maximum is 4 MiB, a session lasts 24 hours, and a declared upload is bounded at
4 GiB. Session state is durable in platform persistence and chunk/final content
uses the configured local, S3, or OSS Blob Store.

## Offline mutations and conflicts

`POST /api/v1/mobile/mutation-batches` accepts up to 50 ordered, allowlisted
mutations. Each mutation has a stable idempotency key. The server stores only a
request digest and safe result receipt, and returns one of `applied`, `duplicate`,
`conflict`, `rejected`, or `retryable`. Reusing a key for different content is a
conflict. Version conflicts are never converted to last-write-wins, and transient
server/rate-limit failures are not cached so the same mutation can be retried.

The initial adapter allowlist covers push registration upsert/revocation and
upload cancellation. Ontology objects, Actions, project files, and other
business resources still require their own governed adapter and domain version
contract before an app may queue those writes offline.

## HTTP and data compatibility

- `/api/v1` is the stable external API prefix. `/api/health` and `/api/ready`
  remain the only unversioned operational probes.
- CORS allows `Authorization`, `Idempotency-Key`, `If-Match`, and
  `If-None-Match`. Mobile-visible response headers include request ID, trace
  context, API version, retry delay, rate-limit state, and ETag.
- Clients should persist only identifiers and explicitly offline-enabled
  projections. PostgreSQL/object storage remain authoritative; a device cache
  must not become an independent business database.
- Retry `GET` and other idempotent reads after transient network failures.
  Retry governed writes only when that endpoint has an explicit idempotency
  contract and reuse the same idempotency identity.
- Existing domain upload routes retain their own MIME, project, and permission
  checks. The generic mobile upload produces a verified Blob reference; binding
  that Blob into a domain resource still goes through the domain's governed API.

## Automated compatibility acceptance

Run the repository-level acceptance gate before merging a native-mobile backend
change:

```bash
npm run mobile:compatibility:check
```

The gate builds shared contracts, typechecks the API and SDK, exercises native
PKCE/session rotation, push registration, resumable uploads, offline mutation
conflicts and SDK token handling, then checks generated OpenAPI coverage, API
contract governance, and persistence architecture boundaries. It exits nonzero
at the first failed stage and prints a stage-by-stage summary.

## Compatibility status and remaining production work

| Area | Current status |
| --- | --- |
| Unified users, tenants, projects, ontology, objects, Actions, and storage | Shared backend contract |
| Native password/TOTP authentication | Implemented |
| Short-lived access token and rotating device-bound refresh token | Implemented |
| Device session visibility, revocation, and refresh-reuse shutdown | Implemented |
| Typed native token lifecycle helper | Implemented |
| App-entitled project creation and Marketplace installation | Durable and idempotent; actual readiness still depends on a published, installable product |
| Project-scoped shrimp Object API reads | Implemented in the mobile client; live data depends on published ontology and deployed product resources |
| External enterprise SSO in native apps | Authorization Code + S256 PKCE implemented; production app/universal-link association remains an environment gate |
| Push notification device registration | Implemented with encrypted token storage; APNs/FCM delivery configuration remains an environment gate |
| Generic resumable background upload | Implemented with durable progress, chunk/full digests, and configured Blob Store publication |
| Offline conflict resolution by domain | Bounded batch/idempotency protocol implemented for mobile infrastructure adapters; business-domain adapters remain explicit gates |

The code contract is suitable for a first-party native client using the same
platform accounts and governed APIs. It is not evidence that App Store/Play
distribution, associated domains/app links, real-device background execution,
APNs/FCM provider delivery, or multi-node production storage have passed
environment acceptance; those require configured infrastructure and device tests.
