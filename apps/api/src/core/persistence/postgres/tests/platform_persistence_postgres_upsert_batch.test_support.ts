import type { PlatformPersistenceWriteOperation } from "../../platform_persistence_service.js";
import { PostgresPlatformPersistenceService } from "../platform_persistence_postgres.js";
import { normalizeWorkshopDraftPayload } from "#shared/workshop";

export async function runWriteBatch(
  operations: PlatformPersistenceWriteOperation[]
): Promise<Array<{ sql: string; params?: unknown[] }>> {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("insert into platform_resource_versions") && params?.[0]) {
        return { rows: [], rowCount: JSON.parse(String(params[0])).length };
      }
      if (sql.includes("insert into platform_resource_relations") && params?.[0]) {
        return { rows: [], rowCount: JSON.parse(String(params[0])).length };
      }
      if (sql.includes("select count(*)::int as saved_count") && params?.[0]) {
        return { rows: [{ saved_count: JSON.parse(String(params[0])).length }], rowCount: 1 };
      }
      if (sql.includes("insert into platform_dataset_kernel_primitives")
        && sql.includes("jsonb_to_recordset($3::jsonb)")
        && params?.[2]) {
        const rows = JSON.parse(String(params[2])) as Array<{
          namespace: string;
          primitive_type: string;
          updated_at: string;
        }>;
        return {
          rows: rows.map((row) => ({
            namespace: row.namespace,
            primitive_type: row.primitive_type,
            updated_at: row.updated_at,
            inserted: true
          })),
          rowCount: rows.length
        };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = Object.create(PostgresPlatformPersistenceService.prototype) as any;
  persistence.pool = { connect: async () => client };
  persistence.readyPromise = Promise.resolve();

  await persistence.writeBatch(operations.map((operation) => ({
    organizationId: "platform",
    spaceId: "platform-default",
    ...operation
  })));
  return queries;
}

export function primitiveRecordUpsert(
  recordType: string,
  recordId: string,
  updatedAt: string,
  payload: unknown = { recordId }
): PlatformPersistenceWriteOperation {
  return {
    kind: "record.upsert",
    record: {
      namespace: "foundry",
      area: "dataset-kernel",
      recordType,
      recordId,
      payload,
      createdAt: updatedAt,
      updatedAt,
      organizationId: "platform",
      spaceId: "platform-default"
    }
  };
}

export function projectResourceUpsert(
  resourceId: string,
  metadata: Record<string, unknown> = { source: "test" }
): PlatformPersistenceWriteOperation {
  return {
    kind: "project-resource.upsert",
    namespace: "foundry",
    resource: {
      projectId: "project-1",
      resourceId,
      name: `Resource ${resourceId}`,
      kind: "workspace",
      resourceType: "dataset",
      status: "active",
      icon: "database",
      section: "Data",
      sourceUrl: "https://example.test/source",
      fileCount: 2,
      fileNames: ["a.csv", "b.csv"],
      tags: ["batch"],
      metadata,
      createdAt: "2026-06-13T00:00:00.000Z",
      createdBy: "tester",
      updatedAt: "2026-06-13T00:00:01.000Z",
      updatedBy: "tester"
    }
  };
}

export function projectUpsert(
  projectId: string,
  metadata: Record<string, unknown> = { source: "test" }
): PlatformPersistenceWriteOperation {
  return {
    kind: "project.upsert",
    namespace: "foundry",
    project: {
      projectId,
      name: `Project ${projectId}`,
      portfolio: "Manufacturing",
      role: "owner",
      status: "active",
      icon: "folder",
      createdAt: "2026-06-13T00:00:00.000Z",
      createdBy: "tester",
      updatedAt: "2026-06-13T00:01:00.000Z",
      updatedBy: "tester",
      tags: ["batch"],
      members: [],
      metadata
    }
  };
}

export function platformSecretUpsert(ref: string): PlatformPersistenceWriteOperation {
  return {
    kind: "platform-secret.upsert",
    namespace: "foundry",
    secret: {
      version: 1,
      ref,
      scope: "platform",
      purpose: "integration_token",
      label: `Secret ${ref}`,
      algorithm: "aes-256-gcm",
      keyId: "test-key",
      iv: "iv",
      ciphertext: "ciphertext",
      authTag: "tag",
      createdAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:01:00.000Z",
      updatedBy: "tester"
    }
  };
}

export function objectSetPolicyUpsert(policyId: string, description = "Test policy"): PlatformPersistenceWriteOperation {
  return {
    kind: "object-set-policy.upsert",
    namespace: "foundry",
    policy: {
      policyId,
      label: `Policy ${policyId}`,
      description,
      status: "active",
      public: false,
      modes: ["read"],
      roles: ["operator"],
      permissions: [],
      source: "custom",
      createdAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:01:00.000Z",
      updatedBy: "tester"
    }
  };
}

export function objectSetUpsert(
  objectSetId: string,
  objectIds: string[],
  query = objectSetId
): PlatformPersistenceWriteOperation {
  return {
    kind: "object-set.upsert",
    namespace: "foundry",
    objectSet: {
      objectSetId,
      request: {
        objectTypeId: "Asset",
        query
      },
      generatedAt: "2026-06-13T00:00:00.000Z",
      objectTypeId: "Asset",
      query,
      total: objectIds.length,
      objectIds,
      lineageVersion: `lineage-${objectSetId}`
    }
  };
}

export function savedObjectSetUpsert(
  objectSetId: string,
  objectIds: string[],
  description = "Saved object set"
): PlatformPersistenceWriteOperation {
  return {
    kind: "saved-object-set.upsert",
    namespace: "foundry",
    objectSet: {
      objectSetId,
      sourceObjectSetId: `source-${objectSetId}`,
      name: `Saved ${objectSetId}`,
      description,
      owner: "tester",
      projectId: "project-1",
      resourceId: `resource-${objectSetId}`,
      resourceType: "object-set",
      query: {
        objectTypeId: "Asset",
        query: objectSetId
      },
      objectTypeId: "Asset",
      queryText: objectSetId,
      total: objectIds.length,
      objectIds,
      membershipVersion: `membership-${objectSetId}`,
      lineageVersion: `lineage-${objectSetId}`,
      savedAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:01:00.000Z",
      securityPolicyId: "private"
    }
  };
}

export function eventAppend(eventType: string): PlatformPersistenceWriteOperation {
  return {
    kind: "event.append",
    event: {
      organizationId: "platform",
      spaceId: "platform-default",
      namespace: "foundry",
      area: "projects",
      eventType,
      recordId: "resource-a",
      payload: { eventType }
    }
  };
}

export function codeBuildUpsert(buildId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "code.build.upsert",
    namespace: "foundry",
    build: {
      buildId,
      repoId: "repo-1",
      branch: "main",
      status: "succeeded",
      requestedAt: "2026-06-13T00:00:00.000Z",
      completedAt: "2026-06-13T00:01:00.000Z",
      requestedBy: "tester",
      durationMs: 60000,
      summary: {
        filesChecked: 2,
        transforms: 0,
        inputs: 0,
        outputs: 0,
        diagnostics: 0,
        errors: 0,
        warnings: 0
      },
      diagnostics: [],
      transforms: [],
      lineage: {
        repoId: "repo-1",
        generatedAt: "2026-06-13T00:01:00.000Z",
        transforms: [],
        nodes: [],
        edges: [],
        diagnostics: []
      },
      logs: []
    }
  };
}

export function codeProposalUpsert(proposalId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "code.proposal.upsert",
    namespace: "foundry",
    proposal: {
      proposalId,
      repoId: "repo-1",
      branch: "main",
      targetBranch: "main",
      projectContext: projectContext(),
      title: `Proposal ${proposalId}`,
      description: "Test proposal",
      status: "open",
      createdAt: "2026-06-13T00:00:00.000Z",
      createdBy: "tester",
      changeSummary: {
        repoId: "repo-1",
        branch: "main",
        projectContext: projectContext(),
        dirty: true,
        generatedAt: "2026-06-13T00:00:00.000Z",
        files: [],
        summary: {
          changedFiles: 0
        }
      },
      checks: [],
      comments: [],
      reviews: []
    }
  };
}

export function codeRepositoryUpsert(repoId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "code.repository.upsert",
    namespace: "foundry",
    createdAt: "2026-06-13T00:00:00.000Z",
    updatedAt: "2026-06-13T00:01:00.000Z",
    repository: {
      repoId,
      name: `Repository ${repoId}`,
      branch: "main",
      root: `/repos/${repoId}`,
      managed: true,
      kind: "pipeline",
      status: "active",
      languages: ["typescript"],
      updatedAt: "2026-06-13T00:01:00.000Z",
      capabilities: ["build"],
      projectContext: projectContext(),
      projectBinding: {
        projectId: "project-1",
        resourceId: `resource-${repoId}`,
        resourceType: "code-repository"
      }
    }
  };
}

export function codeBranchUpsert(repoId: string, name: string): PlatformPersistenceWriteOperation {
  return {
    kind: "code.branch.upsert",
    namespace: "foundry",
    branch: {
      repoId,
      name,
      createdAt: "2026-06-13T00:00:00.000Z",
      createdBy: "tester"
    }
  };
}

export function codeFileUpsert(
  path: string,
  content = "export const value = 1;\n"
): PlatformPersistenceWriteOperation {
  return {
    kind: "code.file.upsert",
    namespace: "foundry",
    createdAt: "2026-06-13T00:00:00.000Z",
    updatedAt: "2026-06-13T00:00:01.000Z",
    file: {
      repoId: "repo-1",
      path,
      language: "typescript",
      content,
      size: Buffer.byteLength(content, "utf8"),
      modifiedAt: "2026-06-13T00:00:01.000Z",
      updatedBy: "tester"
    }
  };
}

export function projectContext() {
  return {
    projectId: "project-1",
    name: "Project 1",
    portfolio: "Manufacturing",
    location: "Plant 1",
    pathSegments: ["Manufacturing", "Plant 1"]
  };
}

export function codeCommitUpsert(hash: string): PlatformPersistenceWriteOperation {
  return {
    kind: "code.commit.upsert",
    namespace: "foundry",
    repoId: "repo-1",
    commit: {
      hash,
      shortHash: hash.slice(0, 8),
      authorName: "Tester",
      authorEmail: "tester@example.test",
      committedAt: "2026-06-13T00:00:00.000Z",
      message: `Commit ${hash}`
    }
  };
}

export function dataConnectionOperationUpsert(operationId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "data-connection.operation.upsert",
    namespace: "foundry",
    operation: {
      operationId,
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "data-connection",
      operationType: "test_source",
      targetKind: "source",
      targetId: "source-windchill",
      targetName: "Windchill",
      sourceId: "source-windchill",
      status: "completed",
      detail: "completed",
      diagnostics: [],
      icon: "database",
      createdAt: "2026-06-13T00:00:00.000Z",
      finishedAt: "2026-06-13T00:01:00.000Z",
      provenance: {
        provider: "data_connection_operation",
        registryVersion: "test",
        configurationMode: "configured_overlay"
      }
    }
  };
}

export function connectorAgentUpsert(
  agentId: string,
  diagnostic?: string
): PlatformPersistenceWriteOperation {
  return {
    kind: "data-connection.connector-agent.upsert",
    namespace: "foundry",
    agent: {
      agentId,
      displayName: `Agent ${agentId}`,
      topologyMode: "local_agent",
      reachability: "agent_calls_platform",
      endpoint: "http://127.0.0.1:6984",
      connectorIds: ["windchill"],
      status: "ready",
      registeredAt: "2026-06-13T00:00:00.000Z",
      lastHeartbeatAt: "2026-06-13T00:01:00.000Z",
      diagnostics: diagnostic ? [{ severity: "info", code: "test", message: diagnostic }] : []
    }
  };
}

export function dataConnectionSyncRunUpsert(runId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "data-connection.sync-run.upsert",
    namespace: "foundry",
    run: {
      runId,
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "data-connection",
      sourceInstanceId: "source-instance-1",
      snapshotId: `snapshot-${runId}`,
      syncId: "sync-1",
      syncName: "Parts sync",
      sourceId: "source-windchill",
      sourceName: "Windchill",
      status: "completed",
      mode: "batch",
      target: "Parts",
      dryRun: false,
      rows: 100,
      startedAt: "2026-06-13T00:00:00.000Z",
      finishedAt: "2026-06-13T00:01:00.000Z",
      detail: "completed",
      blockers: [],
      toolNames: ["sync"]
    }
  };
}

export function dataConnectionSyncSnapshotUpsert(snapshotId: string, runId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "data-connection.sync-snapshot.upsert",
    namespace: "foundry",
    snapshot: {
      snapshotId,
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "data-connection",
      runId,
      syncId: "sync-1",
      syncName: "Parts sync",
      sourceId: "source-windchill",
      sourceInstanceId: "source-instance-1",
      status: "completed",
      mode: "batch",
      target: "Parts",
      dryRun: false,
      rows: 100,
      startedAt: "2026-06-13T00:00:00.000Z",
      finishedAt: "2026-06-13T00:01:00.000Z",
      ontologyDataSources: ["windchill.parts"],
      toolNames: ["sync"],
      blockers: [],
      artifacts: [],
      schemaDigest: "schema-digest",
      contentDigest: "content-digest",
      providerVersion: "test",
      diagnostics: [],
      provenance: {
        provider: "sync_run",
        registryVersion: "test",
        sourceInstanceId: "source-instance-1"
      }
    }
  };
}

export function agentDraftUpsert(agentId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "agent-draft.upsert",
    namespace: "foundry",
    draft: {
      agentId,
      name: `Agent ${agentId}`,
      description: "Test agent",
      agentType: "standard",
      status: "draft",
      projectId: "project-1",
      resourceId: `resource-${agentId}`,
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-1",
        resourceId: `resource-${agentId}`,
        resourceType: "runtime-agent"
      },
      locationPath: "/agents",
      createdAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:01:00.000Z",
      createdBy: "tester",
      updatedBy: "tester",
      version: 1,
      model: "none",
      temperature: 0,
      instructions: "Answer from tools.",
      variables: [],
      toolNames: [],
      objectSetIds: [],
      governance: {
        citationsRequired: false,
        approvalRequiredForWrites: true,
        feedbackEnabled: true
      }
    }
  };
}

export function logicDraftUpsert(draftId: string, description = "Test logic draft"): PlatformPersistenceWriteOperation {
  return {
    kind: "logic-draft.upsert",
    namespace: "foundry",
    draft: {
      draftId,
      projectId: "project-1",
      resourceId: `resource-${draftId}`,
      status: "draft",
      title: `Logic ${draftId}`,
      definition: {
        id: `function-${draftId}`,
        title: `Logic ${draftId}`,
        description,
        version: "1",
        status: "draft",
        inputs: [],
        outputs: [],
        blocks: [],
        toolBindings: [],
        actionBindings: [],
        ontologyBinding: {
          objectTypeIds: [],
          linkTypeIds: [],
          readPolicy: "current_user"
        },
        execution: {
          defaultMode: "read_only",
          allowedModes: ["read_only"],
          reviewPolicy: "none",
          auditLevel: "summary"
        },
        evalSuiteIds: [],
        tags: [],
        updatedAt: "2026-06-13T00:01:00.000Z"
      },
      validationProblems: [],
      createdBy: "tester",
      createdAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:01:00.000Z"
    }
  };
}

export function modelStudioModelUpsert(modelId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "model-studio.model.upsert",
    namespace: "foundry",
    model: {
      modelId,
      name: `Model ${modelId}`,
      status: "validated",
      taskType: "classification",
      createdAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:01:00.000Z",
      createdBy: "tester",
      projectBinding: {
        projectId: "project-1",
        resourceId: `resource-${modelId}`,
        resourceType: "model",
        resourceName: `Model ${modelId}`
      },
      versions: [],
      consumers: []
    }
  };
}

export function sqlStudioWorkspaceStateUpsert(projectId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "sql-studio.workspace-state.upsert",
    namespace: "foundry",
    state: {
      projectId,
      updatedAt: "2026-06-13T00:01:00.000Z",
      savedWorksheets: [],
      savedResultTable: null,
      savedBuild: null
    }
  };
}

export function applicationWorkbenchUpsert(applicationId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "application-workbench.upsert",
    namespace: "foundry",
    record: {
      applicationId,
      title: `Application ${applicationId}`,
      description: "Test application",
      projectId: "project-1",
      status: "draft",
      icon: "layout-dashboard",
      template: "operations",
      routePath: `/apps/${applicationId}`,
      previewUrl: `/preview/${applicationId}`,
      createdAt: "2026-06-13T00:00:00.000Z",
      createdBy: "tester",
      updatedAt: "2026-06-13T00:01:00.000Z",
      updatedBy: "tester",
      draftVersion: 1,
      version: 1,
      references: {
        ontologyObjectTypes: [],
        savedObjectSets: [],
        actionTypes: [],
        tools: []
      },
      bindings: []
    }
  };
}

export function agentRunUpsert(runId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "agent-run.upsert",
    namespace: "foundry",
    run: {
      ok: true,
      kind: "agent_run",
      generatedAt: "2026-06-13T00:00:01.000Z",
      runId,
      agentId: "agent-1",
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-1",
        resourceId: "resource-1",
        resourceType: "runtime-agent"
      },
      status: "completed",
      input: "question",
      answer: "answer",
      toolCalls: [],
      trace: [],
      validation: {
        ok: true,
        generatedAt: "2026-06-13T00:00:01.000Z",
        summary: {
          variables: 0,
          objectSetVariables: 0,
          savedObjectSets: 0,
          errors: 0,
          warnings: 0
        },
        issues: []
      },
      llm: {
        used: false,
        dryRun: true,
        model: "none"
      },
      audit: {
        actor: "tester",
        persisted: true,
        variables: 0,
        objectSets: 0,
        toolCalls: 0,
        resultRefs: []
      },
      createdAt: "2026-06-13T00:00:00.000Z"
    }
  };
}

export function agentHarnessRunUpsert(harnessRunId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "agent-harness-run.upsert",
    namespace: "foundry",
    run: {
      ok: true,
      kind: "agent_harness_run",
      generatedAt: "2026-06-13T00:00:01.000Z",
      createdAt: "2026-06-13T00:00:00.000Z",
      harnessRunId,
      agentId: "agent-1",
      actor: "tester",
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-1",
        resourceId: "resource-1",
        resourceType: "runtime-agent"
      },
      status: "passed",
      total: 1,
      passed: 1,
      failed: 0,
      cases: []
    }
  };
}

export function agentHarnessSuiteUpsert(suiteId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "agent-harness-suite.upsert",
    namespace: "foundry",
    suite: {
      suiteId,
      agentId: "agent-1",
      name: `Suite ${suiteId}`,
      description: "Regression suite",
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-1",
        resourceId: "resource-1",
        resourceType: "runtime-agent"
      },
      status: "active",
      createdAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:00:01.000Z",
      createdBy: "tester",
      updatedBy: "tester",
      version: 1,
      cases: [{
        caseId: "case-1",
        input: "Run regression"
      }]
    }
  };
}

export function agentJobUpsert(jobId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "agent-job.upsert",
    namespace: "foundry",
    job: {
      jobId,
      agentId: "agent-1",
      jobType: "harness_suite_run",
      status: "queued",
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-1",
        resourceId: "resource-1",
        resourceType: "runtime-agent"
      },
      suiteId: "suite-1",
      createdAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:00:01.000Z",
      queuedAt: "2026-06-13T00:00:00.000Z",
      createdBy: "tester",
      updatedBy: "tester",
      priority: 50,
      attempts: 0,
      maxAttempts: 1,
      request: {
        actor: "tester"
      }
    }
  };
}

export function logicRunUpsert(runId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "logic-run.upsert",
    namespace: "foundry",
    run: {
      runId,
      functionId: "function-1",
      projectId: "project-1",
      resourceId: "resource-1",
      status: "completed",
      mode: "auto_execute",
      actor: "tester",
      startedAt: "2026-06-13T00:00:00.000Z",
      completedAt: "2026-06-13T00:00:01.000Z",
      input: { partId: "P-1000" },
      outputs: { ok: true },
      blocks: [],
      trace: [],
      problems: [],
      proposalRequired: false,
      audit: {
        toolCalls: 0,
        actionProposals: 0,
        llmBlocks: 0
      }
    }
  };
}

export function logicEvalRunUpsert(evalRunId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "logic-eval-run.upsert",
    namespace: "foundry",
    evalRun: {
      evalRunId,
      suiteId: "suite-1",
      functionId: "function-1",
      projectId: "project-1",
      resourceId: "resource-1",
      status: "passing",
      actor: "tester",
      startedAt: "2026-06-13T00:00:00.000Z",
      completedAt: "2026-06-13T00:00:01.000Z",
      mode: "auto_execute",
      dryRun: false,
      cases: [],
      summary: {
        total: 2,
        passed: 2,
        failed: 0,
        blocked: 0,
        metrics: {}
      },
      problems: []
    }
  };
}

export function logicEvalComparisonUpsert(comparisonId: string, caseTitle?: string): PlatformPersistenceWriteOperation {
  return {
    kind: "logic-eval-comparison.upsert",
    namespace: "foundry",
    comparison: {
      comparisonId,
      baselineEvalRunId: "baseline-run",
      candidateEvalRunId: "candidate-run",
      suiteId: "suite-1",
      functionId: "function-1",
      generatedAt: "2026-06-13T00:01:00.000Z",
      summary: {
        baselinePassed: 1,
        baselineTotal: 2,
        candidatePassed: 2,
        candidateTotal: 2,
        passedDelta: 1,
        failedDelta: -1,
        blockedDelta: 0,
        passRateDelta: 0.5,
        recoveredCases: 1,
        regressedCases: 0,
        newFailedCases: 0,
        removedCases: 0,
        unchangedCases: 1,
        metricDeltas: [],
        problemCodeDeltas: []
      },
      cases: caseTitle ? [{
        caseId: `case-${comparisonId}`,
        title: caseTitle,
        status: "changed",
        metricDeltas: [],
        problemCodes: { baseline: [], candidate: [], added: [], removed: [] }
      }] : []
    }
  };
}

export function modelTrainingJobUpsert(jobId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "model-studio.training-job.upsert",
    namespace: "foundry",
    trainingJob: {
      jobId,
      name: `Training ${jobId}`,
      status: "running",
      taskType: "classification",
      framework: "sklearn",
      createdAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:01:00.000Z",
      createdBy: "tester",
      projectBinding: {
        projectId: "project-1",
        resourceId: "resource-1",
        resourceType: "model-training-job",
        resourceName: "Training Job"
      },
      inputDataset: {
        datasetId: "dataset-1",
        name: "Training data",
        path: "datasets/train.csv",
        schema: []
      },
      targetColumn: "label",
      featureColumns: ["temperature"],
      trainSplit: 0.8,
      validationSplit: 0.2,
      metrics: [],
      diagnostics: []
    }
  };
}

export function toolResultUpsert(
  resultId: string,
  detail?: string
): PlatformPersistenceWriteOperation {
  return {
    kind: "tool-result.upsert",
    namespace: "foundry",
    result: {
      resultId,
      createdAt: "2026-06-13T00:00:00.000Z",
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "runtime-agent",
      tool: {
        name: "inspect_part",
        description: "Inspect a part",
        permission: "read",
        category: "data",
        toolboxId: "windchill"
      },
      toolCall: {
        name: "inspect_part",
        permission: "read",
        input: { partId: "P-1000" },
        resultSummary: "ok"
      },
      input: { partId: "P-1000" },
      result: { ok: true, ...(detail ? { detail } : {}) },
      preview: { ok: true },
      storageUri: `memory://${resultId}`,
      bytes: 42,
      sha256: "sha256"
    }
  };
}

export function memoryEntryUpsert(
  memoryId: string,
  content = "Remember this."
): PlatformPersistenceWriteOperation {
  return {
    kind: "memory-entry.upsert",
    namespace: "foundry",
    entry: {
      memoryId,
      createdAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:01:00.000Z",
      status: "active",
      scope: "project",
      title: `Memory ${memoryId}`,
      content,
      tags: ["batch"],
      confidence: "operator_approved",
      source: {
        type: "operator",
        note: "test"
      }
    }
  };
}

export function memoryProposalUpsert(
  proposalId: string,
  content = "Proposed memory."
): PlatformPersistenceWriteOperation {
  return {
    kind: "memory-proposal.upsert",
    namespace: "foundry",
    proposal: {
      proposalId,
      createdAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:01:00.000Z",
      status: "draft",
      proposedEntry: {
        scope: "project",
        title: `Proposal ${proposalId}`,
        content,
        tags: ["batch"],
        source: {
          type: "operator"
        }
      },
      rationale: "test",
      approvalRequired: true
    }
  };
}

export function memorySkillUpsert(
  name: string,
  content = "Use this skill for tests."
): PlatformPersistenceWriteOperation {
  return {
    kind: "memory-skill.upsert",
    namespace: "foundry",
    skill: {
      name,
      title: `Skill ${name}`,
      summary: "Test skill",
      tags: ["batch"],
      path: `skills/${name}/SKILL.md`,
      bytes: 42,
      updatedAt: "2026-06-13T00:01:00.000Z",
      content
    }
  };
}

export function marketplaceInstallationUpsert(installationId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "marketplace-installation.upsert",
    namespace: "foundry",
    installation: {
      installationId,
      productId: "product-1",
      productName: "Operations App",
      version: "1.0.0",
      projectId: "project-1",
      projectName: "Project 1",
      status: "installed",
      installedAt: "2026-06-13T00:00:00.000Z",
      installedBy: "tester",
      inputValues: {},
      generatedDraftIds: []
    }
  };
}

export function workshopDraftUpsert(draftId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "workshop-draft.upsert",
    namespace: "foundry",
    draft: {
      draftId,
      appId: `app-${draftId}`,
      projectId: "project-1",
      resourceId: `resource-${draftId}`,
      resourceType: "runtime-workshop",
      title: `Draft ${draftId}`,
      purpose: "Test workshop draft",
      payload: workshopPayload(`Draft ${draftId}`),
      createdAt: "2026-06-13T00:00:00.000Z",
      updatedAt: "2026-06-13T00:01:00.000Z",
      savedBy: "tester",
      version: 1
    }
  };
}

export function workshopPublishedAppUpsert(draftId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "workshop-published-app.upsert",
    namespace: "foundry",
    app: {
      draftId,
      appId: `app-${draftId}`,
      projectId: "project-1",
      resourceId: `resource-${draftId}`,
      resourceType: "runtime-workshop",
      title: `Published ${draftId}`,
      purpose: "Test published app",
      payload: workshopPayload(`Published ${draftId}`),
      publishedAt: "2026-06-13T00:01:00.000Z",
      publishedBy: "tester",
      draftVersion: 1,
      version: 1,
      notes: "published"
    }
  };
}

export function workshopPayload(title: string) {
  return normalizeWorkshopDraftPayload({
    schemaVersion: 1 as const,
    id: `workshop-${title.toLowerCase().replace(/[^a-z0-9]+/gu, "-")}`,
    name: title,
    description: "Test workshop payload",
    variables: [],
    widgets: [],
    layout: {
      pages: [{
        id: "main",
        title: "Main",
        externalId: "main",
        root: { id: "main:root", kind: "container", direction: "columns", children: [] }
      }],
      overlays: []
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
      theme: "system"
    }
  });
}

export function agentSessionUpsert(sessionId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "agent-session.upsert",
    namespace: "foundry",
    session: {
      sessionId,
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "runtime-agent",
      createdAt: "2026-06-13T00:00:00.000Z",
      mode: "read_only",
      intent: "inspect",
      riskLevel: "low",
      question: "What changed?",
      answer: "No changes.",
      llmUsed: false,
      llmError: null,
      evidenceCount: 0,
      evidencePreview: [],
      toolCalls: [],
      plan: [],
      nextActions: []
    }
  };
}

export function scenarioRunUpsert(runId: string): PlatformPersistenceWriteOperation {
  return {
    kind: "scenario-run.upsert",
    namespace: "foundry",
    run: {
      runId,
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "ai-scenario",
      createdAt: "2026-06-13T00:00:00.000Z",
      completedAt: "2026-06-13T00:01:00.000Z",
      mode: "scenario_run",
      scenarioId: "scenario-1",
      scenarioTitle: "Inspect production risk",
      target: "line-1",
      executionTarget: {
        kind: "free_text",
        target: "line-1"
      },
      status: "completed",
      riskLevel: "low",
      writeCapable: false,
      ontology: {
        primaryObjectType: "Asset",
        objectTypeIds: ["Asset"],
        linkTypeIds: [],
        actionTypeIds: [],
        toolNames: ["inspect"],
        completedToolNames: ["inspect"],
        resultRefs: []
      },
      selectedToolboxes: ["core"],
      steps: [
        {
          id: "step-1",
          label: "Inspect",
          tool: "inspect",
          toolboxId: "core",
          status: "completed",
          resultSummary: "ok"
        }
      ],
      report: {
        summary: "ok",
        findings: [],
        nextActions: [],
        resultRefs: []
      }
    }
  };
}

export function workflowRelationshipUpsert(
  relationshipId: string,
  state: "active" | "deleted" = "active",
  label = "feeds"
): PlatformPersistenceWriteOperation {
  return {
    kind: "workflow-lineage.relationship-state.upsert",
    namespace: "foundry",
    state: {
      organizationId: "platform",
      spaceId: "platform-default",
      version: 1,
      runtimeId: "runtime-1",
      relationshipId,
      state,
      relationship: {
        id: relationshipId,
        from: "node-a",
        to: "node-b",
        label,
        relationType: "feeds",
        branchState: "live",
        updatedAt: "2026-06-13T00:00:00.000Z",
        updatedBy: "tester"
      },
      updatedAt: "2026-06-13T00:00:00.000Z",
      updatedBy: "tester",
      ...(state === "deleted" ? { deletedAt: "2026-06-13T00:00:00.000Z" } : {})
    }
  };
}

export function workflowRemovedEdgeUpsert(
  edgeId: string,
  state: "active" | "inactive" = "active"
): PlatformPersistenceWriteOperation {
  return {
    kind: "workflow-lineage.removed-edge-state.upsert",
    namespace: "foundry",
    state: {
      organizationId: "platform",
      spaceId: "platform-default",
      version: 1,
      runtimeId: "runtime-1",
      edgeId,
      state,
      updatedAt: "2026-06-13T00:00:00.000Z",
      updatedBy: "tester"
    }
  };
}
