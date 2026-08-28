# Add functions to a Marketplace product

Implemented packaging and installation contract:

- A Marketplace product can carry complete published Function definitions and
  their immutable Code Repository artifact bytes.
- Package validation verifies artifact size and SHA-256, and requires the
  Function definition to bind the same build digest.
- Source code is optional; executable artifact bytes are always packaged so an
  installation does not depend on recompiling the backing repository.
- Both official resolution modes are represented:
  - deduplication mode starts at `0.1.0`, increments the installed minor
    version on upgrades, and preserves installed Function identity and API
    name;
  - stable mode preserves the packaged semantic version and API name, and
    allocates a new Function identity when the same packaged version conflicts.
- Custom and source alias values are resolved from installation inputs or their
  packaged defaults and persisted with the installation Function resolution.
- Installation manifests remain project/tenant scoped and pass through the
  existing governed Marketplace draft and review lifecycle.

Minimal verification:

- Focused tests prove digest validation and tamper rejection.
- Deduplication tests prove first-install `0.1.0`, minor-version upgrade, and
  installed identity/API-name preservation.
- Alias tests prove installation-time custom and source remapping.
- API TypeScript checking passes.

Still required for full official parity:

- Product authoring UI for selecting a Function and version.
- Stable-mode collision checks against the live target Ontology Function
  catalog and automatic upstream dependency retargeting.
- TypeScript v1 `@Static()` input overrides.
- Review approval followed by live target Function publication and browser
  installation proof.

Official reference:

- [Add functions to a Marketplace product](https://www.palantir.com/docs/foundry/functions/marketplace-functions/)
