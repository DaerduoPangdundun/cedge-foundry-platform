import type {
  PlatformRuntime,
  PlatformRuntimeMetadata
} from "../core/runtime/platform_runtime_core.js";
import type { PlatformAssetGraphBuilder } from "./platform_asset_graph_builder.js";

export function addRuntimeAssetGraphNodes(
  graph: PlatformAssetGraphBuilder,
  runtime: PlatformRuntime,
  metadata: PlatformRuntimeMetadata | null
): void {
  for (const capability of runtime.capabilities.list()) {
    graph.addNode({
      kind: "runtime_capability",
      sourceId: capability.id,
      label: graph.text(capability.title) ?? capability.id,
      description: graph.text(capability.description),
      status: "installed",
      icon: "cube",
      route: capability.routes?.[0],
      source: "runtime.capabilities",
      metadata: {
        category: capability.category,
        ...(capability.service ? { service: capability.service } : {}),
        routes: capability.routes ?? []
      }
    });
  }

  for (const section of metadata?.sections ?? []) {
    graph.addNode({
      kind: "frontend_section",
      sourceId: section.id,
      label: graph.text(section.label) ?? section.id,
      description: graph.text(section.description),
      icon: section.icon,
      source: "runtime.navigation",
      metadata: {
        ...(section.category ? { category: section.category } : {}),
        ...(typeof section.order === "number" ? { order: section.order } : {})
      }
    });
  }

  for (const scenario of metadata?.scenarioAssets ?? []) {
    graph.addNode({
      kind: "scenario",
      sourceId: scenario.scenarioId,
      label: graph.text(scenario.name) ?? scenario.scenarioId,
      description: graph.text(scenario.description),
      icon: "flows",
      source: "runtime.scenarios",
      metadata: {
        runtimeAssetId: scenario.id,
        ...(scenario.category ? { category: scenario.category } : {})
      }
    });
  }

  for (const capability of metadata?.businessCapabilities ?? []) {
    const capabilityNode = graph.addNode({
      kind: "business_capability",
      sourceId: capability.id,
      label: graph.text(capability.title) ?? capability.id,
      description: graph.text(capability.summary),
      status: capability.status,
      icon: "data-lineage",
      source: "runtime.business-capabilities",
      metadata: {
        domain: capability.domain,
        demoFit: capability.demoFit
      }
    });
    graph.connect(capabilityNode, "runtime_capability", capability.id, "depends_on", "runtime.business-capabilities", "runtime capability", false);
    for (const id of capability.objectTypes) graph.connect(capabilityNode, "ontology_object_type", id, "depends_on", "runtime.business-capabilities", "object type");
    for (const id of capability.links) graph.connect(capabilityNode, "ontology_link_type", id, "depends_on", "runtime.business-capabilities", "link type");
    for (const id of capability.dataSources) graph.connect(capabilityNode, "ontology_data_source", id, "depends_on", "runtime.business-capabilities", "ontology data source");
    for (const id of capability.toolboxes) graph.connect(capabilityNode, "toolbox", id, "depends_on", "runtime.business-capabilities", "toolbox");
    for (const id of capability.tools) graph.connect(capabilityNode, "tool", id, "depends_on", "runtime.business-capabilities", "tool");
    for (const id of capability.actionTypes) graph.connect(capabilityNode, "action_type", id, "depends_on", "runtime.business-capabilities", "action type");
    for (const id of capability.scenarios) graph.connect(capabilityNode, "scenario", id, "surfaces", "runtime.business-capabilities", "scenario");
    for (const id of capability.marketplaceProducts) graph.connect(capabilityNode, "marketplace_product", id, "publishes", "runtime.business-capabilities", "marketplace product");
    for (const id of capability.frontendSections) graph.connect(capabilityNode, "frontend_section", id, "surfaces", "runtime.business-capabilities", "frontend section");
    for (const id of capability.dataConnectionSources ?? []) graph.connect(capabilityNode, "data_connection_source", id, "depends_on", "runtime.business-capabilities", "data connection source");
    for (const id of capability.dataConnectionSyncs ?? []) graph.connect(capabilityNode, "data_connection_sync", id, "depends_on", "runtime.business-capabilities", "data connection sync");
    for (const id of capability.dataConnectionAgents ?? []) graph.connect(capabilityNode, "data_connection_agent", id, "depends_on", "runtime.business-capabilities", "data connection agent");
    for (const id of capability.dataConnectionWebhooks ?? []) graph.connect(capabilityNode, "data_connection_webhook", id, "depends_on", "runtime.business-capabilities", "data connection webhook");
  }
}
