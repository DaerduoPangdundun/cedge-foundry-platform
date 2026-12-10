import type { OntologyDataSourceDefinition } from "#shared/ontology";

export const CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID = "creo-runtime";
export const MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID = "matlab-runtime";
export const CAD_TAKEOFF_RUNTIME_ONTOLOGY_DATA_SOURCE_ID = "cad-takeoff-open-source-runtime";

export const HEAVY_CONNECTOR_RUNTIME_ONTOLOGY_DATA_SOURCE_IDS = [
  CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID,
  MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID,
  CAD_TAKEOFF_RUNTIME_ONTOLOGY_DATA_SOURCE_ID
] as const;

export function heavyConnectorRuntimeOntologyDataSources(): OntologyDataSourceDefinition[] {
  return [
    {
      id: CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID,
      label: "Creo local runtime",
      kind: "external_http",
      status: "partial",
      description: "Governed local runtime boundary for PTC Creo session discovery, model inspection, parameter previews, BOM snapshots, and dry-run writeback.",
      evidence: [
        "PTC Creo Data Connection connector catalog",
        "CREO_CONNECTOR_SERVICE_URL health boundary",
        "Creo native bridge governance"
      ]
    },
    {
      id: MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID,
      label: "MATLAB local runtime",
      kind: "external_http",
      status: "partial",
      description: "Governed local runtime boundary for MATLAB workspace discovery, controlled computations, script inventory, result snapshots, and dry-run writeback.",
      evidence: [
        "MATLAB Data Connection connector catalog",
        "MATLAB_CONNECTOR_SERVICE_URL health boundary",
        "MATLAB Engine governance"
      ]
    },
    {
      id: CAD_TAKEOFF_RUNTIME_ONTOLOGY_DATA_SOURCE_ID,
      label: "Open-source CAD parsing runtime",
      kind: "external_http",
      status: "partial",
      description: "Governed read-only boundary for DWG/DXF discovery, schema inspection, bounded previews, and reference-backed CAD extraction artifacts.",
      evidence: [
        "Open-source CAD Data Connection catalog",
        "CAD_CONNECTOR_SERVICE_URL health boundary",
        "native C++ CAD runtime and optional GNU LibreDWG process governance"
      ]
    }
  ];
}
