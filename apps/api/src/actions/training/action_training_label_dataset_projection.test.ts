import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  projectApprovedActionTrainingLabelDerivedDatasets,
  projectApprovedActionTrainingLabels
} from "./action_training_label_dataset_projection.js";
import { actionTypePreflightTargetSnapshotDigest } from "../validation/action_preflight_service.js";

describe("action training label Dataset projection", () => {
  it("publishes each approved label once as an immutable Dataset record file", async () => {
    const files: Array<{ fileName: string; sha256: string }> = [];
    const appendedCsv: string[] = [];
    const projects = {
      withResourceReleaseLock: async <T>(_projectId: string, _releaseId: string, task: () => Promise<T>) => task(),
      getResource: async () => ({ resource: { resourceType: "dataset", status: "active" } }),
      listResourceFiles: async () => ({ items: files, page: { limit: 100, nextCursor: null } }),
      appendResourceFiles: async (_projectId: string, _resourceId: string, request: { files?: unknown }) => {
        for (const file of request.files as Array<{ fileName: string; contentBase64: string }>) {
          const csv = Buffer.from(file.contentBase64, "base64").toString("utf8");
          appendedCsv.push(csv);
          files.push({
            fileName: file.fileName,
            sha256: createHash("sha256").update(csv).digest("hex")
          });
        }
        return { activeView: { transactionId: "dataset-kernel-tx-one" } };
      }
    } as unknown as PlatformProjectService;

    const first = await projectApprovedActionTrainingLabels({
      actionType: actionType(),
      projectId: "project-one",
      approvals: [approval()],
      projects,
      access: { actor: "maritime-operator" }
    });
    assert.equal(first.status, "published");
    assert.equal(first.recordCount, 1);
    assert.equal(first.transactionId, "dataset-kernel-tx-one");
    assert.match(appendedCsv[0] ?? "", /label-one,port-call-one,2026-07-22T00:00:00.000Z,ready/);

    const second = await projectApprovedActionTrainingLabels({
      actionType: actionType(),
      projectId: "project-one",
      approvals: [approval()],
      projects,
      access: { actor: "maritime-operator" }
    });
    assert.equal(second.status, "already_published");
    assert.equal(second.digest, first.digest);
    assert.equal(files.length, 1);

    const third = await projectApprovedActionTrainingLabels({
      actionType: actionType(),
      projectId: "project-one",
      approvals: [approval(), approval("label-two", "port-call-two")],
      projects,
      access: { actor: "maritime-operator" }
    });
    assert.equal(third.status, "published");
    assert.equal(third.recordCount, 2);
    assert.equal(third.fileNames?.length, 1);
    assert.equal(files.length, 2);
    assert.equal(appendedCsv.filter((csv) => csv.includes("label-one,")).length, 1);
    assert.equal(appendedCsv.filter((csv) => csv.includes("label-two,")).length, 1);
  });

  it("does not create an empty Dataset snapshot when no approval satisfies the published contract", async () => {
    let appended = false;
    const projects = {
      withResourceReleaseLock: async <T>(_projectId: string, _releaseId: string, task: () => Promise<T>) => task(),
      getResource: async () => ({ resource: { resourceType: "dataset", status: "active" } }),
      listResourceFiles: async () => ({ items: [], page: { limit: 100, nextCursor: null } }),
      appendResourceFiles: async () => {
        appended = true;
        throw new Error("must not append");
      }
    } as unknown as PlatformProjectService;
    const rejected = { ...approval(), status: "rejected" as const };
    const result = await projectApprovedActionTrainingLabels({
      actionType: actionType(),
      projectId: "project-one",
      approvals: [rejected],
      projects,
      access: { actor: "maritime-operator" }
    });
    assert.equal(result.status, "empty");
    assert.equal(result.recordCount, 0);
    assert.equal(appended, false);
  });

  it("publishes one immutable, leakage-free training/evaluation release and rejects in-place mutation", async () => {
    const files = new Map<string, Array<{ fileName: string; sha256: string; csv: string }>>();
    const projects = {
      withResourceReleaseLock: async <T>(_projectId: string, _releaseId: string, task: () => Promise<T>) => task(),
      getResource: async (_projectId: string, resourceId: string) => ({
        resource: { resourceId, resourceType: "dataset", status: "active" }
      }),
      listResourceFiles: async (_projectId: string, resourceId: string) => ({
        items: files.get(resourceId) ?? [], page: { limit: 100, nextCursor: null }
      }),
      appendResourceFiles: async (_projectId: string, resourceId: string, request: { files?: unknown }) => {
        const target = files.get(resourceId) ?? [];
        for (const file of request.files as Array<{ fileName: string; contentBase64: string }>) {
          const csv = Buffer.from(file.contentBase64, "base64").toString("utf8");
          target.push({ fileName: file.fileName, sha256: createHash("sha256").update(csv).digest("hex"), csv });
        }
        files.set(resourceId, target);
        return { activeView: { transactionId: `tx-${resourceId}` } };
      }
    } as unknown as PlatformProjectService;
    const approvals = [
      approval("ready-one", "port-call-ready-one", "ready"),
      approval("ready-two", "port-call-ready-two", "ready"),
      approval("not-ready-one", "port-call-not-ready-one", "not_ready"),
      approval("not-ready-two", "port-call-not-ready-two", "not_ready")
    ];
    await projectApprovedActionTrainingLabels({ actionType: actionType(), projectId: "project-one", approvals, projects, access: {} });
    const release = await projectApprovedActionTrainingLabelDerivedDatasets({
      actionType: actionType(), projectId: "project-one", approvals, projects, access: {}
    });
    assert.equal(release.status, "published");
    assert.equal(release.training.recordCount, 2);
    assert.equal(release.evaluation.recordCount, 2);
    const trainingCsv = files.get("training-labels-v1")?.[0]?.csv ?? "";
    const evaluationCsv = files.get("evaluation-labels-v1")?.[0]?.csv ?? "";
    assert.match(trainingCsv, /sourceObjectId,portId,readinessStatus,datasetReleaseVersion/);
    assert.match(trainingCsv, /,ready,/);
    assert.match(trainingCsv, /,not_ready,/);
    assert.match(evaluationCsv, /,ready,/);
    assert.match(evaluationCsv, /,not_ready,/);
    const trainingSources = new Set([...trainingCsv.matchAll(/port-call-(?:ready|not-ready)-(?:one|two)/g)].map((match) => match[0]));
    const evaluationSources = new Set([...evaluationCsv.matchAll(/port-call-(?:ready|not-ready)-(?:one|two)/g)].map((match) => match[0]));
    assert.deepEqual([...trainingSources].filter((source) => evaluationSources.has(source)), []);

    const retry = await projectApprovedActionTrainingLabelDerivedDatasets({
      actionType: actionType(), projectId: "project-one", approvals, projects, access: {}
    });
    assert.equal(retry.status, "already_published");

    const changedApprovals = [...approvals, approval("ready-three", "port-call-ready-three", "ready")];
    await projectApprovedActionTrainingLabels({ actionType: actionType(), projectId: "project-one", approvals: changedApprovals, projects, access: {} });
    await assert.rejects(
      () => projectApprovedActionTrainingLabelDerivedDatasets({
        actionType: actionType(), projectId: "project-one", approvals: changedApprovals, projects, access: {}
      }),
      /publish a new release version/
    );
  });

  it("serializes concurrent projections under one immutable release identity", async () => {
    const files: Array<{ fileName: string; sha256: string }> = [];
    let lockTail = Promise.resolve();
    let lockCalls = 0;
    let appendCalls = 0;
    const releaseIds = new Set<string>();
    const projects = {
      withResourceReleaseLock: async <T>(_projectId: string, releaseId: string, task: () => Promise<T>) => {
        lockCalls += 1;
        releaseIds.add(releaseId);
        const predecessor = lockTail;
        let release!: () => void;
        lockTail = new Promise<void>((resolve) => { release = resolve; });
        await predecessor;
        try {
          return await task();
        } finally {
          release();
        }
      },
      getResource: async () => ({ resource: { resourceType: "dataset", status: "active" } }),
      listResourceFiles: async () => ({ items: files, page: { limit: 100, nextCursor: null } }),
      appendResourceFiles: async (_projectId: string, _resourceId: string, request: { files?: unknown }) => {
        appendCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
        for (const file of request.files as Array<{ fileName: string; contentBase64: string }>) {
          const csv = Buffer.from(file.contentBase64, "base64").toString("utf8");
          files.push({ fileName: file.fileName, sha256: createHash("sha256").update(csv).digest("hex") });
        }
        return { activeView: { transactionId: "tx-concurrent" } };
      }
    } as unknown as PlatformProjectService;

    const results = await Promise.all([
      projectApprovedActionTrainingLabels({
        actionType: actionType(), projectId: "project-one", approvals: [approval()], projects, access: {}
      }),
      projectApprovedActionTrainingLabels({
        actionType: actionType(), projectId: "project-one", approvals: [approval()], projects, access: {}
      })
    ]);

    assert.equal(lockCalls, 2);
    assert.equal(releaseIds.size, 1);
    assert.equal(appendCalls, 1);
    assert.equal(files.length, 1);
    assert.deepEqual(results.map((result) => result.status).sort(), ["already_published", "published"]);
  });

  it("fails closed before reading or writing when the cross-instance release lock is unavailable", async () => {
    let touchedDataset = false;
    const projects = {
      getResource: async () => {
        touchedDataset = true;
        throw new Error("must not read");
      },
      listResourceFiles: async () => {
        touchedDataset = true;
        throw new Error("must not list");
      },
      appendResourceFiles: async () => {
        touchedDataset = true;
        throw new Error("must not append");
      }
    } as unknown as PlatformProjectService;

    await assert.rejects(
      () => projectApprovedActionTrainingLabels({
        actionType: actionType(), projectId: "project-one", approvals: [approval()], projects, access: {}
      }),
      (error: unknown) => error instanceof Error
        && error.message === "project Dataset release lock is unavailable"
        && (error as { status?: number }).status === 503
    );
    assert.equal(touchedDataset, false);
  });

  it("fails closed before writing when Dataset file inventory exceeds the projection budget", async () => {
    let pageIndex = 0;
    let appended = false;
    const projects = {
      withResourceReleaseLock: async <T>(_projectId: string, _releaseId: string, task: () => Promise<T>) => task(),
      getResource: async () => ({ resource: { resourceType: "dataset", status: "active" } }),
      listResourceFiles: async () => {
        const currentPage = pageIndex;
        pageIndex += 1;
        return {
          items: Array.from({ length: 500 }, (_, index) => ({
            fileName: `label-${currentPage}-${index}.csv`,
            sha256: `${currentPage}-${index}`
          })),
          page: { limit: 500, nextCursor: `file-page-${pageIndex}` }
        };
      },
      appendResourceFiles: async () => {
        appended = true;
        throw new Error("must not append");
      }
    } as unknown as PlatformProjectService;

    await assert.rejects(
      projectApprovedActionTrainingLabels({
        actionType: actionType(),
        projectId: "project-one",
        approvals: [approval()],
        projects,
        access: { actor: "maritime-operator" }
      }),
      /Dataset file inventory exceeds the projection budget/
    );
    assert.equal(pageIndex, 20);
    assert.equal(appended, false);
  });
});

function actionType(): ActionTypeDefinition {
  return {
    id: "example.label-action",
    title: "Label action",
    description: "test",
    version: "1.0.0",
    objectTypes: ["PortCall"],
    ontology: { primaryObjectType: "PortCall", inputObjectTypes: ["PortCall"], outputObjectTypes: [] },
    parameters: [],
    rules: [],
    effects: [],
    executionMode: "proposal_only",
    approvalRequired: true,
    preflight: {
      id: "preflight-one",
      version: "1.0.0",
      objectParameterId: "portCall",
      evidencePropertyIds: [],
      model: {
        required: true,
        training: {
          labelObjectTypeId: "PortCallReadinessLabel",
          labelPropertyId: "readinessStatus",
          labelContractVersion: "label@1",
          allowedLabelValues: ["ready", "not_ready"],
          labelIdPropertyId: "labelId",
          sourceObjectIdPropertyId: "sourceObjectId",
          contractVersionPropertyId: "contractVersion",
          workflowStatusPropertyId: "workflowStatus",
          approvedWorkflowStatus: "approved",
          proposerPropertyId: "proposedByPrincipalId",
          reviewerPropertyId: "reviewedByPrincipalId",
          evidenceDigestPropertyId: "evidenceSnapshotDigest",
          evidenceSnapshotPropertyId: "evidenceSnapshot",
          sourceObjectUpdatedAtPropertyId: "sourceObjectUpdatedAt",
          reviewedAtPropertyId: "reviewedAt",
          approvedLabelDataset: {
            resourceId: "approved-labels",
            fileName: "approved-labels.csv",
            format: "csv",
            derivedDatasets: {
              version: "label-model-dataset@1.0.0",
              partitionStrategy: "stratified_source_object_hash",
              partitionSalt: "test-salt",
              featurePropertyIds: ["portId"],
              evaluationPercent: 50,
              minimumRecordsPerLabelPerPartition: 1,
              training: { resourceId: "training-labels-v1", fileName: "training.csv", format: "csv" },
              evaluation: { resourceId: "evaluation-labels-v1", fileName: "evaluation.csv", format: "csv" }
            }
          },
          minimumLabeledRecords: 2,
          minimumDistinctLabelValues: 2
        }
      }
    },
    authorization: { approvalGroups: ["maritime-approvers"] }
  } as unknown as ActionTypeDefinition;
}

function approval(
  approvalId = "label-one",
  sourceObjectId = "port-call-one",
  labelValue: "ready" | "not_ready" = "ready"
): ControlPanelApprovalRecord {
  const evidenceSnapshot = {
    objectTypeId: "PortCall",
    objectId: sourceObjectId,
    updatedAt: "2026-07-22T00:00:00.000Z",
    properties: { portCallId: sourceObjectId, portId: "SGSIN" },
    evidencePropertyIds: ["portCallId", "portId"],
    missingEvidencePropertyIds: [],
    snapshotDigest: ""
  };
  evidenceSnapshot.snapshotDigest = actionTypePreflightTargetSnapshotDigest(evidenceSnapshot);
  return {
    approvalId,
    kind: "control_panel_approval",
    moduleId: "actions",
    title: "label",
    status: "approved",
    createdAt: "2026-07-22T00:00:00.000Z",
    updatedAt: "2026-07-22T01:00:00.000Z",
    requestedAt: "2026-07-22T00:00:00.000Z",
    requestedBy: "proposer",
    requestedByPrincipalId: "proposer",
    reviewedAt: "2026-07-22T01:00:00.000Z",
    reviewedBy: "reviewer",
    reviewedByPrincipalId: "reviewer",
    reviewedByGroups: ["maritime-approvers"],
    payload: {
      kind: "action_training_label",
      projectId: "project-one",
      actionTypeId: "example.label-action",
      actionTypeVersion: "1.0.0",
      preflightPolicyId: "preflight-one",
      preflightPolicyVersion: "1.0.0",
      labelObjectTypeId: "PortCallReadinessLabel",
      labelPropertyId: "readinessStatus",
      labelContractVersion: "label@1",
      labelValue,
      sourceObjectTypeId: "PortCall",
      sourceObjectId,
      sourceObjectDisplayName: "Port Call One",
      sourceObjectUpdatedAt: "2026-07-22T00:00:00.000Z",
      evidenceSnapshotDigest: evidenceSnapshot.snapshotDigest,
      evidenceSnapshot,
      requiredApprovalGroups: ["maritime-approvers"]
    }
  };
}
