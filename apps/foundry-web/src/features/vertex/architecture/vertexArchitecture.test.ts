import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(__dirname, "..");

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe("Vertex feature architecture", () => {
  it("keeps the root as a stable entrypoint and separates app, client, domain, canvas, panels, home, and styles", () => {
    const rootFiles = readdirSync(root)
      .filter((entry) => statSync(join(root, entry)).isFile() && entry !== "README.md")
      .sort();
    expect(rootFiles).toEqual(["VertexApp.tsx"]);
    for (const directory of ["app", "architecture", "canvas", "client", "controllers", "domain", "home", "panels", "routing", "styles"]) {
      expect(statSync(join(root, directory)).isDirectory()).toBe(true);
    }
  });

  it("keeps persistence and HTTP concerns out of presentation modules", () => {
    const presentationFiles = files(root).filter((file) => /[\\/](canvas|home|panels)[\\/]/.test(file) && /\.tsx?$/.test(file));
    const violations = presentationFiles.flatMap((file) => {
      const source = readFileSync(file, "utf8");
      return source.includes("/api/") || source.includes("shared/api") ? [relative(root, file)] : [];
    });
    expect(violations).toEqual([]);
  });
});
