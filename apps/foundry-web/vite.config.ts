import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { defineConfig } from "vitest/config";
import { mergeConfig } from "vite";
import { brandFaviconHref, brandFaviconType, resolveProductBrand } from "./src/branding/brandConfig";
import { foundryInitialShellBlueprintIconNames } from "./src/vendor/blueprint-icon-runtime-config";
import { canonicalLocalAuthDocument, foundryApiProxyOptions } from "./local-auth-origin";
import { foundryPublicAssets } from "./vite.public-assets";

const appDir = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = resolve(appDir, "../..");
const configRequire = createRequire(import.meta.url);
function publishedModule(id: string): string {
  const manifest = configRequire.resolve(`${id}/package.json`);
  const module = configRequire(manifest).module;
  if (typeof module !== "string") throw new Error(`${id} must publish an ESM module entry for the shared React test graph.`);
  return resolve(dirname(manifest), module);
}
const apiProxyTarget = process.env.FOUNDRY_API_PROXY_TARGET || process.env.PLATFORM_FOUNDRY_API_PROXY_TARGET || "http://127.0.0.1:8790";
const initialProductBrand = resolveProductBrand(process.env.VITE_FOUNDRY_BRAND ?? process.env.VITE_FOUNDRY_MARKET);
const initialDocumentMetadata = {
  faviconHref: brandFaviconHref(initialProductBrand.shellMark),
  faviconType: brandFaviconType(initialProductBrand.shellMark),
  title: initialProductBrand.productShortName
};

function isRemovedWorkspaceBasePath(pathname: string): boolean {
  return pathname.split("/").filter(Boolean)[0] === "speed";
}

function rejectRemovedWorkspaceBase(req: { url?: string }, res: { statusCode: number; end: (body?: string) => void }): boolean {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (!isRemovedWorkspaceBasePath(url.pathname)) return false;
  res.statusCode = 404;
  res.end("Not Found");
  return true;
}

function manualChunks(id: string): string | undefined {
  const normalizedId = id.replace(/\\/g, "/");
  const foundrySourceChunk = foundryWebSourceChunk(normalizedId);
  if (foundrySourceChunk) return foundrySourceChunk;
  const sharedSourceChunk = sharedSourceChunkFor(normalizedId);
  if (sharedSourceChunk) return sharedSourceChunk;
  const notepadRuntimeChunk = notepadRuntimeSourceChunkFor(normalizedId);
  if (notepadRuntimeChunk) return notepadRuntimeChunk;
  if (!normalizedId.includes("/node_modules/")) return undefined;
  if (normalizedId.includes("/node_modules/react/") || normalizedId.includes("/node_modules/react-dom/") || normalizedId.includes("/node_modules/scheduler/")) {
    return "vendor-react";
  }
  const visualizationVendorChunk = visualizationVendorChunkFor(normalizedId);
  if (visualizationVendorChunk) return visualizationVendorChunk;
  const notepadVendorChunk = notepadVendorChunkFor(normalizedId);
  if (notepadVendorChunk) return notepadVendorChunk;
  const spatialVendorChunk = spatialVendorChunkFor(normalizedId);
  if (spatialVendorChunk) return spatialVendorChunk;
  if (normalizedId.includes("/node_modules/maplibre-gl/")) {
    return "vendor-maplibre";
  }
  const blueprintIconPathsChunk = blueprintIconPathsChunkFor(normalizedId);
  if (blueprintIconPathsChunk) return blueprintIconPathsChunk;
  const blueprintIconsChunk = blueprintIconsChunkFor(normalizedId);
  if (blueprintIconsChunk) return blueprintIconsChunk;
  if (normalizedId.includes("/node_modules/@blueprintjs/core/")) {
    return "vendor-blueprint-core";
  }
  if (
    normalizedId.includes("/node_modules/@blueprintjs/") ||
    normalizedId.includes("/node_modules/@popperjs/") ||
    normalizedId.includes("/node_modules/dom-helpers/") ||
    normalizedId.includes("/node_modules/react-transition-group/")
  ) {
    return "vendor-blueprint";
  }
  if (normalizedId.includes("/node_modules/@carbon/icons-react/")) {
    return "vendor-carbon-icons";
  }
  if (normalizedId.includes("/node_modules/@simplewebauthn/browser/")) {
    return "vendor-webauthn";
  }
  return undefined;
}

function spatialVendorChunkFor(normalizedId: string): string | undefined {
  if (normalizedId.includes("/node_modules/h3-js/")) {
    return "vendor-spatial-h3";
  }
  if (
    normalizedId.includes("/node_modules/@turf/jsts/")
    || normalizedId.includes("/node_modules/jsts/")
  ) {
    return "vendor-spatial-jsts";
  }
  return undefined;
}

function notepadRuntimeSourceChunkFor(normalizedId: string): string | undefined {
  if (normalizedId.includes("/packages/notepad-runtime/src/")) {
    return "notepad-document-runtime";
  }
  return undefined;
}

function notepadVendorChunkFor(normalizedId: string): string | undefined {
  if (normalizedId.includes("/node_modules/@hocuspocus/transformer/")) {
    return "vendor-notepad-editor";
  }
  if (
    normalizedId.includes("/node_modules/@hocuspocus/") ||
    normalizedId.includes("/node_modules/@lifeomic/attempt/") ||
    normalizedId.includes("/node_modules/lib0/") ||
    normalizedId.includes("/node_modules/y-protocols/") ||
    normalizedId.includes("/node_modules/yjs/")
  ) {
    return "vendor-notepad-collaboration";
  }
  if (
    normalizedId.includes("/node_modules/@tiptap/") ||
    normalizedId.includes("/node_modules/linkifyjs/") ||
    normalizedId.includes("/node_modules/orderedmap/") ||
    normalizedId.includes("/node_modules/prosemirror-") ||
    normalizedId.includes("/node_modules/rope-sequence/") ||
    normalizedId.includes("/node_modules/w3c-keyname/") ||
    normalizedId.includes("/node_modules/y-prosemirror/")
  ) {
    return "vendor-notepad-editor";
  }
  return undefined;
}

function foundryWebSourceChunk(normalizedId: string): string | undefined {
  const i18nChunk = i18nSourceChunk(normalizedId);
  if (i18nChunk) return i18nChunk;
  const appSharedChunk = appSharedSourceChunkFor(normalizedId);
  if (appSharedChunk) return appSharedChunk;

  if (normalizedId.includes("/apps/foundry-web/src/features/control-panel/home/")) {
    return "feature-control-panel-home";
  }
  if (normalizedId.includes("/apps/foundry-web/src/features/control-panel/modules/")) {
    return "feature-control-panel-modules";
  }
  return undefined;
}

function visualizationVendorChunkFor(normalizedId: string): string | undefined {
  if (normalizedId.includes("/node_modules/react-vega/") || normalizedId.includes("/node_modules/vega-embed/")) {
    return "vendor-vega-embed";
  }
  if (normalizedId.includes("/node_modules/vega-lite/")) {
    return "vendor-vega-lite";
  }
  if (normalizedId.includes("/node_modules/vega-themes/") || normalizedId.includes("/node_modules/vega-tooltip/") || normalizedId.includes("/node_modules/vega-schema-url-parser/")) {
    return "vendor-vega-accessories";
  }
  if (normalizedId.includes("/node_modules/vega/") || /\/node_modules\/vega-[^/]+\//.test(normalizedId)) {
    return "vendor-vega-runtime";
  }
  if (/\/node_modules\/d3(?:-|\/)/.test(normalizedId)) {
    return "vendor-d3";
  }
  return undefined;
}

function blueprintIconsChunkFor(normalizedId: string): string | undefined {
  if (!normalizedId.includes("/node_modules/@blueprintjs/icons/")) return undefined;
  if (normalizedId.includes("/paths-loaders/allPathsLoader") || normalizedId.endsWith("/allPaths.js")) {
    return "vendor-blueprint-icons-all-paths-loader-lazy";
  }
  if (normalizedId.includes("/paths-loaders/splitPathsBySizeLoader")) {
    return "vendor-blueprint-icons-split-paths-loader-lazy";
  }
  return "vendor-blueprint-core";
}

const initialShellBlueprintIconPaths = new Set<string>(foundryInitialShellBlueprintIconNames);

function blueprintIconPathsChunkFor(normalizedId: string): string | undefined {
  if (!normalizedId.includes("/node_modules/@blueprintjs/icons/")) return undefined;
  if (normalizedId.includes("/generated/20px/paths/")) return "vendor-blueprint-icons-20px-paths-lazy";
  if (!normalizedId.includes("/generated/16px/paths/")) return undefined;
  const pathModuleName = normalizedId.match(/\/generated\/16px\/paths\/([^/.]+)(?:\.js)?$/)?.[1];
  if (pathModuleName && initialShellBlueprintIconPaths.has(pathModuleName)) {
    return "vendor-blueprint-icons-shell-paths";
  }
  return "vendor-blueprint-icons-16px-paths-lazy";
}

function i18nSourceChunk(normalizedId: string): string | undefined {
  const catalogMatch = normalizedId.match(
    /\/apps\/foundry-web\/src\/i18n\/catalogs\/(en-US|zh-CN|zh-HK|ja-JP|de-DE|fr-FR|es-ES)\/([^/]+)\.json$/
  );
  if (catalogMatch) {
    const [, locale, part] = catalogMatch;
    const group = i18nCatalogChunkGroup(part);
    return `i18n-${locale}-${group}`;
  }
  const localeMatch = normalizedId.match(/\/apps\/foundry-web\/src\/i18n\/locales\/(en-US|zh-CN|zh-HK|ja-JP|de-DE|fr-FR|es-ES)(?:\/([^/]+))?/);
  if (!localeMatch) return undefined;
  const localeChunk = `i18n-${localeMatch[1]}`;
  const localeFeature = localeMatch[2]?.replace(/\.[cm]?[jt]sx?$/, "");
  if (!localeFeature) return `${localeChunk}-foundation`;
  if (localeFeature === "control-panel-governance") return `${localeChunk}-control-panel-governance`;
  if (localeFeature === "resource-management") return `${localeChunk}-resource-management`;
  if (localeFeature === "control-panel") return `${localeChunk}-control-panel`;
  if (localeFeature === "data-connection") return `${localeChunk}-data-connection`;
  if (localeFeature === "agent-studio") return `${localeChunk}-agent-studio`;
  if (localeFeature === "analysis") return `${localeChunk}-analysis`;
  if (localeFeature === "ontology") return `${localeChunk}-ontology`;
  if (localeFeature === "ontology-core" || localeFeature === "ontology-extended") return `${localeChunk}-ontology`;
  if (localeFeature === "pipeline") return `${localeChunk}-pipeline`;
  if (localeFeature === "logic") return `${localeChunk}-logic`;
  if (localeFeature === "shell") return `${localeChunk}-shell`;
  if (localeFeature === "code") return `${localeChunk}-code`;
  if (localeFeature === "files") return `${localeChunk}-files`;
  if (localeFeature === "workshop") return `${localeChunk}-workshop`;
  if (localeFeature === "workflow-lineage") return `${localeChunk}-workflow-lineage`;
  if (localeFeature === "notepad" || localeFeature === "notepad-ribbon") return `${localeChunk}-notepad`;
  if (localeFeature === "auth") return `${localeChunk}-auth`;
  if (localeFeature === "sql-studio") return `${localeChunk}-sql-studio`;
  if (localeFeature === "marketplace") return `${localeChunk}-marketplace`;
  if (localeFeature === "marketing") return `${localeChunk}-marketing`;
  if (localeFeature === "model-studio") return `${localeChunk}-model-studio`;
  if (localeFeature?.startsWith("developer-console")) return `${localeChunk}-developer-console`;
  return `${localeChunk}-locales`;
}

function i18nCatalogChunkGroup(part: string): string {
  if (["shell", "auth", "marketing", "control-panel", "aip-control", "governance", "resource-management"].includes(part)) {
    return "foundation";
  }
  if (["data-connection", "dataset-preview", "pipeline", "analysis"].includes(part)) return "data";
  if (["logic", "agent-studio", "files", "notepad", "code", "developer-console"].includes(part)) return "authoring";
  if (["ontology", "ontology-detail", "ontology-actions"].includes(part)) return "ontology";
  if (["workshop", "map", "machinery", "marketplace"].includes(part)) return "operations";
  if (["model-studio", "workflow-lineage", "sql-studio", "vertex"].includes(part)) return "modeling";
  throw new Error(`Unknown i18n catalog part: ${part}`);
}

function appSharedSourceChunkFor(normalizedId: string): string | undefined {
  if (normalizedId.endsWith("/apps/foundry-web/src/shared/contour-analysis-session.ts")) {
    return "app-workspace-selection-session";
  }
  if (normalizedId.endsWith("/apps/foundry-web/src/shared/foundry-model.ts")) {
    return "app-foundry-object-model";
  }
  if (normalizedId.endsWith("/apps/foundry-web/src/shared/foundry-draft-model.ts")) {
    return "app-foundry-draft-projection";
  }
  if (normalizedId.endsWith("/apps/foundry-web/src/shared/create-object-type-model.ts")) {
    return "feature-ontology-create-object-type-model";
  }
  if (normalizedId.endsWith("/apps/foundry-web/src/shared/ontology-model.ts")) {
    return "feature-ontology-shared-model";
  }
  if (normalizedId.endsWith("/apps/foundry-web/src/shared/action-form-sections.ts")) {
    return "feature-ontology-action-form-sections";
  }
  if (normalizedId.endsWith("/apps/foundry-web/src/shared/authGrantPresentation.ts")) {
    return "feature-auth-grant-presentation";
  }
  if (normalizedId.endsWith("/apps/foundry-web/src/components/layout/ProductContextActions.tsx")) {
    return "app-shell-runtime";
  }
  if (
    normalizedId.endsWith("/apps/foundry-web/src/shared/agent-studio-diagnostic-focus.ts") ||
    normalizedId.endsWith("/apps/foundry-web/src/shared/agent-studio-diagnostic-payload.ts")
  ) {
    return "app-agent-diagnostic-runtime";
  }
  if (normalizedId.endsWith("/apps/foundry-web/src/features/resource-management/ResourceManagementModel.ts")) {
    return "feature-resource-management-model";
  }
  if (normalizedId.endsWith("/apps/foundry-web/src/features/notepad/notepadKnowledgeSources.ts")) {
    return "feature-notepad-knowledge-sources";
  }
  if (normalizedId.includes("/apps/foundry-web/src/i18n/")) {
    return "app-i18n-runtime";
  }
  if (normalizedId.includes("/apps/foundry-web/src/shared/")) {
    return "app-shared-runtime";
  }
  return undefined;
}

function sharedSourceChunkFor(normalizedId: string): string | undefined {
  if (!normalizedId.includes("/packages/shared/src/")) return undefined;
  if (normalizedId.endsWith("/packages/shared/src/agents.ts")) return "shared-agents";
  if (normalizedId.endsWith("/packages/shared/src/data_connection.ts")) return "shared-data-connection";
  if (normalizedId.endsWith("/packages/shared/src/notepad.ts")) return "shared-notepad";
  if (normalizedId.endsWith("/packages/shared/src/vertex.ts")) return "shared-vertex";
  if (normalizedId.endsWith("/packages/shared/src/workshop.ts")) return "shared-workshop";
  if (normalizedId.endsWith("/packages/shared/src/spatial.ts")) return "shared-spatial";
  if (normalizedId.endsWith("/packages/shared/src/identity.ts")) return "shared-identity";
  if (normalizedId.endsWith("/packages/shared/src/actions.ts")) return "shared-actions";
  if (normalizedId.endsWith("/packages/shared/src/index.ts")) return "shared-index";
  return undefined;
}

export const foundryWorkspaceConfig = defineConfig({
  root: ".",
  base: "/",
  worker: { format: "es" },
  // Isolate the interactive server from auxiliary Vite/test instances.
  cacheDir: resolve(appDir, process.env.VITEST ? "node_modules/.vite-foundry-web-test" : "node_modules/.vite-foundry-web"),
  optimizeDeps: {
    // Prebundle the renderer and both JSX runtimes together before lazy pages
    // load, so React is not discovered in separate optimization passes.
    include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "@simplewebauthn/browser"]
  },
  plugins: [
    {
      name: "foundry-local-auth-origin",
      configureServer(server) { server.middlewares.use(canonicalLocalAuthDocument); },
      configurePreviewServer(server) { server.middlewares.use(canonicalLocalAuthDocument); }
    },
    {
      name: "foundry-initial-brand-metadata",
      transformIndexHtml(html) {
        return html
          .replace(
            /<link data-foundry-brand-icon rel="icon" type="[^"]+" href="[^"]+" \/>/,
            `<link data-foundry-brand-icon rel="icon" type="${initialDocumentMetadata.faviconType}" href="${initialDocumentMetadata.faviconHref}" />`
          )
          .replace(/<title>[^<]*<\/title>/, `<title>${initialDocumentMetadata.title}</title>`);
      }
    },
    {
      name: "foundry-removed-workspace-base-reject",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (rejectRemovedWorkspaceBase(req, res)) return;
          next();
        });
      },
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          if (rejectRemovedWorkspaceBase(req, res)) return;
          next();
        });
      }
    }
  ],
  resolve: {
    dedupe: [
      "react",
      "react-dom",
      "@hocuspocus/provider",
      "@tiptap/core",
      "@tiptap/extension-collaboration",
      "@tiptap/extension-collaboration-caret",
      "@tiptap/pm",
      "@tiptap/y-tiptap",
      "prosemirror-commands",
      "prosemirror-dropcursor",
      "prosemirror-gapcursor",
      "prosemirror-history",
      "prosemirror-inputrules",
      "prosemirror-keymap",
      "prosemirror-model",
      "prosemirror-schema-list",
      "prosemirror-state",
      "prosemirror-tables",
      "prosemirror-transform",
      "prosemirror-view",
      "y-prosemirror",
      "yjs"
    ],
    alias: [
      { find: "#shared/cad-symbol-library", replacement: resolve(workspaceRoot, "packages/shared/src/cad_symbol_library.ts") },
      { find: "#shared/project-file-stream", replacement: resolve(workspaceRoot, "packages/shared/src/project_file_stream.mjs") },
      { find: "#shared/electrical-limits", replacement: resolve(workspaceRoot, "packages/shared/src/electrical_limits.json") },
      { find: "#shared/electrical-primary-symbols", replacement: resolve(workspaceRoot, "packages/shared/src/electrical_primary_symbols.ts") },
      { find: "#shared/cad-spline", replacement: resolve(workspaceRoot, "packages/shared/src/cad_spline.ts") },
      { find: "#shared/cad-camera-path", replacement: resolve(workspaceRoot, "packages/shared/src/cad_camera_path.ts") },
      { find: "#shared/cad-drawing-repair-limits", replacement: resolve(workspaceRoot, "packages/shared/src/cad_drawing_repair_limits.ts") },
      { find: "#shared/cad-imported-step-frame", replacement: resolve(workspaceRoot, "packages/shared/src/cad_imported_step_frame.ts") },
      { find: "#shared/cad-model-preview", replacement: resolve(workspaceRoot, "packages/shared/src/cad_model_preview.ts") },
      { find: "#shared/cad-profile", replacement: resolve(workspaceRoot, "packages/shared/src/cad_profile.ts") },
      { find: "#shared/cad-region", replacement: resolve(workspaceRoot, "packages/shared/src/cad_region.ts") },
      { find: "#shared/cad-revolution", replacement: resolve(workspaceRoot, "packages/shared/src/cad_revolution.ts") },
      { find: "#shared/cad-dxf-affine", replacement: resolve(workspaceRoot, "packages/shared/src/cad_dxf_affine.ts") },
      { find: "#shared/cad-text-dxf-writer", replacement: resolve(workspaceRoot, "packages/shared/src/cad_text_dxf_writer.ts") },
      { find: "#shared/cad-text-dxf", replacement: resolve(workspaceRoot, "packages/shared/src/cad_text_dxf.ts") },
      // Resolve the official source ESM graph so math users do not eagerly pull
      // WebGLRenderer from the monolithic build entry. Addons use the same classes.
      { find: /^three$/, replacement: resolve(appDir, "node_modules/three/src/Three.js") },
      {
        find: /^@blueprintjs\/icons\/lib\/scss\/variables$/,
        replacement: resolve(appDir, "src/styles/vendor/blueprint-icon-font-variables.scss")
      },
      { find: /^@blueprintjs\/icons$/, replacement: resolve(appDir, "src/vendor/blueprint-icons-runtime.ts") },
      { find: "@hocuspocus/provider", replacement: resolve(workspaceRoot, "node_modules/@hocuspocus/provider") },
      { find: "@tiptap/core", replacement: resolve(workspaceRoot, "node_modules/@tiptap/core") },
      { find: "@tiptap/extension-collaboration", replacement: resolve(workspaceRoot, "node_modules/@tiptap/extension-collaboration") },
      { find: "@tiptap/extension-collaboration-caret", replacement: resolve(workspaceRoot, "node_modules/@tiptap/extension-collaboration-caret") },
      { find: "@tiptap/pm", replacement: resolve(workspaceRoot, "node_modules/@tiptap/pm") },
      { find: /^prosemirror-commands$/, replacement: resolve(workspaceRoot, "node_modules/prosemirror-commands/dist/index.js") },
      { find: /^prosemirror-dropcursor$/, replacement: resolve(workspaceRoot, "node_modules/prosemirror-dropcursor/dist/index.js") },
      { find: /^prosemirror-gapcursor$/, replacement: resolve(workspaceRoot, "node_modules/prosemirror-gapcursor/dist/index.js") },
      { find: /^prosemirror-history$/, replacement: resolve(workspaceRoot, "node_modules/prosemirror-history/dist/index.js") },
      { find: /^prosemirror-inputrules$/, replacement: resolve(workspaceRoot, "node_modules/prosemirror-inputrules/dist/index.js") },
      { find: /^prosemirror-keymap$/, replacement: resolve(workspaceRoot, "node_modules/prosemirror-keymap/dist/index.js") },
      { find: /^prosemirror-model$/, replacement: resolve(workspaceRoot, "node_modules/prosemirror-model/dist/index.js") },
      { find: /^prosemirror-schema-list$/, replacement: resolve(workspaceRoot, "node_modules/prosemirror-schema-list/dist/index.js") },
      { find: /^prosemirror-state$/, replacement: resolve(workspaceRoot, "node_modules/prosemirror-state/dist/index.js") },
      { find: /^prosemirror-tables$/, replacement: resolve(workspaceRoot, "node_modules/prosemirror-tables/dist/index.js") },
      { find: /^prosemirror-transform$/, replacement: resolve(workspaceRoot, "node_modules/prosemirror-transform/dist/index.js") },
      { find: /^prosemirror-view$/, replacement: resolve(workspaceRoot, "node_modules/prosemirror-view/dist/index.js") },
      { find: "y-prosemirror", replacement: resolve(workspaceRoot, "node_modules/y-prosemirror") },
      { find: /^yjs$/, replacement: resolve(workspaceRoot, "node_modules/yjs/dist/yjs.mjs") },
      { find: /^@monaco-editor\/react$/, replacement: resolve(workspaceRoot, "node_modules/@monaco-editor/react/dist/index.mjs") },
      { find: /^monaco-editor$/, replacement: resolve(workspaceRoot, "node_modules/monaco-editor") },
      { find: /^react$/, replacement: resolve(workspaceRoot, "node_modules/react") },
      { find: /^react-dom$/, replacement: resolve(workspaceRoot, "node_modules/react-dom") },
      { find: /^react-dom\/client$/, replacement: resolve(workspaceRoot, "node_modules/react-dom/client.js") },
      { find: /^react-dom\/test-utils$/, replacement: resolve(workspaceRoot, "node_modules/react-dom/test-utils.js") },
      { find: /^react\/jsx-dev-runtime$/, replacement: resolve(workspaceRoot, "node_modules/react/jsx-dev-runtime.js") },
      { find: /^react\/jsx-runtime$/, replacement: resolve(workspaceRoot, "node_modules/react/jsx-runtime.js") },
      { find: "#shared/actions", replacement: resolve(workspaceRoot, "packages/shared/src/actions.ts") },
      { find: "#shared/http-response", replacement: resolve(workspaceRoot, "packages/shared/src/http_response.ts") },
      { find: "#shared/textile", replacement: resolve(workspaceRoot, "packages/shared/src/textile.ts") },
      { find: "#shared/action-test-runs", replacement: resolve(workspaceRoot, "packages/shared/src/action_test_runs.ts") },
      { find: "#shared/agents", replacement: resolve(workspaceRoot, "packages/shared/src/agents.ts") },
      { find: "#shared/price-calculation", replacement: resolve(workspaceRoot, "packages/shared/src/price_calculation.ts") },
      { find: "#shared/ai", replacement: resolve(workspaceRoot, "packages/shared/src/ai.ts") },
      { find: "#shared/aip-control", replacement: resolve(workspaceRoot, "packages/shared/src/aip_control.ts") },
      { find: "#shared/analysis", replacement: resolve(workspaceRoot, "packages/shared/src/analysis.ts") },
      { find: "#shared/applications", replacement: resolve(workspaceRoot, "packages/shared/src/applications.ts") },
      { find: "#shared/developer-applications", replacement: resolve(workspaceRoot, "packages/shared/src/developer_applications.ts") },
      { find: "#shared/asset-graph", replacement: resolve(workspaceRoot, "packages/shared/src/asset_graph.ts") },
      { find: "#shared/business-capability", replacement: resolve(workspaceRoot, "packages/shared/src/business_capability.ts") },
      { find: "#shared/code", replacement: resolve(workspaceRoot, "packages/shared/src/code.ts") },
      { find: "#shared/control-panel", replacement: resolve(workspaceRoot, "packages/shared/src/control_panel.ts") },
      { find: "#shared/content", replacement: resolve(workspaceRoot, "packages/shared/src/content.ts") },
      { find: "#shared/data-connection", replacement: resolve(workspaceRoot, "packages/shared/src/data_connection.ts") },
      { find: "#shared/evidence", replacement: resolve(workspaceRoot, "packages/shared/src/evidence.ts") },
      { find: "#shared/foundry-config", replacement: resolve(workspaceRoot, "packages/shared/src/foundry_config.ts") },
      { find: "#shared/identity", replacement: resolve(workspaceRoot, "packages/shared/src/identity.ts") },
      { find: "#shared/logic", replacement: resolve(workspaceRoot, "packages/shared/src/logic.ts") },
      { find: "#shared/marketplace", replacement: resolve(workspaceRoot, "packages/shared/src/marketplace.ts") },
      { find: "#shared/memory", replacement: resolve(workspaceRoot, "packages/shared/src/memory.ts") },
      { find: "#shared/mcp", replacement: resolve(workspaceRoot, "packages/shared/src/mcp.ts") },
      { find: "#shared/mcp-protocol", replacement: resolve(workspaceRoot, "packages/shared/src/mcp_protocol.ts") },
      { find: "#shared/platform-operations", replacement: resolve(workspaceRoot, "packages/shared/src/platform_operations.ts") },
      { find: "#shared/models", replacement: resolve(workspaceRoot, "packages/shared/src/models.ts") },
      { find: "#shared/model-resources", replacement: resolve(workspaceRoot, "packages/shared/src/model_resources.ts") },
      { find: "#shared/notepad", replacement: resolve(workspaceRoot, "packages/shared/src/notepad.ts") },
      { find: "#shared/notepad-ai", replacement: resolve(workspaceRoot, "packages/shared/src/notepad_ai.ts") },
      { find: "#notepad-runtime/editor", replacement: resolve(workspaceRoot, "packages/notepad-runtime/src/editor.ts") },
      { find: "#notepad-runtime/transformer", replacement: resolve(workspaceRoot, "packages/notepad-runtime/src/transformer.ts") },
      { find: "#shared/objects", replacement: resolve(workspaceRoot, "packages/shared/src/objects.ts") },
      { find: "#shared/ontology", replacement: resolve(workspaceRoot, "packages/shared/src/ontology.ts") },
      { find: "#shared/ontology-property-types", replacement: resolve(workspaceRoot, "packages/shared/src/ontology_property_types.ts") },
      { find: "#shared/map-geocoding", replacement: resolve(workspaceRoot, "packages/shared/src/map_geocoding.ts") },
      { find: "#shared/map-basemaps", replacement: resolve(workspaceRoot, "packages/shared/src/map_basemaps.ts") },
      { find: "#shared/map-object-tiles", replacement: resolve(workspaceRoot, "packages/shared/src/map_object_tiles.ts") },
      { find: "#shared/map-choropleth", replacement: resolve(workspaceRoot, "packages/shared/src/map_choropleth.ts") },
      { find: "#shared/spatial", replacement: resolve(workspaceRoot, "packages/shared/src/spatial.ts") },
      { find: "#shared/pipeline", replacement: resolve(workspaceRoot, "packages/shared/src/pipeline.ts") },
      { find: "#shared/pipeline_custom_functions", replacement: resolve(workspaceRoot, "packages/shared/src/pipeline_custom_functions.ts") },
      { find: "#shared/pipeline_parameters", replacement: resolve(workspaceRoot, "packages/shared/src/pipeline_parameters.ts") },
      { find: "#shared/calculation", replacement: resolve(workspaceRoot, "packages/shared/src/calculation.ts") },
      { find: "#shared/calculation-parser", replacement: resolve(workspaceRoot, "packages/shared/src/calculation_parser.ts") },
      { find: "#shared/calculation-validation", replacement: resolve(workspaceRoot, "packages/shared/src/calculation_validation.ts") },
      { find: "#shared/calculation-aggregation", replacement: resolve(workspaceRoot, "packages/shared/src/calculation_aggregation.ts") },
      { find: "#shared/calculation-units", replacement: resolve(workspaceRoot, "packages/shared/src/calculation_units.ts") },
      { find: "#shared/calculation-table", replacement: resolve(workspaceRoot, "packages/shared/src/calculation_table.ts") },
      { find: "#shared/calculation-text-projection", replacement: resolve(workspaceRoot, "packages/shared/src/calculation_text_projection.ts") },
      { find: "#shared/calculation-analysis", replacement: resolve(workspaceRoot, "packages/shared/src/calculation_analysis.ts") },
      { find: "#shared/platform-dataset-kernel", replacement: resolve(workspaceRoot, "packages/shared/src/platform_dataset_kernel.ts") },
      { find: "#shared/platform-mirror-kernel", replacement: resolve(workspaceRoot, "packages/shared/src/platform_mirror_kernel.ts") },
      { find: "#shared/platform-storage-kernel", replacement: resolve(workspaceRoot, "packages/shared/src/platform_storage_kernel.ts") },
      { find: "#shared/plm", replacement: resolve(workspaceRoot, "packages/shared/src/plm.ts") },
      { find: "#shared/projects", replacement: resolve(workspaceRoot, "packages/shared/src/projects.ts") },
      { find: "#shared/quality", replacement: resolve(workspaceRoot, "packages/shared/src/quality.ts") },
      { find: "#shared/resource-management", replacement: resolve(workspaceRoot, "packages/shared/src/resource_management.ts") },
      { find: "#shared/runtime", replacement: resolve(workspaceRoot, "packages/shared/src/runtime.ts") },
      { find: "#shared/secrets", replacement: resolve(workspaceRoot, "packages/shared/src/secrets.ts") },
      { find: "#shared/simulation", replacement: resolve(workspaceRoot, "packages/shared/src/simulation.ts") },
      { find: "#shared/sql-studio", replacement: resolve(workspaceRoot, "packages/shared/src/sql_studio.ts") },
      { find: "#shared/vector-store", replacement: resolve(workspaceRoot, "packages/shared/src/vector_store.ts") },
      { find: "#shared/workflow-orchestration", replacement: resolve(workspaceRoot, "packages/shared/src/workflow_orchestration.ts") },
      { find: "#shared/workflow-lineage", replacement: resolve(workspaceRoot, "packages/shared/src/workflow_lineage.ts") },
      { find: "#shared/machinery", replacement: resolve(workspaceRoot, "packages/shared/src/machinery.ts") },
      { find: "#shared/machinery-maritime", replacement: resolve(workspaceRoot, "packages/shared/src/machinery_maritime.ts") },
      { find: "#shared/vertex", replacement: resolve(workspaceRoot, "packages/shared/src/vertex.ts") },
      { find: "#shared/workshop-resource", replacement: resolve(workspaceRoot, "packages/shared/src/workshop_resource.ts") },
      { find: "#shared/workshop", replacement: resolve(workspaceRoot, "packages/shared/src/workshop.ts") },
      { find: "#shared/workshop-bindings", replacement: resolve(workspaceRoot, "packages/shared/src/workshop_bindings.ts") },
      { find: /^#shared$/, replacement: resolve(workspaceRoot, "packages/shared/src/index.ts") }
    ]
  },
  test: {
    css: {
      // The CAD grid test injects this stylesheet to verify the computed SVG background.
      include: [/\/cad-platform\/drawing\/CadDrawingSurface\.css\?raw$/]
    },
    // Native CommonJS require bypasses React aliases and can load a second
    // dispatcher from a package-local install. Match the browser's ESM entry.
    alias: {
      "@blueprintjs/core": publishedModule("@blueprintjs/core"),
      "@blueprintjs/icons": publishedModule("@blueprintjs/icons"),
      "react-dom/server": resolve(workspaceRoot, "node_modules/react-dom/server.node.js"),
      "react-popper": publishedModule("react-popper")
    },
    deps: {
      optimizer: {
        web: {
          enabled: false
        }
      }
    },
    server: {
      deps: {
        // Vitest externalizes node_modules by default, which bypasses the
        // aliases above. A transitive dependency can then load Yjs or
        // ProseMirror from a package-local tree even when the direct editor
        // stack is listed here. Inline the full test graph so every module
        // passes through the same canonical resolver as the browser.
        inline: true
      }
    }
  },
  css: {
    preprocessorOptions: {
      scss: {
        // Blueprint 6.12 still publishes its supported component Sass surface
        // with @import. Keep upstream deprecations quiet until that package
        // migrates, while compiling Foundry's explicit component subset.
        silenceDeprecations: ["import", "if-function"],
        quietDeps: true
      }
    }
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks
      }
    }
  },
  server: {
    host: "127.0.0.1",
    port: 5174,
    watch: {
      ignored: [
        "**/outputs/**",
        "**/apps/deepdivebuildingyourfirstpipeline/**"
      ]
    },
    fs: {
      allow: [appDir, workspaceRoot],
      // Keep Vite's sensitive-file defaults when extending the deny list.
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.platform/**"]
    },
    proxy: {
      // Keep the browser-facing host: WebAuthn RP ID and expected origin must
      // describe the frontend, not the internal API listener.
      "/api": foundryApiProxyOptions(apiProxyTarget),
      "/.well-known/oauth": foundryApiProxyOptions(apiProxyTarget),
      "/notepad-collaboration": {
        target: apiProxyTarget,
        ws: true
      }
    }
  }
});

export default mergeConfig(foundryWorkspaceConfig, {
  publicDir: false,
  plugins: [foundryPublicAssets(appDir)]
});
