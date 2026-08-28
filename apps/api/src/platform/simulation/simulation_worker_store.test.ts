import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { runSimulationWorkerStoreContractSuite } from "./simulation_worker_store_contract.test.js";

runSimulationWorkerStoreContractSuite({
  createStores: () => createMemorySimulationWorkerStores(),
  name: "memory simulation"
});
