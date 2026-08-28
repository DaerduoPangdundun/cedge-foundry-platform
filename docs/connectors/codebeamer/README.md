# Codebeamer connector

The Codebeamer integration is a heavy connector. The platform UI owns catalog
and setup descriptors; live credentials, REST calls, metadata parsing, preview,
sync, and writeback run in `apps/connectors/src/vendors/codebeamer`.

Provide every endpoint and credential explicitly. The public distribution does
not include customer hostnames, accounts, passwords, tracker IDs, or live smoke
evidence.

```powershell
$env:CODEBEAMER_BASE_URL = "https://codebeamer.example.com/cb"
$env:CODEBEAMER_API_ROOT = "/api/v3"
$env:CODEBEAMER_USERNAME = "<service-account>"
$env:CODEBEAMER_PASSWORD = "<read-from-secret-manager>"
$env:CODEBEAMER_ENABLE_WRITEBACK = "false"
$env:CODEBEAMER_CONNECTOR_SERVICE_HOST = "127.0.0.1"
$env:CODEBEAMER_CONNECTOR_SERVICE_PORT = "8891"
npm --prefix apps/connectors run dev:codebeamer
```

Then configure the platform adapter:

```powershell
$env:CODEBEAMER_CONNECTOR_SERVICE_URL = "http://127.0.0.1:8891"
```

Keep writeback disabled until a least-privilege service account, target scope,
approval policy, idempotency behavior, and rollback procedure are verified.
Never commit connector credentials.
