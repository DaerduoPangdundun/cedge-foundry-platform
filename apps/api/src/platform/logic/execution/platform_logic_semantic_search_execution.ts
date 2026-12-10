import type {
  LogicBlockDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRequest,
  LogicSemanticSearchCitationConfiguration
} from "#shared/logic";
import type {
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal
} from "#shared/objects";
import type { PlatformVectorStoreRecord, PlatformVectorStoreSearchResult } from "#shared/vector-store";
import type { PlatformObjectService, PlatformVectorStoreService } from "../../../core/runtime/platform_runtime_services.js";
import { previewBlockInput, resolveBlockInputBindingValue } from "../models/platform_logic_block_input_model.js";
import type { LogicEmbeddingClient, LogicEmbeddingResult } from "../models/platform_logic_embedding_model.js";
import { LogicServiceError, isRecord } from "../models/platform_logic_errors.js";
import { outputTextSummary } from "./platform_logic_output_model.js";
import { platformTenantScope, type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { logicObjectReadAccess } from "../access/platform_logic_object_access.js";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";

const LOGIC_SEMANTIC_SEARCH_COLLECTION = "platform_logic_semantic_search";
const LOGIC_SEMANTIC_SEARCH_RESOURCE_TYPE = "logic-semantic-object";
const LOGIC_SEMANTIC_SEARCH_EMBEDDING_CONCURRENCY = 4;

interface SemanticSearchExecutionRuntime {
  embeddings?: LogicEmbeddingClient;
  objects?: PlatformObjectService;
  signal?: AbortSignal;
  tenant?: PlatformTenantScope;
  principal?: PlatformObjectSetPrincipal;
  modelPrincipal?: PlatformObjectSetPrincipal;
  modelAccess?: import("../../../aip_control/aip_control.js").AipModelAccessContext;
  objectAccess?: PlatformObjectSetAccessRequest;
  vectorStore?: PlatformVectorStoreService;
}

export async function createSemanticSearchOutput(
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>,
  runtime: SemanticSearchExecutionRuntime
): Promise<unknown> {
  const config = block.semanticSearch;
  if (!config) return null;
  const objectTypeId = config.objectSetId?.trim();
  const queryValue = config.queryRef
    ? resolveBlockInputBindingValue(config.queryRef, request, executionContext)
    : previewBlockInput(block, request, executionContext);
  const queryText = outputTextSummary(queryValue);
  const limit = Math.max(1, Math.min(50, config.returnedObjectCount ?? 10));
  if (!runtime.objects) throw new LogicServiceError("Logic semantic search requires the object service.", 503);
  if (!runtime.embeddings) throw new LogicServiceError("Logic semantic search requires the AIP embedding client.", 503);
  if (!runtime.vectorStore) throw new LogicServiceError("Logic semantic search requires the vector store service.", 503);
  if (!objectTypeId) throw new LogicServiceError("Logic semantic search requires an object type.", 400);
  if (!queryText.trim()) throw new LogicServiceError("Logic semantic search requires a query value.", 400);
  const projectId = definition.projectBinding?.projectId?.trim();
  if (!projectId) throw new LogicServiceError("Logic semantic search requires a project-bound Function.", 400);
  const actor = request.actor?.trim();
  if (!actor) throw new LogicServiceError("Logic semantic search requires an authenticated actor.", 401);
  throwIfAborted(runtime.signal);
  const tenant = platformTenantScope(runtime.tenant);
  const access = logicObjectReadAccess(definition, request, runtime);
  const response = await runtime.objects.query({
    objectTypeId,
    projectId,
    limit: Math.max(100, limit)
  }, access);
  throwIfAborted(runtime.signal);
  if (!response.items.length) {
    throw new LogicServiceError("Logic semantic search found no project objects to retrieve.", 404);
  }
  const governedRecords = governedSemanticRecords(response.items, config.citations);
  if (!governedRecords.records.length) {
    throw new LogicServiceError(
      `Logic semantic search found no objects satisfying the configured citation contract (${governedRecords.rejectedCount} rejected).`,
      422
    );
  }
  const queryEmbedding = await runtime.embeddings.embed({
    input: queryText,
    block,
    definition,
    request: tenantBoundLogicRequest(request, runtime),
    executionContext,
    modelPrincipal: runtime.modelPrincipal,
    modelAccess: runtime.modelAccess,
    signal: runtime.signal
  });
  throwIfAborted(runtime.signal);
  const embeddedRecords = await mapWithConcurrency(
    governedRecords.records,
    LOGIC_SEMANTIC_SEARCH_EMBEDDING_CONCURRENCY,
    async ({ record, citation }) => {
      throwIfAborted(runtime.signal);
      const text = semanticRecordText(record, config.propertyId);
      return {
        record,
        citation,
        text,
        embedding: await runtime.embeddings!.embed({
          input: text,
          block,
          definition,
          request: tenantBoundLogicRequest(request, runtime),
          executionContext: {
            ...executionContext,
            semanticSearchRecordId: record.objectId
          },
          modelPrincipal: runtime.modelPrincipal,
          modelAccess: runtime.modelAccess,
          signal: runtime.signal
        })
      };
    }
  );
  const vectorRecords = semanticSearchVectorRecords(
    embeddedRecords,
    projectId,
    objectTypeId,
    tenant
  );
  const dimension = vectorRecords[0]?.vector.length ?? 0;
  if (!dimension) throw new LogicServiceError("Logic semantic search produced no embedding vectors.", 502);
  await runtime.vectorStore.upsert({
    collectionName: LOGIC_SEMANTIC_SEARCH_COLLECTION,
    dimension,
    records: vectorRecords
  });
  throwIfAborted(runtime.signal);
  const vectorResponse = await runtime.vectorStore.search({
    collectionName: LOGIC_SEMANTIC_SEARCH_COLLECTION,
    vector: queryEmbedding.embedding,
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId,
    projectId,
    resourceType: LOGIC_SEMANTIC_SEARCH_RESOURCE_TYPE,
    resourceId: objectTypeId,
    limit
  });
  const recordById = new Map(governedRecords.records.map(({ record }) => [record.objectId, record]));
  const matches = vectorResponse.results.map((result) =>
    semanticSearchMatchFromVectorResult(result, recordById)
  );
  if (!matches.length) {
    throw new LogicServiceError("Logic semantic search returned no vector matches.", 404);
  }
  return {
    retrieval: "vector",
    collectionName: vectorResponse.collectionName,
    embeddingModel: queryEmbedding.model,
    embeddingModelId: queryEmbedding.modelId,
    embeddingProvider: queryEmbedding.provider,
    objectSetId: config.objectSetId,
    objectSetDisplayLabel: config.objectSetDisplayLabel,
    propertyId: config.propertyId,
    queryRef: config.queryRef,
    queryText,
    governance: config.citations ? {
      citationContract: "required",
      eligibleObjectCount: governedRecords.records.length,
      rejectedObjectCount: governedRecords.rejectedCount
    } : { citationContract: "not_configured" },
    citations: matches.flatMap((match) => isRecord(match.citation) ? [match.citation] : []),
    matches
  };
}

interface GovernedSemanticRecord {
  record: PlatformObjectRecord;
  citation?: Record<string, string>;
}

function governedSemanticRecords(
  records: PlatformObjectRecord[],
  config?: LogicSemanticSearchCitationConfiguration
): { records: GovernedSemanticRecord[]; rejectedCount: number } {
  if (!config) return { records: records.map((record) => ({ record })), rejectedCount: 0 };
  validateCitationConfiguration(config);
  const accepted = records.flatMap((record) => {
    const citation = citationFromRecord(record, config);
    return citation ? [{ record, citation }] : [];
  });
  return { records: accepted, rejectedCount: records.length - accepted.length };
}

function validateCitationConfiguration(config: LogicSemanticSearchCitationConfiguration): void {
  const requiredMappings = [
    config.documentIdPropertyId,
    config.chunkIdPropertyId,
    config.titlePropertyId,
    config.versionPropertyId,
    config.sourceUriPropertyId,
    config.citationLabelPropertyId
  ];
  if (requiredMappings.some((value) => !value?.trim())) {
    throw new LogicServiceError("Logic semantic search citation contract requires all core property mappings.", 400);
  }
  if (config.statusPropertyId?.trim() && !config.allowedStatusValues?.some((value) => value.trim())) {
    throw new LogicServiceError("Logic semantic search citation status mapping requires allowedStatusValues.", 400);
  }
  if (config.sensitivityPropertyId?.trim() && !config.allowedSensitivityValues?.some((value) => value.trim())) {
    throw new LogicServiceError("Logic semantic search citation sensitivity mapping requires allowedSensitivityValues.", 400);
  }
}

function citationFromRecord(
  record: PlatformObjectRecord,
  config: LogicSemanticSearchCitationConfiguration
): Record<string, string> | null {
  if (!propertyAllowed(record, config.statusPropertyId, config.allowedStatusValues)) return null;
  if (!propertyAllowed(record, config.sensitivityPropertyId, config.allowedSensitivityValues)) return null;
  const documentId = stringProperty(record, config.documentIdPropertyId);
  const chunkId = stringProperty(record, config.chunkIdPropertyId);
  const title = stringProperty(record, config.titlePropertyId);
  const version = stringProperty(record, config.versionPropertyId);
  const sourceUri = stringProperty(record, config.sourceUriPropertyId);
  const citationLabel = stringProperty(record, config.citationLabelPropertyId);
  if (![documentId, chunkId, title, version, sourceUri, citationLabel].every(Boolean)) return null;
  if (!allowedCitationUri(sourceUri, config.allowedSourceUriSchemes)) return null;
  return {
    documentId,
    chunkId,
    title,
    version,
    sourceUri,
    citationLabel,
    ...(config.effectiveDatePropertyId && stringProperty(record, config.effectiveDatePropertyId)
      ? { effectiveDate: stringProperty(record, config.effectiveDatePropertyId) }
      : {}),
    ...(config.checksumPropertyId && stringProperty(record, config.checksumPropertyId)
      ? { checksum: stringProperty(record, config.checksumPropertyId) }
      : {})
  };
}

function propertyAllowed(record: PlatformObjectRecord, propertyId?: string, allowedValues?: string[]): boolean {
  if (!propertyId?.trim()) return true;
  const value = stringProperty(record, propertyId).toLowerCase();
  const allowed = new Set((allowedValues ?? []).map((item) => item.trim().toLowerCase()).filter(Boolean));
  return Boolean(value) && allowed.has(value);
}

function stringProperty(record: PlatformObjectRecord, propertyId: string): string {
  const value = record.properties[propertyId];
  return value === null || value === undefined ? "" : String(value).trim();
}

function allowedCitationUri(value: string, schemes: Array<"https" | "http"> | undefined): boolean {
  try {
    const protocol = new URL(value).protocol.replace(":", "") as "https" | "http";
    return new Set(schemes?.length ? schemes : ["https"]).has(protocol);
  } catch {
    return false;
  }
}

function semanticRecordText(record: PlatformObjectRecord, propertyId?: string): string {
  const selectedProperty = propertyId?.trim();
  if (selectedProperty && selectedProperty in record.properties) {
    const propertyValue = String(record.properties[selectedProperty] ?? "").trim();
    if (propertyValue && !looksLikeVectorPreview(propertyValue)) {
      return [
        record.displayName,
        record.objectId,
        `${selectedProperty}: ${propertyValue}`
      ].filter(Boolean).join("\n");
    }
    const readableText = semanticReadableRecordText(record, selectedProperty);
    if (readableText.trim()) return readableText;
  }
  return semanticReadableRecordText(record);
}

function semanticReadableRecordText(record: PlatformObjectRecord, excludedPropertyId?: string): string {
  return [
    record.displayName,
    record.objectId,
    ...Object.entries(record.properties)
      .filter(([key, value]) => key !== excludedPropertyId && !looksLikeVectorPreview(String(value ?? "").trim()))
      .map(([key, value]) => `${key}: ${String(value ?? "")}`)
  ].filter(Boolean).join("\n");
}

function looksLikeVectorPreview(value: string): boolean {
  if (!value.trim()) return false;
  if (!/^\[\s*-?\d/.test(value.trim())) return false;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) && parsed.length > 0 && parsed.every((item) => typeof item === "number");
  } catch {
    return false;
  }
}

function semanticSearchVectorRecords(
  records: Array<{ record: PlatformObjectRecord; text: string; embedding: LogicEmbeddingResult; citation?: Record<string, string> }>,
  projectId: string,
  objectTypeId: string,
  tenantScope: PlatformTenantScope = {}
): PlatformVectorStoreRecord[] {
  const tenant = platformTenantScope(tenantScope);
  return records.map(({ record, text, embedding, citation }) => ({
    id: [
      tenant.organizationId,
      tenant.spaceId,
      projectId,
      objectTypeId,
      record.objectId
    ].map(safeVectorRecordIdSegment).join(":"),
    vector: embedding.embedding,
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId,
    projectId,
    resourceId: objectTypeId,
    resourceType: LOGIC_SEMANTIC_SEARCH_RESOURCE_TYPE,
    indexId: `logic-semantic:${objectTypeId}`,
    datasetId: `logic-semantic:${objectTypeId}`,
    documentId: record.objectId,
    chunkId: "object",
    text,
    metadata: {
      objectTypeId: record.objectTypeId,
      objectId: record.objectId,
      displayName: record.displayName,
      properties: record.properties,
      ...(citation ? { citation } : {})
    }
  }));
}

function semanticSearchMatchFromVectorResult(
  result: PlatformVectorStoreSearchResult,
  recordById: Map<string, PlatformObjectRecord>
): Record<string, unknown> {
  const metadata = isRecord(result.metadata) ? result.metadata : {};
  const objectId = typeof metadata.objectId === "string" ? metadata.objectId : result.documentId ?? result.id;
  const record = objectId ? recordById.get(objectId) : undefined;
  return {
    objectTypeId: record?.objectTypeId ?? metadata.objectTypeId,
    objectId,
    displayName: record?.displayName ?? metadata.displayName,
    score: result.score,
    properties: record?.properties ?? metadata.properties,
    citation: metadata.citation,
    text: result.text
  };
}

function safeVectorRecordIdSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_.:-]/g, "_") || "unknown";
}


function tenantBoundLogicRequest(
  request: LogicFunctionRunRequest,
  runtime: Pick<SemanticSearchExecutionRuntime, "tenant">
): LogicFunctionRunRequest {
  if (!runtime.tenant) return request;
  return { ...request, organizationId: runtime.tenant.organizationId, spaceId: runtime.tenant.spaceId };
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  const reason = signal.reason;
  throw reason instanceof Error ? reason : new Error("logic execution aborted");
}
