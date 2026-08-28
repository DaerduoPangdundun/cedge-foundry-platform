# Data Connection Source Credentials

Data Connection does not store source credential material in registry JSON,
project resources, sync records, operation records, or browser state.

This folder owns the source-scoped credential control plane:

- `listDataConnectionSourceCredentials(...)` returns public metadata for each
  source: required/configured/missing state, platform secret ref, rotation
  policy, next rotation time, and diagnostics.
- `rotateDataConnectionSourceCredential(...)` writes the new secret value
  through the platform secret store with purpose `data_connection_credential`.
- Secret values are accepted only on the rotate request and are never returned.
- Source credentials use project/resource scope when available, so a project
  source can rotate independently from another project using the same source
  type.

The credential store requires the platform `PlatformSecretStore`, which in turn
requires dedicated platform secret persistence. If that persistence is not
configured, the Data Connection route reports the source credential service as
unavailable instead of falling back to files or environment variables.

This closes the source-credential vault and rotation control-plane gap. It does
not implement generic outbound webhook execution by itself; webhook execution
still needs request schema validation, rate limits, and audit capture.
