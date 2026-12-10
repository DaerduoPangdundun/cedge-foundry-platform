import type {PlatformProjectCreateRequest, PlatformProjectRecord} from '../platform_project_contract.js';
import {platformOperationAuthorityDigest as digest} from '../../operations/platform_operation_project_authority.js';
import {buildProjectRecord} from './platform_project_model.js';
import {PlatformProjectError} from './platform_project_errors.js';

interface ProjectCreationStorage {
  read(projectId: string): Promise<PlatformProjectRecord | null>;
  insert(project: PlatformProjectRecord): Promise<void>;
}

/** The existing project row CAS makes keyed creation retryable across processes. */
export async function createPlatformProjectRecord(request: PlatformProjectCreateRequest, storage: ProjectCreationStorage) {
  const project = buildProjectRecord(request);
  if (request.idempotencyKey === undefined) {
    await storage.insert(project);
    return project;
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(request.idempotencyKey)) {
    throw new PlatformProjectError('invalid project creation idempotency key', 400);
  }
  const fingerprint = digest({name:project.name, description:project.description, tags:project.tags,
    members:request.members, resourceReadAccess:request.resourceReadAccess,
    ontologyResourceAccess:request.ontologyResourceAccess, metadata:request.metadata});
  project.projectId = `project-${digest({actor:project.createdBy,key:request.idempotencyKey}).slice(0,32)}`;
  project.metadata = {...project.metadata, creationRequest:{fingerprint}};
  const existingResult = (existing: PlatformProjectRecord) => {
    const receipt = existing.metadata?.creationRequest as {fingerprint?: string} | undefined;
    if (existing.createdBy !== project.createdBy || receipt?.fingerprint !== fingerprint) {
      throw new PlatformProjectError('project creation key was already used with another request', 409);
    }
    return existing;
  };
  const existing = await storage.read(project.projectId);
  if (existing) return existingResult(existing);
  try {
    await storage.insert(project);
    return project;
  } catch (error) {
    if (error instanceof PlatformProjectError && error.status === 409) {
      const concurrent = await storage.read(project.projectId);
      if (concurrent) return existingResult(concurrent);
    }
    throw error;
  }
}
