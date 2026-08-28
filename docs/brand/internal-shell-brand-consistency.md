# Internal Shell Brand Consistency

Date: 2026-07-03

## Problem

The public homepage and signed-in overview shell had already moved to the
CedgeCo. Foundry brand, but several internal product home surfaces still showed
the older mainland workspace identity:

- `RJ`
- `平台工作区`

This showed up most clearly after opening internal modules such as AIP Logic
and AIP Agent Studio. The first signed-in overview top bar displayed
`CedgeCo. Foundry`, while module-level home views switched the left context
crumb back to `RJ / 平台工作区`.

## Root Cause

Branding was split across two implementation paths.

The main signed-in top bar already used the shared brand configuration from:

```text
apps/foundry-web/src/branding/brandConfig.ts
```

That configuration resolves the active brand and exposes the shell mark,
wordmark, product name, and market-specific defaults.

However, several module home pages were not using that shared brand source.
They rendered their own top-bar crumb with hard-coded JSX:

```tsx
<div className="product-top-bar__home-brand">
  <strong>RJ</strong>
  <span>平台工作区</span>
</div>
```

Because those fragments were local to each feature, changing the homepage or
the main top bar did not update the internal module chrome.

## Affected Areas

The legacy local brand crumb existed in these internal homes:

- Files catalog home
- Marketplace home
- AIP Logic home
- AIP Agent Studio home
- Workshop home
- Notepad home

The symptom was visual inconsistency rather than a backend/runtime issue. The
active brand was already configured correctly; only feature-local UI fragments
were bypassing it.

## Fix

The internal home crumb now uses a shared component:

```text
apps/foundry-web/src/components/layout/ProductHomeBrand.tsx
```

`ProductHomeBrand` reads from `productBrand` and renders:

- `productBrand.shellMark`
- `productBrand.shellWordmark`, when available
- `productBrand.productShortName`, as a fallback for text-only brands

The feature homes now import and render that shared component instead of
hard-coding `RJ`.

The top-bar stylesheet was also updated so the shared home crumb supports both
image marks and text marks, and collapses cleanly on narrow viewports by keeping
the mark visible while hiding the wordmark.

## Branding Rule

Internal product chrome must not hard-code brand names, old initials, or market
labels.

Use the shared brand configuration and components:

- Use `ProductTopBar` for the main shell brand.
- Use `ProductHomeBrand` for module home context crumbs.
- Use `BrandMark` only when a feature needs to render a configured mark in a
  custom surface.
- Keep all brand identity values in `brandConfig.ts` unless there is a
  documented market-specific exception.

## Regression Check

Search for these patterns before shipping brand changes:

```powershell
rg -n "<strong>RJ</strong>|平台工作区|product-top-bar__home-brand" apps/foundry-web/src
```

Expected result:

- No feature-local `<strong>RJ</strong>` brand fragments.
- `product-top-bar__home-brand` should resolve through
  `ProductHomeBrand.tsx`, except for intentional low-level styling references.

## Future Work

If additional market brands are added, `ProductHomeBrand` should remain the
single internal crumb entry point. That keeps public, signed-in shell, and
module-level surfaces aligned when `VITE_FOUNDRY_BRAND`, `VITE_FOUNDRY_MARKET`,
or URL brand overrides are used.
