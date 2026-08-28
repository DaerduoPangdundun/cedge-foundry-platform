import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  createNodeSimulationWorkerFleetSamplerTimerDriver,
  createSimulationWorkerFleetSamplerRuntime
} from "../../apps/api/src/platform/simulation/simulation_worker_fleet_sampler_runtime.ts";
import { loadPlatformDotEnv } from "../lib/platform_authenticated_api.mjs";
import { publicFleetSamplerStatus } from "../quality/check_simulation_worker_fleet_sampler_status.mjs";
import {
  createFleetSamplerRunContext,
  parseFleetSamplerArgs
} from "./run_simulation_worker_fleet_sampler_once.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function parseFleetSamplerServiceArgs(argv) {
  const common = parseFleetSamplerArgs(argv);
  const maxCyclesArg = argv.find((argument) => argument.startsWith("--max-cycles="))?.split("=")[1] ?? "0";
  const maxCycles = Number(maxCyclesArg);
  if (!Number.isInteger(maxCycles) || maxCycles < 0) throw new Error("--max-cycles must be a non-negative integer");
  return { ...common, maxCycles };
}

async function main() {
  await loadPlatformDotEnv(path.join(root, ".env"));
  const args = parseFleetSamplerServiceArgs(process.argv.slice(2));
  const context = await createFleetSamplerRunContext(args);
  const runtime = createSimulationWorkerFleetSamplerRuntime({
    coordinator: context.coordinator,
    enabled: true,
    intervalMs: args.intervalMs,
    now: () => new Date().toISOString(),
    run: context.run,
    timer: createNodeSimulationWorkerFleetSamplerTimerDriver()
  });
  let closing;
  let cycleMonitor;
  const shutdown = (signal) => {
    if (closing) return closing;
    closing = (async () => {
      if (cycleMonitor) clearInterval(cycleMonitor);
      const status = await runtime.stop();
      const health = publicFleetSamplerStatus(await runtime.health());
      await context.close();
      process.stdout.write(`${JSON.stringify({
        ok: status.cyclesFailed === 0,
        kind: "simulation_worker_fleet_sampler_stopped",
        signal,
        status,
        health
      }, null, 2)}\n`);
      if (status.cyclesFailed > 0) process.exitCode = 1;
    })();
    return closing;
  };
  process.once("SIGINT", () => { void shutdown("SIGINT"); });
  process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
  const started = runtime.start();
  process.stdout.write(`${JSON.stringify({ ok: true, kind: "simulation_worker_fleet_sampler_started", status: started }, null, 2)}\n`);
  if (args.maxCycles > 0) {
    cycleMonitor = setInterval(() => {
      const status = runtime.status();
      if (status.cyclesCompleted + status.cyclesFailed + status.cyclesSkipped >= args.maxCycles) {
        void shutdown("max_cycles");
      }
    }, 25);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    process.exitCode = 1;
  });
}
