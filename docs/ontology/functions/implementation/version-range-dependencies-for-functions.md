# Version range dependencies for functions

Official contract implemented:

- Function consumers can choose either an exact immutable version or a version
  range; a request cannot specify both.
- Version ranges use Semantic Versioning precedence and the NPM-compatible
  comparator model. Workshop and Actions persist the supported backward-
  compatible caret form, including the official `0.x` boundaries.
- Serverless execution resolves the maximum currently published satisfying
  version. Stable ranges do not select prereleases.
- Deployed execution resolves only the version currently running in the
  deployment. Execution fails closed when that version does not satisfy the
  requested range.
- Action creation and revision persist the explicit range. Action and Workshop
  execution forward that range instead of silently converting it to a pinned
  version.
- Action execution provenance records both the resolved immutable Function
  version and the requested version range.
- Workshop draft normalization preserves explicit Function dependency ranges.

Supported caret examples:

| Range | Included | Excluded |
| --- | --- | --- |
| `^1.2.3` | `1.2.3`, `1.9.0` | `2.0.0` |
| `^0.2.3` | `0.2.3`, `0.2.9` | `0.3.0` |
| `^0.0.4` | `0.0.4` | `0.0.5` |

Current verification:

- Range parser tests cover stable caret ranges, `0.x` boundaries, comparator
  sets, prerelease exclusion, and invalid syntax.
- Serverless tests prove maximum-satisfying resolution and no-match failure.
- Deployed integration tests prove current-deployment resolution and mismatch
  failure.
- Action executor tests prove range forwarding and provenance capture.
- Action creation/revision tests prove explicit range persistence, pinning
  cleanup, invalid-range rejection, and `0.x` support.
- Workshop normalization tests prove range preservation.

Operational caveat:

Automatic range upgrades intentionally trade strict immutability at the
consumer configuration boundary for runtime compatibility resolution. Consumers
with zero tolerance for accidental non-major breaking changes should pin an
exact Function version.
