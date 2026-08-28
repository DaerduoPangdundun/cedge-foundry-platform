import { describe, expect, it } from "vitest";

import { buildTownResidentSimulationProfile, buildTownResidentTraits } from "./townResidentProfile";

describe("buildTownResidentSimulationProfile", () => {
  it("keeps ontology and routine differences visible to the simulation layer", () => {
    const patient = buildTownResidentSimulationProfile({
      kind: "patient",
      ontologyTypeId: "ontology:patient.chronic",
      routinePhase: "service"
    });
    const worker = buildTownResidentSimulationProfile({
      kind: "worker",
      ontologyTypeId: "ontology:worker.operator",
      routinePhase: "work"
    });

    expect(patient.reliefWeight).toBeGreaterThan(worker.reliefWeight);
    expect(patient.serviceDemandWeight).toBeGreaterThan(worker.serviceDemandWeight);
    expect(patient.serviceResponseWeight).toBeGreaterThan(worker.serviceResponseWeight);
    expect(patient.stressSensitivity).toBeGreaterThan(worker.stressSensitivity);
    expect(patient.inventoryWeights.water).toBeGreaterThan(worker.inventoryWeights.water);
    expect(worker.inventoryWeights.labor).toBeGreaterThan(patient.inventoryWeights.labor);
  });

  it("lets individual resident traits tune the ontology profile", () => {
    const traits = buildTownResidentTraits({
      id: "resident-worker-north-homes-1",
      kind: "worker",
      ontologyTypeId: "ontology:worker.operator",
      routinePhase: "work"
    });
    const base = buildTownResidentSimulationProfile({
      kind: "worker",
      ontologyTypeId: "ontology:worker.operator",
      routinePhase: "work"
    });
    const individual = buildTownResidentSimulationProfile({
      kind: "worker",
      ontologyTypeId: "ontology:worker.operator",
      routinePhase: "work",
      traits: {
        ...traits,
        carePriority: 1.35,
        resourcePriority: "power",
        serviceDemandWeight: 1.25,
        stressSensitivity: 1.3
      }
    });

    expect(traits.behaviorSeed).toBe(buildTownResidentTraits({
      id: "resident-worker-north-homes-1",
      kind: "worker",
      ontologyTypeId: "ontology:worker.operator",
      routinePhase: "work"
    }).behaviorSeed);
    expect(individual.reliefWeight).toBeGreaterThan(base.reliefWeight);
    expect(individual.serviceDemandWeight).toBeGreaterThan(base.serviceDemandWeight);
    expect(individual.stressSensitivity).toBeGreaterThan(base.stressSensitivity);
    expect(individual.inventoryWeights.power).toBeGreaterThan(base.inventoryWeights.power);
  });
});
