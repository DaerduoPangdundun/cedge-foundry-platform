# Foundry Platform Connectors

This package owns connector runtime contracts and reusable test helpers for
heavy Data Connection runtimes.

Connector runtime packages may contain vendor SDK clients, protocol parsers,
fixture-driven simulators, and runtime-specific validation. They must not import
API route handlers, frontend modules, or app-specific control-plane code.

Use `npm --prefix packages/connectors run test` for contract tests and
`npm --prefix packages/connectors run typecheck` for static validation.
