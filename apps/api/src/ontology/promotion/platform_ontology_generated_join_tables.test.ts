import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  platformOntologyGeneratedJoinTableOperations,
  platformOntologyGeneratedJoinTablePlans
} from "./platform_ontology_generated_join_tables.js";

describe("ontology generated join tables", () => {
  it("plans one deterministic project dataset from a generated dataset link", () => {
    assert.deepEqual(platformOntologyGeneratedJoinTablePlans(draft()), [{
      linkId: "Machine-to-WorkOrder",
      projectId: "project-one",
      resourceId: "ontology-link-machine-to-workorder-join",
      resourceName: "Machine work orders Join Table",
      dataSourceId: "dataset:project-one:ontology-link-machine-to-workorder-join",
      fromColumn: "machine_id",
      toColumn: "work_order_id"
    }]);
  });

  it("creates an empty governed project dataset without fabricating relationship rows", async () => {
    const requests: unknown[] = [];
    const operations = await platformOntologyGeneratedJoinTableOperations({
      draft: draft(),
      actor: "ontology-publisher",
      access: {
        actor: "ontology-publisher",
        actorGroups: ["ontology-publishers"]
      },
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      context: {
        projects: {
          getResource: async () => {
            throw Object.assign(new Error("not found"), { status: 404 });
          },
          getResourceCreateOperations: async (projectId, request) => {
            requests.push({ projectId, request });
            return {
              resource: {} as never,
              operations: [{
                kind: "project-resource.upsert",
                namespace: "foundry",
                resource: { resourceId: request.resourceId } as never
              }]
            };
          }
        } as Pick<PlatformProjectService, "getResource" | "getResourceCreateOperations">
      }
    });

    assert.equal(operations.length, 1);
    assert.deepEqual(requests, [{
      projectId: "project-one",
      request: {
        resourceId: "ontology-link-machine-to-workorder-join",
        name: "Machine work orders Join Table",
        kind: "file",
        resourceType: "upload-files",
        icon: "th",
        status: "active",
        section: "files",
        actor: "ontology-publisher",
        tags: ["ontology", "join-table", "generated"],
        metadata: {
          generatedJoinTable: {
            version: 1,
            linkId: "Machine-to-WorkOrder",
            dataSourceId: "dataset:project-one:ontology-link-machine-to-workorder-join",
            columns: ["machine_id", "work_order_id"]
          }
        },
        organizationId: "org-one",
        spaceId: "space-one",
        actorGroups: ["ontology-publishers"]
      }
    }]);
  });

  it("reuses only an existing resource with the exact generated contract", async () => {
    const operations = await platformOntologyGeneratedJoinTableOperations({
      draft: draft(),
      actor: "ontology-publisher",
      context: {
        projects: {
          getResource: async () => ({
            resource: {
              resourceType: "upload-files",
              metadata: {
                generatedJoinTable: {
                  linkId: "Machine-to-WorkOrder",
                  dataSourceId: "dataset:project-one:ontology-link-machine-to-workorder-join",
                  columns: ["machine_id", "work_order_id"]
                }
              }
            }
          } as never),
          getResourceCreateOperations: async () => {
            throw new Error("must not create");
          }
        }
      }
    });
    assert.deepEqual(operations, []);
  });
});

function draft() {
  return {
    kind: "ontology",
    payload: {
      links: [{
        id: "Machine-to-WorkOrder",
        label: "Machine work orders",
        from: "Machine",
        to: "WorkOrder",
        joinMethod: "dataset",
        cardinality: "many_to_many",
        dataSources: ["dataset:project-one:ontology-link-machine-to-workorder-join"],
        datasetJoin: {
          dataSourceId: "dataset:project-one:ontology-link-machine-to-workorder-join",
          fromColumn: "machine_id",
          toColumn: "work_order_id",
          fromProperty: "machineId",
          toProperty: "workOrderId",
          generatedResource: {
            projectId: "project-one",
            resourceId: "ontology-link-machine-to-workorder-join",
            resourceName: "Machine work orders Join Table"
          }
        },
        projectId: "project-one",
        projectBinding: { projectId: "project-one" },
        description: "Generated join",
        resolverTools: [],
        implemented: true
      }]
    }
  };
}
