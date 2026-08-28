import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition
} from "#shared/logic";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import { materializeLogicEvalObjectSetCases } from "./platform_logic_eval_object_set_cases.js";
import {
  validateLogicEvalObjectSetCaseSource,
  validateLogicEvalObjectSetCaseSources
} from "./platform_logic_eval_suites.js";

describe("Logic Evaluation ObjectSet cases", () => {
  it("materializes current authorized rows without persisting object snapshots", async () => {
    let capturedQuery: Parameters<PlatformObjectService["query"]>[0] | undefined;
    let capturedAccess: Parameters<PlatformObjectService["query"]>[1];
    const traversals: Array<Parameters<PlatformObjectService["traverse"]>[0]> = [];
    const definition = objectSetFunction();
    const suite = objectSetSuite();
    const result = await materializeLogicEvalObjectSetCases(
      suite,
      definition,
      {
        suiteId: suite.id,
        actor: "eval-user",
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one"
      },
      {
        query: async (
          query: Parameters<PlatformObjectService["query"]>[0],
          access: Parameters<PlatformObjectService["query"]>[1]
        ) => {
          capturedQuery = query;
          capturedAccess = access;
          return {
            ok: true,
            kind: "object_query",
            generatedAt: "2026-08-23T00:00:00.000Z",
            objectTypeId: "customer",
            total: 1,
            items: [{
              objectTypeId: "customer",
              objectId: "customer-one",
              displayName: "Customer One",
              properties: { status: "server-current", hidden: "must-not-copy" }
            }],
            page: { limit: 10, nextCursor: null }
          };
        },
        traverse: async (request: Parameters<PlatformObjectService["traverse"]>[0]) => {
          traversals.push(request);
          return {
            ok: true,
            kind: "object_link_traversal",
            generatedAt: "2026-08-23T00:00:00.000Z",
            source: null,
            linkTypeId: "customer-account",
            direction: "outgoing",
            total: 1,
            objectIds: ["account-one"],
            missingObjectIds: [],
            records: [{
              objectTypeId: "account",
              objectId: "account-one",
              properties: { name: "Current Account", hidden: "linked-secret" }
            }]
          };
        }
      } as unknown as PlatformObjectService,
      { registry: () => ontologyRegistry() },
      {
        principal: { id: "eval-user", groups: [], roles: [], permissions: [] },
        objectAccess: {
          organizationId: "org-one",
          spaceId: "space-one",
          projectId: "project-one",
          scope: "project",
          mode: "read",
          principal: { id: "eval-user", groups: [], roles: [], permissions: [] }
        },
        tenant: { organizationId: "org-one", spaceId: "space-one" }
      }
    );

    assert.equal(capturedQuery?.objectTypeId, "customer");
    assert.equal(capturedQuery?.scope, "project");
    assert.equal(capturedAccess?.principal?.id, "eval-user");
    assert.deepEqual(result.suite.caseDefinitions?.[0]?.input, {
      customer: { objectTypeId: "customer", objectId: "customer-one" },
      status: "server-current",
      instruction: "assess",
      account: { objectTypeId: "account", objectId: "account-one" },
      accounts: [{ objectTypeId: "account", objectId: "account-one" }],
      accountName: "Current Account",
      accountNames: ["Current Account"]
    });
    assert.deepEqual(result.suite.caseDefinitions?.[0]?.expected, {
      expectedStatus: "server-current",
      expectedAccountName: "Current Account",
      expectedInstruction: "assess"
    });
    assert.equal(traversals.length, 2);
    assert.deepEqual(traversals.map((traversal) => ({
      direction: traversal.direction,
      limit: traversal.limit,
      projectId: traversal.projectId
    })), [
      { direction: "outgoing", limit: 1, projectId: "project-one" },
      { direction: "outgoing", limit: 10, projectId: "project-one" }
    ]);
    assert.equal(JSON.stringify(result.suite.caseDefinitions).includes("must-not-copy"), false);
    assert.equal(JSON.stringify(result.suite.caseDefinitions).includes("linked-secret"), false);
    assert.deepEqual(result.caseSources, [{
      sourceId: "customers",
      kind: "object_set",
      objectTypeId: "customer",
      generatedCases: 1,
      resolution: "current_authorized_records"
    }]);
  });

  it("fails closed when a mapped property is redacted", async () => {
    const definition = objectSetFunction();
    const suite = objectSetSuite();
    await assert.rejects(
      materializeLogicEvalObjectSetCases(
        suite,
        definition,
        {
          suiteId: suite.id,
          actor: "eval-user",
          projectId: "project-one",
          organizationId: "org-one",
          spaceId: "space-one"
        },
        {
          query: async () => ({
            ok: true,
            kind: "object_query",
            generatedAt: "2026-08-23T00:00:00.000Z",
            objectTypeId: "customer",
            total: 1,
            items: [{
              objectTypeId: "customer",
              objectId: "customer-one",
              properties: {},
              security: {
                decision: "allowed",
                mode: "object_policy",
                objectPolicyIds: [],
                propertyPolicyIds: [],
                redactedPropertyIds: ["status"],
                evaluatedAt: "2026-08-23T00:00:00.000Z"
              }
            }],
            page: { limit: 10, nextCursor: null }
          }),
          traverse: async () => ({
            ok: true,
            kind: "object_link_traversal",
            generatedAt: "2026-08-23T00:00:00.000Z",
            source: null,
            linkTypeId: "customer-account",
            direction: "outgoing",
            total: 0,
            objectIds: [],
            missingObjectIds: [],
            records: []
          })
        } as unknown as PlatformObjectService,
        { registry: () => ontologyRegistry() },
        {
          principal: { id: "eval-user", groups: [], roles: [], permissions: [] },
          objectAccess: {
            organizationId: "org-one",
            spaceId: "space-one",
            projectId: "project-one",
            scope: "project",
            mode: "read",
            principal: { id: "eval-user", groups: [], roles: [], permissions: [] }
          },
          tenant: { organizationId: "org-one", spaceId: "space-one" }
        }
      ),
      /property status is redacted/
    );
  });

  it("fails closed when only an expected-value property is redacted", async () => {
    const definition = objectSetFunction();
    const source = objectSetSuite().objectSetCaseSources![0]!;
    const suite: LogicEvalSuiteDefinition = {
      ...objectSetSuite(),
      objectSetCaseSources: [{
        ...source,
        inputMappings: {
          customer: { kind: "object" },
          status: { kind: "static", value: "input-safe" },
          instruction: { kind: "static", value: "assess" }
        },
        expectedMappings: { expectedStatus: { kind: "property", propertyId: "status" } }
      }]
    };
    await assert.rejects(materializeLogicEvalObjectSetCases(
      suite,
      definition,
      { suiteId: suite.id, actor: "eval-user", projectId: "project-one" },
      {
        query: async () => ({
          ok: true,
          kind: "object_query",
          generatedAt: "2026-08-24T00:00:00.000Z",
          objectTypeId: "customer",
          total: 1,
          items: [{
            objectTypeId: "customer",
            objectId: "customer-one",
            properties: {},
            security: { redactedPropertyIds: ["status"] }
          }],
          page: { limit: 10, nextCursor: null }
        })
      } as unknown as PlatformObjectService,
      { registry: () => ontologyRegistry() },
      objectReadRuntime()
    ), /property status is redacted/);
  });

  it("rejects ObjectSet sources that bypass Function imports or required inputs", () => {
    const definition = objectSetFunction();
    assert.throws(() => validateLogicEvalObjectSetCaseSource({
      id: "unimported-source",
      kind: "object_set",
      objectTypeId: "unimported",
      limit: 10,
      inputMappings: {}
    }, definition), /not imported by the Function/);
    assert.throws(() => validateLogicEvalObjectSetCaseSource({
      id: "customer-source",
      kind: "object_set",
      objectTypeId: "customer",
      limit: 10,
      inputMappings: { customer: { kind: "object" } }
    }, definition), /omit required Function inputs: status, instruction/);
  });

  it("validates and clones expected-value mappings independently from Function inputs", () => {
    const definition = objectSetFunction();
    const source = objectSetSuite().objectSetCaseSources![0]!;
    const validated = validateLogicEvalObjectSetCaseSource(source, definition);
    assert.deepEqual(validated.expectedMappings, source.expectedMappings);
    assert.notEqual(validated.expectedMappings, source.expectedMappings);
    assert.throws(() => validateLogicEvalObjectSetCaseSource({
      ...source,
      expectedMappings: { invalid: { kind: "static", value: undefined } }
    }, definition), /static value must be JSON/);
    assert.throws(() => validateLogicEvalObjectSetCaseSource({
      ...source,
      expectedMappings: {
        invalid: {
          kind: "linked_property",
          linkTypeId: "not-imported",
          direction: "outgoing",
          linkedObjectTypeId: "account",
          propertyId: "name"
        }
      }
    }, definition), /not imported by the Function/);
  });

  it("rejects duplicate ObjectSet source ids and an aggregate limit above 50", () => {
    const definition = objectSetFunction();
    const source = objectSetSuite().objectSetCaseSources![0]!;
    assert.throws(() => validateLogicEvalObjectSetCaseSources([
      source,
      { ...source }
    ], definition), /source ids must be unique/);
    assert.throws(() => validateLogicEvalObjectSetCaseSources([
      { ...source, id: "customers-a", limit: 30 },
      { ...source, id: "customers-b", limit: 21 }
    ], definition), /must not declare more than 50 cases/);
  });

  it("fails closed when the current Ontology link no longer matches the mapping", async () => {
    const registry = ontologyRegistry();
    registry.links[0] = { ...registry.links[0]!, to: "customer" };
    await assert.rejects(
      materializeLogicEvalObjectSetCases(
        objectSetSuite(),
        objectSetFunction(),
        {
          suiteId: "suite-object-set",
          actor: "eval-user",
          projectId: "project-one",
          organizationId: "org-one",
          spaceId: "space-one"
        },
        { query: async () => { throw new Error("query must not run"); } } as unknown as PlatformObjectService,
        { registry: () => registry },
        objectReadRuntime()
      ),
      /does not connect customer to account/
    );
  });

  it("keeps an empty authorized ObjectSet empty instead of fabricating a case", async () => {
    const definition = objectSetFunction();
    const suite = objectSetSuite();
    const result = await materializeLogicEvalObjectSetCases(
      suite,
      definition,
      {
        suiteId: suite.id,
        actor: "eval-user",
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one"
      },
      {
        query: async () => ({
          ok: true,
          kind: "object_query",
          generatedAt: "2026-08-23T00:00:00.000Z",
          objectTypeId: "customer",
          total: 0,
          items: [],
          page: { limit: 10, nextCursor: null }
        })
      } as unknown as PlatformObjectService,
      { registry: () => ontologyRegistry() },
      {
        tenant: { organizationId: "org-one", spaceId: "space-one" },
        principal: { id: "eval-user", groups: [], roles: [], permissions: [] },
        objectAccess: {
          organizationId: "org-one",
          spaceId: "space-one",
          projectId: "project-one",
          scope: "project",
          mode: "read",
          principal: { id: "eval-user", groups: [], roles: [], permissions: [] }
        }
      }
    );
    assert.deepEqual(result.suite.caseDefinitions, []);
    assert.equal(result.caseSources?.[0]?.generatedCases, 0);
  });

  it("materializes multiple ObjectSets with collision-free source-qualified case ids", async () => {
    const definition = objectSetFunction();
    const base = objectSetSuite();
    const source = base.objectSetCaseSources![0]!;
    const suite: LogicEvalSuiteDefinition = {
      ...base,
      objectSetCaseSources: [
        {
          ...source,
          id: "priority-customers",
          inputMappings: { instruction: { kind: "static", value: "priority" } },
          expectedMappings: { cohort: { kind: "static", value: "priority" } }
        },
        {
          ...source,
          id: "all-customers",
          inputMappings: { instruction: { kind: "static", value: "all" } },
          expectedMappings: { cohort: { kind: "static", value: "all" } }
        }
      ]
    };
    const result = await materializeLogicEvalObjectSetCases(
      suite,
      definition,
      { suiteId: suite.id, actor: "eval-user", projectId: "project-one" },
      {
        query: async () => ({
          ok: true,
          kind: "object_query",
          generatedAt: "2026-08-24T00:00:00.000Z",
          objectTypeId: "customer",
          total: 1,
          items: [{ objectTypeId: "customer", objectId: "customer-one", properties: {} }],
          page: { limit: 10, nextCursor: null }
        }),
        traverse: async () => ({
          ok: true,
          kind: "object_link_traversal",
          generatedAt: "2026-08-24T00:00:00.000Z",
          source: { objectTypeId: "customer", objectId: "customer-one", properties: {} },
          linkTypeId: "customer-account",
          direction: "outgoing",
          total: 0,
          objectIds: [],
          missingObjectIds: [],
          records: []
        })
      } as unknown as PlatformObjectService,
      { registry: () => ontologyRegistry() },
      objectReadRuntime()
    );

    assert.deepEqual(result.suite.caseDefinitions?.map((testCase) => testCase.id), [
      "object-set:priority-customers:customer:customer-one",
      "object-set:all-customers:customer:customer-one"
    ]);
    assert.deepEqual(result.suite.caseDefinitions?.map((testCase) => testCase.expected), [
      { cohort: "priority" },
      { cohort: "all" }
    ]);
    assert.deepEqual(result.caseSources?.map((caseSource) => ({
      sourceId: caseSource.sourceId,
      generatedCases: caseSource.generatedCases
    })), [
      { sourceId: "priority-customers", generatedCases: 1 },
      { sourceId: "all-customers", generatedCases: 1 }
    ]);
  });
});

function objectSetSuite(): LogicEvalSuiteDefinition {
  return {
    id: "suite-object-set",
    functionId: "function-object-set",
    title: "ObjectSet suite",
    status: "active",
    cases: 10,
    metrics: ["completes_read_only"],
    caseDefinitions: [],
    objectSetCaseSources: [{
      id: "customers",
      kind: "object_set",
      objectTypeId: "customer",
      limit: 10,
      inputMappings: {
        customer: { kind: "object" },
        status: { kind: "property", propertyId: "status" },
        instruction: { kind: "static", value: "assess" },
        account: {
          kind: "linked_object",
          linkTypeId: "customer-account",
          direction: "outgoing",
          linkedObjectTypeId: "account"
        },
        accounts: {
          kind: "linked_object_set",
          linkTypeId: "customer-account",
          direction: "outgoing",
          linkedObjectTypeId: "account",
          limit: 10
        },
        accountName: {
          kind: "linked_property",
          linkTypeId: "customer-account",
          direction: "outgoing",
          linkedObjectTypeId: "account",
          propertyId: "name"
        },
        accountNames: {
          kind: "linked_properties",
          linkTypeId: "customer-account",
          direction: "outgoing",
          linkedObjectTypeId: "account",
          propertyId: "name",
          limit: 10
        }
      },
      expectedMappings: {
        expectedStatus: { kind: "property", propertyId: "status" },
        expectedAccountName: {
          kind: "linked_property",
          linkTypeId: "customer-account",
          direction: "outgoing",
          linkedObjectTypeId: "account",
          propertyId: "name"
        },
        expectedInstruction: { kind: "static", value: "assess" }
      }
    }]
  };
}

function objectReadRuntime() {
  const principal = { id: "eval-user", groups: [], roles: [], permissions: [] };
  return {
    tenant: { organizationId: "org-one", spaceId: "space-one" },
    principal,
    objectAccess: {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      scope: "project" as const,
      mode: "read" as const,
      principal
    }
  };
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    objectTypes: [
      {
        id: "customer",
        primaryKey: "customerId",
        properties: [
          { id: "customerId", label: "Customer ID", type: "string" },
          { id: "status", label: "Status", type: "string" }
        ]
      },
      {
        id: "account",
        primaryKey: "accountId",
        properties: [
          { id: "accountId", label: "Account ID", type: "string" },
          { id: "name", label: "Name", type: "string" }
        ]
      }
    ],
    links: [{
      id: "customer-account",
      from: "customer",
      to: "account",
      implemented: true
    }]
  } as unknown as OntologyRegistryResponse;
}

function objectSetFunction(): LogicFunctionDefinition {
  return {
    id: "function-object-set",
    title: "ObjectSet Function",
    description: "test",
    version: "1.0.0",
    status: "stable",
    inputs: [
      { id: "customer", label: "Customer", type: "object", objectTypeId: "customer", required: true },
      { id: "status", label: "Status", type: "string", required: true },
      { id: "instruction", label: "Instruction", type: "string", required: true },
      { id: "account", label: "Account", type: "object", objectTypeId: "account", required: false },
      { id: "accounts", label: "Accounts", type: "object_set", objectTypeId: "account", required: false },
      { id: "accountName", label: "Account name", type: "string", required: false },
      { id: "accountNames", label: "Account names", type: "list", elementType: "string", required: false }
    ],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["customer", "account"],
      linkTypeIds: ["customer-account"],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: ["suite-object-set"],
    tags: [],
    projectBinding: { projectId: "project-one", resourceId: "logic-one" },
    updatedAt: "2026-08-23T00:00:00.000Z"
  };
}
