# Tooling layout

`tools/` contains executable repository tooling. New scripts belong in the
domain directory that owns their lifecycle; keep a test next to the script it
tests.

| Directory | Scope |
| --- | --- |
| `architecture_checks/` | Cross-cutting architecture and boundary checks |
| `database/` | PostgreSQL schema, backup, retention, query-plan, and DB maintenance tooling |
| `demos/singapore/` | Singapore maritime, aquaculture, OceansX, and port-call demo tooling |
| `deployment/` | Docker, local runtime, release helpers, admin seeding, and platform operations |
| `integrations/codebeamer/` | Codebeamer connector and write-back smoke tooling |
| `integrations/matlab/` | MATLAB connector and Python bridge tooling |
| `integrations/windchill/` | Windchill connector and browser smoke tooling |
| `lib/` | Shared tool-only contracts and helpers |
| `maintenance/` | Cross-domain cleanup, inspection, and reconciliation tooling |
| `quality/` | Product checks, audits, isolated tests, probes, and smoke checks |
| `storage/` | Data Connection, object-store, materialization, mirror, and readiness tooling |
| `data/` | Fixture generation, seed/export/import, long-turn samples, and media preparation |

Run scripts from the repository root. Package scripts and deployment manifests
are the supported entry points; do not rely on the script's directory as the
current working directory.
