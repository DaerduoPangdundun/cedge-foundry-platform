# AIP Logic and Ontology acceptance

This harness verifies the runtime boundary between project-scoped AIP Logic and the Ontology using two real, independently authenticated users. It does not create users, bootstrap authentication, reset credentials, or alter PostgreSQL.

## Required identities

Configure two existing users in `.env` or in the process environment. The harness never prints usernames, passwords, cookies, or CSRF tokens.

```text
PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_A_USERNAME=
PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_A_PASSWORD=
PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_A_ORGANIZATION_ID=
PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_A_SPACE_ID=
PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_B_USERNAME=
PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_B_PASSWORD=
PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_B_ORGANIZATION_ID=
PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_B_SPACE_ID=
```

The selected project must contain a deliberate authorization fixture:

- at least one object type with different authorized row counts and a concrete object visible to only one user;
- at least one common object whose properties are redacted differently;
- a published link type that supports Search Around from the common object;
- Logic Functions and Evaluation Suites visible to both users.

Inspect the CLI without credentials, then run the credential-name-only preflight:

```powershell
npm run aip:logic:ontology:acceptance -- --help
npm run aip:logic:ontology:acceptance -- --check-config
```

`--check-config` never logs in and never prints configured values. It emits only the
names of missing variables and exits with code `2` until the configuration is complete.
Add `--execute` to the preflight to include Function, Suite, and input requirements.

## Read-only acceptance

```powershell
npm run aip:logic:ontology:acceptance -- --project-id <project-id>
```

Use `--object-type-id`, `--link-type-id`, and `--direction incoming|outgoing` to pin the security fixture. Without them, the harness selects common published types and the strongest concrete visibility difference.

The read-only gate proves project access, common published Ontology types, authorized count differences, 403/404 direct denial for a hidden object, property redaction, governed link traversal, visible Logic registry entries, and actor-scoped Run/Eval history. Any missing proof exits nonzero.

## Execution and result Dataset acceptance

Execution persists Logic Run/Eval history and appends Evaluation results to the suite's configured project Dataset. Enable it explicitly:

```powershell
npm run aip:logic:ontology:acceptance -- --execute `
  --project-id <project-id> `
  --function-id <function-id> `
  --suite-id <suite-id> `
  --function-input-json '{"input":"value"}'
```

The Function and Suite must be visible to both users. The Suite must have a project-scoped `resultDataset` binding. The gate executes in `read_only` Logic mode with `dryRun: true` for action safety, then verifies each `resultDatasetWrite` receipt against the project resource file listing.

Passing local model tests or HTTP health checks is not runtime acceptance. A passing harness result is tied to the selected database, tenant, project, users, Ontology version, Function/Suite definitions, and execution time shown by that run.
