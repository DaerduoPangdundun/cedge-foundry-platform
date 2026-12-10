import type { WorkflowDefinition } from "./workflow_definition.js";
import type { PostgresWorkflowCatalog, WorkflowCatalogScope, WorkflowCatalogCursor } from "./workflow_catalog_persistence.js";
import { WorkflowCatalogError } from "./workflow_catalog_persistence.js";
import { validateWorkflowDefinition } from "./workflow_definition_validation.js";

export type WorkflowCatalogPersistence = Pick<PostgresWorkflowCatalog, "getDraft" | "saveDraft" | "getVersion" | "publish" | "listDrafts">;
export type WorkflowProjectScope = Omit<WorkflowCatalogScope, "namespace">;

/** Trusted callers authorize project read/write access; namespace never comes from a client. */
export class WorkflowCatalogService {
  constructor(private readonly store: WorkflowCatalogPersistence, private readonly namespace: string) {}
  private scope(scope: WorkflowProjectScope): WorkflowCatalogScope { return { ...scope, namespace: this.namespace }; }
  list(scope: WorkflowProjectScope, limit: number, cursor?: WorkflowCatalogCursor) { return this.store.listDrafts(this.scope(scope), limit, cursor); }
  getDraft(scope: WorkflowProjectScope, id: string) { return this.store.getDraft(this.scope(scope), id); }
  getVersion(scope: WorkflowProjectScope, id: string, version: number) { return this.store.getVersion(this.scope(scope), id, version); }
  save(scope: WorkflowProjectScope, id: string, actor: string, expectedRevision: number | null, definition: unknown) {
    if (!definition || typeof definition !== "object" || (definition as { id?: unknown }).id !== id || (definition as { projectId?: unknown }).projectId !== scope.projectId) throw new WorkflowCatalogError("invalid_definition", 400);
    return this.store.saveDraft(this.scope(scope), actor, expectedRevision, definition);
  }
  async publish(scope: WorkflowProjectScope, id: string, actor: string, expectedRevision: number, authorizeDefinition: (definition: WorkflowDefinition) => Promise<void>) {
    const draft = await this.getDraft(scope, id);
    if (!draft) throw new WorkflowCatalogError("not_found", 404);
    if (draft.revision !== expectedRevision) throw new WorkflowCatalogError("revision_conflict", 409);
    const validated = validateWorkflowDefinition(draft.definition);
    if (!validated.definition || validated.definition.id !== id || validated.definition.projectId !== scope.projectId) throw new WorkflowCatalogError("invalid_definition", 400);
    if (typeof authorizeDefinition !== "function") throw new Error("workflow publication dependency authorization is required");
    await authorizeDefinition(validated.definition);
    // The repository checks the revision again under a row lock after the
    // asynchronous authorization checks. A concurrent edit cannot be published.
    return this.store.publish(this.scope(scope), id, actor, expectedRevision);
  }
}
