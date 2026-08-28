import { execFileSync } from "node:child_process";
import path from "node:path";
import process from "node:process";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const configuredBaseRef = process.env.FOUNDRY_STANDARDS_BASE_REF?.trim();
const baseRef = configuredBaseRef && !/^0+$/u.test(configuredBaseRef) ? configuredBaseRef : "HEAD";
const tracked = execFileSync("git", ["diff", "--name-only", "--diff-filter=ACMR", baseRef, "--", "docs"], {
  cwd: repositoryRoot,
  encoding: "utf8"
});
const untracked = execFileSync("git", ["ls-files", "--others", "--exclude-standard", "--", "docs"], {
  cwd: repositoryRoot,
  encoding: "utf8"
});
const changed = [...new Set(`${tracked}\n${untracked}`.split(/\r?\n/u)
  .map((entry) => entry.trim().replaceAll("\\", "/")).filter(Boolean))];

const violations = [];
for (const file of changed) {
  const lower = file.toLowerCase();
  const isArtifact = /\.(?:json|csv|xlsx|pdf|docx|mp4)$/u.test(lower);
  const isDemoNamed = /(?:demo|synthetic|blueprint|scenario|artifact)/u.test(lower);
  if (isArtifact && isDemoNamed && !lower.startsWith("docs/demos/")) {
    violations.push(`${file}: generated/demo artifacts belong under docs/demos/<demo>/`);
  }
  if (lower.startsWith("docs/simulation/") && /(?:^|\/)(?:\d{4}[-_]?\d{2}[-_]?\d{2}[^/]*)?(?:progress|status|log)[^/]*\.md$/u.test(lower)) {
    violations.push(`${file}: dated progress logs belong under docs/archive/simulation/, not the current architecture tree`);
  }
}

if (violations.length) {
  console.error(`Documentation governance check failed against ${baseRef}:`);
  for (const violation of violations) console.error(`- ${violation}`);
  process.exitCode = 1;
} else {
  console.log(`Documentation governance check passed (${changed.length} changed documentation files).`);
}
