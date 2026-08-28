# Instrumentation and telemetry

Implemented:

- Every Function run records a request log, root execution span, and execution
  duration metric.
- AIP Logic blocks create child spans. Isolated TypeScript/Python executions
  create a worker child span and preserve bounded console output as Function
  telemetry logs.
- Optional OTLP/HTTP export emits logs, traces, and metrics with Function,
  version, run, organization, and space attributes.
- OTLP endpoints require HTTPS, except explicitly enabled loopback collectors.
  Standard `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`,
  `OTEL_EXPORTER_OTLP_TIMEOUT`, and `OTEL_SERVICE_NAME` configuration is used.
- Collector failure never changes a completed Function into a failed Function;
  the failed export is persisted as a telemetry warning.

Verification:

- Automatic request log/root span test: passed.
- Isolated runtime telemetry tests: passed.
- OTLP logs/traces/metrics payload, TLS policy, tenant scope, and fail-open
  persistence tests: 3 passed.

Remaining official parity:

- Language SDK APIs for user-defined spans and custom metrics.
- Automatic outbound HTTP request spans.
