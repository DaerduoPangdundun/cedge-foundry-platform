# Code Repositories architecture

This feature follows the Palantir Code Repositories product model while keeping Foundry Platform-specific integrations explicit. The public entry point remains `CodeRepositories.tsx`; implementation files belong to a product domain rather than the feature root.

## Product model

Palantir documents five repository-level navigation surfaces:

| Product surface | Local ownership |
| --- | --- |
| Code | `ide/`, `workspace/`, `integrations/`, `version-control/source-control/` |
| Branches | `version-control/branches/` |
| Pull requests | `version-control/pull-requests/` |
| Checks | `delivery/checks/` |
| Settings | `settings/` |

Build, preview, test, editor helpers, and source control are Code-workspace capabilities rather than additional primary tabs. Lineage and repository activity are local auxiliary modes and must not be added to `CodePrimaryMode`.

Official references:

- [Code Repositories overview](https://www.palantir.com/docs/foundry/code-repositories/overview/index.html)
- [Navigate a repository](https://www.palantir.com/docs/foundry/code-repositories/navigation)
- [Repository settings](https://www.palantir.com/docs/foundry/code-repositories/repository-settings)
- [Branch settings](https://www.palantir.com/docs/foundry/code-repositories/branch-settings)

## Directory ownership

```text
CodeRepositories.tsx       Stable public entry point
app/                       Feature entry composition
home/                      Repository discovery and creation
workspace/                 Repository shell and lazy surface composition
ide/                       Editor, explorer, and search
version-control/           Branches, pull requests, commits, source control
delivery/                  Builds, checks, and preview models
settings/                  Personal and repository administration
integrations/              Libraries, data connections, and resource imports
lineage/                    Local lineage auxiliary surface
activity/                   Local repository activity auxiliary surface
controllers/               Stateful use-case orchestration
clients/                   Typed HTTP boundaries grouped by capability
domain/                     Network-free feature contracts and utilities
shared/                     Feature-wide presentation primitives only
styles/                     Feature entry styles
```

## Dependency direction

```text
public entry -> app -> controller model -> workspace/home surfaces
                                      -> controllers -> clients -> shared API
                                      -> domain
surface components -------------------------------> domain
```

- Views consume surface-owned models. They do not receive the internal flat controller.
- Controllers coordinate use cases and state; they do not render UI.
- Clients own HTTP calls and shared API response contracts. Components do not call `apiGet`, `apiPost`, `apiPut`, or `apiDelete` directly.
- Domain files do not import React or networking.
- Cross-domain imports should target the owning domain directly. Do not recreate generic `hooks/`, `services/`, `panels/`, or `dialogs/` buckets.
- New root-level implementation files are prohibited. Add only a stable public entry point or documentation at the feature root.

## Controller boundary

`useCodeRepositoriesControllerState` may remain a flat internal orchestration graph. `createCodeRepositoriesControllerModel` is the mandatory boundary before the graph reaches views. It exposes:

- `home`
- `workspace.shell`, `workspace.chrome`, and `workspace.dialogs`
- panel-level `workspace.ide.*` models
- page-level `workspace.modes.*` models

This keeps changes in one IDE panel or repository page from expanding every downstream component contract.
