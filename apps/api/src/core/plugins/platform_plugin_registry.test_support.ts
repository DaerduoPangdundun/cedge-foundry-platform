import { resolve } from "node:path";

export function sourcePluginManifest(manifest: unknown, appRoot = process.cwd()): unknown {
  if (!isRecord(manifest) || !Array.isArray(manifest.plugins)) return manifest;
  return {
    ...manifest,
    plugins: manifest.plugins.map((plugin) => {
      if (!isRecord(plugin) || typeof plugin.module !== "string") return plugin;
      return {
        ...plugin,
        module: resolve(
          appRoot,
          plugin.module
            .replace("appRoot:apps/api/dist/", "apps/api/src/")
            .replace(/\.js$/, ".ts")
        )
      };
    })
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
