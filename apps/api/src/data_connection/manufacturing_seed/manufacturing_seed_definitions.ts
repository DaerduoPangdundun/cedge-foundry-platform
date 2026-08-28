import type {
  DataConnectionSchemaField,
  DataConnectionSourceType
} from "#shared/data-connection";
import type { OntologyDataSourceDefinition } from "#shared/ontology";

export const MANUFACTURING_SEED_AGENT_ID = "agent-manufacturing-seed-local";
export const MANUFACTURING_SEED_SOURCE_TYPE_ID = "manufacturing-seed-files";
export const MANUFACTURING_SEED_CONNECTOR_VERSION = "manufacturing-seed-connector-v1";

export interface ManufacturingSeedConnectorOptions {
  appRoot: string;
}

export interface ManufacturingSourceDefinition {
  sourceId: string;
  syncId: string;
  name: string;
  system: string;
  description: string;
  fileName: string;
  ontologyDataSourceId: string;
  tables: string[];
  fields: DataConnectionSchemaField[];
}

function field(name: string, type: string, origin: string, sourceField = name): DataConnectionSchemaField {
  return {
    name,
    type,
    origin,
    linked: 1,
    nullable: true,
    sourceField
  };
}

export function manufacturingSourceDefinitions(): ManufacturingSourceDefinition[] {
  return [
    {
      sourceId: "source-manufacturing-erp-seed",
      syncId: "sync-manufacturing-erp-seed",
      name: "Manufacturing ERP Seed",
      system: "ERP",
      description: "Synthetic ERP data for customers, sales orders, materials, purchase orders, and suppliers.",
      fileName: "erp.json",
      ontologyDataSourceId: "manufacturing-erp-seed",
      tables: ["customers", "suppliers", "materials", "salesOrders", "salesOrderLines", "purchaseOrders"],
      fields: [
        field("Record Type", "CHAR", "ERP seed", "__table"),
        field("ID", "CHAR", "ERP seed", "__id"),
        field("Order ID", "CHAR", "ERP seed", "orderId"),
        field("Line ID", "CHAR", "ERP seed", "lineId"),
        field("Customer ID", "CHAR", "ERP seed", "customerId"),
        field("Material ID", "CHAR", "ERP seed", "materialId"),
        field("Supplier ID", "CHAR", "ERP seed", "supplierId"),
        field("Quantity", "NUMBER", "ERP seed", "quantity"),
        field("Due At", "DATETIME", "ERP seed", "dueAt"),
        field("ETA At", "DATETIME", "ERP seed", "etaAt"),
        field("Priority", "CHAR", "ERP seed", "priority"),
        field("Status", "CHAR", "ERP seed", "status"),
        field("Revenue USD", "DEC", "ERP seed", "revenueUsd"),
        field("Delay Risk", "DEC", "ERP seed", "delayRisk")
      ]
    },
    {
      sourceId: "source-manufacturing-mes-seed",
      syncId: "sync-manufacturing-mes-seed",
      name: "Manufacturing MES Seed",
      system: "MES",
      description: "Synthetic MES data for plants, work centers, machines, shifts, routes, production orders, and operation queues.",
      fileName: "mes.json",
      ontologyDataSourceId: "manufacturing-mes-seed",
      tables: ["plants", "workCenters", "machines", "shifts", "routes", "routeOperations", "productionOrders", "productionOperations"],
      fields: [
        field("Record Type", "CHAR", "MES seed", "__table"),
        field("ID", "CHAR", "MES seed", "__id"),
        field("Plant ID", "CHAR", "MES seed", "plantId"),
        field("Work Center ID", "CHAR", "MES seed", "workCenterId"),
        field("Machine ID", "CHAR", "MES seed", "machineId"),
        field("Production Order ID", "CHAR", "MES seed", "productionOrderId"),
        field("Sales Order Line ID", "CHAR", "MES seed", "salesOrderLineId"),
        field("Material ID", "CHAR", "MES seed", "materialId"),
        field("Route ID", "CHAR", "MES seed", "routeId"),
        field("Operation Seq", "NUMBER", "MES seed", "operationSeq"),
        field("Scheduled Start", "DATETIME", "MES seed", "scheduledStart"),
        field("Scheduled End", "DATETIME", "MES seed", "scheduledEnd"),
        field("Status", "CHAR", "MES seed", "status"),
        field("Lateness Risk", "DEC", "MES seed", "latenessRisk"),
        field("Health Score", "NUMBER", "MES seed", "healthScore"),
        field("Downtime Risk", "DEC", "MES seed", "downtimeRisk")
      ]
    },
    {
      sourceId: "source-manufacturing-wms-seed",
      syncId: "sync-manufacturing-wms-seed",
      name: "Manufacturing WMS Seed",
      system: "WMS",
      description: "Synthetic WMS data for inventory lots, reservations, shortages, and transfer options.",
      fileName: "wms.json",
      ontologyDataSourceId: "manufacturing-wms-seed",
      tables: ["inventoryLots", "reservations", "transferOptions"],
      fields: [
        field("Record Type", "CHAR", "WMS seed", "__table"),
        field("ID", "CHAR", "WMS seed", "__id"),
        field("Lot ID", "CHAR", "WMS seed", "lotId"),
        field("Reservation ID", "CHAR", "WMS seed", "reservationId"),
        field("Transfer ID", "CHAR", "WMS seed", "transferId"),
        field("Sales Order Line ID", "CHAR", "WMS seed", "salesOrderLineId"),
        field("Material ID", "CHAR", "WMS seed", "materialId"),
        field("Plant ID", "CHAR", "WMS seed", "plantId"),
        field("From Plant ID", "CHAR", "WMS seed", "fromPlantId"),
        field("To Plant ID", "CHAR", "WMS seed", "toPlantId"),
        field("Quantity", "NUMBER", "WMS seed", "quantity"),
        field("Reserved Qty", "NUMBER", "WMS seed", "reservedQty"),
        field("Shortage Qty", "NUMBER", "WMS seed", "shortageQty"),
        field("Quality Status", "CHAR", "WMS seed", "qualityStatus"),
        field("Status", "CHAR", "WMS seed", "status")
      ]
    },
    {
      sourceId: "source-manufacturing-qms-seed",
      syncId: "sync-manufacturing-qms-seed",
      name: "Manufacturing QMS Seed",
      system: "QMS",
      description: "Synthetic QMS data for quality lots, inspection results, defects, dispositions, and affected production orders.",
      fileName: "qms.json",
      ontologyDataSourceId: "manufacturing-qms-seed",
      tables: ["qualityLots", "inspections"],
      fields: [
        field("Record Type", "CHAR", "QMS seed", "__table"),
        field("ID", "CHAR", "QMS seed", "__id"),
        field("Quality Lot ID", "CHAR", "QMS seed", "qualityLotId"),
        field("Inspection ID", "CHAR", "QMS seed", "inspectionId"),
        field("Production Order ID", "CHAR", "QMS seed", "productionOrderId"),
        field("Material ID", "CHAR", "QMS seed", "materialId"),
        field("Plant ID", "CHAR", "QMS seed", "plantId"),
        field("Inspection At", "DATETIME", "QMS seed", "inspectionAt"),
        field("Yield Pct", "DEC", "QMS seed", "yieldPct"),
        field("Defect Rate Pct", "DEC", "QMS seed", "defectRatePct"),
        field("Disposition", "CHAR", "QMS seed", "disposition"),
        field("Defect Code", "CHAR", "QMS seed", "defectCode"),
        field("Result", "CHAR", "QMS seed", "result"),
        field("CPK", "DEC", "QMS seed", "cpk")
      ]
    },
    {
      sourceId: "source-manufacturing-eam-seed",
      syncId: "sync-manufacturing-eam-seed",
      name: "Manufacturing EAM Seed",
      system: "EAM/CMMS",
      description: "Synthetic maintenance data for machine health, downtime events, and maintenance work orders.",
      fileName: "eam.json",
      ontologyDataSourceId: "manufacturing-eam-seed",
      tables: ["machineHealth", "maintenanceWorkOrders", "downtimeEvents"],
      fields: [
        field("Record Type", "CHAR", "EAM seed", "__table"),
        field("ID", "CHAR", "EAM seed", "__id"),
        field("Machine ID", "CHAR", "EAM seed", "machineId"),
        field("Plant ID", "CHAR", "EAM seed", "plantId"),
        field("Work Order ID", "CHAR", "EAM seed", "workOrderId"),
        field("Observed At", "DATETIME", "EAM seed", "observedAt"),
        field("Health Score", "NUMBER", "EAM seed", "healthScore"),
        field("Downtime Risk", "DEC", "EAM seed", "downtimeRisk"),
        field("Priority", "CHAR", "EAM seed", "priority"),
        field("Status", "CHAR", "EAM seed", "status"),
        field("Planned Start", "DATETIME", "EAM seed", "plannedStart"),
        field("Planned End", "DATETIME", "EAM seed", "plannedEnd"),
        field("Reason", "TEXT", "EAM seed", "reason"),
        field("Production Order ID", "CHAR", "EAM seed", "productionOrderId")
      ]
    },
    {
      sourceId: "source-manufacturing-iot-seed",
      syncId: "sync-manufacturing-iot-seed",
      name: "Manufacturing IoT Seed",
      system: "IoT/SCADA",
      description: "Synthetic sensor samples for machine telemetry, vibration alarms, process temperature, torque, and tool wear.",
      fileName: "iot.json",
      ontologyDataSourceId: "manufacturing-iot-seed",
      tables: ["sensorSamples"],
      fields: [
        field("Record Type", "CHAR", "IoT seed", "__table"),
        field("Sample ID", "CHAR", "IoT seed", "sampleId"),
        field("Machine ID", "CHAR", "IoT seed", "machineId"),
        field("Plant ID", "CHAR", "IoT seed", "plantId"),
        field("Sampled At", "DATETIME", "IoT seed", "sampledAt"),
        field("Air Temp K", "DEC", "IoT seed", "airTempK"),
        field("Process Temp K", "DEC", "IoT seed", "processTempK"),
        field("RPM", "NUMBER", "IoT seed", "rpm"),
        field("Torque Nm", "DEC", "IoT seed", "torqueNm"),
        field("Vibration MmS", "DEC", "IoT seed", "vibrationMmS"),
        field("Tool Wear Min", "NUMBER", "IoT seed", "toolWearMin"),
        field("Alarm", "CHAR", "IoT seed", "alarm"),
        field("Failure Mode", "CHAR", "IoT seed", "failureMode")
      ]
    },
    {
      sourceId: "source-manufacturing-supplier-seed",
      syncId: "sync-manufacturing-supplier-seed",
      name: "Manufacturing Supplier Portal Seed",
      system: "Supplier Portal",
      description: "Synthetic supplier risk, ASN, and alternate supplier data for material shortage response.",
      fileName: "supplier_portal.json",
      ontologyDataSourceId: "manufacturing-supplier-seed",
      tables: ["supplierRisks", "asns", "alternateSuppliers"],
      fields: [
        field("Record Type", "CHAR", "Supplier seed", "__table"),
        field("ID", "CHAR", "Supplier seed", "__id"),
        field("Supplier ID", "CHAR", "Supplier seed", "supplierId"),
        field("Primary Supplier ID", "CHAR", "Supplier seed", "primarySupplierId"),
        field("Alternate Supplier ID", "CHAR", "Supplier seed", "alternateSupplierId"),
        field("PO ID", "CHAR", "Supplier seed", "poId"),
        field("ASN ID", "CHAR", "Supplier seed", "asnId"),
        field("Material ID", "CHAR", "Supplier seed", "materialId"),
        field("ETA At", "DATETIME", "Supplier seed", "etaAt"),
        field("Status", "CHAR", "Supplier seed", "status"),
        field("Risk Score", "DEC", "Supplier seed", "riskScore"),
        field("On Time Delivery Pct", "DEC", "Supplier seed", "onTimeDeliveryPct"),
        field("Available Qty", "NUMBER", "Supplier seed", "availableQty"),
        field("Lead Time Hours", "NUMBER", "Supplier seed", "leadTimeHours")
      ]
    },
    {
      sourceId: "source-manufacturing-event-seed",
      syncId: "sync-manufacturing-event-seed",
      name: "Manufacturing Event Feed Seed",
      system: "Manufacturing Event Feed",
      description: "Synthetic event feed for customer expedite, material delay, machine health, and quality hold triggers.",
      fileName: "scenario_events.json",
      ontologyDataSourceId: "manufacturing-event-seed",
      tables: ["scenarioEvents"],
      fields: [
        field("Record Type", "CHAR", "Event seed", "__table"),
        field("Event ID", "CHAR", "Event seed", "eventId"),
        field("Event Type", "CHAR", "Event seed", "eventType"),
        field("Severity", "CHAR", "Event seed", "severity"),
        field("Detected At", "DATETIME", "Event seed", "detectedAt"),
        field("Object Type", "CHAR", "Event seed", "objectType"),
        field("Object ID", "CHAR", "Event seed", "objectId"),
        field("Summary", "TEXT", "Event seed", "summary")
      ]
    }
  ];
}

export function manufacturingSeedOntologyDataSources(): OntologyDataSourceDefinition[] {
  return manufacturingSourceDefinitions().map((definition) => ({
    id: definition.ontologyDataSourceId,
    label: definition.name,
    kind: "seed_file",
    status: "ready",
    description: definition.description,
    evidence: [`foundry_seed/manufacturing_demo/${definition.fileName}`]
  }));
}

export function manufacturingSeedSourceType(): DataConnectionSourceType {
  return {
    id: MANUFACTURING_SEED_SOURCE_TYPE_ID,
    name: "Manufacturing sample dataset",
    family: "manufacturing",
    protocol: "seed-json",
    status: "experimental",
    description: "Curated ERP/MES/WMS/QMS/EAM/IoT/Supplier seed records for manufacturing connector validation.",
    icon: "factory",
    displayOrder: 18,
    capabilities: ["Schema snapshot", "Preview rows", "Production exception scenario", "Managed sample dataset"],
    workerSupport: ["local_runtime"],
    setupRequirements: ["Review sample schema and select resources for sync preflight"],
    recommended: true
  };
}
