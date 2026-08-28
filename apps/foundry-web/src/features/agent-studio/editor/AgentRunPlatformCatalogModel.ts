import { useI18n } from "../../../i18n/context";
import {
  compactArrayMeta,
  compactCatalogCode,
  compactCountMeta,
  compactRowMeta,
  catalogRowKey,
  contextSearchRows,
  genericPlatformCatalogPreview,
  numberValue,
  objectRows,
  platformSearchResultCount,
  recordValue,
  stringArray,
  stringValue,
  toolResultPreview,
  workshopCatalogItemKey,
  workshopCatalogItemMeta,
  workshopCatalogPreview,
  type AgentToolCallPreview,
  type PlatformCatalogMetric,
  type PlatformCatalogPreview,
  type WorkshopCatalogPreview
} from "./AgentRunToolResultModel";

export function platformCatalogPreview(
  call: AgentToolCallPreview,
  i18n: ReturnType<typeof useI18n>,
): PlatformCatalogPreview | null {
  const preview = toolResultPreview(call);
  const kind = stringValue(preview.kind);
  const metric = (label: string, value: unknown): PlatformCatalogMetric => ({
    label,
    value: numberValue(value) ?? 0,
  });

  if (call.name === "agent.list_workshop" || kind === "workshop_catalog") {
    const workshopCatalog = workshopCatalogPreview(call);
    if (!workshopCatalog) return null;
    return {
      className: "agent-studio-editor__workshop-catalog",
      metrics: [
        metric(
          i18n.t("agentStudio.workshopCatalog.drafts"),
          workshopCatalog.draftCount,
        ),
        metric(
          i18n.t("agentStudio.workshopCatalog.published"),
          workshopCatalog.publishedCount,
        ),
        metric(
          i18n.t("agentStudio.workshopCatalog.widgets"),
          workshopCatalog.widgetCount,
        ),
        metric(
          i18n.t("agentStudio.workshopCatalog.variables"),
          workshopCatalog.objectVariableCount,
        ),
        metric(
          i18n.t("agentStudio.workshopCatalog.dataSources"),
          workshopCatalog.dataSourceCount,
        ),
        metric(
          i18n.t("agentStudio.workshopCatalog.actions"),
          workshopCatalog.actionCount,
        ),
        metric(
          i18n.t("agentStudio.workshopCatalog.savedObjectSets"),
          workshopCatalog.savedObjectSetCount,
        ),
      ],
      validationText:
        workshopCatalog.validationErrorCount ||
        workshopCatalog.validationWarningCount
          ? i18n.t("agentStudio.workshopCatalog.validation", {
              errors: i18n.number(workshopCatalog.validationErrorCount),
              warnings: i18n.number(workshopCatalog.validationWarningCount),
            })
          : undefined,
      sections: [
        {
          title: i18n.t("agentStudio.workshopCatalog.publishedApps"),
          rows: workshopCatalog.published.map((app, appIndex) => ({
            key: workshopCatalogItemKey(app, appIndex),
            title: stringValue(app.title) || stringValue(app.appId),
            meta: workshopCatalogItemMeta(app, "published", i18n),
            code: stringValue(app.appId),
          })),
        },
        {
          title: i18n.t("agentStudio.workshopCatalog.draftApps"),
          rows: workshopCatalog.drafts.map((draft, draftIndex) => ({
            key: workshopCatalogItemKey(draft, draftIndex),
            title: stringValue(draft.title) || stringValue(draft.draftId),
            meta: workshopCatalogItemMeta(draft, "draft", i18n),
            code: stringValue(draft.draftId),
          })),
        },
      ],
    };
  }

  if (call.name === "agent.list_analysis" || kind === "analysis_catalog") {
    return {
      metrics: [
        metric(
          i18n.t("agentStudio.platformCatalog.workspaces"),
          preview.workspaceCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.objects"),
          preview.objectMetricCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.relationships"),
          preview.relationshipMetricCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.scenarios"),
          preview.scenarioMetricCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.samples"),
          preview.totalSamples,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.objectSets"),
          preview.savedObjectSetCount,
        ),
      ],
      sections: [
        {
          title: i18n.t("agentStudio.platformCatalog.analysisObjects"),
          rows: objectRows(preview.objects)
            .slice(0, 4)
            .map((row, index) => ({
              key: catalogRowKey(
                row,
                ["objectTypeId"],
                `analysis-object-${index}`,
              ),
              title: stringValue(row.label) || stringValue(row.objectTypeId),
              meta: compactRowMeta([
                stringValue(row.projectId),
                compactCountMeta(
                  row.sampleCount,
                  "agentStudio.platformCatalog.count.samples",
                  i18n,
                ),
                compactCountMeta(
                  row.propertyCount,
                  "agentStudio.platformCatalog.count.properties",
                  i18n,
                ),
                compactCountMeta(
                  row.linkCount,
                  "agentStudio.platformCatalog.count.links",
                  i18n,
                ),
                stringValue(recordValue(row.objectSet).savedObjectSetId),
              ]),
              code: stringValue(row.objectTypeId),
            })),
        },
        {
          title: i18n.t("agentStudio.platformCatalog.analysisRelationships"),
          rows: objectRows(preview.relationships)
            .slice(0, 4)
            .map((row, index) => ({
              key: catalogRowKey(
                row,
                ["linkTypeId"],
                `analysis-relationship-${index}`,
              ),
              title: stringValue(row.label) || stringValue(row.linkTypeId),
              meta: compactRowMeta([
                stringValue(row.projectId),
                compactCountMeta(
                  row.sampleCount,
                  "agentStudio.platformCatalog.count.samples",
                  i18n,
                ),
                stringValue(row.fromObjectTypeId) &&
                stringValue(row.toObjectTypeId)
                  ? `${stringValue(row.fromObjectTypeId)} -> ${stringValue(row.toObjectTypeId)}`
                  : "",
                stringValue(row.implemented),
              ]),
              code: stringValue(row.linkTypeId),
            })),
        },
        {
          title: i18n.t("agentStudio.platformCatalog.analysisScenarios"),
          rows: objectRows(preview.scenarios)
            .slice(0, 4)
            .map((row, index) => ({
              key: catalogRowKey(
                row,
                ["scenarioId"],
                `analysis-scenario-${index}`,
              ),
              title: stringValue(row.title) || stringValue(row.scenarioId),
              meta: compactRowMeta([
                stringValue(row.projectId),
                stringValue(row.status),
                stringValue(row.riskLevel),
                compactArrayMeta(
                  row.objectTypeIds,
                  "agentStudio.platformCatalog.count.objects",
                  i18n,
                ),
              ]),
              code: stringValue(row.scenarioId),
            })),
        },
      ],
    };
  }

  if (call.name === "agent.list_sql_studio" || kind === "sql_studio_catalog") {
    return {
      metrics: [
        metric(
          i18n.t("agentStudio.platformCatalog.workspaces"),
          preview.workspaceCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.tables"),
          preview.tableCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.analyticsTables"),
          preview.analyticsTableCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.worksheets"),
          preview.worksheetCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.builds"),
          preview.buildCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.lineage"),
          preview.lineageNodeCount,
        ),
      ],
      sections: [
        {
          title: i18n.t("agentStudio.platformCatalog.sqlTables"),
          rows: objectRows(preview.tables)
            .slice(0, 4)
            .map((row, index) => ({
              key: catalogRowKey(row, ["tableId"], `sql-table-${index}`),
              title: stringValue(row.name) || stringValue(row.tableId),
              meta: compactRowMeta([
                stringValue(row.projectId),
                stringValue(row.folder),
                compactCountMeta(
                  row.rowCount,
                  "agentStudio.platformCatalog.count.rows",
                  i18n,
                ),
                compactCountMeta(
                  row.columnCount,
                  "agentStudio.platformCatalog.count.columns",
                  i18n,
                ),
                stringValue(row.updatedAt),
              ]),
              code: stringValue(row.tableId),
            })),
        },
        {
          title: i18n.t("agentStudio.platformCatalog.sqlWorksheets"),
          rows: objectRows(preview.worksheets)
            .slice(0, 4)
            .map((row, index) => ({
              key: catalogRowKey(
                row,
                ["worksheetId"],
                `sql-worksheet-${index}`,
              ),
              title: stringValue(row.name) || stringValue(row.worksheetId),
              meta: compactRowMeta([
                stringValue(row.projectId),
                stringValue(row.scope),
                stringValue(row.location),
                stringValue(row.version) ? `v${stringValue(row.version)}` : "",
                stringValue(row.sqlPreview),
              ]),
              code: stringValue(row.worksheetId),
            })),
        },
        {
          title: i18n.t("agentStudio.platformCatalog.sqlBuilds"),
          rows: objectRows(preview.builds)
            .slice(0, 4)
            .map((row, index) => ({
              key: catalogRowKey(row, ["buildId"], `sql-build-${index}`),
              title:
                stringValue(row.datasetName) ||
                stringValue(row.datasetId) ||
                stringValue(row.buildId),
              meta: compactRowMeta([
                stringValue(row.projectId),
                stringValue(row.status),
                stringValue(row.startedAt),
                compactCountMeta(
                  row.stageCount,
                  "agentStudio.platformCatalog.count.stages",
                  i18n,
                ),
              ]),
              code: stringValue(row.buildId),
            })),
        },
      ],
    };
  }

  if (
    call.name === "agent.list_model_studio" ||
    kind === "model_studio_catalog"
  ) {
    return {
      metrics: [
        metric(
          i18n.t("agentStudio.platformCatalog.workspaces"),
          preview.workspaceCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.models"),
          preview.modelCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.publishedModels"),
          preview.publishedModelCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.versions"),
          preview.versionCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.trainingJobs"),
          preview.trainingJobCount,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.failedJobs"),
          preview.failedJobCount,
        ),
      ],
      sections: [
        {
          title: i18n.t("agentStudio.platformCatalog.modelStudioModels"),
          rows: objectRows(preview.models)
            .slice(0, 4)
            .map((row, index) => ({
              key: catalogRowKey(
                row,
                ["modelId"],
                `model-studio-model-${index}`,
              ),
              title: stringValue(row.name) || stringValue(row.modelId),
              meta: compactRowMeta([
                stringValue(row.projectId),
                stringValue(row.status),
                stringValue(row.taskType),
                stringValue(row.latestVersionId),
                compactCountMeta(
                  row.versionCount,
                  "agentStudio.platformCatalog.count.versions",
                  i18n,
                ),
                compactCountMeta(
                  row.consumerCount,
                  "agentStudio.platformCatalog.count.consumers",
                  i18n,
                ),
              ]),
              code: stringValue(row.modelId),
            })),
        },
        {
          title: i18n.t("agentStudio.platformCatalog.modelStudioTrainingJobs"),
          rows: objectRows(preview.trainingJobs)
            .slice(0, 4)
            .map((row, index) => ({
              key: catalogRowKey(row, ["jobId"], `model-studio-job-${index}`),
              title: stringValue(row.name) || stringValue(row.jobId),
              meta: compactRowMeta([
                stringValue(row.projectId),
                stringValue(row.status),
                stringValue(row.framework),
                compactCountMeta(
                  row.featureCount,
                  "agentStudio.platformCatalog.count.features",
                  i18n,
                ),
                stringValue(row.targetColumn),
                stringValue(row.outputModelId),
              ]),
              code: stringValue(row.jobId),
            })),
        },
      ],
    };
  }

  if (call.name === "agent.list_runtime_state") {
    const runs = recordValue(preview.runs);
    const jobs = recordValue(preview.jobs);
    const jobStatusCounts = recordValue(jobs.statusCounts);
    const harness = recordValue(preview.harness);
    const providerUsage = recordValue(preview.providerUsage);
    const providerWindows = objectRows(providerUsage.windows);
    return {
      metrics: [
        metric(i18n.t("agentStudio.platformCatalog.runtimeRuns"), runs.total),
        metric(i18n.t("agentStudio.platformCatalog.runtimeJobs"), jobs.total),
        metric(
          i18n.t("agentStudio.platformCatalog.runtimeQueued"),
          jobStatusCounts.queued,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.runtimeRunning"),
          jobStatusCounts.running,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.runtimeFailed"),
          jobStatusCounts.failed,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.harnessSuites"),
          harness.suiteTotal,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.harnessRuns"),
          harness.runTotal,
        ),
      ],
      sections: [
        {
          title: i18n.t("agentStudio.platformCatalog.runtimeJobsSection"),
          rows: objectRows(jobs.jobs)
            .slice(0, 4)
            .map((row, index) => {
              const code = compactCatalogCode(row) || stringValue(row.jobId);
              return {
                key: code || `runtime-job-${index}`,
                title:
                  stringValue(row.title) ||
                  stringValue(row.status) ||
                  i18n.t("agentStudio.platformCatalog.fallback.job", {
                    index: i18n.number(index + 1),
                  }),
                meta: compactRowMeta([
                  stringValue(row.projectId),
                  stringValue(row.resourceId),
                  stringValue(row.createdAt),
                  stringValue(row.completedAt),
                  compactCountMeta(
                    recordValue(row.progress).completedSteps,
                    "agentStudio.platformCatalog.count.completedSteps",
                    i18n,
                  ),
                ]),
                code,
              };
            }),
        },
        {
          title: i18n.t("agentStudio.platformCatalog.runtimeRunsSection"),
          rows: objectRows(runs.runs)
            .slice(0, 4)
            .map((row, index) => {
              const code = compactCatalogCode(row) || stringValue(row.runId);
              return {
                key: code || `runtime-run-${index}`,
                title:
                  stringValue(row.input) ||
                  stringValue(row.status) ||
                  i18n.t("agentStudio.platformCatalog.fallback.run", {
                    index: i18n.number(index + 1),
                  }),
                meta: compactRowMeta([
                  stringValue(row.status),
                  stringValue(row.createdAt),
                  compactCountMeta(
                    row.toolCallCount,
                    "agentStudio.platformCatalog.count.toolCalls",
                    i18n,
                  ),
                  compactCountMeta(
                    row.feedbackCount,
                    "agentStudio.platformCatalog.count.feedback",
                    i18n,
                  ),
                ]),
                code,
              };
            }),
        },
        {
          title: i18n.t("agentStudio.platformCatalog.harnessSuitesSection"),
          rows: objectRows(harness.suites)
            .slice(0, 4)
            .map((row, index) => {
              const code = compactCatalogCode(row) || stringValue(row.suiteId);
              return {
                key: code || `harness-suite-${index}`,
                title:
                  stringValue(row.name) ||
                  stringValue(row.title) ||
                  i18n.t("agentStudio.platformCatalog.fallback.harnessSuite", {
                    index: i18n.number(index + 1),
                  }),
                meta: compactRowMeta([
                  stringValue(row.status),
                  stringValue(row.updatedAt),
                  compactCountMeta(
                    row.caseCount,
                    "agentStudio.platformCatalog.count.cases",
                    i18n,
                  ),
                ]),
                code,
              };
            }),
        },
        {
          title: i18n.t("agentStudio.platformCatalog.providerWindowsSection"),
          rows: providerWindows.slice(0, 4).map((row, index) => {
            const code =
              compactCatalogCode(row) ||
              stringValue(row.windowId) ||
              stringValue(row.window);
            return {
              key: code || `provider-window-${index}`,
              title:
                stringValue(row.label) ||
                stringValue(row.window) ||
                `${stringValue(providerUsage.provider)} ${stringValue(providerUsage.model)}`.trim() ||
                i18n.t("agentStudio.platformCatalog.fallback.providerWindow", {
                  index: i18n.number(index + 1),
                }),
              meta: compactRowMeta([
                stringValue(providerUsage.provider),
                stringValue(providerUsage.model),
                compactCountMeta(
                  row.requests,
                  "agentStudio.platformCatalog.count.requests",
                  i18n,
                ),
                compactCountMeta(
                  row.totalTokens,
                  "agentStudio.platformCatalog.count.tokens",
                  i18n,
                ),
                compactCountMeta(
                  row.rateLimitHits,
                  "agentStudio.platformCatalog.count.rateLimits",
                  i18n,
                ),
              ]),
              code,
            };
          }),
        },
      ],
    };
  }

  if (call.name === "agent.list_resource_management") {
    const aipUsage = recordValue(preview.aipUsage);
    const totals = recordValue(aipUsage.totals);
    const resourceQueues = recordValue(preview.resourceQueues);
    const queueRows = objectRows(resourceQueues.queues);
    return {
      metrics: [
        metric(
          i18n.t("agentStudio.platformCatalog.projects"),
          totals.projectCount ?? stringArray(preview.projectIds).length,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.aipRequests"),
          totals.requests,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.aipTokens"),
          totals.totalTokens,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.rateLimitHits"),
          totals.rateLimitHits,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.resourceQueues"),
          queueRows.length,
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.totalQueued"),
          resourceQueues.totalQueued ?? resourceQueues.totalQueueCount,
        ),
      ],
      sections: [
        {
          title: i18n.t("agentStudio.platformCatalog.aipUsageSection"),
          rows: objectRows(aipUsage.records)
            .slice(0, 4)
            .map((row, index) => {
              const code = compactCatalogCode(row) || stringValue(row.usageId);
              return {
                key: code || `aip-usage-${index}`,
                title:
                  stringValue(row.modelId) ||
                  stringValue(row.resourceId) ||
                  i18n.t("agentStudio.platformCatalog.fallback.aipUsage", {
                    index: i18n.number(index + 1),
                  }),
                meta: compactRowMeta([
                  stringValue(row.projectId),
                  stringValue(row.recordedAt),
                  compactCountMeta(
                    row.requestCount,
                    "agentStudio.platformCatalog.count.requests",
                    i18n,
                  ),
                  compactCountMeta(
                    row.totalTokens,
                    "agentStudio.platformCatalog.count.tokens",
                    i18n,
                  ),
                  compactCountMeta(
                    row.rateLimitHits,
                    "agentStudio.platformCatalog.count.rateLimits",
                    i18n,
                  ),
                ]),
                code,
              };
            }),
        },
        {
          title: i18n.t("agentStudio.platformCatalog.resourceQueuesSection"),
          rows: queueRows.slice(0, 4).map((row, index) => {
            const code = compactCatalogCode(row) || stringValue(row.queueId);
            return {
              key: code || `resource-queue-${index}`,
              title:
                stringValue(row.name) ||
                stringValue(row.resourceId) ||
                i18n.t("agentStudio.platformCatalog.fallback.queue", {
                  index: i18n.number(index + 1),
                }),
              meta: compactRowMeta([
                stringValue(row.projectId),
                stringValue(row.status),
                stringValue(row.resourceType),
                compactCountMeta(
                  row.queued,
                  "agentStudio.platformCatalog.count.queued",
                  i18n,
                ),
                compactCountMeta(
                  row.running,
                  "agentStudio.platformCatalog.count.running",
                  i18n,
                ),
                compactCountMeta(
                  row.failed,
                  "agentStudio.platformCatalog.count.failed",
                  i18n,
                ),
              ]),
              code,
            };
          }),
        },
      ],
    };
  }

  if (call.name === "agent.search_platform_context") {
    const rows = contextSearchRows(preview);
    const query = stringValue(preview.query);
    const scope = stringValue(preview.scope);
    const requestedKind = stringValue(preview.kind);
    return {
      className: "agent-studio-editor__context-search-results",
      metrics: [
        metric(
          i18n.t("agentStudio.platformCatalog.contextResults"),
          platformSearchResultCount(preview),
        ),
        metric(
          i18n.t("agentStudio.platformCatalog.resultLimit"),
          preview.limit,
        ),
      ],
      validationText: compactRowMeta([
        query ? i18n.t("agentStudio.platformCatalog.query", { query }) : "",
        scope ? i18n.t("agentStudio.platformCatalog.scope", { scope }) : "",
        requestedKind
          ? i18n.t("agentStudio.platformCatalog.kind", { kind: requestedKind })
          : "",
      ]),
      sections: [
        {
          title: i18n.t("agentStudio.platformCatalog.platformContextResults"),
          rows: rows.map((row, index) => {
            const code =
              stringValue(row.id) || `#${numberValue(row.rank) ?? index + 1}`;
            const score = numberValue(row.score);
            return {
              key: code || `platform-context-${index}`,
              title:
                stringValue(row.title) ||
                code ||
                i18n.t("agentStudio.platformCatalog.fallback.result", {
                  index: i18n.number(index + 1),
                }),
              meta: compactRowMeta([
                stringValue(row.kind),
                stringValue(row.context),
                score !== null
                  ? i18n.t("agentStudio.platformCatalog.score", {
                      score: score.toFixed(2).replace(/\.?0+$/, ""),
                    })
                  : "",
                stringValue(row.text),
              ]),
              code,
            };
          }),
        },
      ],
    };
  }

  return genericPlatformCatalogPreview(preview, i18n);
}

