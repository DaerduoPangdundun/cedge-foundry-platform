import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import { DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME } from "../../platform/projects/files/platform_project_resource_file_persistence.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { resolvePipelineExecutionAuthority } from "../core/pipeline_execution_authority.js";
import { pipelineLocalUploadNodeParts } from "../deployment/pipeline_dependencies.js";
import {
    pipelineOutputDatasetResourceId,
    pipelineOutputDatasetTransactionId
} from "../outputs/output_dataset_persistence.js";
import type { PipelineBuildDatasetResume } from "./pipeline_build_model.js";

type BuildAuthority = Awaited<ReturnType<typeof resolvePipelineExecutionAuthority>>;

/** Only the direct tabular Dataset plan has a repeatable input and exclusively receipt-backed output writes. */
async function committedDirectDatasets(
    authority: BuildAuthority, projects: PlatformProjectService | undefined, executionId: string
): Promise<string[] | null> {
    const readResource = projects?.getResource?.bind(projects);
    const readCommit = projects?.readPipelineDatasetOutputCommit?.bind(projects);
    const listBranches = projects?.listResourceFileBranches?.bind(projects);
    if (!readResource || !readCommit || !listBranches || !projects?.commitPipelineDatasetOutputFiles) return null;
    const { workspace, inputBranches } = authority;
    const outputs = workspace.localOutputs;
    if (outputs.length < 2 || outputs.length > 100 || new Set(outputs.map(output => output.id)).size !== outputs.length
        || authority.sources.length || authority.syncIds.length || workspace.dataConnectionInputs?.length
        || workspace.localTransforms.length || workspace.localJoins.length || workspace.localUnions?.length
        || workspace.ontologyLinkOutputs?.length || workspace.timeSeriesSyncOutputs?.length || workspace.geotemporalSeriesSyncOutputs?.length) return null;
    const binding = workspace.projectBinding;
    const branch = inputBranches.branchName;
    const plan = outputs.map(output => {
        const source = pipelineLocalUploadNodeParts(output.sourceNodeId);
        const upload = source && workspace.localUploads.find(candidate => candidate.resourceId === source.resourceId);
        const preview = source && upload?.files[source.fileIndex];
        const resourceId = pipelineOutputDatasetResourceId(binding, { targetId: output.id }, branch);
        const inputResourceId = preview?.datasetReference?.resourceId ?? upload?.resourceId;
        if (!inputResourceId || !preview || preview.kind !== "tabular" || output.preview.kind !== "tabular"
            || (output.preview.datasetReference?.resourceId && output.preview.datasetReference.resourceId !== inputResourceId)
            || output.ontologyOutput || output.mediaSetOutput || output.virtualTableOutput || output.processLogOutput
            || workspace.datasetOutputSettings?.[output.id]?.overwriteDataset) return null;
        return { outputId: output.id, resourceId, inputResourceId };
    });
    const destinations = new Set(plan.map(item => item?.resourceId));
    if (plan.some(item => !item || destinations.has(item.inputResourceId))) return null;
    const access = authority.authority.projectAccess;
    const verified = await mapWithConcurrency(plan, 4, async item => {
        const { outputId, resourceId } = item!;
        const transactionId = pipelineOutputDatasetTransactionId(binding, resourceId, outputId, branch, executionId);
        const [receipt, current] = await Promise.all([
            readCommit(binding.projectId, resourceId, transactionId, access),
            readResource(binding.projectId, resourceId, access).catch((error: unknown) => {
                if ((error as { status?: number })?.status === 404) return null;
                throw error;
            })
        ]);
        const resource = current?.resource;
        const output = resource?.metadata?.pipelineOutput as { executionId?: string; fileTransactionId?: string } | undefined;
        if (!receipt) return output?.executionId === executionId || output?.fileTransactionId === transactionId ? null : undefined;
        if (resource?.status !== "active" || resource.resourceType !== "dataset" || receipt.result.targetId !== outputId
            || output?.executionId !== executionId || output.fileTransactionId !== transactionId) return null;
        const { items: branches } = await listBranches(binding.projectId, resourceId, { ...access, limit: 500 });
        if (branches.find(branch => branch.branchName === DEFAULT_PROJECT_RESOURCE_FILE_BRANCH_NAME)?.transactionId !== transactionId)
            return null;
        if (receipt.previousTransactionId) {
            const { items } = await projects.listResourceFiles(binding.projectId, resourceId, {
                ...access, endTransactionId: receipt.previousTransactionId, limit: 1
            });
            if (!items.length) return null;
        }
        return outputId;
    });
    return verified.includes(null) ? null : verified.filter((id): id is string => typeof id === "string");
}

export async function verifyPipelineDatasetResume(
    authority: BuildAuthority, projects: PlatformProjectService | undefined, resume: PipelineBuildDatasetResume
): Promise<PipelineBuildDatasetResume | undefined> {
    if (authority.versionControl.resource.updatedAt !== resume.pipelineUpdatedAt) return undefined;
    const committedOutputIds = await committedDirectDatasets(authority, projects, resume.executionId);
    if (!committedOutputIds?.length || !resume.committedOutputIds.every(id => committedOutputIds.includes(id))) return undefined;
    return { ...resume, committedOutputIds };
}
