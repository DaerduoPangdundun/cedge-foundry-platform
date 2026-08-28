# Pipeline frontend architecture

`PipelineBuilder.tsx` and `PipelineBuilderRuntime.tsx` are the only TypeScript runtime entrypoints kept at the feature root. Implementation code is organized by responsibility:

- `clients/`: HTTP and project-resource adapters.
- `controllers/`: React orchestration and effect ownership.
- `core/`: shared frontend contracts and constants.
- `domain/`: pure transformation, parameter, join, and action models.
- `graph/`: graph composition and node presentation models.
- `integrations/`: handoffs to Contour, Data Connection, and Model Studio.
- `local/`: local upload, transform, join, output, and preview adapters.
- `mapping/`: mapping-blueprint import UI and validation.
- `outputs/`: output-type capability and persistence models.
- `panels/`, `view/`, `canvas/`, `welcome/`: presentation components only.
- `preview/`: table, profile, dock, and preference models.
- `scheduling/`: schedule projection and runtime models.
- `transform/`: transform editor sessions, views, and draft components.
- `workspace/`: workspace state, persistence, resource binding, and deployment models.

Dependency direction is `view -> controllers -> domain/clients`. Pure model directories must not import React, Blueprint, browser storage, or HTTP clients unless the file is explicitly a persistence adapter. The architecture checker validates the root boundary and targeted ownership rules against the current paths.

The graph workspace is the primary synchronous surface. History, proposals,
and outputs are interaction-gated lazy chunks so secondary workflows do not
inflate the initial Pipeline Builder download.
