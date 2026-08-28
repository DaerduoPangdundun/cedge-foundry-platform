# Data Connection frontend architecture

This feature owns the Foundry Data Connection workspace. The feature root is
intentionally documentation-only: add implementation files to the matching
layer or workflow folder instead of placing new files beside this README.

## Directory map

```text
data-connection/
├─ app/                    Page composition and route-level tests
├─ domain/                 Cross-surface types and pure business models
├─ i18n/                   Feature translation lookup helpers
├─ source-creation/
│  ├─ catalog/             Connector catalog and type cards
│  ├─ dialogs/             Project and blueprint import dialogs
│  ├─ domain/              Wizard state, persistence, and setup policy
│  ├─ home/                Source landing page and external stacks
│  ├─ styles/              Source-creation style entry points
│  └─ wizard/              Wizard shell, steps, controller, and styles
├─ panels/
│  ├─ source-live/         Live source, explore, stream, and virtual tables
│  ├─ sync/                Sync planning UI
│  ├─ workbench/           Browser, graph, preview, and detail surfaces
│  └─ writeback/           Governed write proposal review
├─ shared/
│  ├─ controllers/         Reusable React workflow controllers
│  ├─ domain/              Pure shared workflow models
│  └─ services/            API and project-resource clients
├─ connectors/             Lightweight connector manifests and documentation
└─ styles/                 Feature-wide and workbench aggregate styles
```

`source-creation/index.ts` and `panels/index.ts` are the local public entry
points. Use them for cross-folder imports when the required export is present;
inside one workflow, import the nearest implementation directly.

## Dependency direction

```text
app
├─ source-creation / panels
├─ shared/controllers
├─ domain
└─ i18n

source-creation / panels
├─ shared/controllers or shared/services
├─ shared/domain
├─ domain
└─ i18n

shared/controllers
├─ shared/services
├─ shared/domain
└─ domain

shared/services / shared/domain / domain
└─ platform contracts and transport helpers
```

Do not import `app/` from a child folder. Pure state transitions and selectors
belong in `domain/`, network or project-resource access belongs in
`shared/services/`, and React orchestration belongs in `shared/controllers/` or
the owning workflow folder. Co-locate tests with the implementation they cover.

## Runtime boundaries

Recurring sync UI must call the backend schedule API through
`shared/services/dataConnectionClient.ts`. The browser may choose labels,
controls, and refresh cadence, but it must not run sync timers, compute
authoritative due queues, or fabricate last-run status locally.

Source credential UI must also use the backend API. It may display credential
metadata, rotation status, diagnostics, and accept a password for rotation, but
it must not persist submitted secret values or mirror secret material into
registry, source, operation, sync, or browser read models.

`connectors/` may contain manifests, form-schema notes, display rules, and
lightweight UI planning. Heavy vendor SDK integrations, native adapters, sync
engines, and protocol runtimes belong outside the frontend feature.
