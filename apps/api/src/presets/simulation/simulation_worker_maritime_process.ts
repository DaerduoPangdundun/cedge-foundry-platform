import process from "node:process";
import { createMaritimePortCallResilienceWorkerExecutors } from "../../platform/simulation/capabilities/maritime-port-call/maritime_port_call_resilience_worker_executor.js";
import { runSimulationWorkerProcess } from "../../platform/simulation/simulation_worker_process.js";

if (process.argv[1]?.endsWith("simulation_worker_maritime_process.js")) {
  runSimulationWorkerProcess(createMaritimePortCallResilienceWorkerExecutors()).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    process.exitCode = 1;
  });
}
