import {pipelineExecuteOperation} from "./pipeline_execute_operation.js";
export {PIPELINE_EXECUTE_OPERATION} from "./pipeline_execute_contract.js";
import type { PlatformOperationContribution, PlatformOperationContext } from '../../platform/operations/platform_operation_registry.js';
import type { PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget } from '#shared/platform-operations';
import { PlatformOperationError } from '../../platform/operations/platform_operation_registry.js';
import { pipelineError, pipelineHash, resolvePipelineExecutionAuthority, resolvePipelineProjectAuthority, type PipelineDomainServices, type PipelineExecutionPin } from '../core/pipeline_execution_authority.js';
import type { PipelineBuildService, PipelineBuildSummary } from '../builds/pipeline_build_service.js';
import { PIPELINE_BUILD_PROVIDER } from '../builds/pipeline_build_model.js';
export interface PipelineOperationServices extends PipelineDomainServices {
    builds(): PipelineBuildService | undefined;
}
export const PIPELINE_OPERATION_OWNER = {
    kind: 'platform' as const, id: 'pipeline', version: '1.0.0'
};
export const PIPELINE_OPERATIONS = {
    workspace: 'platform.pipeline.workspace.inspect.v1', versions: 'platform.pipeline.versions.list.v1', graph: 'platform.pipeline.graph.inspect.v1',
    deployment: 'platform.pipeline.deployment.status.v1', builds: 'platform.pipeline.builds.list.v1', get: 'platform.pipeline.build.get.v1',
    result: 'platform.pipeline.build.result.read.v1', submit: 'platform.pipeline.build.submit.v1', retry: 'platform.pipeline.build.retry.v1', cancel: 'platform.pipeline.build.cancel.v1'
};
type Action = keyof typeof PIPELINE_OPERATIONS;
const string = {
    type: 'string', minLength: 1, maxLength: 256
}, digest = {
    type: 'string', pattern: '^[a-f0-9]{64}$'
};
const pinProperties = {
    branchName: string, headRevisionId: string, workspaceSha256: digest, sourceAuthoritySha256: digest
};
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
    type: 'object', properties, required, additionalProperties: false
});
const pinSchema = object(pinProperties);
const jobSchema = object({
    provider: {
        const: PIPELINE_BUILD_PROVIDER, type: 'string'
    }, jobId: string, status: {
        type: 'string', enum: ['queued', 'running', 'cancel_requested', 'completed', 'failed', 'interrupted', 'canceled']
    }, attempt: {
        type: 'integer', minimum: 1
    }, revision: {
        type: 'integer', minimum: 1
    }, pin: pinSchema, phase: {
        type: 'string', enum: ['queued', 'preparing', 'executing', 'finished']
    }, createdAt: string, updatedAt: string, executionId: {
        type: 'string'
    }, canCancel: {
        type: 'boolean'
    }, canRetry: {
        type: 'boolean'
    }, finishedAt: string, errorCode: string, cancellationRequestedAt: string, cancellationCompletedAt: string
}, ['provider', 'jobId', 'status', 'attempt', 'revision', 'pin', 'phase', 'createdAt', 'updatedAt', 'executionId', 'canCancel', 'canRetry']);
const jobRefKeys = ['provider', 'jobId', 'status', 'attempt', 'createdAt', 'updatedAt', 'cancellationRequestedAt', 'cancellationCompletedAt'];
const jobRefSchema = object(Object.fromEntries(Object.entries(jobSchema.properties).filter(([key]) => jobRefKeys.includes(key))), ['provider', 'jobId', 'status', 'attempt', 'createdAt', 'updatedAt']);
function publicBuild(build: PipelineBuildSummary) {
    return {
        job: Object.fromEntries(Object.entries(build).filter(([key]) => jobRefKeys.includes(key))) as unknown as import('#shared/platform-operations').PlatformOperationJobRef, build
    };
}
const jsonObject = {
    type: 'object', additionalProperties: true
};
const provider = 'platform.pipeline.revision.v1';
function inputSchema(action: Action) {
    const discover = ['workspace', 'versions'].includes(action);
    return object({
        ...pinProperties, ...(['get', 'result', 'retry', 'cancel'].includes(action) ? {
            jobId: string
        } : {}), ...(['retry', 'cancel'].includes(action) ? {
            expectedRevision: {
                type: 'integer', minimum: 1
            }
        } : {}), ...(action === 'submit' ? {
            idempotencyKey: {
                type: 'string', pattern: '^[A-Za-z0-9_-]{16,160}$'
            }
        } : {})
    }, [...(!discover ? Object.keys(pinProperties) : []), ...(['get', 'result', 'retry', 'cancel'].includes(action) ? ['jobId'] : []), ...(['retry', 'cancel'].includes(action) ? ['expectedRevision'] : []), ...(action === 'submit' ? ['idempotencyKey'] : [])]);
}
function outputSchema(action: Action) {
    const props: Record<string, unknown> = {
        authorityFingerprint: digest, pin: pinSchema
    };
    if (['submit', 'get', 'retry', 'cancel', 'result'].includes(action)) {
        props.job = jobRefSchema;
        props.build = jobSchema;
    }
    if (action === 'builds')
        props.jobs = {
            type: 'array', items: jobSchema, maxItems: 100
        };
    if (action === 'result')
        props.deployment = jsonObject;
    if (action === 'workspace')
        props.workspace = jsonObject;
    if (action === 'versions')
        props.versions = {
            type: 'array', items: jsonObject, maxItems: 200
        };
    if (action === 'graph')
        props.graph = jsonObject;
    if (action === 'deployment')
        props.deployment = {
            anyOf: [jsonObject, {
                    type: 'null'
                }]
        };
    return object(props);
}
async function guard<T>(work: () => Promise<T>): Promise<T> { try {
    return await work();
}
catch (error) {
    if (error instanceof PlatformOperationError)
        throw error;
    const status = (error as {
        status?: number;
    })?.status;
    throw pipelineError(undefined, typeof status === 'number' && status >= 400 && status <= 599 ? status : 503);
} }
export function pipelineOperationContributions(services: PipelineOperationServices): {
    owner: typeof PIPELINE_OPERATION_OWNER;
    operations: PlatformOperationContribution[];
} {
    const builds = () => { const service = services.builds(); if (!service)
        throw pipelineError('Pipeline build runtime is unavailable.', 503); return service; };
    async function prepare(action: Action, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
        if (action === 'cancel') {
            const authority = await resolvePipelineProjectAuthority(services, context, true);
            const job = await builds().get(context, input.jobId as string);
            const selected = Object.fromEntries(Object.keys(pinProperties).map(key => [key, input[key]]));
            if (pipelineHash(selected) !== pipelineHash(job.pin))
                throw pipelineError();
            return {
                authority, pin: job.pin, fingerprint: pipelineHash({
                    authority: authority.fingerprint, pin: job.pin
                })
            } as Awaited<ReturnType<typeof resolvePipelineExecutionAuthority>>;
        }
        return resolvePipelineExecutionAuthority(services, context, input as Partial<PipelineExecutionPin>, {
            write: ['submit', 'retry'].includes(action), requireHead: ['submit', 'retry'].includes(action)
        });
    }
    const operations = (Object.keys(PIPELINE_OPERATIONS) as Action[]).map((action): PlatformOperationContribution => {
        const mutation = ['submit', 'retry', 'cancel'].includes(action), admission = ['submit', 'retry'].includes(action);
        async function execute(input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
            const current = await prepare(action, input, context), base = {
                authorityFingerprint: current.fingerprint, pin: current.pin
            };
            if (action === 'submit')
                return {
                    ...base, ...publicBuild(await builds().submit(context, {
                        ...current.pin, idempotencyKey: input.idempotencyKey as string
                    }))
                };
            if (action === 'retry')
                return {
                    ...base, ...publicBuild(await builds().retry(context, input.jobId as string, input.expectedRevision as number))
                };
            if (action === 'cancel')
                return {
                    ...base, ...publicBuild(await builds().cancel(context, input.jobId as string, input.expectedRevision as number))
                };
            if (action === 'get' || action === 'result') {
                const job = await builds().get(context, input.jobId as string);
                if (pipelineHash(job.pin) !== pipelineHash(current.pin))
                    throw pipelineError();
                if (action === 'result') {
                    const result = await builds().result(context, job.jobId);
                    return {
                        ...base, ...publicBuild(result.job), deployment: result.deployment
                    };
                }
                return {
                    ...base, ...publicBuild(job)
                };
            }
            if (action === 'builds')
                return {
                    ...base, jobs: (await builds().list(context)).filter(job => pipelineHash(job.pin) === pipelineHash(current.pin))
                };
            if (action === 'workspace')
                return {
                    ...base, workspace: {
                        projectId: current.filters.projectId, resourceId: current.filters.resourceId, branchName: current.branch.name, localOutputs: current.workspace.localOutputs.map(({ id, targetName, sourceNodeId }) => ({
                            id, targetName, sourceNodeId
                        })), inputCount: current.sources.length, transformCount: current.workspace.localTransforms.length, joinCount: current.workspace.localJoins.length
                    }
                };
            if (action === 'versions')
                return {
                    ...base, versions: current.versionControl.state.revisions.slice(-200).reverse().map(({ revisionId, branchName, parentRevisionId, createdAt, createdBy, kind, workspace }) => ({
                        revisionId, branchName, parentRevisionId: parentRevisionId ?? null, createdAt, createdBy, kind, workspaceSha256: pipelineHash({
                            ...workspace, deployment: undefined, layout: {
                                ...workspace.layout, localDeploymentStatus: undefined
                            }
                        })
                    }))
                };
            if (action === 'deployment') {
                const record = current.branch.workspace.deployment;
                return {
                    ...base, deployment: record ? {
                        status: record.status, executionId: record.executionId ?? null, startedAt: record.startedAt ?? null, deployedAt: record.deployedAt ?? null, branchName: record.branchName ?? current.branch.name, artifacts: (record.artifacts ?? []).map(({ targetId, datasetResourceId, rowCount }) => ({
                            targetId, datasetResourceId: datasetResourceId ?? null, rowCount
                        }))
                    } : null
                };
            }
            const graph = await current.pipeline.graph({
                dataConnectionInputs: current.workspace.dataConnectionInputs, joins: current.workspace.localJoins, unions: current.workspace.localUnions, limit: 1
            }, { ...current.filters, ...current.inputBranches });
            return {
                ...base, graph: {
                    nodes: graph.nodes.map(node => ({
                        id: node.id, kind: node.kind, label: node.label
                    })), edges: graph.edges, summary: graph.summary, localOutputs: current.workspace.localOutputs.map(({ id, sourceNodeId, targetName }) => ({
                        id, sourceNodeId, targetName
                    }))
                }
            };
        }
        return {
            definition: {
                operationId: PIPELINE_OPERATIONS[action].replace(/\.v1$/, ''), apiName: PIPELINE_OPERATIONS[action], version: '1.0.0', owner: PIPELINE_OPERATION_OWNER, title: `Pipeline ${action}`, description: descriptions[action], effect: admission ? 'execute' : action === 'cancel' ? 'cancel' : 'read', execution: admission ? 'job' : 'sync', scope: 'project', resourceTypes: ['data-pipeline'], projectAccess: mutation ? 'write' : 'read', resultAccess: 'custom', requiredPermissions: [], allowedPrincipalSources: mutation ? ['verified_session'] : ['verified_session', 'api_key', 'mcp_oauth'], surfaces: mutation ? ['http', 'mcp'] : ['http', 'mcp', 'agent', 'workflow', 'application'], ...(mutation ? {
                    job: {
                        provider: PIPELINE_BUILD_PROVIDER, action: action as 'submit' | 'retry' | 'cancel'
                    }
                } : {
                    sdk: {
                        target: 'project_resource' as const, resourceStates: ['active', 'draft'] as Array<'active' | 'draft'>, authority: {
                            provider
                        }, requestPins: {
                            branchName: 'branchName', headRevisionId: 'headRevisionId', workspaceSha256: 'workspaceSha256', sourceAuthoritySha256: 'sourceAuthoritySha256'
                        }
                    }
                }), inputSchema: inputSchema(action), outputSchema: outputSchema(action)
            },
            isReady: () => Boolean(services.pipeline() && services.auth() && services.projects() && (!['builds', 'get', 'result', 'submit', 'retry', 'cancel'].includes(action) || services.builds())),
            ...(!mutation ? {
                authorizeTarget: async (target: PlatformOperationTarget, context: PlatformOperationContext) => guard(async () => { if (target.kind !== 'project_resource' || target.resourceType !== 'data-pipeline' || target.resourceId !== context.access.resourceId)
                    throw pipelineError(); await resolvePipelineProjectAuthority(services, context); }), resolveSdkGrant: async (_target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) => guard(async () => {
                    if (requested && requested.provider !== provider)
                        throw pipelineError();
                    const current = await resolvePipelineExecutionAuthority(services, context, requested?.values as Partial<PipelineExecutionPin> ?? {});
                    const snapshot = {
                        provider, revision: pipelineHash(current.pin), values: {
                            ...current.pin
                        }
                    };
                    if (requested && pipelineHash(snapshot) !== pipelineHash(requested))
                        throw pipelineError();
                    return snapshot;
                })
            } : {}),
            authorize: (input, context) => guard(async () => { await prepare(action, input, context); }),
            ...(admission ? {
                admit: (input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) => guard(() => execute(input, context)) as Promise<import('#shared/platform-operations').PlatformOperationJobAdmission>
            } : {
                execute: (input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) => guard(() => execute(input, context))
            }),
            authorizeResult: (input, data, context) => guard(async () => { const current = await prepare(action, input, context), record = data as Record<string, unknown>; if (record.authorityFingerprint !== current.fingerprint || pipelineHash(record.pin) !== pipelineHash(current.pin))
                throw pipelineError(); if (['get', 'result', 'submit', 'retry', 'cancel'].includes(action)) {
                const saved = record.job as {
                    jobId?: string;
                };
                if (!saved?.jobId)
                    throw pipelineError();
                await builds().get(context, saved.jobId);
                if (action === 'result')
                    await builds().result(context, saved.jobId);
            } })
        };
    });
    return {
        owner: PIPELINE_OPERATION_OWNER, operations:[...operations,pipelineExecuteOperation(services,PIPELINE_OPERATION_OWNER,{inputSchema:inputSchema("submit"),jobSchema:jobRefSchema,buildSchema:jobSchema})]
    };
}
const descriptions: Record<Action, string> = {
    workspace: 'Inspect the authorized immutable Pipeline revision and its executable local outputs.', versions: 'List stored Pipeline revision identities and content digests.', graph: 'Read the authorized native Pipeline graph without source credentials or preview rows.', deployment: 'Read the last native branch deployment receipt; this is not a claim that it built the selected historical revision.', builds: 'List at most 100 own native builds for the exact revision.', get: 'Read an own durable native build and its honest lifecycle state.', result: 'Read an own completed native build with current source and output Dataset authority.', submit: 'Durably admit a pinned native build; materialization is performed by the Pipeline worker.', retry: 'Retry a proven pre-dispatch failure or resume a receipt-backed Dataset build under its original execution ID.', cancel: 'Persist a stop request; an in-progress native call is not claimed terminated.'
};
