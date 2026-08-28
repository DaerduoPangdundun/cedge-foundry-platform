import { spawn } from "node:child_process";
import { resolve } from "node:path";

const rows = scaleRows(process.argv.slice(2));
const child = spawn(process.execPath, [
  "--max-heap-size=128",
  "--import",
  "tsx",
  "--test",
  resolve("apps/api/src/data_connection/sync/mirror_projection_scale.test.ts")
], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    FOUNDRY_MIRROR_SCALE_ROWS: String(rows),
    NODE_OPTIONS: compatibleNodeOptions(process.env.NODE_OPTIONS)
  },
  stdio: "inherit",
  windowsHide: true
});

child.once("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
child.once("exit", (code, signal) => {
  if (signal) {
    console.error(`Data Connection mirror scale gate terminated by ${signal}.`);
    process.exitCode = 1;
    return;
  }
  process.exitCode = code ?? 1;
});

function scaleRows(args) {
  const index = args.indexOf("--rows");
  const selected = Number(index >= 0 ? args[index + 1] : process.env.FOUNDRY_MIRROR_SCALE_ROWS ?? 1_000_000);
  if (!Number.isSafeInteger(selected) || selected < 100_000 || selected > 10_000_000) {
    throw new Error("Data Connection mirror scale rows must be an integer between 100000 and 10000000.");
  }
  return selected;
}

function compatibleNodeOptions(existing) {
  const retained = String(existing ?? "")
    .split(/\s+/u)
    .filter(Boolean)
    .filter((value) => !value.startsWith("--max-old-space-size="))
    .filter((value) => !value.startsWith("--max-semi-space-size="))
    .filter((value) => !value.startsWith("--max-heap-size="));
  return retained.join(" ");
}
