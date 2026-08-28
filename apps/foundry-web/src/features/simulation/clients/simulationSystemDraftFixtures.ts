import type { SimulationProfile } from "#shared/simulation";
import type { SimulationSystemDraft } from "./simulationSystemDraftAdapter";

export type SimulationSystemDraftFixtureKey =
  | "city_block"
  | "inventory_ops"
  | "pipeline_table_extraction"
  | "throughput_line";

export interface SimulationSystemDraftFixture {
  description: string;
  draft: SimulationSystemDraft;
  key: SimulationSystemDraftFixtureKey;
  profile: SimulationProfile;
}

export function simulationSystemDraftFixtureKeys(): SimulationSystemDraftFixtureKey[] {
  return simulationSystemDraftFixtures().map((fixture) => fixture.key);
}

export function simulationSystemDraftFixture(
  key: SimulationSystemDraftFixtureKey
): SimulationSystemDraftFixture {
  const fixture = simulationSystemDraftFixtures().find((candidate) => candidate.key === key);
  if (!fixture) throw new Error(`Unknown simulation system draft fixture: ${key}`);
  return fixture;
}

export function simulationSystemDraftFixtures(): SimulationSystemDraftFixture[] {
  return [
    pipelineTableExtractionFixture(),
    cityBlockFixture(),
    inventoryOpsFixture(),
    throughputLineFixture()
  ];
}

function pipelineTableExtractionFixture(): SimulationSystemDraftFixture {
  return {
    description: "Pipeline Builder extracts a table and tracks row quality before proposing downstream writes.",
    draft: {
      evidence: {
        events: { eventType: "table.row.changed", limit: 20 },
        metrics: { metricKey: "table.extraction.confidence", scopeType: "object" },
        proposalEvidence: { objectTypeId: "extracted_table_row" },
        state: { objectTypeId: "extracted_table_row", limit: 20 }
      },
      events: [{
        eventType: "table.extraction.started",
        payload: {
          sourceKind: "image",
          template: "invoice_table"
        }
      }],
      metrics: [{
        metricKey: "table.extraction.confidence",
        metricValue: 0.93,
        scopeId: "table-one",
        scopeType: "object"
      }],
      objects: [{
        derivedMetrics: {
          confidence: 0.93,
          missingCellRatio: 0.04
        },
        eventPayload: {
          changedColumns: 8
        },
        eventType: "table.row.changed",
        objectId: "row-001",
        objectTypeId: "extracted_table_row",
        state: {
          amount: 1280,
          status: "normalized",
          vendor: "sample_vendor"
        }
      }],
      run: {
        clockMode: "manual",
        runId: "run-pipeline-table-extraction"
      },
      scenario: {
        name: "Pipeline table extraction",
        profile: "quality",
        scenarioId: "scenario-pipeline-table-extraction"
      },
      source: {
        draftId: "draft-pipeline-table-extraction",
        label: "Extracting a table from an image",
        systemId: "pipeline_builder"
      },
      tick: {
        actor: "fixture",
        tickIndex: 1
      },
      workerQuery: {
        jobs: { limit: 10 },
        tickResults: {}
      },
      workerWrite: {
        callback: {
          headers: {
            leaseOwner: "pipeline-worker",
            leaseToken: "lease-token"
          },
          result: {
            diagnostics: ["table extraction worker completed"],
            events: [{
              eventType: "table.extraction.worker.completed",
              payload: {
                rows: 1
              }
            }],
            jobId: "job-table-extraction",
            metrics: [{
              metricKey: "table.extraction.worker.rows",
              metricValue: 1,
              scopeId: "table-one",
              scopeType: "object"
            }],
            runId: "run-pipeline-table-extraction",
            statePatches: [{
              objectId: "row-001",
              objectTypeId: "extracted_table_row",
              state: {
                workerStatus: "validated"
              }
            }],
            status: "completed",
            tickIndex: 1,
            workerVersion: "fixture-table-worker"
          }
        },
        claim: {
          headers: {
            leaseOwner: "pipeline-worker"
          },
          request: {
            leaseMs: 60000,
            workerId: "pipeline-worker"
          }
        },
        enqueue: {
          inputHash: "fixture-table-input",
          jobId: "job-table-extraction",
          rulePackId: "pipeline-table-extraction"
        }
      }
    },
    key: "pipeline_table_extraction",
    profile: "quality"
  };
}

function cityBlockFixture(): SimulationSystemDraftFixture {
  return {
    description: "A detached city block model measures traffic, demand, and facility state.",
    draft: {
      evidence: {
        metrics: { metricKey: "city.block.traffic", scopeType: "region" },
        rollup: {
          aggregation: "avg",
          bucketSizeTicks: 4,
          metricKey: "city.block.traffic",
          scopeId: "region-downtown",
          scopeType: "region"
        },
        spatial: {
          query: { objectTypeId: "city_facility" },
          regionId: "region-downtown"
        },
        state: { objectTypeId: "city_facility", limit: 20 }
      },
      metrics: [{
        metricKey: "city.block.traffic",
        metricValue: 78,
        scopeId: "region-downtown",
        scopeType: "region",
        unit: "index"
      }],
      objects: [{
        derivedMetrics: {
          utilization: 0.82
        },
        eventType: "facility.load.changed",
        objectId: "transit-hub-a",
        objectTypeId: "city_facility",
        state: {
          capacity: 1200,
          demand: 984,
          zoneId: "downtown-north"
        }
      }],
      scenario: {
        name: "Downtown block pressure",
        profile: "city",
        scenarioId: "scenario-city-block"
      },
      source: {
        draftId: "draft-city-block",
        label: "City block pressure",
        systemId: "urban_modeler"
      },
      tick: {
        actor: "fixture",
        tickIndex: 1
      }
    },
    key: "city_block",
    profile: "city"
  };
}

function inventoryOpsFixture(): SimulationSystemDraftFixture {
  return {
    description: "An operations draft tracks replenishment pressure and stock state.",
    draft: {
      evidence: {
        events: { eventType: "inventory.reorder.suggested", limit: 20 },
        metrics: { metricKey: "inventory.coverage_days", scopeType: "object" },
        state: { objectTypeId: "sku_inventory", limit: 20 }
      },
      events: [{
        eventType: "inventory.reorder.suggested",
        payload: {
          quantity: 500,
          reason: "coverage_below_threshold"
        },
        subjectObjectId: "sku-espresso-001",
        subjectObjectTypeId: "sku_inventory"
      }],
      objects: [{
        derivedMetrics: {
          coverageDays: 4.5,
          reorderUrgency: 0.76
        },
        objectId: "sku-espresso-001",
        objectTypeId: "sku_inventory",
        state: {
          onHand: 180,
          reserved: 42,
          reorderPoint: 250
        }
      }],
      scenario: {
        name: "Inventory replenishment pressure",
        profile: "operations",
        scenarioId: "scenario-inventory-ops"
      },
      source: {
        draftId: "draft-inventory-ops",
        label: "Inventory ops",
        systemId: "operations_workbench"
      },
      tick: {
        actor: "fixture",
        tickIndex: 1
      }
    },
    key: "inventory_ops",
    profile: "operations"
  };
}

function throughputLineFixture(): SimulationSystemDraftFixture {
  return {
    description: "A throughput draft observes queue depth and station utilization.",
    draft: {
      evidence: {
        metrics: { metricKey: "line.throughput", scopeType: "node" },
        rollup: {
          aggregation: "sum",
          bucketSizeTicks: 2,
          metricKey: "line.throughput",
          scopeId: "station-pack",
          scopeType: "node"
        },
        state: { objectTypeId: "line_station", limit: 20 }
      },
      metrics: [{
        metricKey: "line.throughput",
        metricValue: 320,
        scopeId: "station-pack",
        scopeType: "node",
        unit: "units_per_hour"
      }],
      objects: [{
        derivedMetrics: {
          queueDepth: 26,
          utilization: 0.88
        },
        eventType: "station.queue.changed",
        objectId: "station-pack",
        objectTypeId: "line_station",
        state: {
          backlog: 26,
          status: "constrained"
        }
      }],
      scenario: {
        name: "Packing line throughput",
        profile: "throughput",
        scenarioId: "scenario-throughput-line"
      },
      source: {
        draftId: "draft-throughput-line",
        label: "Throughput line",
        systemId: "factory_planner"
      },
      tick: {
        actor: "fixture",
        tickIndex: 1
      }
    },
    key: "throughput_line",
    profile: "throughput"
  };
}
