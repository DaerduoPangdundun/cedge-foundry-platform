import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import type {
  MarketplaceActionTypePackage,
  MarketplaceProductContent
} from "#shared/marketplace";
import {
  marketplaceActionTypePackageIssues,
  marketplaceOntologyObjectTypePackageIssues,
  requiredActionDependencies
} from "./marketplace_action_type_package.js";

describe("Marketplace Action type packages", () => {
  it("accepts a complete definition with explicit transitive dependencies", () => {
    const definition = actionType();
    const packaged: MarketplaceActionTypePackage = {
      definition,
      dependencies: requiredActionDependencies(definition)
    };

    assert.deepEqual(marketplaceActionTypePackageIssues(packaged, content()), []);
    assert.deepEqual(packaged.dependencies, {
      ontologyObjectTypeIds: ["Inspection"],
      interfaceIds: [],
      structTypeIds: [],
      functionIds: ["reviewInspection"],
      scheduleRids: ["ri.schedule.main.review-inspections"],
      workshopModuleIds: []
    });
  });

  it("rejects missing dependencies instead of inventing package resources", () => {
    const definition = actionType();
    const packaged: MarketplaceActionTypePackage = {
      definition,
      dependencies: {
        ontologyObjectTypeIds: [],
        interfaceIds: [],
        structTypeIds: [],
        functionIds: [],
        scheduleRids: [],
        workshopModuleIds: []
      }
    };

    const issues = marketplaceActionTypePackageIssues(packaged, content());
    assert.match(issues.join(" "), /ontologyObjectTypeIds dependencies: Inspection/);
    assert.match(issues.join(" "), /functionIds dependencies: reviewInspection/);
    assert.match(issues.join(" "), /scheduleRids dependencies: ri\.schedule\.main\.review-inspections/);
  });

  it("rejects specific users in notifications and submission criteria", () => {
    const definition = actionType();
    definition.effects.push({
      id: "notify-owner",
      kind: "notify",
      target: "Inspection",
      description: "Notify one user",
      notification: {
        recipients: [{ source: "static", userIds: ["user-one"] }]
      }
    });
    definition.submissionCriteria = {
      logic: "all",
      conditions: [{
        id: "only-user-one",
        left: { source: "current_user", userAttribute: "id" },
        operator: "is",
        right: { source: "static", value: "user-one" }
      }],
      failureMessage: "Unavailable"
    };
    const packaged: MarketplaceActionTypePackage = {
      definition,
      dependencies: requiredActionDependencies(definition)
    };

    const issues = marketplaceActionTypePackageIssues(packaged, content());
    assert.match(issues.join(" "), /notification 'notify-owner' references specific users/);
    assert.match(issues.join(" "), /submission criteria 'only-user-one' references a specific user/);
  });

  it("rejects officially unsupported Ontology object type features", () => {
    const packaged = content().ontologyObjects[0]!;
    packaged.datasourceMode = "streaming";
    packaged.definition.properties.push({
      id: "embedding",
      label: "Embedding",
      type: "vector"
    });

    const issues = marketplaceOntologyObjectTypePackageIssues(packaged);
    assert.match(issues.join(" "), /streaming datasource/);
    assert.match(issues.join(" "), /unsupported Marketplace property types: vector/);

    packaged.datasourceMode = "none";
    packaged.definition.dataSources = [];
    assert.match(
      marketplaceOntologyObjectTypePackageIssues(packaged).join(" "),
      /has no datasource/
    );
  });
});

function content(): MarketplaceProductContent {
  return {
    ontologyObjects: [{
      definition: {
        id: "Inspection",
        label: "Inspection",
        description: "Inspection",
        category: "Quality",
        primaryKey: "inspectionId",
        displayField: "name",
        dataSources: ["inspection-dataset"],
        properties: [
          { id: "inspectionId", label: "Inspection ID", type: "string" },
          { id: "name", label: "Name", type: "string" }
        ],
        tools: [],
        sourceBlueprint: { kind: "batch" }
      },
      datasourceMode: "batch"
    }],
    actionTypes: [],
    toolboxes: [],
    scenarios: [],
    codeTemplates: [],
    dataSources: []
  };
}

function actionType(): ActionTypeDefinition {
  return {
    id: "review_inspection",
    version: "1.0.0",
    title: "Review Inspection",
    description: "Review one Inspection.",
    operation: "review_inspection",
    objectTypes: ["Inspection"],
    ontology: {
      primaryObjectType: "Inspection",
      affectedObjectTypes: ["Inspection"],
      effectObjectTypes: ["Inspection"]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
    parameters: [],
    validationRules: [],
    effects: [{
      id: "review-function",
      kind: "function",
      target: "Inspection",
      targetObjectTypeId: "Inspection",
      description: "Review inspection",
      function: {
        functionId: "reviewInspection",
        version: "1.0.0",
        autoUpgrade: false,
        inputMappings: [],
        provenanceObjectTypeIds: ["Inspection"]
      }
    }, {
      id: "review-schedule",
      kind: "schedule",
      target: "Inspection",
      description: "Start review schedule",
      schedule: {
        scheduleRid: "ri.schedule.main.review-inspections",
        parameterMappings: []
      }
    }],
    requiredToolboxes: [],
    authorization: {
      approvalGroups: ["inspection-reviewers"]
    },
    guardrails: []
  };
}
