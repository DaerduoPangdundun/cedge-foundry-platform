import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

try {
  const raw = await readFile(join(root, ".env"), "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [name, ...rest] = trimmed.split("=");
    const key = name.trim();
    if (!key || process.env[key] !== undefined) continue;
    let value = rest.join("=").trim();
    if (
      (value.startsWith("\"") && value.endsWith("\""))
      || (value.startsWith("'") && value.endsWith("'"))
    ) value = value.slice(1, -1);
    process.env[key] = value;
  }
} catch {
  // Externally configured deployments do not require a local .env file.
}

const child = spawn(
  process.execPath,
  [join(root, "apps", "api", "dist", "functions_deployment_worker.js")],
  { env: process.env, stdio: "inherit", windowsHide: true }
);
const code = await new Promise((resolve) => {
  child.on("exit", (exitCode) => resolve(exitCode ?? 1));
  child.on("error", () => resolve(1));
});
process.exit(Number(code));
