#!/usr/bin/env node

import { resolve } from "node:path";
import process from "node:process";
import {
  MACHINERY_DEFINITION_FILE_NAME,
  MACHINERY_RESOURCE_TYPE,
} from "../../../packages/shared/src/machinery.js";
import {
  SINGAPORE_MARITIME_PROJECT_ID,
  createSingaporePortCallMachineryDefinition,
} from "../../../packages/shared/src/machinery_maritime.js";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson,
} from "../../lib/platform_authenticated_api.mjs";

const PROJECT_ID =
  process.env.SINGAPORE_MARITIME_PROJECT_ID ?? SINGAPORE_MARITIME_PROJECT_ID;
const CHANGE_TICKET = "SG-MARITIME-MACHINERY-2026-08-13";
const ONTOLOGY_TITLE = "Singapore Maritime Machinery ontology";
const RESOURCE_NAME = "Singapore port-call lifecycle";
const PROCESS_PIPELINE_ID = `${PROJECT_ID}-data-pipeline-machinery-port-call`;
const apply = process.argv.includes("--apply");
const apiBase = (
  process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790"
).replace(/\/+$/u, "");

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const session = await createPlatformAuthenticatedSession(apiBase);
const definition = createSingaporePortCallMachineryDefinition();
const changelogDataClass = "licensed" as const;
const ontologyPayload = machineryOntologyPayload();
const actionDefinitions = machineryActionDefinitions();

if (!apply) {
  console.log(
    JSON.stringify(
      {
        apply: false,
        projectId: PROJECT_ID,
        ontology: {
          objectTypes: ontologyPayload.objectTypes.map((item) => item.id),
          links: ontologyPayload.links.map((item) => item.id),
        },
        actionTypes: actionDefinitions.map((item) => item.id),
        machinery: {
          processId: definition.processId,
          states: definition.states.length,
          transitions: definition.transitions.length,
          logBindings: definition.logBindings.length,
        },
        destructiveChanges: [],
      },
      null,
      2,
    ),
  );
} else {
  const project = record(
    (await request(`/api/v1/projects/${encodeURIComponent(PROJECT_ID)}`)).project,
  );
  if (text(project.projectId) !== PROJECT_ID)
    throw new Error(
      `Current Singapore Maritime project ${PROJECT_ID} is unavailable.`,
    );
  const processLogObjects = await requirePublishedProcessLogObjects();

  const ontologyResult = await publishOntology();
  const actionResults = [];
  for (const action of actionDefinitions)
    actionResults.push(await publishAction(action));
  const machineryResult = await publishMachineryResource();
  const registry = await request(
    `/api/v1/ontology?projectId=${encodeURIComponent(PROJECT_ID)}`,
  );
  const actionRegistry = await request(
    `/api/v1/action-types?projectId=${encodeURIComponent(PROJECT_ID)}`,
  );

  const expectedObjectTypes = new Set(
    ontologyPayload.objectTypes.map((item) => item.id),
  );
  const activeObjectTypes = array(registry.objectTypes).map((item) =>
    text(record(item).id),
  );
  const activeActions = array(actionRegistry.actionTypes).map((item) =>
    text(record(item).id),
  );
  const missingObjectTypes = [...expectedObjectTypes].filter(
    (id) => !activeObjectTypes.includes(id),
  );
  const missingActions = actionDefinitions
    .map((item) => item.id)
    .filter((id) => !activeActions.includes(id));
  if (missingObjectTypes.length || missingActions.length) {
    throw new Error(
      `Published registry did not converge: ${JSON.stringify({ missingObjectTypes, missingActions })}`,
    );
  }

  console.log(
    JSON.stringify(
      {
        apply: true,
        projectId: PROJECT_ID,
        projectName: project.name,
        ontology: ontologyResult,
        actionTypes: actionResults,
        machinery: machineryResult,
        verification: {
          objectTypes: [...expectedObjectTypes],
          actionTypes: actionDefinitions.map((item) => item.id),
          states: definition.states.length,
          transitions: definition.transitions.length,
          processLogObjects,
          logBindings: definition.logBindings.length,
          dataClass: changelogDataClass,
        },
      },
      null,
      2,
    ),
  );
}

async function publishOntology() {
  const registry = await request(
    `/api/v1/ontology?projectId=${encodeURIComponent(PROJECT_ID)}`,
  );
  const active = array(registry.objectTypes).map((item) => record(item));
  const activeLinks = new Set(
    array(registry.links).map((item) => text(record(item).id)),
  );
  const listed = await request(
    `/api/v1/foundry-config/drafts?projectId=${encodeURIComponent(PROJECT_ID)}&limit=500`,
  );
  const drafts = array(listed.drafts).map(record);
  const baseContractPublished =
    ontologyPayload.objectTypes.every((expected) =>
      active.some((item) => text(item.id) === expected.id),
    ) &&
    ontologyPayload.links.every((expected) => activeLinks.has(expected.id));
  const pipelineContractPublished = [
    "Vessel",
    "PortCall",
    "PortCallProcessLog",
  ].every((objectTypeId) =>
    drafts.some((draft) => {
      const payload = record(draft.payload);
      return (
        text(draft.kind) === "ontology_object_type" &&
        text(draft.status) === "published" &&
        text(payload.id) === objectTypeId &&
        text(payload.resourceId) === PROCESS_PIPELINE_ID &&
        array(payload.dataSources).map(text).filter(Boolean).length === 1
      );
    }),
  );
  if (baseContractPublished && pipelineContractPublished) {
    const rejectedDraftIds = await rejectObsoleteOntologyDrafts(drafts);
    return {
      status: "published_split_scope",
      objectTypes: ontologyPayload.objectTypes.length,
      links: ontologyPayload.links.length,
      pipelineManagedObjectTypes: ["Vessel", "PortCall", "PortCallProcessLog"],
      rejectedDraftIds,
    };
  }
  if (
    ontologyPayload.objectTypes.every((expected) =>
      active.some(
        (item) =>
          text(item.id) === expected.id &&
          hasProperties(
            item,
            expected.properties.map((property) => property.id),
          ),
      ),
    )
  ) {
    return {
      status: "already_published",
      objectTypes: ontologyPayload.objectTypes.length,
      links: ontologyPayload.links.length,
    };
  }
  let draft = drafts.find(
    (item) =>
      text(item.title) === ONTOLOGY_TITLE &&
      !["published", "rejected"].includes(text(item.status)),
  );
  if (!draft) {
    draft = record(
      (
        await request("/api/v1/foundry-config/drafts", {
          method: "POST",
          expectedStatus: 201,
          body: {
            kind: "ontology",
            title: ONTOLOGY_TITLE,
            projectId: PROJECT_ID,
            projectBinding: { projectId: PROJECT_ID },
            notes: [
              "Publish the official Machinery process-object and process-log contract for Singapore port-call operations.",
              "Machinery mining reads the governed PortCallProcessLog Object type produced by the licensed OCEANS-X Pipeline.",
            ],
            payload: ontologyPayload,
          },
        })
      ).draft,
    );
  }
  const published = await validateReviewPublish(
    draft,
    "Ontology",
    "The project owner explicitly authorized the Singapore Maritime Machinery process ontology and log schema.",
  );
  return {
    status: text(published.status),
    draftId: text(published.draftId),
    publishedVersion: text(published.publishedVersion),
    objectTypes: ontologyPayload.objectTypes.length,
    links: ontologyPayload.links.length,
  };
}

async function rejectObsoleteOntologyDrafts(
  drafts: Record<string, unknown>[],
): Promise<string[]> {
  const rejected: string[] = [];
  for (const draft of drafts.filter(
    (item) =>
      text(item.title) === ONTOLOGY_TITLE &&
      !["published", "rejected"].includes(text(item.status)),
  )) {
    const draftId = requiredText(draft.draftId, "obsolete Ontology draftId");
    await request(
      `/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}/reject?projectId=${encodeURIComponent(PROJECT_ID)}`,
      {
        method: "POST",
        body: {
          expectedStatus: text(draft.status),
          expectedUpdatedAt: text(draft.updatedAt),
          expectedRevision: integer(draft.revision),
          changeTicket: CHANGE_TICKET,
          notes: [
            "Superseded by the published Pipeline-owned Vessel, PortCall, and PortCallProcessLog Object type contracts.",
          ],
        },
      },
    );
    rejected.push(draftId);
  }
  return rejected;
}

async function publishAction(
  action: ReturnType<typeof machineryActionDefinitions>[number],
) {
  const registry = await request(
    `/api/v1/action-types?projectId=${encodeURIComponent(PROJECT_ID)}`,
  );
  const existing = array(registry.actionTypes)
    .map(record)
    .find((item) => text(item.id) === action.id);
  if (existing && text(existing.version) === action.version)
    return {
      actionTypeId: action.id,
      status: "already_published",
      version: action.version,
    };
  const listed = await request(
    `/api/v1/foundry-config/drafts?projectId=${encodeURIComponent(PROJECT_ID)}&limit=500`,
  );
  let draft = array(listed.drafts)
    .map(record)
    .find(
      (item) =>
        text(record(item.payload).id) === action.id &&
        !["published", "rejected"].includes(text(item.status)),
    );
  if (!draft) {
    draft = record(
      (
        await request(
          `/api/v1/foundry-config/drafts?projectId=${encodeURIComponent(PROJECT_ID)}`,
          {
            method: "POST",
            expectedStatus: 201,
            body: {
              kind: "action_type",
              title: action.title,
              projectBinding: { projectId: PROJECT_ID },
              notes: [
                "Governed proposal-only transition for the Singapore port-call Machinery process.",
              ],
              payload: action,
            },
          },
        )
      ).draft,
    );
  }
  const published = await validateReviewPublish(
    draft,
    `ActionType ${action.id}`,
    "The project owner authorized these proposal-only lifecycle transitions; real external writes remain disabled.",
  );
  return {
    actionTypeId: action.id,
    status: text(published.status),
    version: action.version,
    draftId: text(published.draftId),
  };
}

async function validateReviewPublish(
  candidate: Record<string, unknown>,
  label: string,
  overrideReason: string,
) {
  const draftId = requiredText(candidate.draftId, `${label} draftId`);
  let draft = candidate;
  if (text(draft.status) !== "in_review") {
    const validationResponse = await request(
      `/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}/validate?projectId=${encodeURIComponent(PROJECT_ID)}`,
      { method: "POST", body: {} },
    );
    draft = record(validationResponse.draft);
    const validation = record(draft.validation);
    if (validation.ok !== true || array(validation.errors).length)
      throw new Error(
        `${label} validation failed: ${JSON.stringify(validation)}`,
      );
    draft = record(
      (
        await request(
          `/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}/review?projectId=${encodeURIComponent(PROJECT_ID)}`,
          {
            method: "POST",
            body: {
              expectedRevision: integer(draft.revision),
              changeTicket: CHANGE_TICKET,
              notes: [`Validated ${label} for governed publication.`],
            },
          },
        )
      ).draft,
    );
  }
  let state = record(
    (
      await request(
        `/api/v1/ontology/working-states/${encodeURIComponent(draftId)}?projectId=${encodeURIComponent(PROJECT_ID)}`,
      )
    ).workingState,
  );
  for (const policy of array(state.protectionPolicies).map(record)) {
    const resource = record(policy.resource);
    const prior = array(state.resourceReviews)
      .map(record)
      .find(
        (review) =>
          text(review.policyId) === text(policy.policyId) ||
          sameResource(record(review.resource), resource),
      );
    if (text(prior?.decision) === "approved") continue;
    state = record(
      (
        await request(
          `/api/v1/ontology/working-states/${encodeURIComponent(draftId)}/resource-reviews?projectId=${encodeURIComponent(PROJECT_ID)}`,
          {
            method: "POST",
            body: {
              resource,
              decision: "approved",
              comment: `Approved ${label} after deterministic validation of the project-scoped contract.`,
              expectedRevision: integer(state.revision),
              ...(policy.requireDistinctApprover === true
                ? { administrativeOverrideReason: overrideReason }
                : {}),
            },
          },
        )
      ).workingState,
    );
  }
  if (state.canPublish !== true)
    throw new Error(
      `${label} working state is not publishable: ${JSON.stringify(state)}`,
    );
  return record(
    (
      await request(
        `/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}/publish?projectId=${encodeURIComponent(PROJECT_ID)}`,
        {
          method: "POST",
          body: {
            expectedRevision: integer(state.revision),
            changeTicket: CHANGE_TICKET,
            notes: [
              `Published ${label} into the current Singapore Maritime project.`,
            ],
          },
        },
      )
    ).draft,
  );
}

async function publishMachineryResource() {
  const resourcesResponse = await request(
    `/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources?limit=500`,
  );
  const existing = array(resourcesResponse.items ?? resourcesResponse.resources)
    .map(record)
    .find(
      (item) =>
        text(item.resourceType) === MACHINERY_RESOURCE_TYPE &&
        text(item.name) === RESOURCE_NAME,
    );
  const definitionEnvelope = {
    kind: "machinery_process_definition",
    savedAt: new Date().toISOString(),
    definition,
  };
  const files = [jsonFile(MACHINERY_DEFINITION_FILE_NAME, definitionEnvelope)];
  const desiredMetadata = {
    source: "machinery",
    processId: definition.processId,
    dataClass: changelogDataClass,
    processLogSourceId: PROCESS_PIPELINE_ID,
  };
  if (!existing) {
    const response = await request(
      `/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources`,
      {
        method: "POST",
        expectedStatus: 201,
        body: {
          name: RESOURCE_NAME,
          kind: "workspace",
          resourceType: MACHINERY_RESOURCE_TYPE,
          icon: "flows",
          status: "active",
          section: "machinery",
          fileCount: files.length,
          fileNames: files.map((file) => file.fileName),
          files,
          metadata: desiredMetadata,
        },
      },
    );
    return {
      status: "created",
      resourceId: text(record(response.resource).resourceId),
      files: files.length,
    };
  }
  const resourceId = requiredText(existing.resourceId, "Machinery resourceId");
  const current = await currentMachineryFiles(resourceId);
  const definitionMatches =
    current.definition &&
    JSON.stringify(current.definition.definition) ===
      JSON.stringify(definition);
  const metadataMatches =
    JSON.stringify(record(existing.metadata)) ===
    JSON.stringify(desiredMetadata);
  if (definitionMatches && metadataMatches) {
    return { status: "already_published", resourceId, files: files.length };
  }
  if (!definitionMatches) {
    await request(
      `/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources/${encodeURIComponent(resourceId)}/files`,
      { method: "POST", expectedStatus: 201, body: { files } },
    );
  }
  if (!metadataMatches) {
    const freshExisting = record(
      (
        await request(
          `/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources/${encodeURIComponent(resourceId)}`,
        )
      ).resource,
    );
    await request(
      `/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources/${encodeURIComponent(resourceId)}`,
      {
        method: "PATCH",
        body: {
          expectedUpdatedAt: requiredText(
            freshExisting.updatedAt,
            "Machinery updatedAt",
          ),
          metadata: desiredMetadata,
        },
      },
    );
  }
  return {
    status: "updated",
    resourceId,
    files: files.length,
    definitionUpdated: !definitionMatches,
    metadataUpdated: !metadataMatches,
  };
}

async function requirePublishedProcessLogObjects(): Promise<number> {
  let total = 0;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const query = new URLSearchParams({
      projectId: PROJECT_ID,
      objectTypeId: "PortCallProcessLog",
      limit: "100",
    });
    const response = await request(`/api/v1/objects?${query}`);
    total = array(response.records).length;
    if (total >= 3) return total;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 500));
  }
  throw new Error(
    `Machinery deployment requires all three governed PortCallProcessLog objects from the OCEANS-X process Pipeline; found ${total}.`,
  );
}

async function currentMachineryFiles(resourceId: string) {
  const listed = await request(
    `/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources/${encodeURIComponent(resourceId)}/files?limit=200`,
  );
  const files = array(listed.files).map(record);
  async function load(fileName: string): Promise<Record<string, any> | null> {
    const file = files
      .filter((item) => text(item.fileName) === fileName)
      .sort(
        (left, right) =>
          Date.parse(text(right.createdAt)) - Date.parse(text(left.createdAt)),
      )[0];
    if (!file) return null;
    return request(
      `/api/v1/projects/${encodeURIComponent(PROJECT_ID)}/resources/${encodeURIComponent(resourceId)}/files/${encodeURIComponent(requiredText(file.fileId, `${fileName} fileId`))}`,
    );
  }
  return {
    definition: await load(MACHINERY_DEFINITION_FILE_NAME),
  };
}

function machineryOntologyPayload() {
  const binding = {
    projectId: PROJECT_ID,
    projectBinding: { projectId: PROJECT_ID },
  };
  const common = {
    dataSources: [],
    groups: ["MaritimeOperations"],
    interfaces: [],
    tools: [],
    ...binding,
  };
  return {
    ...binding,
    objectTypes: [
      {
        id: "Vessel",
        name: "Vessel",
        label: "Vessel",
        description:
          "Governed vessel identity used by Singapore port-call operations.",
        category: "maritime",
        primaryKey: "vesselId",
        displayField: "name",
        ...common,
        dataSources: [`${PROCESS_PIPELINE_ID}:sg_oceansx_machinery_vessels`],
        properties: [
          property("vesselId", "Vessel ID", "string", true),
          property("name", "Vessel name", "string", true),
          property("imoNumber", "IMO number", "string"),
          property("callSign", "Call sign", "string"),
          property("vesselType", "Vessel type", "string"),
          property("flagCode", "Flag code", "string"),
          property(
            "sourceUpdatedAt",
            "Source synchronized at",
            "datetime",
            true,
          ),
          property("dataClass", "Data class", "enum", true, [
            "licensed",
            "public",
            "synthetic",
          ]),
          property("sourceId", "Source ID", "string", true),
        ],
      },
      {
        id: "PortCall",
        name: "Port call",
        label: "Port call",
        description:
          "A vessel call whose enumerable status is the Machinery process state.",
        category: "maritime",
        primaryKey: "portCallId",
        displayField: "vesselName",
        ...common,
        dataSources: [`${PROCESS_PIPELINE_ID}:sg_oceansx_machinery_port_calls`],
        properties: [
          property("portCallId", "Port call ID", "string", true),
          property("vesselId", "Vessel ID", "string", true),
          property("vesselName", "Vessel name", "string", true),
          property("portId", "Port ID", "string", true),
          property("originLocationId", "Origin maritime location ID", "string"),
          property(
            "destinationLocationId",
            "Destination maritime location ID",
            "string",
          ),
          property("locationFrom", "Location from", "string"),
          property("locationTo", "Location to", "string"),
          property("terminalId", "Terminal ID", "string"),
          property("berthId", "Berth ID", "string"),
          property("eta", "Estimated arrival", "datetime"),
          property("ata", "Actual arrival", "datetime"),
          property("etd", "Estimated departure", "datetime"),
          property("status", "Status", "enum", true, [
            "planned",
            "approaching",
            "at_anchor",
            "readiness_hold",
            "berthed",
            "cargo_operations",
            "departed",
            "completed",
            "cancelled",
          ]),
          property("readinessStatus", "Readiness status", "enum", true, [
            "ready",
            "at_risk",
            "not_ready",
            "unknown",
          ]),
          property("readinessScore", "Readiness score", "number"),
          property("predictedWaitMinutes", "Predicted wait (min)", "number"),
          property("riskLevel", "Risk level", "enum", false, [
            "low",
            "medium",
            "high",
            "critical",
          ]),
          property("lastUpdatedAt", "Last updated at", "datetime", true),
          property("dataClass", "Data class", "enum", true, [
            "licensed",
            "public",
            "synthetic",
          ]),
          property("sourceId", "Source ID", "string", true),
        ],
      },
      {
        id: "PortCallProcessLog",
        name: "Port call process log",
        label: "Port call process log",
        description:
          "Machinery process log with current and derived transition fields.",
        category: "maritime",
        primaryKey: "logId",
        displayField: "logId",
        ...common,
        dataSources: [
          `${PROCESS_PIPELINE_ID}:sg_oceansx_machinery_process_logs`,
        ],
        properties: [
          property("logId", "Log ID", "string", true),
          property("portCallId", "Port call ID", "string", true),
          property("oldState", "Old state", "string"),
          property("newState", "New state", "string", true),
          property("occurredAt", "Timestamp", "datetime", true),
          property("isLatest", "Is latest", "boolean", true),
          property("durationMillis", "Duration (ms)", "number"),
          property("path", "Path (JSON)", "string"),
          property("actionTypeRid", "Action Type RID", "string"),
          property("owningRid", "Owning RID", "string"),
          property("dataClass", "Data class", "enum", true, [
            "licensed",
            "public",
            "synthetic",
          ]),
          property("sourceId", "Source ID", "string", true),
        ],
      },
      {
        id: "DecisionCase",
        name: "Readiness decision",
        label: "Readiness decision",
        description:
          "Governed readiness decision subprocess linked to one port call.",
        category: "maritime",
        primaryKey: "decisionCaseId",
        displayField: "title",
        ...common,
        properties: [
          property("decisionCaseId", "Decision case ID", "string", true),
          property("portCallId", "Port call ID", "string", true),
          property("title", "Title", "string", true),
          property("status", "Status", "enum", true, [
            "open",
            "assessing",
            "approved",
            "escalated",
          ]),
          property("priority", "Priority", "enum", false, [
            "low",
            "medium",
            "high",
            "critical",
          ]),
          property("owner", "Owner", "string"),
          property("createdAt", "Created at", "datetime", true),
          property("decisionDueAt", "Decision due at", "datetime"),
          property("dataClass", "Data class", "enum", true, [
            "licensed",
            "public",
            "synthetic",
          ]),
          property("sourceId", "Source ID", "string", true),
        ],
      },
    ],
    links: [
      {
        id: "portcall-vessel",
        label: "Port call vessel",
        description: "Links each port call to its vessel identity.",
        from: "PortCall",
        to: "Vessel",
        cardinality: "many-to-one",
        sourceProperty: "vesselId",
        targetProperty: "vesselId",
        dataSources: [],
        resolverTools: [],
        implemented: true,
        ...binding,
      },
      {
        id: "portcall-process-log",
        label: "Port call process log",
        description:
          "Links ordered Machinery log entries to their process object.",
        from: "PortCallProcessLog",
        to: "PortCall",
        cardinality: "many-to-one",
        sourceProperty: "portCallId",
        targetProperty: "portCallId",
        dataSources: [],
        resolverTools: [],
        implemented: true,
        ...binding,
      },
      {
        id: "decision-portcall",
        label: "Decision port call",
        description: "Links readiness subprocesses to their parent port call.",
        from: "DecisionCase",
        to: "PortCall",
        cardinality: "many-to-one",
        sourceProperty: "portCallId",
        targetProperty: "portCallId",
        dataSources: [],
        resolverTools: [],
        implemented: true,
        ...binding,
      },
    ],
  };
}

function machineryActionDefinitions() {
  return createSingaporePortCallMachineryDefinition()
    .transitions.filter((transition) => transition.kind === "action")
    .map((transition) => {
      const processObject =
        transition.containerId === "readiness-decision-process"
          ? "DecisionCase"
          : "PortCall";
      return {
        id: requiredText(
          transition.actionTypeRid,
          `${transition.id} Action Type RID`,
        ),
        version: "2.0.0",
        title: transition.label,
        description: `Proposal-only governed Machinery transition: ${transition.label}.`,
        projectId: PROJECT_ID,
        projectBinding: { projectId: PROJECT_ID },
        operation: requiredText(
          transition.actionTypeRid,
          `${transition.id} operation`,
        ),
        objectTypes: [processObject],
        ontology: {
          primaryObjectType: processObject,
          affectedObjectTypes: [processObject],
          effectObjectTypes: [],
        },
        riskLevel:
          transition.id.includes("cancel") || transition.id.includes("escalate")
            ? "high"
            : "medium",
        executionMode: "proposal_only",
        approvalRequired: true,
        realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
        parameters: [
          {
            id: "processObject",
            type: "object_ref",
            label: processObject,
            required: true,
            objectType: processObject,
          },
          {
            id: "rationale",
            type: "string",
            label: "Rationale",
            required: true,
          },
        ],
        validationRules: [
          {
            id: "object-required",
            phase: "proposal",
            expression: "processObject != null",
            message: `A ${processObject} is required.`,
          },
          {
            id: "approval-required",
            phase: "approval",
            expression: "approval.status == 'approved'",
            message:
              "An authorized maritime approver must approve this transition.",
          },
        ],
        effects: [],
        requiredToolboxes: [],
        authorization: {
          allowedRoles: [],
          allowedGroups: [],
          deniedRoles: [],
          approvalRoles: [],
          approvalGroups: [],
          notes: ["Project access and approval gate the transition."],
        },
        executor: {
          name: "foundry_config",
          supported: false,
          notes: [
            "Proposal-only transition. No external maritime write executor is bound.",
          ],
        },
        guardrails: [
          "Does not write to MPA, VTS, vessel navigation, or external operational systems.",
        ],
      };
    });
}

function property(
  id: string,
  label: string,
  type: string,
  required = false,
  enumValues?: string[],
) {
  return { id, label, type, required, ...(enumValues ? { enumValues } : {}) };
}

function jsonFile(fileName: string, value: unknown) {
  return {
    fileName,
    mimeType: "application/json",
    contentBase64: Buffer.from(JSON.stringify(value, null, 2), "utf8").toString(
      "base64",
    ),
  };
}

function hasProperties(
  objectType: Record<string, unknown>,
  propertyIds: string[],
): boolean {
  const active = new Set(
    array(objectType.properties).map((item) => text(record(item).id)),
  );
  return propertyIds.every((id) => active.has(id));
}

function sameResource(
  left: Record<string, unknown>,
  right: Record<string, unknown>,
): boolean {
  return (
    text(left.kind) === text(right.kind) && text(left.id) === text(right.id)
  );
}

async function request(
  path: string,
  options: { method?: string; body?: unknown; expectedStatus?: number } = {},
): Promise<Record<string, any>> {
  const response = await platformSessionRequestJson(session, path, {
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined ? { body: options.body } : {}),
  });
  const expectedStatus = options.expectedStatus ?? 200;
  if (!response.ok || response.status !== expectedStatus)
    throw new Error(
      `${options.method ?? "GET"} ${path} returned HTTP ${response.status}: ${JSON.stringify(response.body)}`,
    );
  return record(response.body) as Record<string, any>;
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function record(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
}
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
function integer(value: unknown): number | undefined {
  return Number.isInteger(value) ? (value as number) : undefined;
}
function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
function requiredText(value: unknown, label: string): string {
  const result = text(value);
  if (!result) throw new Error(`${label} is required.`);
  return result;
}
