# Public release checklist

This repository is a public-distribution snapshot initialized without the
private repository's Git history. It intentionally excludes private client
code, all deployment assets and runbooks, private engineering-cost test data,
internal progress journals, downloaded third-party documentation snapshots,
and third-party PDFs without a confirmed redistribution grant.

## Automated gate

```powershell
npm run public:release:check
```

The gate rejects known private paths, live deployment identifiers, common
high-confidence credential formats, root-level documentation clutter, and an
incomplete licensing bundle.

## Required before publication

- Obtain legal review of the Cedge Foundry Platform Modified Apache License 2.0,
  commercial terms, contributor grant, revenue definition, and trademark policy.
- Describe the project as source-available, not as Apache-2.0 or OSI open source.
- Confirm that the project owner has the right to license every remaining source
  file and first-party asset.
- Generate a complete third-party notice/SBOM from the release build. The current
  npm tree is predominantly MIT, Apache-2.0, ISC, and BSD, but also contains
  LGPL-3.0-or-later packages through the Parquet/ZenFS dependency chain.
- Keep third-party fonts and map assets out of this repository unless their
  licence notices and redistribution terms have been reviewed and preserved.
- Review optional native binaries and container images separately; source-code
  licence review does not establish redistribution rights for every runtime
  image or external tool.
- Run credential scanning against the new root commit before pushing to a public
  remote.

This checklist is engineering release guidance, not legal advice.
