# External Identity And Billing Setup

Last reviewed: 2026-07-14.

This guide configures optional external providers used by the platform login and
subscription surfaces. Provider credentials are runtime secrets: keep them in
the uncommitted host `.env` for local development, or in the protected
deployment `.env.docker`/secret manager for Docker and cloud deployments. Never
commit client secrets, Stripe keys, webhook secrets, session cookies, or test
payloads containing credentials.

Runtime mode determines the public URL and restart procedure:

| Mode | Public frontend | API callback/webhook base | Apply changes |
| --- | --- | --- | --- |
| Local development | `http://127.0.0.1:5174` | `http://127.0.0.1:8790` | Stop and rerun `npm --prefix apps/api run dev` |
| Full Docker | `http://127.0.0.1:8790` | `http://127.0.0.1:8790` | `npm run docker:restart:app` |
| Cloud deployment | Production HTTPS origin | Same production HTTPS origin | Recreate `foundry-platform-app` with the deployment Compose file |

## Google OIDC Login

The platform exposes Google as a managed OIDC identity source when Google OAuth
credentials are present.

### Google Cloud Configuration

Create an OAuth client in Google Cloud Console:

- Application type: Web application.
- Authorized JavaScript origins: the active frontend origin, such as
  `http://127.0.0.1:5174`, plus each production HTTPS origin.
- Authorized redirect URIs: the API origin plus
  `/api/auth/sso/google/callback`, such as
  `http://127.0.0.1:8790/api/auth/sso/google/callback`.

Add the credentials to the active uncommitted runtime environment:

```dotenv
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
GOOGLE_OAUTH_ALLOWED_DOMAINS=
```

`GOOGLE_OAUTH_ALLOWED_DOMAINS` is optional. Use a comma-separated list such as
`example.com,company.com` to restrict email-first SSO routing to managed
domains. The direct Google button remains available whenever the provider is
configured.

During auth initialization, the API creates or updates a managed identity
source with source id and realm `google`, issuer
`https://accounts.google.com`, scopes `openid email profile`, and just-in-time
user provisioning. If an existing source owns the realm, startup preserves its
primary source id rather than deleting and recreating the record.

Google identities are linked by `(sourceId, subject)` in
`platform_auth_users.external_identities`. An external identity cannot belong
to two users. Email collision handling is intentionally conservative: Google
login is rejected when the returned email already belongs to an unlinked local
`internal` account. An administrator must explicitly migrate or link that
account; the login flow never auto-links solely by email.

Verify provider visibility without exposing secrets:

```powershell
curl.exe -sS http://127.0.0.1:8790/api/auth/status
```

The response should include a Google provider:

```json
{
  "externalProviders": [
    {
      "sourceId": "google",
      "displayName": "Google",
      "type": "oidc"
    }
  ]
}
```

Then open the sign-in screen and select **Continue with Google**.

## Stripe Subscription Billing

The subscription API exposes the plan catalog, checkout intents, manual
activation, and Stripe webhook routes. Enable Stripe in test mode before using
live credentials.

### Stripe Objects

Create recurring monthly products/prices in Stripe test mode:

- Foundry Starter: USD 15 per month.
- Foundry Team: USD 40 per month.

Copy the recurring price ids into `STRIPE_PRICE_STARTER` and
`STRIPE_PRICE_TEAM`.

### Runtime Environment

```dotenv
PLATFORM_BILLING_PROVIDER=stripe
PLATFORM_PUBLIC_BASE_URL=http://127.0.0.1:5174
PLATFORM_BILLING_RETURN_ORIGINS=http://127.0.0.1:5174,http://localhost:5174
STRIPE_SECRET_KEY=sk_test_...
STRIPE_PRICE_STARTER=price_...
STRIPE_PRICE_TEAM=price_...
STRIPE_PUBLISHABLE_KEY=pk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

For full Docker mode use `http://127.0.0.1:8790` as the public base and return
origin. For a cloud deployment use only the reviewed production HTTPS origins.
Do not put production Stripe keys in local examples or Compose files committed
to Git.

### Webhook

Configure Stripe to send these events to
`POST /api/auth/subscription/stripe-webhook`:

- `checkout.session.completed`
- `customer.subscription.updated`
- `customer.subscription.deleted`

For local development with the Stripe CLI:

```powershell
stripe listen --forward-to http://127.0.0.1:8790/api/auth/subscription/stripe-webhook
```

Copy the emitted `whsec_...` value into the active uncommitted environment and
restart the API using the procedure for the current runtime mode.

Verify billing readiness:

```powershell
curl.exe -sS http://127.0.0.1:8790/api/auth/subscription-plans
```

Expected provider flags:

```json
{
  "billing": {
    "provider": "stripe",
    "checkoutConfigured": true,
    "webhookConfigured": true
  }
}
```

Finally, sign in, open `/pricing`, and select Starter or Team. The API should
return a ready checkout intent and redirect the browser to Stripe Checkout.

## Production Checklist

- Use HTTPS for every production origin, OAuth redirect, and Stripe return URL.
- Restrict Google domains when organizational policy requires it.
- Register only the required Stripe webhook events.
- Keep provider secrets in the deployment secret boundary and redact diagnostic
  output.
- Apply provider changes by restarting/recreating the actual API runtime; a
  frontend refresh or successful typecheck does not load new server secrets.
- Verify `/api/auth/status` and `/api/auth/subscription-plans` after the runtime
  restart without printing secret values.
