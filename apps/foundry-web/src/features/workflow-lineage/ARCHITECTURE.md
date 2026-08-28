# Workflow Lineage frontend architecture

`WorkflowLineage.tsx` is the only runtime entrypoint kept at the feature root. The feature is organized by ownership rather than by product-era filename prefixes:

- `bulk-actions/`: governed multi-resource operation models, hooks, dialogs, and tests.
- `client/`: typed, project-scoped HTTP transport only.
- `controllers/`: React orchestration, lifecycle, navigation, selection, and command ownership.
- `domain/`: pure workflow-lineage models, shared view contracts, formatting, and invariant helpers.
- `graph/`: canvas interaction, layout, selection, history, text nodes, presentation, and graph-specific UI.
- `home/`: landing view and home navigation.
- `integrations/`: explicit adapters for Code Lineage, Marketplace, object preview, run history, SQL Studio, and Workshop.
- `panels/`: presentation-only menus, docks, details, selectors, rails, and side panels.
- `persistence/`: browser draft, layout, graph, and sharing persistence adapters.
- `security/`: effective security analysis state and dialogs.
- `styles/`: shell and responsive style entrypoints. Graph, panel, home, and official-parity styles remain next to their owned surfaces.

The dependency direction is:

`WorkflowLineage.tsx -> controllers -> domain/client/persistence/integrations`

`WorkflowLineage.tsx -> graph/panels/home/security`

Presentation files must not call `apiGet`, `apiPut`, `apiPost`, or `apiDelete`. Network access belongs in `client/` or an explicitly named integration client/hook. Pure `domain/` files must not import React, Blueprint, DOM globals, browser storage, HTTP clients, or sibling product views. Browser persistence belongs in `persistence/`; cross-feature dependencies belong in `integrations/`.

The backend `/api/workflow-lineage` response and `#shared/workflow-lineage` types remain authoritative for graph semantics. The frontend may derive bounded view state, layouts, selections, and presentation state, but it must not rebuild authoritative lineage from unrelated browser registries.

## Composition limits

- The root entrypoint composes feature surfaces and delegates behavior; it does not own transport or persistence implementations.
- A controller may expose cohesive state and commands, but a single flat return object must not become the long-term public contract for every feature capability.
- Large panels are split by independently testable product surface.
- Shared graph interaction types have one canonical declaration.
- CSS is split by shell, graph canvas, node/edge presentation, panels, and responsive behavior rather than accumulated in one global file.

## Refactoring rules

Moves must preserve the existing shared API and product behavior. Tests stay next to their implementation. Architecture guards validate directory ownership and dependency direction rather than requiring incidental imports in one historical file path.
