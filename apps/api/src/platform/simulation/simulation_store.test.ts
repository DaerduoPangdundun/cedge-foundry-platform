import { createMemorySimulationStore } from "./simulation_store.js";
import { runSimulationStoreContractSuite } from "./simulation_store_contract.test.js";

runSimulationStoreContractSuite({
  name: "memory simulation store",
  createStore: () => createMemorySimulationStore()
});
