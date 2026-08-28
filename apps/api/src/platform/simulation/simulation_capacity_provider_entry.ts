import { runSimulationCapacityProviderProcess } from "./simulation_capacity_provider_process.js";

void runSimulationCapacityProviderProcess().catch((error) => {
  process.stderr.write(`${JSON.stringify({ ok: false, kind: "simulation_capacity_provider_failed", error: error instanceof Error ? error.message : String(error) })}\n`);
  process.exitCode = 1;
});
