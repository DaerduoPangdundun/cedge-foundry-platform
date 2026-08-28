import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

type PackageImportTarget = string | {
  types?: string;
  default?: string;
};

type PackageManifest = {
  imports?: Record<string, PackageImportTarget>;
};

const workspaceRoot = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(resolve(workspaceRoot, "package.json"), "utf8")) as PackageManifest;

const packageImportAliases = Object.entries(manifest.imports ?? {})
  .filter(([specifier]) => specifier === "#shared"
    || specifier.startsWith("#shared/")
    || specifier.startsWith("#notepad-runtime/")
    || specifier === "#agent"
    || specifier === "#sdk")
  .sort(([left], [right]) => right.length - left.length)
  .map(([specifier, target]) => {
    const source = typeof target === "string" ? target : target.types ?? target.default;
    if (!source) {
      throw new Error(`Missing source target for package import alias ${specifier}`);
    }
    return {
      find: specifier,
      replacement: resolve(workspaceRoot, source.replace(/^\.\//, ""))
    };
  });

export default defineConfig({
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
      { find: /^react$/, replacement: resolve(workspaceRoot, "node_modules/react") },
      { find: /^react-dom$/, replacement: resolve(workspaceRoot, "node_modules/react-dom") },
      { find: /^react-dom\/client$/, replacement: resolve(workspaceRoot, "node_modules/react-dom/client.js") },
      { find: /^react-dom\/test-utils$/, replacement: resolve(workspaceRoot, "node_modules/react-dom/test-utils.js") },
      { find: /^react\/jsx-dev-runtime$/, replacement: resolve(workspaceRoot, "node_modules/react/jsx-dev-runtime.js") },
      { find: /^react\/jsx-runtime$/, replacement: resolve(workspaceRoot, "node_modules/react/jsx-runtime.js") },
      { find: /^@blueprintjs\/core$/, replacement: resolve(workspaceRoot, "node_modules/@blueprintjs/core") },
      { find: /^@blueprintjs\/icons$/, replacement: resolve(workspaceRoot, "node_modules/@blueprintjs/icons") },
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
      ...packageImportAliases
    ]
  },
  test: {
    exclude: [".platform/**"],
    deps: {
      optimizer: {
        web: {
          enabled: false
        }
      }
    },
    server: {
      deps: {
        inline: true
      }
    }
  }
});
