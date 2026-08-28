# Control Panel Progress

Updated: 2026-06-13

## Current stopping point

Control Panel construction is paused after the current governance/export functional group. Do not continue adding new Control Panel modules unless a new requirement is opened.

This checkpoint focuses on turning the Control Panel from placeholder settings into operational admin surfaces backed by existing APIs, Blueprint UI components, approval requests, lifecycle actions, and exportable governance queues.

## Frontend implementation policy

- Touched Control Panel TSX uses Blueprint components for interactive controls.
- No raw native `<button>`, `<input>`, `<select>`, or `<textarea>` remain in `apps/foundry-web/src/features/control-panel/**/*.tsx`.
- UI actions are only wired when there is a real backend/API path or a real frontend-only artifact such as CSV export.
- CSV exports avoid token/secret material. Service account/API-key exports include metadata only.

## Completed major capabilities

### Core administration

- Authentication:
  - Identity source create/update/delete.
  - Session visibility and session revoke.
  - Export identity sources and sessions.
- Organization permissions:
  - User create/update/delete.
  - Group create/update/delete.
  - Role/direct permission visibility.
  - Export users, groups, and roles.
- Service accounts and API keys:
  - Service account create/update/enable/disable/delete.
  - API key create/delete.
  - One-time token copy flow.
  - Export service account and API key metadata without secret tokens.
- Approvals:
  - Approval inbox.
  - Approve/reject actions.
  - Export filtered approval queue.

### Platform/runtime visibility

- Runtime capabilities:
  - Runtime flags and business capability coverage.
  - Export runtime capability coverage.
- Persistence:
  - Persistence/database usage visibility.
  - Export persistence usage table.
- Audit log:
  - Filtered audit event review.
  - Export audit events.
- User activity metrics:
  - Activity signal review.
  - Export filtered activity signals.
- Plugin registry:
  - Runtime plugin registry health, active/inactive status, diagnostics, selected plugin detail.
  - Approval request for inactive/problem plugins.
  - Export filtered plugin metadata and diagnostic summary.

### Governance and product surfaces

- Governance overview:
  - Snapshot summary plus approval queue.
  - Export governance snapshot and queue.
- Foundry suite:
  - Suite/module access posture.
  - Export filtered suite rows.
- Platform experience:
  - Navigation, applications, home actions, scenario surfaces, module status, and usage signals.
  - Export filtered experience rows.
- Contact information:
  - Contact directory review.
  - Export contact directory.
- Resource management:
  - Resource archive/restore.
- Code Workbook profiles:
  - Repo/template/build profile review.
  - Repo archive/restore.
  - Export filtered profile rows.
- Data connection governance:
  - Connector governance rows.
  - Export filtered connector metadata without credentials.

## Current functional group completed

The final functional group added CSV export to all remaining governance registry panels that already had real read/approval behavior:

- Action Registry
- Toolbox Registry
- Object Databases
- Modeling Objective
- Logic Governance
- Network Egress
- Email Settings
- Content Security Policy
- Plugin Registry

Each export uses the panel's current filtered row set, so the downloaded CSV matches what the admin is currently reviewing.

## Known boundaries

- Some panels still depend on the current backend registry/settings APIs and may show partial-load warnings if optional registries are unavailable.
- The Control Panel is now broad enough for current use, but it is not a finished enterprise admin product in the sense of every setting having a write endpoint.
- Full browser visual verification was not run in this checkpoint.
- Full project typecheck can still include unrelated errors outside this Control Panel slice; use focused/filtered verification for this checkpoint unless those global errors are being addressed.

## Verification run for this checkpoint

Commands run from `D:\foundry_platform`:

```powershell
rg -n "<input|<select|<textarea|<button" apps/foundry-web/src/features/control-panel -g "*.tsx"
```

Result: no matches.

```powershell
git diff --check -- apps/foundry-web/src/features/control-panel apps/foundry-web/src/i18n/locales/en-US/control-panel.ts apps/foundry-web/src/i18n/locales/zh-CN/control-panel.ts apps/foundry-web/src/i18n/locales/en-US/control-panel-governance.ts
```

Result: passed; only existing CRLF normalization warnings were reported.

```powershell
$output = npm --prefix apps/foundry-web run typecheck 2>&1
$patterns = 'ActionRegistryPanel|ToolboxRegistryPanel|ObjectDatabasesPanel|ModelingObjectivePanel|LogicGovernancePanel|NetworkEgressPanel|EmailSettingsPanel|ContentSecurityPolicyPanel|PluginRegistryPanel|control-panel\.ts|control-panel-governance|aipControl\.(actionRegistry|toolboxRegistry|objectDatabases|modeling|logic|networkEgress|email|csp|plugins)\.download|ControlPanelHome|ControlPanelResponsive'
$filtered = $output | Select-String -Pattern $patterns
```

Result: no filtered errors for this Control Panel export closure slice.

## Recommended next step if reopened

If Control Panel work is reopened, start with runtime/browser verification of the highest-traffic panels:

- Service accounts and API keys
- Authentication
- Organization permissions
- Approvals
- The nine governance registry export panels

After that, decide whether remaining placeholder-like settings need real backend write APIs or should stay read-only governance dashboards.
