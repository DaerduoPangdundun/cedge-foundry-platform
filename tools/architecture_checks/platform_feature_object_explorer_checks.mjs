import { sourceWithoutComments } from "./platform_feature_check_helpers.mjs";

const FEATURE_ROOT = "apps/foundry-web/src/features/object-explorer/";
const PRESENTATION_DIRECTORIES = ["app/", "catalog/", "explore/", "filters/", "records/", "search/"];
const HTTP_TOKEN = /\b(?:apiGet|apiPost|apiPut|apiDelete|withProjectIdQuery|withProjectResourceQuery)\b/;
const DOMAIN_SIDE_EFFECT = /(?:from ["']react["']|\bwindow\b|\bdocument\b|\bnavigator\b|localStorage|sessionStorage|apiGet|apiPost)/;

export function checkObjectExplorerBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (!file.startsWith(FEATURE_ROOT)) {
    if (/object-explorer\/(?:app|client|controllers|domain|explore|filters|persistence|presentation|records|routing|search|styles)\//.test(source)) {
      errors.push(`${file}: cross-feature Object Explorer imports must use its public adapter`);
    }
    return;
  }
  const relative = file.slice(FEATURE_ROOT.length);

  if (!relative.includes("/") && /\.(?:ts|tsx)$/.test(relative) && relative !== "ObjectExplorerApp.tsx") {
    errors.push(`${file}: Object Explorer root must contain only the stable runtime entrypoint`);
  }

  if (relative === "ObjectExplorerApp.tsx") {
    if (!source.includes('./app/ObjectExplorerAppView')) {
      errors.push(`${file}: Object Explorer entrypoint must delegate to the app composition module`);
    }
    if (HTTP_TOKEN.test(source)) {
      errors.push(`${file}: Object Explorer entrypoint must not own transport`);
    }
  }

  if (PRESENTATION_DIRECTORIES.some((directory) => relative.startsWith(directory)) && HTTP_TOKEN.test(source)) {
    errors.push(`${file}: Object Explorer presentation modules must delegate HTTP to the client boundary`);
  }

  if (relative.startsWith("domain/") && DOMAIN_SIDE_EFFECT.test(source)) {
    errors.push(`${file}: Object Explorer domain modules must remain deterministic and browser-free`);
  }

  if (relative === "client/objectExplorerClient.ts") {
    for (const token of [
      'withProjectIdQuery("/api/action-types", projectId)',
      'withProjectResourceQuery(',
      '`/api/search?${params.toString()}`',
      '`/api/objects/search?${params.toString()}`',
      '`/api/objects/query${params.size',
      '`/api/objects/aggregate${params.size'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Explorer client must retain governed project-scoped transport (${token})`);
      }
    }
  }

  if (relative === "public/objectExplorerPublic.ts") {
    for (const token of [
      "ObjectExplorerFilterBuilder",
      "objectExplorerApiFilterExpression",
      "objectTypeGroups",
      "useObjectExplorerQuery",
      "objectExplorerRecordRoute"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Object Explorer public adapter must retain its supported cross-feature contract (${token})`);
      }
    }
  }
}
