import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

const workspaceAssets = [
  "assets/branding/cedge/mark.svg",
  "assets/branding/cedge/wordmark.svg",
  "assets/branding/lingxi/mark.png",
  "assets/data-connection/codebeamer.svg",
  "assets/data-connection/creo.svg",
  "assets/data-connection/gmail.svg",
  "assets/data-connection/home-connect-external.png",
  "assets/data-connection/home-generate-data.png",
  "assets/data-connection/home-upload-static.png",
  "assets/data-connection/kafka.svg",
  "assets/data-connection/matlab.png",
  "assets/data-connection/microsoft.svg",
  "assets/data-connection/oceans-x-symbol.png",
  "assets/data-connection/oceans-x.png",
  "assets/data-connection/openapply.svg",
  "assets/data-connection/postgresql.svg",
  "assets/data-connection/redis.svg",
  "assets/data-connection/s3.svg",
  "assets/data-connection/school-documents.svg",
  "assets/data-connection/windchill.svg",
  "vendor/blueprint/6.15.0/blueprint.css",
  "vendor/blueprint/6.15.0/LICENSE"
] as const;

export function foundryPublicAssets(appDir: string): Plugin {
  const sourceDirectory = resolve(appDir, "public");
  const routes = new Map(workspaceAssets.map((path) => [`/${path}`, path] as [string, string]));
  const contentTypes: Record<string, string> = {
    css: "text/css; charset=utf-8",
    png: "image/png",
    svg: "image/svg+xml"
  };
  return {
    name: "foundry-public-workspace-assets",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const asset = routes.get(request.url?.split("?")[0] ?? "");
        if (!asset || (request.method !== "GET" && request.method !== "HEAD")) {
          next();
          return;
        }
        response.setHeader("Content-Type", contentTypes[asset.split(".").at(-1) ?? ""] ?? "text/plain; charset=utf-8");
        response.end(request.method === "HEAD" ? undefined : readFileSync(resolve(sourceDirectory, asset)));
      });
    },
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") continue;
        const commercial = output.moduleIds.find((id) => {
          const path = id.replaceAll("\\", "/");
          return /\/apps\/foundry-web\/src\/(?:editions\/commercial\/|features\/(?:legal|marketing-home|textile)\/|i18n\/catalogs\/[^/]+\/marketing\.json)|\/packages\/shared\/src\/editions\/commercial\//u.test(path);
        });
        if (commercial) this.error(`The public workspace bundle contains a hosted module: ${commercial}`);
      }
      for (const path of workspaceAssets) {
        this.emitFile({ type: "asset", fileName: path, source: readFileSync(resolve(sourceDirectory, path)) });
      }
    }
  };
}
