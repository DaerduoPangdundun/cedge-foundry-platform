import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceProduct } from "#shared/marketplace";
import {
  assertMarketplaceInstallationOntologyEntityLimits,
  marketplaceInstallationOntologyEntityAssessment,
} from "./marketplace_installation_entity_limits.js";

test("counts distinct Ontology entities across a complete installation job", () => {
  const first = product("first");
  first.content.ontologyObjects = [ontologyObject("Aircraft", ["SharedStatus"], ["Asset"])];
  first.content.ontologyLinks = [ontologyLink("AircraftOperator")];
  first.content.actionTypes = [actionType("ReviewAircraft", ["Asset"])];
  const second = product("second");
  second.content.ontologyObjects = [ontologyObject("Aircraft", ["SharedStatus"], ["Asset"])];
  second.content.ontologyLinks = [ontologyLink("AircraftOperator")];
  second.content.actionTypes = [actionType("ReviewAircraft", ["Asset"])];

  const assessment = marketplaceInstallationOntologyEntityAssessment([first, second]);

  assert.deepEqual(assessment.budget.counts, {
    object_type: 1,
    shared_property_type: 1,
    link_type: 1,
    action_type: 1,
    interface: 1,
  });
  assert.deepEqual(assessment.issues, []);
});

test("blocks every official Ontology entity limit before installation writes", async (t) => {
  const cases: Array<{
    name: string;
    expected: RegExp;
    configure(product: MarketplaceProduct): void;
  }> = [{
    name: "Object Types",
    expected: /501 Object Types.*limit is 500/,
    configure: (candidate) => {
      candidate.content.ontologyObjects = Array.from({ length: 501 }, (_, index) =>
        ontologyObject(`Object${index}`));
    },
  }, {
    name: "Shared Property Types",
    expected: /501 Shared Property Types.*limit is 500/,
    configure: (candidate) => {
      candidate.content.ontologyObjects = [ontologyObject(
        "Object",
        Array.from({ length: 501 }, (_, index) => `Shared${index}`),
      )];
    },
  }, {
    name: "Link Types",
    expected: /501 Link Types.*limit is 500/,
    configure: (candidate) => {
      candidate.content.ontologyLinks = Array.from({ length: 501 }, (_, index) =>
        ontologyLink(`Link${index}`));
    },
  }, {
    name: "Actions",
    expected: /751 Actions.*limit is 750/,
    configure: (candidate) => {
      candidate.content.actionTypes = Array.from({ length: 751 }, (_, index) =>
        actionType(`Action${index}`));
    },
  }, {
    name: "Interfaces",
    expected: /201 Interfaces.*limit is 200/,
    configure: (candidate) => {
      candidate.content.ontologyObjects = [ontologyObject(
        "Object",
        [],
        Array.from({ length: 201 }, (_, index) => `Interface${index}`),
      )];
    },
  }];

  for (const entry of cases) {
    await t.test(entry.name, () => {
      const candidate = product(entry.name);
      entry.configure(candidate);
      assert.throws(
        () => assertMarketplaceInstallationOntologyEntityLimits([candidate]),
        entry.expected,
      );
    });
  }
});

function product(productId: string): MarketplaceProduct {
  return {
    productId,
    storeId: "local",
    name: productId,
    summary: productId,
    description: productId,
    category: "Test",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "cube",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "Foundry DevOps",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
    },
    inputs: [],
    changelog: [],
  };
}

function ontologyObject(
  id: string,
  sharedPropertyIds: string[] = [],
  interfaces: string[] = [],
): MarketplaceProduct["content"]["ontologyObjects"][number] {
  return {
    definition: {
      id,
      label: id,
      description: id,
      category: "Test",
      primaryKey: "id",
      displayField: "id",
      dataSources: [],
      properties: [{ id: "id", label: "ID", type: "string" }, ...sharedPropertyIds.map(
        (sharedPropertyId, index) => ({
          id: `shared${index}`,
          label: sharedPropertyId,
          type: "string" as const,
          sharedPropertyId,
        }),
      )],
      tools: [],
      interfaces,
    },
    datasourceMode: "none",
  };
}

function ontologyLink(id: string): NonNullable<MarketplaceProduct["content"]["ontologyLinks"]>[number] {
  return {
    definition: {
      id,
      label: id,
      description: id,
      from: "From",
      to: "To",
      cardinality: "one_to_many",
      dataSources: [],
      resolverTools: [],
      implemented: false,
    },
  };
}

function actionType(
  id: string,
  interfaceIds: string[] = [],
): MarketplaceProduct["content"]["actionTypes"][number] {
  return {
    definition: { id } as MarketplaceProduct["content"]["actionTypes"][number]["definition"],
    dependencies: {
      ontologyObjectTypeIds: [],
      interfaceIds,
      structTypeIds: [],
      functionIds: [],
      scheduleRids: [],
      workshopModuleIds: [],
    },
  };
}
