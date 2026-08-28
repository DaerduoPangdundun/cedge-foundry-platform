import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const featureRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    return statSync(path).isDirectory() ? sourceFiles(path) : [path];
  }).filter((path) => /\.(css|ts|tsx)$/.test(path));
}

describe("Object Explorer architecture", () => {
  it("keeps every feature source file below 1,500 lines", () => {
    const oversized = sourceFiles(featureRoot)
      .map((path) => ({ path, lines: readFileSync(path, "utf8").split(/\r?\n/).length }))
      .filter((file) => file.lines > 1_500);
    expect(oversized).toEqual([]);
  });

  it("reuses governed platform and Object Index search with project scope", () => {
    const client = readFileSync(join(featureRoot, "client", "objectExplorerClient.ts"), "utf8");
    const controller = readFileSync(join(featureRoot, "controllers", "useObjectExplorerGlobalSearch.ts"), "utf8");
    expect(client).toContain("`/api/search?${params.toString()}`");
    expect(client).toContain("`/api/objects/search?${params.toString()}`");
    expect(controller).toContain('params.set("projectId", options.projectId)');
  });

  it("keeps HTTP ownership in the client boundary", () => {
    const violations = sourceFiles(featureRoot)
      .filter((path) => /\.(ts|tsx)$/.test(path))
      .filter((path) => !path.includes(`${join("object-explorer", "client")}`))
      .filter((path) => !path.includes(`${join("object-explorer", "architecture")}`))
      .filter((path) => /\b(apiGet|apiPost|apiPut|apiDelete|withProjectResourceQuery)\b/.test(readFileSync(path, "utf8")));
    expect(violations).toEqual([]);
  });

  it("keeps domain modules deterministic and browser-free", () => {
    const violations = sourceFiles(join(featureRoot, "domain"))
      .filter((path) => /\.(ts|tsx)$/.test(path))
      .filter((path) => /(?:from ["']react["']|\bwindow\b|\bdocument\b|localStorage|sessionStorage|apiGet|apiPost)/.test(readFileSync(path, "utf8")));
    expect(violations).toEqual([]);
  });

  it("keeps the feature root as a public entrypoint boundary", () => {
    const rootSources = readdirSync(featureRoot).filter((entry) => /\.(ts|tsx)$/.test(entry));
    expect(rootSources).toEqual(["ObjectExplorerApp.tsx"]);
  });
});
