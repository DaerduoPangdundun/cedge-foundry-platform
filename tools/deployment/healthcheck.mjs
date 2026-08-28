import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

function loadDotEnv(path) {
  if (!existsSync(path)) {
    return;
  }

  const raw = readFileSync(path, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const separator = trimmed.indexOf("=");
    if (separator === -1) {
      continue;
    }

    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    process.env[key] ??= value;
  }
}

async function requestJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        accept: "application/json",
        ...(options.headers ?? {})
      }
    });

    const text = await response.text();
    let body;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }

    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}: ${text}`);
    }

    return body;
  } finally {
    clearTimeout(timeout);
  }
}

async function requestStatus(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      accept: "application/json",
      ...(options.headers ?? {})
    }
  });
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return {
    status: response.status,
    ok: response.ok,
    body
  };
}

const appRoot = process.cwd();
loadDotEnv(resolve(appRoot, ".env"));

const port = process.env.PLATFORM_API_PORT || "8790";
const baseUrl = `http://127.0.0.1:${port}`;
const healthcheckUploadRelativePath = ".platform/healthcheck/import-content-dry-run.txt";
const healthcheckUploadDir = join(appRoot, ".platform", "healthcheck");
mkdirSync(healthcheckUploadDir, { recursive: true });
writeFileSync(
  join(healthcheckUploadDir, "import-content-dry-run.txt"),
  `Foundry Platform healthcheck import-content dry-run ${new Date().toISOString()}\n`,
  "utf8"
);

async function requestToolResult(toolRun) {
  if (!toolRun.resultRef?.resultId) {
    return null;
  }
  const response = await requestJson(`${baseUrl}/api/v1/tool-results/${toolRun.resultRef.resultId}`);
  return response.record ?? null;
}

try {
  const health = await requestJson(`${baseUrl}/api/health`);
  const summary = await requestJson(`${baseUrl}/api/v1/summary`);
  const search = await requestJson(
    `${baseUrl}/api/v1/search?q=${encodeURIComponent("opentorque actuator")}&limit=5`
  );
  const searchDiagnostics = await requestJson(
    `${baseUrl}/api/v1/search/diagnostics?q=${encodeURIComponent("PLATFORM-ROB-OT-ACTUATOR")}&limit=3`
  );
  const ontology = await requestJson(`${baseUrl}/api/v1/ontology`);
  const ontologyConfig = await requestJson(`${baseUrl}/api/v1/ontology/config`);
  const ontologyValidation = await requestJson(`${baseUrl}/api/v1/ontology/validation`);
  const ask = await requestJson(`${baseUrl}/api/v1/ask`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      question: "Summarize the OpenTorque actuator BOM.",
      useLlm: false,
      limit: 5
    })
  });
  const sessions = await requestJson(`${baseUrl}/api/v1/sessions?limit=3`);
  const live = await requestJson(`${baseUrl}/api/v1/windchill/live-status`);
  const liveBom = await requestJson(`${baseUrl}/api/v1/windchill/live-bom?parent=PLATFORM-ROB-OT-ACTUATOR`);
  const bomImpact = await requestJson(`${baseUrl}/api/v1/windchill/bom-impact?target=${encodeURIComponent("0000000005")}`);
  const bomTestTargets = await requestJson(`${baseUrl}/api/v1/windchill/bom-test-targets?limit=5`);
  const coverage = await requestJson(`${baseUrl}/api/v1/windchill/coverage`);
  const qualityCapability = await requestJson(`${baseUrl}/api/v1/windchill/quality-capability`);
  const liveDocument = await requestJson(`${baseUrl}/api/v1/windchill/object?kind=document&query=0000000021`);
  const liveContent = await requestJson(`${baseUrl}/api/v1/windchill/object?kind=content&query=0000000021`);
  const livePart = await requestJson(`${baseUrl}/api/v1/windchill/object?kind=part&query=PLATFORM-ROB-OT-ACTUATOR`);
  const liveFolders = await requestJson(`${baseUrl}/api/v1/windchill/folders`);
  const businessCoverage = await requestJson(`${baseUrl}/api/v1/windchill/business-coverage`);
  const relationshipDiscovery = await requestJson(`${baseUrl}/api/v1/windchill/relationship-discovery`);
  const cadDocuments = await requestJson(`${baseUrl}/api/v1/windchill/cad-documents?limit=3`);
  const cadPartLinks = await requestJson(`${baseUrl}/api/v1/windchill/cad-part-links?limit=3`);
  const changeNotices = await requestJson(`${baseUrl}/api/v1/windchill/changes?kind=notices&limit=3`);
  const changeTasks = await requestJson(`${baseUrl}/api/v1/windchill/changes?kind=tasks&limit=3`);
  const changeLinks = await requestJson(`${baseUrl}/api/v1/windchill/change-links?kind=notices&limit=3`);
  const principals = await requestJson(`${baseUrl}/api/v1/windchill/principals?kind=groups&limit=3`);
  const documentHistory = await requestJson(`${baseUrl}/api/v1/windchill/document-history?number=0000000021`);
  const partHistory = await requestJson(`${baseUrl}/api/v1/windchill/part-history?number=${encodeURIComponent("PLATFORM-ROB-OT-ACTUATOR")}`);
  const documentContent = await requestJson(`${baseUrl}/api/v1/document-content?candidateLimit=5`);
  const documentContentExtract = await requestJson(`${baseUrl}/api/v1/document-content/extract`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      documentNumber: "0000000030",
      maxBytes: 1048576,
      refresh: false
    })
  });
  const documentContentSearch = await requestJson(
    `${baseUrl}/api/v1/document-content/search?q=${encodeURIComponent("Herlea motor BOM")}&limit=5`
  );
  const documentContentBatch = await requestJson(`${baseUrl}/api/v1/document-content/batch`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      limit: 3,
      dryRun: true,
      includePdf: false,
      order: "smallest_first",
      persist: false
    })
  });
  const documentContentJobs = await requestJson(`${baseUrl}/api/v1/document-content/jobs?limit=3`);
  const aiDesign = await requestJson(`${baseUrl}/api/v1/ai/design`);
  const aiScenarios = await requestJson(`${baseUrl}/api/v1/ai/scenarios`);
  const actionTypes = await requestJson(`${baseUrl}/api/v1/action-types`);
  const actionTypeConfig = await requestJson(`${baseUrl}/api/v1/action-types/config`);
  const actionTypeRegistryValidation = await requestJson(`${baseUrl}/api/v1/action-types/validation`);
  const updateDocumentActionType = await requestJson(`${baseUrl}/api/v1/action-types/${encodeURIComponent("update_document")}`);
  const updateDocumentActionValidation = await requestJson(`${baseUrl}/api/v1/action-types/${encodeURIComponent("update_document")}/validate`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      phase: "proposal",
      target: "0000000021",
      parameters: {
        documentNumber: "0000000021",
        title: "Healthcheck ActionType validation"
      }
    })
  });
  const updateDocumentAuthorizedValidation = await requestJson(`${baseUrl}/api/v1/action-types/${encodeURIComponent("update_document")}/validate`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      phase: "approval",
      target: "0000000021",
      parameters: {
        documentNumber: "0000000021",
        title: "Healthcheck authorized ActionType validation"
      },
      actor: {
        user: "healthcheck-approver",
        roles: ["plm-approver"],
        markings: ["plm-write"]
      },
      objectMarkings: ["internal"]
    })
  });
  const updateDocumentDeniedValidation = await requestJson(`${baseUrl}/api/v1/action-types/${encodeURIComponent("update_document")}/validate`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      phase: "approval",
      target: "0000000021",
      parameters: {
        documentNumber: "0000000021",
        title: "Healthcheck denied ActionType validation"
      },
      actor: {
        user: "healthcheck-viewer",
        roles: ["external-viewer"],
        markings: ["plm-write"]
      },
      objectMarkings: ["internal"]
    })
  });
  const memory = await requestJson(`${baseUrl}/api/v1/memory`);
  const memorySearch = await requestJson(`${baseUrl}/api/v1/memory/search?q=${encodeURIComponent("CAPA Windchill")}`);
  const memorySkills = await requestJson(`${baseUrl}/api/v1/memory/skills`);
  const memorySkill = await requestJson(`${baseUrl}/api/v1/memory/skills/${encodeURIComponent("windchill-capa-intake")}`);
  const memoryProposal = await requestJson(`${baseUrl}/api/v1/memory/proposals`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      scope: "workflow",
      title: "Healthcheck transient memory proposal",
      content: "Healthcheck confirms the memory proposal API can create and reject a transient workflow note.",
      tags: ["healthcheck", "memory"],
      source: {
        type: "audit",
        note: "healthcheck"
      }
    })
  });
  const memoryProposalId = memoryProposal.proposal?.proposalId;
  const memoryProposalFetched = await requestJson(`${baseUrl}/api/v1/memory/proposals/${memoryProposalId}`);
  const memoryProposalRejected = await requestJson(`${baseUrl}/api/v1/memory/proposals/${memoryProposalId}/reject`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      reason: "Healthcheck cleanup."
    })
  });
  const scenarioRun = await requestJson(`${baseUrl}/api/v1/ai/scenario-runs`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      scenarioId: "bom-impact-analysis",
      target: "PLATFORM-ROB-OT-ACTUATOR",
      persist: true
    })
  });
  const capaScenarioRun = await requestJson(`${baseUrl}/api/v1/ai/scenario-runs`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      scenarioId: "quality-capa-intake",
      target: "弹簧圈栓塞系统生产批次混批异常",
      payload: {
        formUrl: "https://plm.ptc.com/Windchill/netmarkets/jsp/ext/ai/createCapa.jsp",
        qualityContext: "质量管理_神通",
        type: "CAPA请求",
        requester: "Liu,Shu(刘树)",
        name: "弹簧圈栓塞系统生产批次混批异常",
        subjectType: "产品",
        openedAt: "2026/05/02 21:11 CST",
        number: "(generated)",
        problemSource: "质量管理体系审核"
      },
      persist: true
    })
  });
  const ontologyScenarioRun = await requestJson(`${baseUrl}/api/v1/ai/scenario-runs`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      scenarioId: "ontology-readiness-review",
      target: "WTPart",
      persist: true
    })
  });
  const relationshipScenarioRun = await requestJson(`${baseUrl}/api/v1/ai/scenario-runs`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      scenarioId: "relationship-discovery-review",
      target: "Windchill relationships",
      persist: true
    })
  });
  const scenarioRunId = scenarioRun.run?.runId;
  const capaScenarioRunId = capaScenarioRun.run?.runId;
  const ontologyScenarioRunId = ontologyScenarioRun.run?.runId;
  const relationshipScenarioRunId = relationshipScenarioRun.run?.runId;
  const capaPackage = await requestJson(`${baseUrl}/api/v1/quality/capa-packages`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      runId: capaScenarioRunId
    })
  });
  const capaPackageId = capaPackage.package?.packageId;
  const scenarioRunFetched = await requestJson(`${baseUrl}/api/v1/ai/scenario-runs/${scenarioRunId}`);
  const capaScenarioRunFetched = await requestJson(`${baseUrl}/api/v1/ai/scenario-runs/${capaScenarioRunId}`);
  const ontologyScenarioRunFetched = await requestJson(`${baseUrl}/api/v1/ai/scenario-runs/${ontologyScenarioRunId}`);
  const relationshipScenarioRunFetched = await requestJson(`${baseUrl}/api/v1/ai/scenario-runs/${relationshipScenarioRunId}`);
  const capaPackageFetched = await requestJson(`${baseUrl}/api/v1/quality/capa-packages/${capaPackageId}`);
  const capaPackages = await requestJson(`${baseUrl}/api/v1/quality/capa-packages?limit=3`);
  const scenarioRuns = await requestJson(`${baseUrl}/api/v1/ai/scenario-runs?limit=6`);
  const aiDesignAfterScenarioRun = await requestJson(`${baseUrl}/api/v1/ai/design`);
  const toolboxes = await requestJson(`${baseUrl}/api/v1/toolboxes`);
  const liveToolboxTools = await requestJson(`${baseUrl}/api/v1/toolboxes/${encodeURIComponent("windchill.live")}/tools`);
  const qualityToolboxTools = await requestJson(`${baseUrl}/api/v1/toolboxes/${encodeURIComponent("windchill.quality")}/tools`);
  const ontologyToolboxTools = await requestJson(`${baseUrl}/api/v1/toolboxes/${encodeURIComponent("core.ontology")}/tools`);
  const toolDetail = await requestJson(`${baseUrl}/api/v1/tools/${encodeURIComponent("windchill.business_coverage")}`);
  const removedToolsEndpoint = await requestStatus(`${baseUrl}/api/v1/tools`);
  const toolCoverage = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "windchill.coverage",
      input: {}
    })
  });
  const toolBomImpact = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "bom.impact_report",
      input: {
        target: "0000000005"
      }
    })
  });
  const toolQualityCapability = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "windchill.quality_capability",
      input: {}
    })
  });
  const toolOntology = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "ontology.registry",
      input: {}
    })
  });
  const toolOntologyConfigHealth = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "ontology.config_health",
      input: {}
    })
  });
  const toolObject = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "windchill.object",
      input: {
        kind: "content",
        query: "0000000021"
      }
    })
  });
  const toolCsrf = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "windchill.csrf_readiness",
      input: {}
    })
  });
  const toolBusinessCoverage = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "windchill.business_coverage",
      input: {}
    })
  });
  const toolRelationshipDiscovery = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "windchill.relationship_discovery",
      input: {}
    })
  });
  const toolCadPartLinks = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "windchill.cad_part_links",
      input: {
        limit: 3
      }
    })
  });
  const toolDocumentHistory = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "windchill.document_history",
      input: {
        documentNumber: "0000000021"
      }
    })
  });
  const toolPartHistory = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "windchill.part_history",
      input: {
        partNumber: "PLATFORM-ROB-OT-ACTUATOR"
      }
    })
  });
  const toolChangeLinks = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "windchill.change_links",
      input: {
        kind: "notices",
        limit: 3
      }
    })
  });
  const toolDocumentContentIndex = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "documents.content_index",
      input: {
        candidateLimit: 5
      }
    })
  });
  const toolDocumentContentSearch = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "documents.content_search",
      input: {
        query: "Herlea motor BOM",
        limit: 5
      }
    })
  });
  const toolDocumentContentBatch = await requestJson(`${baseUrl}/api/v1/tools/run`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      name: "documents.content_batch",
      input: {
        limit: 3,
        dryRun: true,
        includePdf: false,
        order: "smallest_first",
        persist: false
      }
    })
  });
  const toolCoverageRecord = await requestToolResult(toolCoverage);
  const toolBomImpactRecord = await requestToolResult(toolBomImpact);
  const toolQualityCapabilityRecord = await requestToolResult(toolQualityCapability);
  const toolOntologyRecord = await requestToolResult(toolOntology);
  const toolOntologyConfigHealthRecord = await requestToolResult(toolOntologyConfigHealth);
  const toolObjectRecord = await requestToolResult(toolObject);
  const toolCsrfRecord = await requestToolResult(toolCsrf);
  const toolBusinessCoverageRecord = await requestToolResult(toolBusinessCoverage);
  const toolRelationshipDiscoveryRecord = await requestToolResult(toolRelationshipDiscovery);
  const toolCadPartLinksRecord = await requestToolResult(toolCadPartLinks);
  const toolDocumentHistoryRecord = await requestToolResult(toolDocumentHistory);
  const toolPartHistoryRecord = await requestToolResult(toolPartHistory);
  const toolChangeLinksRecord = await requestToolResult(toolChangeLinks);
  const toolDocumentContentIndexRecord = await requestToolResult(toolDocumentContentIndex);
  const toolDocumentContentSearchRecord = await requestToolResult(toolDocumentContentSearch);
  const toolDocumentContentBatchRecord = await requestToolResult(toolDocumentContentBatch);
  const proposal = await requestJson(`${baseUrl}/api/v1/proposals`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      question: "Propose a BOM update review for the OpenTorque actuator.",
      target: "PLATFORM-ROB-OT-ACTUATOR",
      parameters: {
        parentNumber: "PLATFORM-ROB-OT-ACTUATOR",
        childNumber: "0000000011",
        bomAction: "add_use",
        quantity: 1,
        unit: "ea",
        traceCode: "0"
      },
      persist: true
    })
  });
  const proposalId = proposal.proposal?.proposalId;
  const approval = await requestJson(`${baseUrl}/api/v1/proposals/${proposalId}/approve`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      approvalSecret: process.env.PLATFORM_APPROVAL_SECRET,
      comment: "Healthcheck approval gate validation."
    })
  });
  const dryRun = await requestJson(`${baseUrl}/api/v1/proposals/${proposalId}/dry-run`, {
    method: "POST"
  });
  const executorProposal = await requestJson(`${baseUrl}/api/v1/proposals`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      question: "Prepare an approved dry-run to update a WTDocument Title.",
      operation: "update_document",
      target: "0000000021",
      parameters: {
        documentNumber: "0000000021",
        expectedVersion: "A.1",
        expectedState: "In Work",
        propertyName: "Title",
        value: "platform executor v0 dry-run candidate. Real writes disabled by default."
      },
      persist: true
    })
  });
  const executorProposalId = executorProposal.proposal?.proposalId;
  const executorApproval = await requestJson(`${baseUrl}/api/v1/proposals/${executorProposalId}/approve`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      approvalSecret: process.env.PLATFORM_APPROVAL_SECRET,
      comment: "Healthcheck executor v0 approval validation."
    })
  });
  const executorDryRun = await requestJson(`${baseUrl}/api/v1/proposals/${executorProposalId}/dry-run`, {
    method: "POST"
  });
  const executorAttempt = await requestJson(`${baseUrl}/api/v1/proposals/${executorProposalId}/execute`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      approvalSecret: process.env.PLATFORM_APPROVAL_SECRET,
      confirmRealWrite: true
    })
  });
  const contentImportProposal = await requestJson(`${baseUrl}/api/v1/proposals`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      question: "Prepare an approved dry-run to import WTDocument primary content.",
      operation: "import_content",
      target: "0000000021",
      parameters: {
        documentNumber: "0000000021",
        filePath: healthcheckUploadRelativePath,
        mimeType: "text/plain"
      },
      persist: true
    })
  });
  const contentImportProposalId = contentImportProposal.proposal?.proposalId;
  const contentImportApproval = await requestJson(`${baseUrl}/api/v1/proposals/${contentImportProposalId}/approve`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      approvalSecret: process.env.PLATFORM_APPROVAL_SECRET,
      comment: "Healthcheck content-import dry-run approval validation."
    })
  });
  const contentImportDryRun = await requestJson(`${baseUrl}/api/v1/proposals/${contentImportProposalId}/dry-run`, {
    method: "POST"
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        baseUrl,
        health,
        summary: {
          documents: summary.summary?.Documents,
          parts: summary.summary?.Parts,
          bomUses: summary.summary?.BomUses,
          containers: summary.summary?.Containers,
          documentsWithPrimaryContent: summary.summary?.DocumentsWithPrimaryContent
        },
        search: {
          returned: search.results?.length ?? 0,
          top: search.results?.[0]?.title ?? null,
          diagnostics: {
            strategy: searchDiagnostics.diagnostics?.strategy ?? null,
            structuredCandidates: searchDiagnostics.diagnostics?.structured?.candidateCount ?? 0,
            keywordCandidates: searchDiagnostics.diagnostics?.keyword?.candidateCount ?? 0,
            embeddingEnabled: searchDiagnostics.diagnostics?.embedding?.enabled ?? null,
            topLayers: searchDiagnostics.results?.[0]?.retrieval?.layers ?? []
          }
        },
        ask: {
          sessionId: ask.sessionId,
          intent: ask.intent,
          mode: ask.mode,
          llmUsed: ask.llmUsed,
          evidenceCount: ask.evidence?.length ?? 0,
          toolboxes: ask.toolboxes?.map((toolbox) => toolbox.id) ?? [],
          plan: ask.plan?.map((step) => `${step.id}:${step.status}`) ?? [],
          toolCalls: ask.toolCalls?.map((tool) => tool.name) ?? [],
          auditWritten: ask.audit?.written ?? false
        },
        sessions: {
          returned: sessions.sessions?.length ?? 0,
          latest: sessions.sessions?.[0]?.sessionId ?? null
        },
        liveWindchill: {
          ok: live.ok,
          latencyMs: live.latencyMs,
          counts: live.counts,
          deltas: live.deltas
        },
        liveBom: {
          ok: liveBom.ok,
          rows: liveBom.rows?.length ?? 0
        },
        bomImpact: {
          ok: bomImpact.ok,
          target: bomImpact.target,
          riskLevel: bomImpact.riskLevel,
          matchedParts: bomImpact.matchedParts?.length ?? 0,
          whereUsed: bomImpact.whereUsed?.length ?? 0,
          parentBom: bomImpact.parentBom?.length ?? 0,
          impactedAssemblies: bomImpact.impactedAssemblies?.length ?? 0,
          relatedDocuments: bomImpact.relatedDocuments?.length ?? 0,
          risks: bomImpact.risks?.length ?? 0,
          testTargets: bomTestTargets.targets?.map((item) => item.number) ?? []
        },
        ontology: {
          ok: ontology.ok,
          version: ontology.version,
          objectTypes: ontology.summary?.nodeTypes ?? 0,
          links: ontology.summary?.linkTypes ?? 0,
          implementedLinks: ontology.summary?.implementedLinks ?? 0,
          dataSources: ontology.summary?.dataSources ?? 0,
          queryPatterns: ontology.summary?.queryPatterns ?? 0,
          gaps: ontology.gaps?.length ?? 0,
          configured: ontology.configuration?.configured ?? false,
          mode: ontology.configuration?.mode ?? null,
          validationOk: ontology.configuration?.validation?.ok ?? false,
          configEndpointOk: ontologyConfig.ok,
          validationEndpointOk: ontologyValidation.ok,
          configFile: ontology.configuration?.files?.[0]?.path ?? null
        },
        coverage: {
          ok: coverage.ok,
          endpointsOk: coverage.endpoints?.filter((item) => item.ok).length ?? 0,
          endpointsTotal: coverage.endpoints?.length ?? 0,
          metadataOk: coverage.metadata?.filter((item) => item.ok).length ?? 0,
          metadataTotal: coverage.metadata?.length ?? 0,
          csrf: coverage.readiness?.csrf ?? false
        },
        qualityCapability: {
          ok: qualityCapability.ok,
          status: qualityCapability.status,
          configuredRoute: qualityCapability.configuredRoute,
          recommendedRoute: qualityCapability.recommendedRoute,
          domains: qualityCapability.odataDomains?.total ?? 0,
          qualityLikeDomains: qualityCapability.odataDomains?.qualityLike ?? [],
          metadataReady: qualityCapability.metadataCandidates?.filter((item) => item.ok).map((item) => item.domain) ?? [],
          gaps: qualityCapability.gaps?.length ?? 0,
          creationRoute: qualityCapability.creationRoute?.mode ?? null,
          creationRouteStatus: qualityCapability.creationRoute?.status ?? null
        },
        liveObjects: {
          documentFound: liveDocument.ok,
          contentFound: liveContent.ok,
          partFound: livePart.ok,
          folderContainers: liveFolders.rows?.length ?? 0
        },
        businessSurface: {
          ok: businessCoverage.ok,
          probesOk: businessCoverage.probes?.filter((item) => item.ok).length ?? 0,
          probesTotal: businessCoverage.probes?.length ?? 0,
          metadataOk: businessCoverage.metadata?.filter((item) => item.ok).length ?? 0,
          metadataTotal: businessCoverage.metadata?.length ?? 0,
          readiness: businessCoverage.readiness,
          cadDocuments: cadDocuments.rows?.length ?? 0,
          cadPartLinks: {
            ok: cadPartLinks.ok,
            scannedCadDocuments: cadPartLinks.scannedCadDocuments ?? 0,
            associationRows: cadPartLinks.associationRows ?? 0,
            gaps: cadPartLinks.gaps?.length ?? 0
          },
          changeNotices: changeNotices.rows?.length ?? 0,
          changeTasks: changeTasks.rows?.length ?? 0,
          changeLinks: {
            ok: changeLinks.ok,
            scannedChangeObjects: changeLinks.scannedChangeObjects ?? 0,
            linkRows: changeLinks.linkRows ?? 0,
            gaps: changeLinks.gaps?.length ?? 0
          },
          principalGroups: principals.rows?.length ?? 0,
          documentHistory: {
            ok: documentHistory.ok,
            versions: documentHistory.versions?.length ?? 0,
            revisions: documentHistory.revisions?.length ?? 0,
            hasStateTransitions: Boolean(documentHistory.validStateTransitions)
          },
          partHistory: {
            ok: partHistory.ok,
            versions: partHistory.versions?.length ?? 0,
            revisions: partHistory.revisions?.length ?? 0,
            hasStateTransitions: Boolean(partHistory.validStateTransitions)
          }
        },
        documentContent: {
          ok: documentContent.ok,
          supportedCandidates: documentContent.summary?.supportedCandidates ?? 0,
          indexedRecords: documentContent.summary?.indexedRecords ?? 0,
          searchableRecords: documentContent.summary?.searchableRecords ?? 0,
          extractOk: documentContentExtract.ok,
          extracted: documentContentExtract.extracted?.length ?? 0,
          extractedStatus: documentContentExtract.extracted?.[0]?.status ?? null,
          searchHits: documentContentSearch.results?.length ?? 0,
          topSearchDocument: documentContentSearch.results?.[0]?.documentNumber ?? null,
          batchOk: documentContentBatch.ok,
          batchStatus: documentContentBatch.job?.status ?? null,
          batchPlanned: documentContentBatch.job?.plan?.length ?? 0,
          jobsListed: documentContentJobs.jobs?.length ?? 0
        },
        relationshipDiscovery: {
          ok: relationshipDiscovery.ok,
          metadataOk: relationshipDiscovery.metadata?.filter((item) => item.ok).length ?? 0,
          metadataTotal: relationshipDiscovery.metadata?.length ?? 0,
          candidates: relationshipDiscovery.candidates?.length ?? 0,
          highConfidence: relationshipDiscovery.candidates?.filter((item) => item.confidence === "high").length ?? 0,
          implemented: relationshipDiscovery.candidates?.filter((item) => item.implemented).length ?? 0,
          ontologyLinks: Array.from(new Set((relationshipDiscovery.candidates ?? []).map((item) => item.ontologyLink).filter(Boolean))).slice(0, 8),
          gaps: relationshipDiscovery.gaps?.length ?? 0
        },
        aiDesign: {
          ok: aiDesign.ok,
          designVersion: aiDesign.designVersion,
          layers: aiDesign.layers?.length ?? 0,
          readyLayers: aiDesign.layers?.filter((item) => item.status === "ready").length ?? 0,
          scenarios: aiDesign.scenarios?.length ?? 0,
          readyScenarios: aiDesign.scenarios?.filter((item) => item.status === "ready").length ?? 0,
          priorities: aiDesign.nextBuildPriorities?.length ?? 0,
          guardrails: aiDesign.guardrails?.length ?? 0,
          toolResults: aiDesign.summary?.toolResults ?? 0,
          actionTypes: aiDesign.summary?.actionTypes ?? 0,
          executorV0ActionTypes: aiDesign.summary?.executorV0ActionTypes ?? 0,
          blockedActionTypes: aiDesign.summary?.blockedActionTypes ?? 0,
          capaPackages: aiDesignAfterScenarioRun.summary?.capaPackages ?? 0,
          scenarioRuns: aiDesignAfterScenarioRun.summary?.scenarioRuns ?? 0,
          scenarioEndpointCount: aiScenarios.scenarios?.length ?? 0,
          permanentMemory: {
            pinnedEntries: memory.store?.entries?.length ?? 0,
            frozenSnapshotChars: memory.frozenSnapshot?.length ?? 0,
            proposalCounts: memory.proposals,
            skills: memorySkills.skills?.length ?? 0,
            skillFetched: memorySkill.skill?.name === "windchill-capa-intake",
            searchResults: memorySearch.results?.length ?? 0,
            transientProposalCreated: Boolean(memoryProposalId),
            transientProposalFetched: memoryProposalFetched.proposal?.proposalId === memoryProposalId,
            transientProposalRejected: memoryProposalRejected.proposal?.status === "rejected",
            summaryEntries: aiDesignAfterScenarioRun.summary?.memoryEntries ?? 0,
            summaryProposals: aiDesignAfterScenarioRun.summary?.memoryProposals ?? 0,
            summarySkills: aiDesignAfterScenarioRun.summary?.memorySkills ?? 0
          },
          runner: {
            id: scenarioRunId,
            status: scenarioRun.run?.status,
            persisted: scenarioRun.audit?.written ?? false,
            fetched: scenarioRunFetched.run?.runId === scenarioRunId,
            listed: scenarioRuns.runs?.some((run) => run.runId === scenarioRunId) ?? false,
            scenarioId: scenarioRun.run?.scenarioId,
            target: scenarioRun.run?.target,
            steps: scenarioRun.run?.steps?.length ?? 0,
            completedSteps: scenarioRun.run?.steps?.filter((step) => step.status === "completed").length ?? 0,
            resultRefs: scenarioRun.run?.report?.resultRefs?.length ?? 0
          },
          ontologyRunner: {
            id: ontologyScenarioRunId,
            status: ontologyScenarioRun.run?.status,
            persisted: ontologyScenarioRun.audit?.written ?? false,
            fetched: ontologyScenarioRunFetched.run?.runId === ontologyScenarioRunId,
            listed: scenarioRuns.runs?.some((run) => run.runId === ontologyScenarioRunId) ?? false,
            scenarioId: ontologyScenarioRun.run?.scenarioId,
            target: ontologyScenarioRun.run?.target,
            steps: ontologyScenarioRun.run?.steps?.length ?? 0,
            completedSteps: ontologyScenarioRun.run?.steps?.filter((step) => step.status === "completed").length ?? 0,
            resultRefs: ontologyScenarioRun.run?.report?.resultRefs?.length ?? 0,
            registryFinding: ontologyScenarioRun.run?.report?.findings?.[0] ?? null
          },
          relationshipRunner: {
            id: relationshipScenarioRunId,
            status: relationshipScenarioRun.run?.status,
            persisted: relationshipScenarioRun.audit?.written ?? false,
            fetched: relationshipScenarioRunFetched.run?.runId === relationshipScenarioRunId,
            listed: scenarioRuns.runs?.some((run) => run.runId === relationshipScenarioRunId) ?? false,
            scenarioId: relationshipScenarioRun.run?.scenarioId,
            target: relationshipScenarioRun.run?.target,
            steps: relationshipScenarioRun.run?.steps?.length ?? 0,
            completedSteps: relationshipScenarioRun.run?.steps?.filter((step) => step.status === "completed").length ?? 0,
            resultRefs: relationshipScenarioRun.run?.report?.resultRefs?.length ?? 0,
            finding: relationshipScenarioRun.run?.report?.findings?.[0] ?? null
          },
          capaRunner: {
            id: capaScenarioRunId,
            status: capaScenarioRun.run?.status,
            persisted: capaScenarioRun.audit?.written ?? false,
            fetched: capaScenarioRunFetched.run?.runId === capaScenarioRunId,
            listed: scenarioRuns.runs?.some((run) => run.runId === capaScenarioRunId) ?? false,
            scenarioId: capaScenarioRun.run?.scenarioId,
            target: capaScenarioRun.run?.target,
            steps: capaScenarioRun.run?.steps?.length ?? 0,
            completedSteps: capaScenarioRun.run?.steps?.filter((step) => step.status === "completed").length ?? 0,
            resultRefs: capaScenarioRun.run?.report?.resultRefs?.length ?? 0,
            draftFinding: capaScenarioRun.run?.report?.findings?.[0] ?? null,
            package: {
              id: capaPackageId,
              status: capaPackage.package?.status,
              persisted: capaPackage.audit?.written ?? false,
              fetched: capaPackageFetched.package?.packageId === capaPackageId,
              listed: capaPackages.packages?.some((item) => item.packageId === capaPackageId) ?? false,
              blockedCount: capaPackage.package?.summary?.blockedCount ?? null,
              warningCount: capaPackage.package?.summary?.warningCount ?? null,
              contextCandidates: capaPackage.package?.precreate?.contextCandidates?.length ?? null
            }
          }
        },
        actionTypes: {
          ok: actionTypes.ok,
          version: actionTypes.version,
          count: actionTypes.summary?.actionTypes ?? 0,
          executorV0Supported: actionTypes.summary?.executorV0Supported ?? 0,
          blocked: actionTypes.summary?.blocked ?? 0,
          approvalRequired: actionTypes.summary?.approvalRequired ?? 0,
          roleProtected: actionTypes.summary?.roleProtected ?? 0,
          markingProtected: actionTypes.summary?.markingProtected ?? 0,
          configured: actionTypes.configuration?.configured ?? false,
          mode: actionTypes.configuration?.mode ?? null,
          validationOk: actionTypes.configuration?.validation?.ok ?? false,
          validationErrors: actionTypes.configuration?.validation?.errors?.length ?? 0,
          validationWarnings: actionTypes.configuration?.validation?.warnings?.length ?? 0,
          configEndpointOk: actionTypeConfig.ok,
          validationEndpointOk: actionTypeRegistryValidation.ok,
          configFile: actionTypes.configuration?.files?.[0]?.path ?? null,
          versionedDefinitions: actionTypes.governance?.versionedDefinitions ?? false,
          roleBasedAuthorization: actionTypes.governance?.roleBasedAuthorization ?? false,
          markingBasedAuthorization: actionTypes.governance?.markingBasedAuthorization ?? false,
          updateDocumentFound: updateDocumentActionType.actionType?.id === "update_document",
          updateDocumentExecutionMode: updateDocumentActionType.actionType?.executionMode ?? null,
          updateDocumentValidationOk: updateDocumentActionValidation.ok,
          updateDocumentValidationChecks: updateDocumentActionValidation.checks?.length ?? 0,
          updateDocumentValidationBlockedReasons: updateDocumentActionValidation.blockedReasons?.length ?? 0,
          updateDocumentValidationWarnings: updateDocumentActionValidation.warnings?.length ?? 0,
          updateDocumentValidationMissingParameters: updateDocumentActionValidation.missingParameters ?? [],
          authorizedApprovalOk: updateDocumentAuthorizedValidation.ok,
          authorizedApprovalBlockedReasons: updateDocumentAuthorizedValidation.blockedReasons?.length ?? 0,
          deniedApprovalOk: updateDocumentDeniedValidation.ok,
          deniedApprovalBlockedReasons: updateDocumentDeniedValidation.blockedReasons?.length ?? 0,
          deniedApprovalFirstReason: updateDocumentDeniedValidation.blockedReasons?.[0] ?? null
        },
        toolRegistry: {
          toolboxCount: toolboxes.toolboxes?.length ?? 0,
          indexedToolCount: toolboxes.toolboxes?.reduce((sum, toolbox) => sum + (toolbox.toolCount ?? 0), 0) ?? 0,
          liveToolboxTools: liveToolboxTools.tools?.length ?? 0,
          qualityToolboxTools: qualityToolboxTools.tools?.length ?? 0,
          ontologyToolboxTools: ontologyToolboxTools.tools?.length ?? 0,
          detailToolbox: toolDetail.tool?.toolboxId ?? null,
          fullToolListingRemoved: removedToolsEndpoint.status === 410,
          coverageProbe: {
            ok: toolCoverage.ok,
            compact: toolCoverage.compact === true,
            hasInlineResult: Object.prototype.hasOwnProperty.call(toolCoverage, "result"),
            persisted: Boolean(toolCoverage.resultRef?.resultId),
            resultOk: toolCoverageRecord?.result?.ok ?? false,
            endpoints: toolCoverageRecord?.result?.endpoints?.length ?? 0,
            call: toolCoverage.toolCall?.resultSummary ?? null
          },
          bomImpact: {
            ok: toolBomImpact.ok,
            compact: toolBomImpact.compact === true,
            persisted: Boolean(toolBomImpact.resultRef?.resultId),
            resultOk: toolBomImpactRecord?.result?.ok ?? false,
            riskLevel: toolBomImpactRecord?.result?.riskLevel ?? null,
            whereUsed: toolBomImpactRecord?.result?.whereUsed?.length ?? 0,
            relatedDocuments: toolBomImpactRecord?.result?.relatedDocuments?.length ?? 0
          },
          qualityCapability: {
            ok: toolQualityCapability.ok,
            compact: toolQualityCapability.compact === true,
            persisted: Boolean(toolQualityCapability.resultRef?.resultId),
            resultOk: toolQualityCapabilityRecord?.result?.ok ?? false,
            status: toolQualityCapabilityRecord?.result?.status ?? null,
            recommendedRoute: toolQualityCapabilityRecord?.result?.recommendedRoute ?? null,
            gaps: toolQualityCapabilityRecord?.result?.gaps?.length ?? 0
          },
          ontology: {
            ok: toolOntology.ok,
            compact: toolOntology.compact === true,
            persisted: Boolean(toolOntology.resultRef?.resultId),
            resultOk: toolOntologyRecord?.result?.ok ?? false,
            objectTypes: toolOntologyRecord?.result?.summary?.nodeTypes ?? 0,
            links: toolOntologyRecord?.result?.summary?.linkTypes ?? 0,
            configured: toolOntologyRecord?.result?.configuration?.configured ?? false,
            validationOk: toolOntologyRecord?.result?.configuration?.validation?.ok ?? false,
            gaps: toolOntologyRecord?.result?.gaps?.length ?? 0,
            call: toolOntology.toolCall?.resultSummary ?? null
          },
          ontologyConfigHealth: {
            ok: toolOntologyConfigHealth.ok,
            compact: toolOntologyConfigHealth.compact === true,
            persisted: Boolean(toolOntologyConfigHealth.resultRef?.resultId),
            resultOk: toolOntologyConfigHealthRecord?.result?.ok ?? false,
            configured: toolOntologyConfigHealthRecord?.result?.configuration?.configured ?? false,
            mode: toolOntologyConfigHealthRecord?.result?.configuration?.mode ?? null,
            errors: toolOntologyConfigHealthRecord?.result?.configuration?.validation?.errors?.length ?? 0,
            warnings: toolOntologyConfigHealthRecord?.result?.configuration?.validation?.warnings?.length ?? 0,
            call: toolOntologyConfigHealth.toolCall?.resultSummary ?? null
          },
          objectProbe: {
            ok: toolObject.ok,
            compact: toolObject.compact === true,
            persisted: Boolean(toolObject.resultRef?.resultId),
            resultOk: toolObjectRecord?.result?.ok ?? false,
            rows: toolObjectRecord?.result?.rows?.length ?? 0
          },
          csrfReadiness: {
            ok: toolCsrf.ok,
            compact: toolCsrf.compact === true,
            persisted: Boolean(toolCsrf.resultRef?.resultId),
            resultOk: toolCsrfRecord?.result?.ok ?? false,
            nonceValueExposed: typeof toolCsrfRecord?.result?.nonceValue === "string",
            nonceValueReceived: toolCsrfRecord?.result?.nonceValueReceived ?? false
          },
          businessCoverage: {
            ok: toolBusinessCoverage.ok,
            compact: toolBusinessCoverage.compact === true,
            persisted: Boolean(toolBusinessCoverage.resultRef?.resultId),
            resultOk: toolBusinessCoverageRecord?.result?.ok ?? false,
            probes: toolBusinessCoverageRecord?.result?.probes?.length ?? 0
          },
          relationshipDiscovery: {
            ok: toolRelationshipDiscovery.ok,
            compact: toolRelationshipDiscovery.compact === true,
            persisted: Boolean(toolRelationshipDiscovery.resultRef?.resultId),
            resultOk: toolRelationshipDiscoveryRecord?.result?.ok ?? false,
            candidates: toolRelationshipDiscoveryRecord?.result?.candidates?.length ?? 0,
            highConfidence: toolRelationshipDiscoveryRecord?.result?.candidates?.filter((item) => item.confidence === "high").length ?? 0,
            gaps: toolRelationshipDiscoveryRecord?.result?.gaps?.length ?? 0,
            call: toolRelationshipDiscovery.toolCall?.resultSummary ?? null
          },
          cadPartLinks: {
            ok: toolCadPartLinks.ok,
            compact: toolCadPartLinks.compact === true,
            persisted: Boolean(toolCadPartLinks.resultRef?.resultId),
            resultOk: toolCadPartLinksRecord?.result?.ok ?? false,
            scannedCadDocuments: toolCadPartLinksRecord?.result?.scannedCadDocuments ?? 0,
            associationRows: toolCadPartLinksRecord?.result?.associationRows ?? 0,
            gaps: toolCadPartLinksRecord?.result?.gaps?.length ?? 0,
            call: toolCadPartLinks.toolCall?.resultSummary ?? null
          },
          documentHistory: {
            ok: toolDocumentHistory.ok,
            compact: toolDocumentHistory.compact === true,
            persisted: Boolean(toolDocumentHistory.resultRef?.resultId),
            resultOk: toolDocumentHistoryRecord?.result?.ok ?? false,
            call: toolDocumentHistory.toolCall?.resultSummary ?? null
          },
          partHistory: {
            ok: toolPartHistory.ok,
            compact: toolPartHistory.compact === true,
            persisted: Boolean(toolPartHistory.resultRef?.resultId),
            resultOk: toolPartHistoryRecord?.result?.ok ?? false,
            versions: toolPartHistoryRecord?.result?.versions?.length ?? 0,
            revisions: toolPartHistoryRecord?.result?.revisions?.length ?? 0,
            call: toolPartHistory.toolCall?.resultSummary ?? null
          },
          changeLinks: {
            ok: toolChangeLinks.ok,
            compact: toolChangeLinks.compact === true,
            persisted: Boolean(toolChangeLinks.resultRef?.resultId),
            resultOk: toolChangeLinksRecord?.result?.ok ?? false,
            scannedChangeObjects: toolChangeLinksRecord?.result?.scannedChangeObjects ?? 0,
            linkRows: toolChangeLinksRecord?.result?.linkRows ?? 0,
            gaps: toolChangeLinksRecord?.result?.gaps?.length ?? 0,
            call: toolChangeLinks.toolCall?.resultSummary ?? null
          },
          documentContent: {
            indexOk: toolDocumentContentIndex.ok,
            searchOk: toolDocumentContentSearch.ok,
            batchOk: toolDocumentContentBatch.ok,
            indexPersisted: Boolean(toolDocumentContentIndex.resultRef?.resultId),
            searchPersisted: Boolean(toolDocumentContentSearch.resultRef?.resultId),
            batchPersisted: Boolean(toolDocumentContentBatch.resultRef?.resultId),
            indexResultOk: toolDocumentContentIndexRecord?.result?.ok ?? false,
            batchResultOk: toolDocumentContentBatchRecord?.result?.ok ?? false,
            batchStatus: toolDocumentContentBatchRecord?.result?.job?.status ?? null,
            batchPlanned: toolDocumentContentBatchRecord?.result?.job?.plan?.length ?? 0,
            searchableRecords: toolDocumentContentIndexRecord?.result?.summary?.searchableRecords ?? 0,
            searchHits: toolDocumentContentSearchRecord?.result?.results?.length ?? 0,
            call: toolDocumentContentIndex.toolCall?.resultSummary ?? null
          }
        },
        proposal: {
          id: proposalId,
          operation: proposal.proposal?.operation,
          mode: proposal.proposal?.mode,
          approvalRequired: proposal.proposal?.approvalRequired,
          persisted: proposal.audit?.written ?? false,
          approved: approval.proposal?.status === "approved",
          dryRunOk: dryRun.ok,
          dryRunSteps: dryRun.steps?.length ?? 0,
          dryRunAuditWritten: dryRun.audit?.written ?? false
        },
        executorV0: {
          id: executorProposalId,
          operation: executorProposal.proposal?.operation,
          approved: executorApproval.proposal?.status === "approved",
          dryRunOk: executorDryRun.ok,
          dryRunSteps: executorDryRun.steps?.length ?? 0,
          realWriteEnabled: executorAttempt.realWriteEnabled,
          executed: executorAttempt.executed,
          blockedReason: executorAttempt.blockedReason,
          auditWritten: executorAttempt.audit?.written ?? false
        },
        contentImport: {
          id: contentImportProposalId,
          operation: contentImportProposal.proposal?.operation,
          approved: contentImportApproval.proposal?.status === "approved",
          dryRunOk: contentImportDryRun.ok,
          dryRunSteps: contentImportDryRun.steps?.map((step) => step.id) ?? [],
          validation: contentImportDryRun.validation?.summary ?? null,
          auditWritten: contentImportDryRun.audit?.written ?? false
        }
      },
      null,
      2
    )
  );
} catch (error) {
  console.error(
    JSON.stringify(
      {
        ok: false,
        baseUrl,
        error: error instanceof Error ? error.message : String(error)
      },
      null,
      2
    )
  );
  process.exitCode = 1;
}
