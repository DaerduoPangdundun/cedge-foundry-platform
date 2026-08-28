# Windchill connector

The Windchill integration is a heavy connector. The platform UI owns catalog
and setup descriptors; live credentials, WRS calls, metadata parsing, preview,
sync, and writeback run in `apps/connectors/src/vendors/windchill`.

The public distribution contains no customer VM path, host address, account,
password, object identifier, or live verification record. Configure an
authorized environment explicitly:

```powershell
$env:WINDCHILL_BASE_URL = "https://windchill.example.com/Windchill"
$env:WINDCHILL_WRS_API_ROOT = "/Windchill/servlet/odata"
$env:WINDCHILL_USERNAME = "<service-account>"
$env:WINDCHILL_PASSWORD = "<read-from-secret-manager>"
$env:WINDCHILL_SMOKE_PROJECT_ID = "<authorized-platform-project>"
```

Read-only connection and sync checks require the endpoint and credentials above.
Writeback additionally requires an explicit real-write flag and the platform's
approval controls. Do not reuse administrator or personal credentials, and do
not enable writeback until the target lifecycle, conflict, idempotency, audit,
and rollback behavior have been verified.

The plugin registry shape is illustrated by
[`platform-plugin-registry.example.json`](platform-plugin-registry.example.json).
