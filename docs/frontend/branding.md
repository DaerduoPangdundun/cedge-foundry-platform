# Frontend Branding

`apps/foundry-web` keeps product branding in `src/branding/brandConfig.ts`.
The default brand is `cedge`; mainland builds can explicitly select
`mainland`.

## Brand Selection

Brand selection is resolved in this order:

1. `VITE_FOUNDRY_BRAND`
2. `VITE_FOUNDRY_MARKET`
3. URL query `?brand=...`
4. URL query `?market=...`
5. `cedge`

Supported aliases:

- Mainland: `mainland`, `cn`
- Cedge overseas: `cedge`, `overseas`, `global`, `intl`, `international`

## Asset Location

Brand assets live under:

```text
apps/foundry-web/public/assets/branding/<brand-id>/
```

The Cedge assets are normalized as:

```text
apps/foundry-web/public/assets/branding/cedge/mark.svg
apps/foundry-web/public/assets/branding/cedge/wordmark.svg
apps/foundry-web/public/assets/branding/cedge/brand-visual.jpg
```

`shellMark` is used by the signed-in product top bar. `marketingMark` is used
by the public marketing shell and may be a full wordmark.
