#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
const errors = [];

const forbiddenPaths = [
  "apps/api/src/editions/commercial/",
  "apps/api/src/platform/subscriptions/",
  "apps/foundry-web/src/editions/commercial/",
  "packages/shared/src/editions/commercial/",
  "tools/demos/",
  "docs/demos/",
  "client/",
  "deployment/",
  "工程造价agent测试项目/",
  "docs/project/",
  "docs/ontology/functions/official-reference/",
  "docs/ontology/object-and-link-types/official-reference/",
  "docs/uiux/object-explorer/official-reference/"
];
const forbiddenFiles = new Set([
  "DEPLOY_FOR_ALIYUN.md",
  "DEPLOY_FOR_AMAZON.md",
  "rebuildsystem.md"
]);
const relocatedRootFiles = new Set([
  "APACHE-2.0.txt",
  "COMMERCIAL-LICENSE.md",
  "CONTRIBUTING.md",
  "PUBLIC_RELEASE_CHECKLIST.md",
  "README.zh-CN.md",
  "README.zh-HK.md",
  "SECURITY.md",
  "TRADEMARKS.md"
]);

for (const file of tracked) {
  if (forbiddenFiles.has(file) || forbiddenPaths.some((prefix) => file.startsWith(prefix))) {
    errors.push(`${file}: private or non-redistributable path is tracked`);
  }
  if (relocatedRootFiles.has(file)) {
    errors.push(`${file}: documentation must remain in its structured directory`);
  }
}

const forbiddenContent = [
  [/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/gu, "private key"],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/gu, "AWS access key"],
  [/\bgithub_pat_[0-9A-Za-z_]{20,}\b|\bgh[pousr]_[0-9A-Za-z]{30,}\b/gu, "GitHub token"]
];

for (const file of tracked) {
  // The checker contains its own detection signatures by design.
  if (file === "tools/quality/check_public_release.mjs") continue;
  let source;
  try {
    source = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  for (const [pattern, label] of forbiddenContent) {
    pattern.lastIndex = 0;
    if (pattern.test(source)) errors.push(`${file}: contains ${label}`);
  }
}

for (const file of [
  "LICENSE",
  "docs/legal/APACHE-2.0.txt",
  "NOTICE",
  "docs/legal/TRADEMARKS.md",
  "docs/legal/COMMERCIAL-LICENSE.md",
  ".github/CONTRIBUTING.md",
  ".github/SECURITY.md",
  "docs/i18n/README.zh-CN.md",
  "docs/i18n/README.zh-HK.md"
]) {
  if (!existsSync(file)) errors.push(`${file}: required licensing file is missing`);
}

if (existsSync("LICENSE")) {
  const licence = readFileSync("LICENSE", "utf8");
  for (const token of [
    "Cedge Foundry Platform Modified Apache License 2.0",
    "USD 10,000,000",
    "multi-tenant service",
    "Official Frontend",
    "OSI-approved open-source license"
  ]) {
    if (!licence.includes(token)) errors.push(`LICENSE: required source-available term is missing (${token})`);
  }
}

if (errors.length) {
  console.error(`Public release check failed (${errors.length}):`);
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`Public release check passed (${tracked.length} tracked files).`);
