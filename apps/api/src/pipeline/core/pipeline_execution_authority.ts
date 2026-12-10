import type { PipelineWorkspaceState } from "#shared/pipeline";
import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformOperationContext } from "../../platform/operations/platform_operation_registry.js";
import { PlatformOperationError } from "../../platform/operations/platform_operation_registry.js";
import { platformOperationAuthorityDigest, resolvePlatformOperationProjectAuthority } from "../../platform/operations/platform_operation_project_authority.js";
import { pipelineInputBranchResolution } from "../versioning/version_control.js";
import { pipelineNodeUpstreamSyncIds, pipelineLocalUploadNodeParts } from "../deployment/pipeline_dependencies.js";
import { resolveDataConnectionSourceResourceAuthority } from "../../data_connection/scope/source_resource_authority.js";
import { scopeDataConnectionRegistry } from "../../data_connection/scope/scope.js";
export interface PipelineDomainServices {
    pipeline(): PlatformRuntimeServices["pipeline"];
    projects(): PlatformRuntimeServices["projects"];
    auth(): PlatformAuthService | undefined;
    dataConnection(): PlatformRuntimeServices["dataConnection"];
    tools?(): PlatformRuntimeServices["tools"];
}
export interface PipelineExecutionPin {
    branchName: string;
    headRevisionId: string;
    workspaceSha256: string;
    sourceAuthoritySha256: string;
}
const fencedPipelineServices = new WeakSet<object>();
/** Native service registration is a trusted composition capability, absent from every public schema. */
export function registerPipelineExecutionFence<T extends object>(service: T): T { fencedPipelineServices.add(service); return service; }
export function hasPipelineExecutionFence(service: object): boolean { return fencedPipelineServices.has(service); }
export const pipelineHash = platformOperationAuthorityDigest;
export function pipelineWorkspaceDefinition(workspace: PipelineWorkspaceState): PipelineWorkspaceState {
    const result = structuredClone(workspace);
    delete result.deployment;
    delete result.layout.localDeploymentStatus;
    return result;
}
export function pipelineWorkspaceSha256(workspace: PipelineWorkspaceState): string { return pipelineHash(pipelineWorkspaceDefinition(workspace)); }
export function pipelineError(message = "Pipeline or its current authorized dependencies are unavailable.", status = 404) { return new PlatformOperationError("pipeline_unavailable", message, status); }
export async function resolvePipelineExecutionAuthority(services: PipelineDomainServices, context: PlatformOperationContext, requested: Partial<PipelineExecutionPin> = {}, options: {
    write?: boolean;
    requireHead?: boolean;
} = {}) {
    const authority = await resolvePipelineProjectAuthority(services, context, Boolean(options.write));
    const pipeline = services.pipeline(), connection = services.dataConnection();
    if (!pipeline || !connection)
        throw pipelineError("Pipeline runtime is unavailable.", 503);
    const filters = {
        ...authority.projectAccess, projectId: authority.project!.projectId, resourceId: authority.resource!.resourceId, resourceType: "data-pipeline"
    };
    const versionControl = await pipeline.versionControl(filters);
    const branch = versionControl.state.branches.find(branch => branch.name === (requested.branchName ?? "main") && branch.status === "active");
    if (!branch)
        throw pipelineError();
    const revisionId = requested.headRevisionId ?? branch.headRevisionId;
    if (options.requireHead && revisionId !== branch.headRevisionId)
        throw pipelineError("Pipeline branch changed before build; select its current immutable revision.", 409);
    const revisions = versionControl.state.revisions.filter(revision => revision.revisionId === revisionId);
    if (revisions.length !== 1)
        throw pipelineError();
    const workspace = structuredClone(revisions[0].workspace);
    if (workspace.projectBinding.projectId !== filters.projectId || workspace.projectBinding.resourceId !== filters.resourceId)
        throw pipelineError();
    const workspaceSha256 = pipelineWorkspaceSha256(workspace);
    if (requested.workspaceSha256 && requested.workspaceSha256 !== workspaceSha256)
        throw pipelineError("Pipeline revision content changed.", 409);
    const sourceIds = new Set<string>(), syncIds = new Set<string>();
    const inputBranches = pipelineInputBranchResolution(versionControl.state, branch.name);
    const scope = {
        ...authority.projectAccess, ...inputBranches, projectId: filters.projectId, sourceAccessMode: "read" as const, resourceId: undefined, resourceType: undefined
    };
    const catalog = scopeDataConnectionRegistry(await connection.registry(scope), scope);
    // The native graph uses every visible source/sync when no explicit binding is present.
    if (!workspace.dataConnectionInputs?.length) {
        catalog.sources.forEach(source => sourceIds.add(source.id));
        catalog.syncs.forEach(sync => syncIds.add(sync.id));
    }
    for (const binding of workspace.dataConnectionInputs ?? []) {
        sourceIds.add(binding.sourceId);
        binding.syncIds.forEach(id => syncIds.add(id));
    }
    for (const output of workspace.localOutputs)
        pipelineNodeUpstreamSyncIds(workspace, output.sourceNodeId).forEach(id => syncIds.add(id));
    // Fail closed for historical/future node representations, including nested sourceRef and legacy includedSyncIds.
    function references(value: unknown, key = "") {
        if (typeof value === "string") {
            if (["sourceId", "sourceIds"].includes(key))
                sourceIds.add(value);
            if (["syncId", "syncIds", "includedSyncIds"].includes(key))
                syncIds.add(value);
            if (["sourceNodeId", "leftNodeId", "rightNodeId", "inputNodeIds", "sourceRef"].includes(key)) {
                if (value.startsWith("sync:"))
                    syncIds.add(value.slice(5));
                else if (value.startsWith("source:"))
                    sourceIds.add(value.slice(7));
                else
                    pipelineNodeUpstreamSyncIds(workspace, value).forEach(id => syncIds.add(id));
            }
            return;
        }
        if (Array.isArray(value)) {
            for (const item of value)
                references(item, key);
            return;
        }
        if (value && typeof value === "object")
            for (const [name, item] of Object.entries(value))
                references(item, name);
    }
    references(pipelineWorkspaceDefinition(workspace));
    for (const id of syncIds) {
        const sync = catalog.syncs.find(sync => sync.id === id);
        if (!sync)
            throw pipelineError("A Pipeline sync dependency is no longer authorized.", 403);
        sourceIds.add(sync.sourceId);
    }
    const sources = [...sourceIds].sort().map(id => {
        const source = catalog.sources.find(source => source.id === id);
        if (!source)
            throw pipelineError("A Pipeline source dependency is no longer authorized.", 403);
        return source;
    });
    const projects = services.projects();
    if (!projects?.getResource)
        throw pipelineError("Current Pipeline dependency resource authority is unavailable.", 503);
    const sourceProofs: Array<{
        id: string;
        revision: string;
    }> = [];
    for (const source of sources) {
        const proof = await resolveDataConnectionSourceResourceAuthority({
            source, scope, projects, projectAccess: authority.projectAccess
        });
        if (!proof)
            throw pipelineError("A physical Pipeline Source resource is no longer authorized.", 403);
        sourceProofs.push({
            id: source.id, revision: proof.revision
        });
        if (options.write && !await resolveDataConnectionSourceResourceAuthority({
            source, scope: {
                ...scope, sourceAccessMode: "operate"
            }, projects, projectAccess: authority.projectAccess
        }))
            throw pipelineError("Current source operate access is required to build.", 403);
    }
    // Native upload materialization reads real Project files, not only the inline preview.
    const uploadProofs: Array<{
        resourceId: string;
        revision: string;
    }> = [];
    const uploadResourceIds = new Set(workspace.localUploads.flatMap(upload => [upload.resourceId, upload.sourceDataset?.resourceId,
        ...upload.files.map(file => file.datasetReference?.resourceId)].filter((id): id is string => Boolean(id))));
    function uploadReferences(value: unknown) {
        if (typeof value === "string") {
            const node = pipelineLocalUploadNodeParts(value);
            if (node)
                uploadResourceIds.add(node.resourceId);
        }
        else if (Array.isArray(value))
            value.forEach(uploadReferences);
        else if (value && typeof value === "object")
            Object.values(value).forEach(uploadReferences);
    }
    uploadReferences(workspace);
    for (const resourceId of [...uploadResourceIds].sort()) {
        const resource = (await projects.getResource(filters.projectId, resourceId, authority.projectAccess)).resource;
        if (!resource || resource.status !== "active")
            throw pipelineError("A Pipeline input Dataset is no longer authorized.", 403);
        const files = await projects.listResourceFiles(filters.projectId, resourceId, {
            ...authority.projectAccess, ...inputBranches
        });
        uploadProofs.push({
            resourceId, revision: pipelineHash({
                resource, files: files.items
            })
        });
    }
    const sourceAuthoritySha256 = pipelineHash({
        inputBranches, sources: sourceProofs, uploads: uploadProofs, syncs: [...syncIds].sort().map(id => catalog.syncs.find(sync => sync.id === id))
    });
    if (requested.sourceAuthoritySha256 && requested.sourceAuthoritySha256 !== sourceAuthoritySha256)
        throw pipelineError("Pipeline source authority or contract changed.", 409);
    const pin: PipelineExecutionPin = {
        branchName: branch.name, headRevisionId: revisionId, workspaceSha256, sourceAuthoritySha256
    };
    return {
        authority, pipeline, filters, inputBranches, versionControl, branch, workspace, sources, syncIds: [...syncIds], pin,
        fingerprint: pipelineHash({
            authority: authority.fingerprint, pin
        })
    };
}
export async function resolvePipelineProjectAuthority(services: PipelineDomainServices, context: PlatformOperationContext, write = false) {
    const authority = await resolvePlatformOperationProjectAuthority(services, context, {
        mode: write ? "write" : "read", requireResource: true, resourceTypes: ["data-pipeline"]
    });
    if (!["active", "draft"].includes(authority.resource!.status))
        throw pipelineError();
    return authority;
}
