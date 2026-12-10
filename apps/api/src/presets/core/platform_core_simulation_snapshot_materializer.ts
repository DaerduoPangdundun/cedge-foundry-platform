import {
  createDetachedSimulationAdapters,
  type SimulationSnapshotMaterializer
} from "../../platform/simulation/runtime/simulation_adapters.js";
import {
  createObjectSetSimulationSnapshotMaterializer
} from "../../platform/simulation/snapshots/object_set_snapshot_materializer.js";
import {
  createManualSimulationSnapshotMaterializer
} from "../../platform/simulation/snapshots/simulation_snapshot_materializer.js";

type CoreSimulationSnapshotObjects = Parameters<
  typeof createObjectSetSimulationSnapshotMaterializer
>[0]["objects"];

export interface PlatformCoreSimulationSnapshotMaterializerOptions {
  objects: CoreSimulationSnapshotObjects;
}

export function createPlatformCoreSimulationSnapshotMaterializer(
  options: PlatformCoreSimulationSnapshotMaterializerOptions
): SimulationSnapshotMaterializer {
  const detached = createDetachedSimulationAdapters().snapshotMaterializer;
  const manual = createManualSimulationSnapshotMaterializer();
  const objectSet = createObjectSetSimulationSnapshotMaterializer({
    objects: options.objects
  });

  return {
    mode: "object_set",
    async materialize(input) {
      if (input.snapshot?.sourceSavedObjectSetId || input.scenario.savedObjectSetId) {
        return objectSet.materialize(input);
      }
      if (input.snapshot) {
        return manual.materialize(input);
      }
      return detached.materialize(input);
    }
  };
}
