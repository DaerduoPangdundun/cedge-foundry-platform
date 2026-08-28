# Object Explorer

This directory keeps the implementation plan for the platform-level Object
Explorer application.

## Boundaries

- Palantir documentation is referenced by URL only. Downloaded page and image
  copies are intentionally excluded from the public repository.
- Runtime application code lives under
  `apps/foundry-web/src/features/object-explorer/`.
- Object types, groups, links, records, and Actions must come from the active
  tenant-scoped platform runtime. Reference screenshots are visual guidance,
  not a source of sample business data.
- New or changed source files must remain below 1,500 lines.

Official source: <https://www.palantir.com/docs/foundry/object-explorer/overview/>
