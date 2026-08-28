import { existsSync } from "node:fs";
import { resolve } from "node:path";

const packagePath = process.argv[2];

if (!packagePath) {
  console.error("Usage: node tools/quality/check_plugin_codebase.mjs <plugin-package-dir>");
  process.exit(2);
}

const root = resolve(process.cwd(), packagePath);
const requiredFiles = [
  "codebase/netmarkets/jsp/ext/ai/aiDemoDemo.jsp",
  "codebase/netmarkets/jsp/ext/ai/foundryPlatform.jsp",
  "codebase/netmarkets/jsp/ext/ai/chibu.png"
];
const forbiddenFiles = [
  "vite.config.ts",
  "index.html",
  "src",
  "dist"
];

const missing = requiredFiles.filter((file) => !existsSync(resolve(root, file)));
const leftovers = forbiddenFiles.filter((file) => existsSync(resolve(root, file)));

if (missing.length || leftovers.length) {
  if (missing.length) {
    console.error(`Missing plugin files in ${packagePath}:`);
    for (const file of missing) console.error(`- ${file}`);
  }
  if (leftovers.length) {
    console.error(`Old Vite leftovers in ${packagePath}:`);
    for (const file of leftovers) console.error(`- ${file}`);
  }
  process.exit(1);
}

console.log(`${packagePath} is a Windchill JSP plugin codebase package.`);
