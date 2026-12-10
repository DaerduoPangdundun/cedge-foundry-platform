import { createHash, randomUUID } from "node:crypto";
import type {
  ActionFunctionOntologyEdit,
  ActionFunctionOntologyEditPlan
} from "#shared/actions";
import type {
  LogicEvalOntologyOverlayAudit,
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicRunProblem
} from "#shared/logic";
import type {
  PlatformObjectAggregationRequest,
  PlatformObjectLinkTraversalRequest,
  PlatformObjectLinkTraversalResponse,
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type { PlatformObjectService } from "../../../core/runtime/platform_runtime_services.js";
import {
  aggregatePlatformObjectRecords,
  queryPlatformObjectRecords
} from "../../objects/query/platform_object_query.js";

const MAX_ONTOLOGY_EDITS = 1_000;
const MAX_BASE_OBJECTS_PER_TYPE = 10_000;
const BASE_QUERY_PAGE_SIZE = 1_000;

type ObjectChange = PlatformObjectRecord | null;

export interface LogicEvalOntologyOverlayRuntime {
  /** Read-only Object service view backed by the current case transaction. */
  objects: PlatformObjectService;
  /** Atomically stages a Function's immutable edit plan into this case only. */
  stageRun(run: LogicFunctionRunRecord): Promise<LogicFunctionRunRecord>;
  audit(): LogicEvalOntologyOverlayAudit;
}

/**
 * Creates one isolated, in-memory Ontology transaction for one Eval
 * case/iteration. The proxy deliberately exposes no write implementation and
 * never forwards an edit to the durable Object or Action services.
 */
export function createLogicEvalOntologyOverlay(options: {
  base: PlatformObjectService;
  functionsById: Map<string, LogicFunctionDefinition>;
  access: PlatformObjectSetAccessRequest;
  projectId: string;
  now?: () => Date;
}): LogicEvalOntologyOverlayRuntime {
  const transactionId = randomUUID();
  const objectChanges = new Map<string, ObjectChange>();
  const linkChanges = new Map<string, boolean>();
  const baselineRecords = new Map<string, PlatformObjectRecord>();
  const baselineQueries = new Map<string, Promise<PlatformObjectRecord[]>>();
  const stagedRunIds = new Set<string>();
  const stagedPlanDigests = new Set<string>();
  const counts = {
    stagedEdits: 0,
    createdObjects: 0,
    updatedObjects: 0,
    deletedObjects: 0,
    createdLinks: 0,
    deletedLinks: 0
  };
  const now = options.now ?? (() => new Date());

  const audit = (): LogicEvalOntologyOverlayAudit => ({
    transactionId,
    ...counts,
    persistence: "discarded"
  });

  const resolveCurrentObject = async (
    changes: Map<string, ObjectChange>,
    objectTypeId: string,
    objectId: string
  ): Promise<PlatformObjectRecord | null> => {
    const key = objectKey(objectTypeId, objectId);
    if (changes.has(key)) return cloneRecord(changes.get(key) ?? null);
    const baseline = baselineRecords.get(key);
    if (baseline) return cloneRecord(baseline);
    const record = await options.base.get(
      objectTypeId,
      objectId,
      options.access,
      { scope: "project" }
    );
    if (!record) return null;
    if (record.objectTypeId !== objectTypeId || record.objectId !== objectId) {
      throw new Error("Ontology object service returned a mismatched identity.");
    }
    const cloned = cloneRecord(record)!;
    baselineRecords.set(key, cloned);
    return cloneRecord(cloned);
  };

  const loadBaselineRecords = async (
    objectTypeId: string,
    request: Pick<PlatformObjectQueryRequest, "projectId" | "resourceId" | "resourceType" | "scope">,
    access: PlatformObjectSetAccessRequest | undefined
  ): Promise<PlatformObjectRecord[]> => {
    const effectiveAccess = access ?? options.access;
    const cacheKey = JSON.stringify([
      objectTypeId,
      request.projectId ?? options.projectId,
      request.resourceId ?? "",
      request.resourceType ?? "",
      request.scope ?? "project",
      effectiveAccess.principal?.id ?? ""
    ]);
    let pending = baselineQueries.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        const records: PlatformObjectRecord[] = [];
        const identities = new Set<string>();
        const cursors = new Set<string>();
        let cursor: string | undefined;
        while (records.length < MAX_BASE_OBJECTS_PER_TYPE) {
          const response = await options.base.query({
            objectTypeId,
            projectId: request.projectId ?? options.projectId,
            ...(request.resourceId ? { resourceId: request.resourceId } : {}),
            ...(request.resourceType ? { resourceType: request.resourceType } : {}),
            scope: request.scope ?? "project",
            limit: Math.min(BASE_QUERY_PAGE_SIZE, MAX_BASE_OBJECTS_PER_TYPE - records.length),
            ...(cursor ? { cursor } : {})
          }, effectiveAccess, { maximumResponseRecords: BASE_QUERY_PAGE_SIZE });
          for (const record of response.items) {
            if (record.objectTypeId !== objectTypeId) {
              throw new Error("Ontology overlay baseline returned an object outside the requested type.");
            }
            const key = objectKey(record.objectTypeId, record.objectId);
            if (identities.has(key)) {
              throw new Error("Ontology overlay baseline pagination repeated an object identity.");
            }
            identities.add(key);
            const cloned = cloneRecord(record)!;
            records.push(cloned);
            if (!baselineRecords.has(key)) baselineRecords.set(key, cloned);
          }
          if (response.page.nextCursor === null) {
            if (response.total > records.length) {
              throw new Error("Ontology overlay baseline query returned an incomplete result.");
            }
            return records;
          }
          const nextCursor = response.page.nextCursor?.trim();
          if (!nextCursor || nextCursor === cursor || cursors.has(nextCursor) || response.items.length === 0) {
            throw new Error("Ontology overlay baseline pagination did not advance.");
          }
          cursors.add(nextCursor);
          cursor = nextCursor;
        }
        throw new Error(`Ontology overlay exceeds the ${MAX_BASE_OBJECTS_PER_TYPE} object per-type boundary.`);
      })();
      baselineQueries.set(cacheKey, pending);
    }
    return (await pending).map((record) => cloneRecord(record)!);
  };

  const mergedRecords = async (
    objectTypeId: string,
    request: Pick<PlatformObjectQueryRequest, "projectId" | "resourceId" | "resourceType" | "scope">,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectRecord[]> => {
    const merged = new Map((await loadBaselineRecords(objectTypeId, request, access)).map((record) => [
      objectKey(record.objectTypeId, record.objectId),
      record
    ]));
    for (const [key, change] of objectChanges) {
      if (!key.startsWith(`${objectTypeId}\u0000`)) continue;
      if (change) merged.set(key, cloneRecord(change)!);
      else merged.delete(key);
    }
    return [...merged.values()].sort((left, right) => left.objectId.localeCompare(right.objectId));
  };

  const query = async (
    request: PlatformObjectQueryRequest,
    access?: PlatformObjectSetAccessRequest,
    readOptions?: Parameters<PlatformObjectService["query"]>[2]
  ): Promise<PlatformObjectQueryResponse> => {
    if (!request.objectTypeId) {
      throw new Error("Ontology Eval overlay queries require an explicit objectTypeId.");
    }
    const records = await mergedRecords(request.objectTypeId, request, access);
    return queryPlatformObjectRecords(records, {
      ...request,
      projectId: undefined,
      resourceId: undefined,
      scope: "all"
    }, readOptions?.maximumResponseRecords ?? BASE_QUERY_PAGE_SIZE);
  };

  const get = async (
    objectTypeId: string,
    objectId: string,
    _access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectRecord | null> => resolveCurrentObject(objectChanges, objectTypeId, objectId);

  const aggregate = async (
    request: PlatformObjectAggregationRequest,
    access?: PlatformObjectSetAccessRequest
  ) => aggregatePlatformObjectRecords(
    await mergedRecords(request.objectTypeId, request, access),
    { ...request, projectId: undefined, resourceId: undefined, scope: "all" }
  );

  const traverse = async (
    request: PlatformObjectLinkTraversalRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectLinkTraversalResponse> => {
    const source = await resolveCurrentObject(objectChanges, request.objectTypeId, request.objectId);
    if (!source) return emptyTraversal(request);
    const baseline = await options.base.traverse({
      ...request,
      projectId: request.projectId ?? options.projectId
    }, access ?? options.access);
    const direction = request.direction ?? "outgoing";
    const linked = new Map<string, PlatformObjectRecord>();
    for (const record of baseline.records) {
      const current = await resolveCurrentObject(objectChanges, record.objectTypeId, record.objectId);
      if (current) linked.set(objectKey(current.objectTypeId, current.objectId), current);
    }
    for (const [key, present] of linkChanges) {
      const link = parseLinkKey(key);
      if (!link || link.linkTypeId !== request.linkTypeId) continue;
      const matches = direction === "outgoing"
        ? link.source.objectTypeId === request.objectTypeId && link.source.objectId === request.objectId
        : link.target.objectTypeId === request.objectTypeId && link.target.objectId === request.objectId;
      if (!matches) continue;
      const opposite = direction === "outgoing" ? link.target : link.source;
      const oppositeKey = objectKey(opposite.objectTypeId, opposite.objectId);
      if (!present) {
        linked.delete(oppositeKey);
        continue;
      }
      const record = await resolveCurrentObject(objectChanges, opposite.objectTypeId, opposite.objectId);
      if (record) linked.set(oppositeKey, record);
    }
    const allRecords = [...linked.values()];
    const limit = Math.max(1, Math.min(request.limit ?? 25, 5_000));
    const records = allRecords.slice(0, limit).map((record) => cloneRecord(record)!);
    const projectedSource = cloneRecord(source)!;
    if (direction === "outgoing") {
      projectedSource.links = {
        ...(projectedSource.links ?? {}),
        [request.linkTypeId]: allRecords.map((record) => record.objectId)
      };
    }
    return {
      ok: true,
      kind: "object_link_traversal",
      generatedAt: now().toISOString(),
      source: projectedSource,
      linkTypeId: request.linkTypeId,
      direction,
      total: allRecords.length,
      objectIds: records.map((record) => record.objectId),
      missingObjectIds: baseline.missingObjectIds.filter((objectId) =>
        !records.some((record) => record.objectId === objectId)
      ),
      records
    };
  };

  const objects = new Proxy(options.base, {
    get(target, property, receiver) {
      if (property === "query") return query;
      if (property === "get") return get;
      if (property === "aggregate") return aggregate;
      if (property === "traverse") return traverse;
      const value = Reflect.get(target, property, receiver) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    }
  }) as PlatformObjectService;

  const stageRun = async (run: LogicFunctionRunRecord): Promise<LogicFunctionRunRecord> => {
    if (stagedRunIds.has(run.runId)) return runWithOverlayAudit(run, audit());
    stagedRunIds.add(run.runId);
    const rawPlan = run.outputs.ontologyEditPlan;
    if (rawPlan === undefined) return runWithOverlayAudit(run, audit());
    const parsed = parseOntologyEditPlan(rawPlan);
    if (!parsed.plan) return failedOverlayRun(run, parsed.blockers, audit());
    const digest = createHash("sha256").update(JSON.stringify(parsed.plan)).digest("hex");
    if (stagedPlanDigests.has(digest)) return runWithOverlayAudit(run, audit());
    const definition = options.functionsById.get(run.functionId);
    if (!definition) {
      return failedOverlayRun(run, ["Ontology edit plan originated from an unknown Function."], audit());
    }
    const allowedObjectTypes = new Set(definition.ontologyBinding?.objectTypeIds ?? []);
    const allowedLinkTypes = new Set(definition.ontologyBinding?.linkTypeIds ?? []);
    const blockers = editBindingBlockers(parsed.plan, allowedObjectTypes, allowedLinkTypes);
    if (blockers.length) return failedOverlayRun(run, blockers, audit());

    const nextObjects = cloneObjectChanges(objectChanges);
    const nextLinks = new Map(linkChanges);
    try {
      for (const edit of parsed.plan.edits) {
        await stageEdit(edit, nextObjects, nextLinks, resolveCurrentObject, now);
      }
    } catch (error) {
      return failedOverlayRun(run, [error instanceof Error ? error.message : String(error)], audit());
    }
    objectChanges.clear();
    for (const [key, value] of nextObjects) objectChanges.set(key, cloneRecord(value));
    linkChanges.clear();
    for (const [key, value] of nextLinks) linkChanges.set(key, value);
    stagedPlanDigests.add(digest);
    for (const edit of parsed.plan.edits) incrementCounts(counts, edit);
    return runWithOverlayAudit(run, audit());
  };

  return { objects, stageRun, audit };
}

async function stageEdit(
  edit: ActionFunctionOntologyEdit,
  objects: Map<string, ObjectChange>,
  links: Map<string, boolean>,
  resolve: (
    changes: Map<string, ObjectChange>,
    objectTypeId: string,
    objectId: string
  ) => Promise<PlatformObjectRecord | null>,
  now: () => Date
): Promise<void> {
  if ("linkTypeId" in edit) {
    const [source, target] = await Promise.all([
      resolve(objects, edit.source.objectTypeId, edit.source.objectId),
      resolve(objects, edit.target.objectTypeId, edit.target.objectId)
    ]);
    if (!source || !target) {
      throw new Error(`Ontology link edit '${edit.id}' requires both authorized endpoints to exist.`);
    }
    links.set(linkKey(edit.linkTypeId, edit.source, edit.target), edit.kind === "create_link");
    return;
  }
  const key = objectKey(edit.objectTypeId, edit.objectId);
  const current = await resolve(objects, edit.objectTypeId, edit.objectId);
  if (edit.kind === "create_object") {
    if (current) throw new Error(`Ontology create edit '${edit.id}' targets an existing object.`);
    objects.set(key, {
      objectTypeId: edit.objectTypeId,
      objectId: edit.objectId,
      properties: structuredClone(edit.properties),
      updatedAt: now().toISOString()
    });
    return;
  }
  if (!current) {
    throw new Error(`Ontology ${edit.kind === "update_object" ? "update" : "delete"} edit '${edit.id}' requires an authorized existing object.`);
  }
  if (edit.kind === "delete_object") {
    objects.set(key, null);
    return;
  }
  objects.set(key, {
    ...current,
    properties: { ...current.properties, ...structuredClone(edit.properties) },
    updatedAt: now().toISOString()
  });
}

function parseOntologyEditPlan(value: unknown): { plan?: ActionFunctionOntologyEditPlan; blockers: string[] } {
  if (!recordValue(value) || value.version !== "1" || !Array.isArray(value.edits)) {
    return { blockers: ["Function output ontologyEditPlan must use version '1' with an edits array."] };
  }
  if (!value.edits.length || value.edits.length > MAX_ONTOLOGY_EDITS) {
    return { blockers: [`Function ontologyEditPlan must contain between 1 and ${MAX_ONTOLOGY_EDITS} edits.`] };
  }
  const blockers: string[] = [];
  const edits = value.edits.flatMap((candidate, index): ActionFunctionOntologyEdit[] => {
    if (!recordValue(candidate) || !stringValue(candidate.id) || !stringValue(candidate.kind)) {
      blockers.push(`Ontology edit ${index} requires id and kind.`);
      return [];
    }
    if (candidate.kind === "create_object" || candidate.kind === "update_object") {
      if (!stringValue(candidate.objectTypeId) || !stringValue(candidate.objectId) || !recordValue(candidate.properties)) {
        blockers.push(`Ontology edit '${candidate.id}' requires objectTypeId, objectId, and properties.`);
        return [];
      }
    } else if (candidate.kind === "delete_object") {
      if (!stringValue(candidate.objectTypeId) || !stringValue(candidate.objectId)) {
        blockers.push(`Ontology edit '${candidate.id}' requires objectTypeId and objectId.`);
        return [];
      }
    } else if (candidate.kind === "create_link" || candidate.kind === "delete_link") {
      if (!stringValue(candidate.linkTypeId) || !objectReference(candidate.source) || !objectReference(candidate.target)) {
        blockers.push(`Ontology link edit '${candidate.id}' requires linkTypeId and source/target identities.`);
        return [];
      }
    } else {
      blockers.push(`Ontology edit '${candidate.id}' has unsupported kind '${candidate.kind}'.`);
      return [];
    }
    return [structuredClone(candidate) as ActionFunctionOntologyEdit];
  });
  if (new Set(edits.map((edit) => edit.id)).size !== edits.length) {
    blockers.push("Ontology edit IDs must be unique within a plan.");
  }
  return blockers.length ? { blockers } : { plan: { version: "1", edits }, blockers: [] };
}

function editBindingBlockers(
  plan: ActionFunctionOntologyEditPlan,
  objectTypes: Set<string>,
  linkTypes: Set<string>
): string[] {
  return plan.edits.flatMap((edit) => {
    const blockers: string[] = [];
    const types = "objectTypeId" in edit
      ? [edit.objectTypeId]
      : [edit.source.objectTypeId, edit.target.objectTypeId];
    for (const objectTypeId of types) {
      if (!objectTypes.has(objectTypeId)) {
        blockers.push(`Ontology edit '${edit.id}' targets unbound object type '${objectTypeId}'.`);
      }
    }
    if ("linkTypeId" in edit && !linkTypes.has(edit.linkTypeId)) {
      blockers.push(`Ontology edit '${edit.id}' targets unbound link type '${edit.linkTypeId}'.`);
    }
    return blockers;
  });
}

function failedOverlayRun(
  run: LogicFunctionRunRecord,
  blockers: string[],
  overlay: LogicEvalOntologyOverlayAudit
): LogicFunctionRunRecord {
  const problems = blockers.map((message, index) => ({
    id: `${run.runId}.eval-ontology-overlay-${index + 1}`,
    severity: "error",
    code: "logic_eval_ontology_overlay_rejected",
    message,
    audience: "operator"
  } satisfies LogicRunProblem));
  return {
    ...run,
    status: "failed",
    outputs: {},
    problems: [...run.problems, ...problems],
    audit: { ...run.audit, ontologyOverlay: overlay }
  };
}

function runWithOverlayAudit(
  run: LogicFunctionRunRecord,
  overlay: LogicEvalOntologyOverlayAudit
): LogicFunctionRunRecord {
  return { ...run, audit: { ...run.audit, ontologyOverlay: overlay } };
}

function incrementCounts(
  counts: Omit<LogicEvalOntologyOverlayAudit, "transactionId" | "persistence">,
  edit: ActionFunctionOntologyEdit
): void {
  counts.stagedEdits += 1;
  if (edit.kind === "create_object") counts.createdObjects += 1;
  if (edit.kind === "update_object") counts.updatedObjects += 1;
  if (edit.kind === "delete_object") counts.deletedObjects += 1;
  if (edit.kind === "create_link") counts.createdLinks += 1;
  if (edit.kind === "delete_link") counts.deletedLinks += 1;
}

function cloneObjectChanges(changes: Map<string, ObjectChange>): Map<string, ObjectChange> {
  return new Map([...changes].map(([key, value]) => [key, cloneRecord(value)]));
}

function cloneRecord(record: PlatformObjectRecord | null): PlatformObjectRecord | null {
  return record ? structuredClone(record) : null;
}

function objectKey(objectTypeId: string, objectId: string): string {
  return `${objectTypeId}\u0000${objectId}`;
}

function linkKey(
  linkTypeId: string,
  source: { objectTypeId: string; objectId: string },
  target: { objectTypeId: string; objectId: string }
): string {
  return JSON.stringify([linkTypeId, source.objectTypeId, source.objectId, target.objectTypeId, target.objectId]);
}

function parseLinkKey(value: string): {
  linkTypeId: string;
  source: { objectTypeId: string; objectId: string };
  target: { objectTypeId: string; objectId: string };
} | null {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== 5 || parsed.some((item) => typeof item !== "string")) return null;
    return {
      linkTypeId: parsed[0]!,
      source: { objectTypeId: parsed[1]!, objectId: parsed[2]! },
      target: { objectTypeId: parsed[3]!, objectId: parsed[4]! }
    };
  } catch {
    return null;
  }
}

function emptyTraversal(request: PlatformObjectLinkTraversalRequest): PlatformObjectLinkTraversalResponse {
  return {
    ok: true,
    kind: "object_link_traversal",
    generatedAt: new Date().toISOString(),
    source: null,
    linkTypeId: request.linkTypeId,
    direction: request.direction ?? "outgoing",
    total: 0,
    objectIds: [],
    missingObjectIds: [],
    records: []
  };
}

function recordValue(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim());
}

function objectReference(value: unknown): value is { objectTypeId: string; objectId: string } {
  return recordValue(value) && stringValue(value.objectTypeId) && stringValue(value.objectId);
}
