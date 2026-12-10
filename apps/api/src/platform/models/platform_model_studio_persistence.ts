import type {
  ModelStudioModelRecord,
  ModelStudioTrainingJobRecord
} from "#shared";
import type { PlatformProjectContextFilters } from "../projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export type PlatformModelStudioPersistenceFilters = PlatformProjectContextFilters & PlatformTenantScope;

export interface PlatformModelStudioCursor {
  updatedAt: string;
  id: string;
}

export interface PlatformModelStudioPageOptions extends PlatformModelStudioPersistenceFilters {
  limit?: number;
  cursor?: PlatformModelStudioCursor;
}

export interface PlatformModelStudioModelPage {
  models: ModelStudioModelRecord[];
  nextCursor?: PlatformModelStudioCursor;
}

export interface PlatformModelStudioTrainingJobPage {
  trainingJobs: ModelStudioTrainingJobRecord[];
  nextCursor?: PlatformModelStudioCursor;
}

export interface ModelStudioModelUpsertOperation extends PlatformTenantScope {
  kind: "model-studio.model.upsert";
  namespace: string;
  model: ModelStudioModelRecord;
}

export interface ModelStudioTrainingJobUpsertOperation extends PlatformTenantScope {
  kind: "model-studio.training-job.upsert";
  namespace: string;
  trainingJob: ModelStudioTrainingJobRecord;
}

export interface PlatformModelStudioPersistence {
  getModel(
    namespace: string,
    modelId: string,
    tenant?: PlatformTenantScope
  ): Promise<ModelStudioModelRecord | null>;
  listModels(
    namespace: string,
    limit?: number,
    filters?: PlatformModelStudioPersistenceFilters
  ): Promise<ModelStudioModelRecord[]>;
  listModelsPage(
    namespace: string,
    options?: PlatformModelStudioPageOptions
  ): Promise<PlatformModelStudioModelPage>;
  getTrainingJob(
    namespace: string,
    jobId: string,
    tenant?: PlatformTenantScope
  ): Promise<ModelStudioTrainingJobRecord | null>;
  listTrainingJobs(
    namespace: string,
    limit?: number,
    filters?: PlatformModelStudioPersistenceFilters
  ): Promise<ModelStudioTrainingJobRecord[]>;
  listTrainingJobsPage(
    namespace: string,
    options?: PlatformModelStudioPageOptions
  ): Promise<PlatformModelStudioTrainingJobPage>;
}
