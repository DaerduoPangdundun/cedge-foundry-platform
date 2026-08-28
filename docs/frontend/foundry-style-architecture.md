# Foundry Web Style Architecture

This document defines the target style architecture for `apps/foundry-web`.
The goal is to keep global CSS small, make feature styles owned by their
feature modules, and align style loading with the existing lazy section
boundaries.

## Goals

- Keep `src/styles` limited to app-wide foundation, shell, theme, and
  responsive rules.
- Co-locate business UI styles with the feature or component that owns them.
- Keep section CSS imported from the same lazy feature boundary as the section
  component.
- Split large feature CSS by real UI ownership, not by arbitrary visual
  categories.
- Use shared components or design tokens for repeated cross-feature patterns.

## Layers

```text
App shell
  App-level auth, runtime state, navigation, layout, and global providers.

Section registry
  section-renderers.tsx owns section registration and lazy loading.

Feature modules
  Each business section owns its TSX, model helpers, local components, and CSS.

Shared components
  Cross-feature UI components live under src/components and own their CSS.

Foundation styles
  Global tokens, reset, Blueprint overrides, shell layout, and responsive rules.
```

## Directory Rules

Global styles stay in:

```text
src/styles/
  foundation.css
  layout.css
  responsive.css
  auth.css
```

Business section CSS must not be added to `src/styles`, including temporary
shim files that only forward imports into `src/features`.

Feature styles should live with their feature entry or subcomponent:

```text
src/features/agent-studio/
  AgentStudio.tsx
  AgentStudio.css
  home/
    AgentStudioHome.tsx
    AgentStudioHome.css
  wizard/
    AgentStudioWizard.tsx
    AgentStudioWizard.css
  editor/
    AgentStudioEditor.tsx
    AgentStudioEditor.css
```

Shared component styles should live with the shared component:

```text
src/components/layout/
  ProductRail.tsx
  ProductRail.css
```

## Import Rules

- `src/styles.css` imports only global foundation styles.
- A feature entry imports its own feature-level CSS.
- A large subcomponent imports its own CSS when the style ownership is local.
- `App.tsx` and `src/styles.css` should not import business section CSS.
- Feature entries should import `./Feature.css` directly instead of routing
  through `src/styles/*.css` shim files.

Example:

```tsx
// src/features/agent-studio/AgentStudio.tsx
import "./AgentStudio.css";
```

```tsx
// src/features/agent-studio/home/AgentStudioHome.tsx
import "./AgentStudioHome.css";
```

## Naming Rules

The current global CSS model is retained for now. Feature classes must keep a
feature prefix to avoid collisions:

- `agent-studio-*`
- `aip-logic-*`
- `dc-*`
- `workflow-lineage-*`
- `pipeline-*`
- `home-*` for the overview home surface.
- `capability-*` for business capability surfaces.

Use BEM-like element and modifier names when useful:

```css
.agent-studio {}
.agent-studio__topbar {}
.agent-studio--home {}
```

Cross-feature visual reuse should happen through shared components or design
tokens, not by reusing another feature's class names.

## Design Patterns

- Feature-Sliced Design: business areas own their implementation surface.
- Co-location: TSX and CSS live together when they change together.
- Lazy Boundary: section CSS is imported from the lazy section module.
- Shell + Feature: `App.tsx` composes global state and passes data into
  features through props.
- Registry / Strategy: `section-renderers.tsx` maps section ids to renderers
  instead of scattering conditional rendering.
- Design Token: reusable colors, spacing, surfaces, and text colors belong in
  `foundation.css`.
- Shared Component: repeated panels, headers, empty states, and toolbar
  patterns become components only after they are reused in multiple features.

## Transition Plan

1. Keep `src/styles` as the global foundation layer.
2. Move feature-owned CSS from `src/styles` into each feature directory.
3. Split large feature CSS files by submodule ownership:
   - `aip-logic`: builder, canvas, run panel, eval, shared panels.
   - `agent-studio`: home, wizard, editor, shared shell.
   - `data-connection`: source catalog, source wizard, browser, preview.
   - `workflow-lineage`: graph, detail panel, filters, summary.
4. Extract shared components only when the same pattern appears in multiple
   features.
5. Keep build verification mandatory after each transition step.

## Current Transition Status

- Feature-owned section styles have been moved out of `src/styles` and into
  their owning feature directories.
- `layout.css` is now an ordered global entrypoint split under
  `src/styles/layout/` across app grid, product rail, app panes, home
  app shell panes, workspace navigation, workspace banner, and shared
  primitives.
- `responsive.css` is now an ordered global entrypoint split under
  `src/styles/responsive/` by breakpoint. It now focuses on app shell, rail,
  pane, and remaining shared layout behavior.
- `overview` now owns the former home surface styles in `Overview.css`,
  including its narrow breakpoint rules.
- `capabilities` now owns capability alignment and catalog styles through
  `CapabilityAlignmentPanel.css` and `CapabilityCatalog.css`, including
  feature-specific responsive rules.
- The former `foundry-workspace.css` global entrypoint has been removed.
  Ontology overview, ontology graph, object detail, sources, actions,
  toolboxes, scenarios, governance, `BusinessCapabilityList`, and shared
  common component styles now import their CSS from the owning module.
- The temporary `src/styles/*.css` feature forwarding shims have been removed;
  lazy feature entries now import their own CSS directly.
- `agent-studio` now uses `AgentStudio.css` as an ordered CSS entrypoint with
  rules split across base, home, wizard, editor, and responsive files.
  `wizard/AgentStudioWizard.css` is also an ordered entrypoint split across
  shell, type chooser, identity/location, panels, options, review/publish, and
  footer files.
  `editor/AgentStudioEditor.css` is also an ordered entrypoint split across
  shell, overview, configuration, application variable, canvas, run, and
  details panel files.
- `data-connection` now uses `DataConnectionApp.css` as an ordered CSS
  entrypoint with rules split across base, source creation, source live panels,
  workbench, sync planner, and responsive files.
  `source-creation/SourceCatalogWizard.css`, `source-creation/SourceSetup.css`,
  `panels/SourceLivePage.css`, and `DataConnectionWorkbench.css` are now
  ordered entrypoints split by catalog, wizard, setup, workbench graph/detail,
  live source, preview, and operation feed ownership.
- `aip-logic` now uses `AipLogic.css` as an ordered CSS entrypoint with rules
  split across home, builder shell, builder canvas, debugger, run panel, eval,
  side rail, and responsive files.
  `builder/canvas/LogicBuilderCanvas.css` is also an ordered entrypoint split
  across configured canvas, shared cards, canvas controls, semantic search,
  use-LLM, trace, semantic output, and initial output files.
- `workflow-lineage` now uses `WorkflowLineage.css` as an ordered CSS
  entrypoint with rules split across shell, graph, preview dock, home, side
  panel, official graph, and responsive files.
- `pipeline` now uses `PipelineBuilder.css` as an ordered CSS entrypoint with
  rules split across builder shell, canvas, welcome state, join editor, graph,
  preview/output panels, and responsive files.
- `code` now uses `CodeRepositories.css` as an ordered CSS entrypoint with
  rules split across developer home, workspace shell, dialogs, editor,
  lineage, repository panels, diff/status, and responsive files.
- `marketplace` now uses `Marketplace.css` as an ordered CSS entrypoint with
  rules split across shell, product menu, help, catalog, detail,
  installations, install guide, install dialog, and responsive files.
- `workshop` now uses `Workshop.css` as an ordered CSS entrypoint with rules
  split across shell, sidebar, canvas, inspector, and responsive files.
- `aip-control` now uses `AipControlPanel.css` as an ordered CSS entrypoint
  with rules split across shell, home, settings, model settings, and
  responsive files.
- `files` now uses `FilesExplorer.css` as an ordered CSS entrypoint with rules
  split across files home, project workspace shell, create menu, files table,
  details panel, utility rail, and modal files.
- `resource-management` now uses `ResourceManagement.css` as an ordered CSS
  entrypoint with rules split across shell, summary, charts, table, config,
  and responsive files.
- `CreateObjectTypeDialog` now owns the former object wizard CSS from its
  component directory, split across shell, choice/location, form, properties,
  actions, and summary files.
- `ReviewChangesDialog` now owns the former review changes CSS from its
  component directory.
- `RuntimeAssistDrawer` now owns the former assist drawer CSS from its feature
  directory, split across drawer, inspector/detail cards, JSON block, object
  preview dock, and preview state files.
## Guardrails

- New business section CSS must not be added to `src/styles`.
- Feature CSS over roughly 1,000 lines should be reviewed for submodule splits.
- Shared CSS classes should be avoided unless they belong to a shared component.
- Hard-coded colors in feature CSS should be converted to foundation tokens
  when they represent reusable product semantics.
