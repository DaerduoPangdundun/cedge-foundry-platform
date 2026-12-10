import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
export function productionSourceFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(root, entry.name);
    if (entry.isDirectory()) return productionSourceFiles(fullPath);
    if (!entry.isFile() || !entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) return [];
    return [fullPath];
  });
}

export function productRuntimeSourceFiles(): string[] {
  return [
    "actions",
    "aip_control",
    "asset_graph",
    "control_panel",
    "data_connection",
    "marketplace",
    "ontology",
    "pipeline",
    "platform",
    "plugins",
    "routes",
    "workflow_lineage",
    "workshop"
  ].flatMap((directory) => productionSourceFiles(join(process.cwd(), "apps", "api", "src", directory)));
}

export function readFoundryConfigWriteSources(): string {
  return ["foundry_config.ts", "publication/foundry_config_publication.ts", "projection/foundry_config_projection_rebuild.ts", "persistence/foundry_config_mutation.ts"].map(file => readFileSync(join(process.cwd(), "apps/api/src/platform/foundry-config", file), "utf8")).join("\n");
}
