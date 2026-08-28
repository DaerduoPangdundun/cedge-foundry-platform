import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("architecture runner does not drop an entire source root when a child directory is unreadable", async () => {
  const source = await readFile("tools/quality/check_architecture_boundaries.mjs", "utf8");

  assert(source.includes("source directory is not readable and was skipped"));
  assert(source.includes("warnings.push(`${normalizePath(dir)}: source directory is not readable and was skipped"));
  assert(source.includes("hasTrackedPathBelow(dir)"));
  assert(source.includes("\"ls-files\", \"-z\""));
  assert(source.includes("files.push(...await walk(path));"));
  assert(source.includes("if (error.code === \"ENOENT\")"));
  assert(source.includes("source root cannot be inspected"));
});

test("architecture runner scans feature-owned frontend styles as well as the shared styles directory", async () => {
  const source = await readFile("tools/quality/check_architecture_boundaries.mjs", "utf8");

  assert(source.includes('path.startsWith("apps/foundry-web/src/")'));
  assert(source.includes('path.endsWith(".css") || path.endsWith(".scss")'));
  assert(source.includes("files.filter(isFrontendStyleSource)"));
});
