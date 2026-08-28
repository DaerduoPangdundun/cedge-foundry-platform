# Workflow Lineage API Architecture

This package owns the backend workflow-lineage feature. Keep external callers on
`workflow_lineage_service.ts`; internal modules are split by responsibility so
new capabilities have an obvious home.

- `workflow_lineage_service.ts`: use-case facade that composes runtime, builder,
  settings, and relationship operations.
- `builder/`: read-only lineage graph projection from runtime capabilities.
- `relationships/`: relationship aggregate normalization, query, mutation, and
  persistence write operations.
- `settings/`: workflow-level settings persistence.
- `routes/`: HTTP request parsing and route DTO projection only.
- `persistence/`: workflow-lineage persistence contracts and scope helpers.

Allowed dependency direction:

```text
routes -> workflow_lineage_service -> builder
                                 -> relationships
                                 -> settings
relationships/settings -> persistence
```

Do not import HTTP route helpers from service, builder, settings, relationships,
or persistence modules. Do not import relationship persistence modules from the
builder; relationship overlays are applied through the service-provided
relationship aggregate.
