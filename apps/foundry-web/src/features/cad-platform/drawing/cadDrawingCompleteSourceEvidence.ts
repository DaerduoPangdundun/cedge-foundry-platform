import {CAD_ROOT_METADATA_FIELDS,readCadModelRootMetadataPage,createCadRootMetadataReferences,type CadRootMetadataSelection,type CadRootMetadataReferences} from '../native/cadMcpRootMetadata';
import type {CadMcpEntityGeometryRequest,CadMcpEntityGeometryRecord} from '../native/cadMcpEntityGeometryEvidence';
import {cadReadDrawingPlanarBlockGeometry,cadDrawingPlanarBlockSourceEntry,type CadDrawingPlanarSourceGeometry,type CadDrawingPlanarBlockSourceEvidenceResult} from './cadDrawingPlanarBlockSourceEvidence';
import { createPlatformMcpClient, type PlatformMcpClient } from '../../../shared/platform-mcp';
import { createCadMcpCompleteQuantityExport, CadCompleteQuantityJobFailure, type CadCompleteQuantityTask } from '../native/cadMcpCompleteQuantityExport';
import { cadQuantityProjectionFields, readCadQuantityPins } from '../native/cadMcpQuantities';
import { assertCadSourceEvidenceSource } from '../native/cadMcpSourceEvidence';
import { cadDrawingLimits } from './cadDrawingDocument';
import type { CadSourceCopyEvidenceSelection } from '#shared/agents';
import {
    cadReadDrawingSourceEntityEvidence, cadDrawingSourceEvidenceMap,
    type CadDrawingSourceEvidenceResult, type CadDrawingSourcePolylineEvidence,
    type LoadCadDrawingSourceEvidenceInput, type CadDrawingSourceEvidenceUnsupported,
} from './cadDrawingSourceEvidence';
import {
    cadReadDrawingBlockSourceEntry, cadReadDrawingBlockSourceIdentity, cadDrawingBlockSourceKey,
    type CadDrawingBlockSourceRequest, type CadDrawingSourceBlockPolylineEvidence,
    type CadDrawingBlockSourceEvidenceResult, type CadDrawingBlockSourceEvidenceUnsupported,
} from './cadDrawingBlockSourceEvidence';
const TOTAL_BYTES = 128 * 1024 * 1024;
const ROW_BYTES = 32 * 1024 * 1024;
const SELECTED_BYTES = 32 * 1024 * 1024;
const ENTRY_BYTES = 16 * 1024 * 1024;
const FIELDS = Object.freeze([...cadQuantityProjectionFields, 'evidenceJson']);
const ROOT_FIELDS = CAD_ROOT_METADATA_FIELDS;
const QUANTITY_ID = /^cad-quantity:[a-f0-9]{32}$/u;
export const CAD_DRAWING_COMPLETE_QUANTITY_MIN_BATCHES = 8;
export type CadDrawingQuantityTaskReceipt = Readonly<{
    requestKey: string;
    phase: 'intent' | 'observed' | 'admission_unknown' | 'cleanup_pending' | 'settled' | 'bounded_fallback';
    source: Readonly<{
        projectId: string;
        resourceId: string;
        fileId: string;
        sourceSha256: string;
        catalogSha256: string;
        unitPolicySha256: string;
        engineRevision: string;
    }>;
    task?: CadCompleteQuantityTask;
    diagnostic?: string;
}>;
export class CadDrawingCompleteSourceEvidenceError extends Error {
    constructor(message: string, readonly recovery: CadDrawingQuantityTaskReceipt, readonly cause?: unknown) {
        const job = recovery.task;
        const jobText = job ? ' Job ' + job.jobId + ' revision ' + job.revision : '';
        const pendingText = recovery.phase === 'cleanup_pending' ? ' Native cleanup remains pending.' : '';
        super(message + ' Request key ' + recovery.requestKey + jobText + pendingText);
        this.name = 'CadDrawingCompleteSourceEvidenceError';
    }
}
export type LoadCadDrawingCompleteSourceEvidenceInput = Omit<LoadCadDrawingSourceEvidenceInput, 'handles' | 'maximumEvidenceBytes'> & {
    handles: readonly string[];
    requests: readonly CadDrawingBlockSourceRequest[];
    planarRequests?: readonly CadMcpEntityGeometryRequest[];
    requestKey: string;
    isCurrentScope: () => boolean;
    onTask?: (receipt: CadDrawingQuantityTaskReceipt) => void;
    client?: PlatformMcpClient;
};
type CompleteResult = {
    kind: 'complete';
    rootMetadata: CadRootMetadataReferences;
    direct: CadDrawingSourceEvidenceResult;
    block: CadDrawingBlockSourceEvidenceResult;
    planar: CadDrawingPlanarBlockSourceEvidenceResult;
    remainingPlanarRequests: readonly CadMcpEntityGeometryRequest[];
    receipt: CadDrawingQuantityTaskReceipt;
    artifactBytes: number;
};
type FallbackResult = {
    kind: 'bounded_fallback';
    receipt: CadDrawingQuantityTaskReceipt;
};
type DirectEvidence = Exclude<ReturnType<typeof cadReadDrawingSourceEntityEvidence>, CadDrawingSourceEvidenceUnsupported | undefined>;
type QuantityEvidence = DirectEvidence | CadDrawingSourceBlockPolylineEvidence;
function fail(message: string): never {
    throw Error('Invalid complete source evidence: ' + message);
}
function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return fail('expected an object');
    return value as Record<string, unknown>;
}
/** Estimate the existing source-reader batches without changing their order. */
export function cadDrawingSourceQuantityBatchCount(handles: readonly string[], requests: readonly CadDrawingBlockSourceRequest[]): number {
    const roots = new Map<string, Set<string>>();
    for (const request of requests) {
        let members = roots.get(request.rootInsertHandle);
        if (!members) {
            members = new Set();
            roots.set(request.rootInsertHandle, members);
        }
        members.add(cadDrawingBlockSourceKey(request.rootInsertHandle, request.definitionHandle, request.definitionBlockName));
    }
    return Math.ceil(new Set(handles).size / 20) + [...roots.values()].reduce((sum, members) => sum + Math.ceil(members.size / 20), 0);
}
/** The verified Blob is parsed once, with bounded row storage and true EOF.
 * No source result is exposed until every row and the final LF have passed. */
export async function cadReadCompleteSourceQuantityRows(file: Blob, consume: (row: Record<string, string>) => void, check: () => void): Promise<number> {
    if (file.size > TOTAL_BYTES || FIELDS.length !== 20)
        fail('complete artifact or schema exceeds its bound');
    const reader = file.stream().getReader(), decoder = new TextDecoder('utf-8', { fatal: true }), fragments: Uint8Array[] = [];
    const ids = new Set<string>();
    let pending = 0, total = 0, rows = 0, sinceYield = 0, rowsSinceYield = 0;
    let lastYield: number | undefined;
    function append(bytes: Uint8Array) {
        pending += bytes.byteLength;
        if (pending > ROW_BYTES)
            fail('JSONL row exceeds 32 MiB');
        if (bytes.byteLength)
            fragments.push(bytes);
    }
    function line() {
        const bytes = new Uint8Array(pending);
        let offset = 0;
        for (const part of fragments) {
            bytes.set(part, offset);
            offset += part.length;
        }
        const row: unknown = JSON.parse(decoder.decode(bytes));
        if (!Array.isArray(row) || row.length !== 20 || row.some(cell => typeof cell !== 'string'))
            fail('exact 20-string JSONL row required');
        if (++rows > 1000000)
            fail('complete row allowance exceeded');
        const record = Object.fromEntries(FIELDS.map((name, index) => [name, row[index] as string]));
        if (!QUANTITY_ID.test(record.quantityId!) || ids.has(record.quantityId!))
            fail('duplicate or invalid global quantity identity');
        ids.add(record.quantityId!);
        consume(record);
        fragments.length = 0;
        pending = 0;
        rowsSinceYield++;
    }
    try {
        for (;;) {
            check();
            const next = await reader.read();
            check();
            if (next.done)
                break;
            total += next.value.byteLength;
            if (total > file.size || total > TOTAL_BYTES)
                fail('complete byte allowance exceeded');
            let start = 0;
            for (let index = 0; index < next.value.length; index++) {
                if (next.value[index] === 10) {
                    append(next.value.subarray(start, index));
                    line();
                    start = index + 1;
                }
                sinceYield++;
                if (sinceYield >= 256 * 1024 || rowsSinceYield >= 128) {
                    sinceYield = 0;
                    rowsSinceYield = 0;
                    if (lastYield === undefined || performance.now() - lastYield >= 8) {
                        await new Promise<void>(resolve => setTimeout(resolve, 0));
                        lastYield = performance.now();
                    }
                    check();
                }
            }
            append(next.value.subarray(start));
        }
        // decode() closes the UTF-8 decoder. Every row is a complete UTF-8 segment,
        // so malformed trailing sequences are rejected at their own LF boundary.
        decoder.decode();
        if (total !== file.size || pending !== 0)
            fail('complete JSONL EOF or final LF is missing');
        check();
        return rows;
    }
    finally {
        void reader.cancel().catch(() => {
        });
        reader.releaseLock();
        fragments.length = 0;
    }
}
function merge<K, V extends QuantityEvidence>(map: Map<K, V>, key: K, entry: V) {
    const previous = map.get(key);
    if (!previous) {
        map.set(key, entry);
        return true;
    }
    const { quantityIds: _, ...a } = previous, { quantityIds: __, ...b } = entry;
    if (JSON.stringify(a) !== JSON.stringify(b))
        fail('conflicting original geometry for one source identity');
    map.set(key, Object.freeze({ ...entry, quantityIds: Object.freeze([...previous.quantityIds, ...entry.quantityIds]) }) as V);
    return false;
}
/** Only fully frozen plain data can use reference-stable selection checks.
 * Mutable callers retain the original serialized comparison. */
function immutableSelection(values: readonly unknown[] | undefined, records: boolean): boolean {
    if (!Array.isArray(values) || !Object.isFrozen(values) || Object.getPrototypeOf(values) !== Array.prototype
        || 'toJSON' in values) return false;
    const descriptors = Object.getOwnPropertyDescriptors(values);
    for (let index = 0; index < values.length; index++) {
        const descriptor = descriptors[index];
        if (!descriptor || !('value' in descriptor)) return false;
        const value = descriptor.value;
        if (!records) {
            if (typeof value !== 'string') return false;
            continue;
        }
        if (!value || typeof value !== 'object' || !Object.isFrozen(value)
            || Object.getPrototypeOf(value) !== Object.prototype || 'toJSON' in value) return false;
        for (const entry of Object.values(Object.getOwnPropertyDescriptors(value))) {
            if (entry.enumerable && (!('value' in entry) || typeof entry.value !== 'string')) return false;
        }
    }
    return true;
}
/** Large LWPOLYLINE selections share one export with direct and certified
 * depth-zero planar evidence. Remaining definition groups use typed transport. */
export async function loadCadDrawingCompleteSourceEvidence(input: LoadCadDrawingCompleteSourceEvidenceInput): Promise<CompleteResult | FallbackResult> {
    const captured = structuredClone({
        projectId: input.projectId,
        file: input.file,
        binding: input.binding,
        handles: input.handles,
        requests: input.requests,
        planarRequests: input.planarRequests ?? [],
        requestKey: input.requestKey,
    });
    const original = JSON.stringify(captured);
    const frozenHandles = input.handles, frozenRequests = input.requests, frozenPlanar = input.planarRequests;
    const immutable = immutableSelection(frozenHandles, false) && immutableSelection(frozenRequests, true)
        && (frozenPlanar === undefined || immutableSelection(frozenPlanar, true))
        && JSON.stringify({...captured, handles: frozenHandles, requests: frozenRequests,
            planarRequests: frozenPlanar ?? []}) === original;
    const metadata = JSON.stringify({projectId: captured.projectId, file: captured.file,
        binding: captured.binding, requestKey: captured.requestKey});
    const signal = input.signal ?? new AbortController().signal;
    const b = captured.binding;
    function check() {
        signal.throwIfAborted();
        const frozen = immutable && input.handles === frozenHandles && input.requests === frozenRequests
            && input.planarRequests === frozenPlanar && !('toJSON' in Object.prototype) && !('toJSON' in Array.prototype);
        const selectionNow = frozen ? JSON.stringify({projectId: input.projectId, file: input.file,
            binding: input.binding, requestKey: input.requestKey}) : JSON.stringify({
            projectId: input.projectId,
            file: input.file,
            binding: input.binding,
            handles: input.handles,
            requests: input.requests,
            planarRequests: input.planarRequests ?? [],
            requestKey: input.requestKey,
        });
        if (!input.isCurrentScope() || selectionNow !== (frozen ? metadata : original)) {
            fail('source-copy owner changed');
        }
    }
    check();
    const sourceMatches = b.kind === 'cad-source-display-binding.v1'
        && b.projectId === captured.projectId
        && b.resourceId === captured.file.resourceId
        && b.fileId === captured.file.fileId
        && b.fileName === captured.file.name
        && b.sourceSha256 === captured.file.sha256
        && b.resourceType === 'upload-files';
    const validUnits = Number.isFinite(b.scaleToMetres) && b.scaleToMetres > 0
        && Number.isInteger(b.unitsCode) && b.unitsCode >= 1 && b.unitsCode <= 24
        && ['insunits', 'project_default', 'project_source_override'].includes(b.unitSource);
    if (!sourceMatches || !validUnits) {
        fail('invalid selected source binding');
    }
    const handlePattern = /^[A-F0-9]{1,16}$/u;
    if (!Array.isArray(captured.handles) || !Array.isArray(captured.requests) || !Array.isArray(captured.planarRequests)) {
        fail('invalid original source selection');
    }
    if (captured.handles.length > cadDrawingLimits.entities
        || captured.requests.length + captured.planarRequests.length > cadDrawingLimits.entities
        || captured.handles.some(handle => typeof handle !== 'string' || !handlePattern.test(handle))) {
        fail('invalid original source selection');
    }
    const selection = new Map<string, CadDrawingBlockSourceRequest>();
    const requestFields = ['rootInsertHandle', 'definitionHandle', 'definitionBlockName', 'definitionLayer'];
    const planarSelection = new Map<string, CadMcpEntityGeometryRequest>();
    function validateRequest(request: CadMcpEntityGeometryRequest | CadDrawingBlockSourceRequest, planar: boolean) {
        if (!request || Object.keys(request).some(key => !requestFields.includes(key) && !(planar && key === 'entityType'))) {
            fail('invalid original member request');
        }
        const validHandles = [request.rootInsertHandle, request.definitionHandle]
            .every(handle => typeof handle === 'string' && handlePattern.test(handle));
        const validNames = [request.definitionBlockName, request.definitionLayer]
            .every(value => typeof value === 'string' && value.length > 0
                && value.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(value));
        if (!validHandles || !validNames || request.rootInsertHandle === request.definitionHandle) {
            fail('invalid original member request');
        }
        const key = cadDrawingBlockSourceKey(
            request.rootInsertHandle, request.definitionHandle, request.definitionBlockName,
        );
        if (planar && !['HATCH','REGION','ELLIPSE','SPLINE'].includes((request as CadMcpEntityGeometryRequest).entityType ?? 'HATCH'))
            fail('invalid planar source kind');
        return key;
    }
    for (const request of captured.requests) {
        const key = validateRequest(request, false), prior = selection.get(key);
        if (prior && prior.definitionLayer !== request.definitionLayer) fail('conflicting original member layer');
        selection.set(key, request);
    }
    const planarDefinitions = new Map<string, CadMcpEntityGeometryRequest>();
    for (const request of captured.planarRequests) {
        const key = validateRequest(request, true);
        if (selection.has(key)) fail('conflicting original member kind');
        const definitionKey = JSON.stringify([request.definitionBlockName, request.definitionHandle]);
        const prior = planarDefinitions.get(definitionKey);
        if (prior && (prior.definitionLayer !== request.definitionLayer || (prior.entityType ?? 'HATCH') !== (request.entityType ?? 'HATCH')))
            fail('conflicting planar source definition');
        planarDefinitions.set(definitionKey, request);
        planarSelection.set(key, request);
    }
    const source = Object.freeze({
        projectId: captured.projectId,
        resourceId: b.resourceId,
        fileId: b.fileId,
        sourceSha256: b.sourceSha256,
        catalogSha256: b.catalogSha256,
        unitPolicySha256: b.unitPolicySha256,
        engineRevision: b.engineRevision
    });
    let last: CadDrawingQuantityTaskReceipt = Object.freeze({
        requestKey: captured.requestKey, phase: 'intent', source
    });
    function emit(phase: CadDrawingQuantityTaskReceipt['phase'], task?: CadCompleteQuantityTask, diagnostic?: string) {
        last = Object.freeze({
            requestKey: captured.requestKey,
            phase,
            source,
            ...(task ? { task } : {}),
            ...(diagnostic ? { diagnostic } : {})
        });
        try {
            input.onTask?.(last);
        }
        catch {
            // The recovery receipt remains attached to any failure.
        }
    }
    const client = input.client ?? createPlatformMcpClient(captured.projectId, { resourceId: b.resourceId, resourceType: 'upload-files' }), ownsClient = !input.client;
    const pins = {
        expectedCatalogSha256: b.catalogSha256, expectedUnitPolicySha256: b.unitPolicySha256, expectedEngineRevision: b.engineRevision
    };
    let verified: Blob | undefined;
    let sourceCopySelection: CadSourceCopyEvidenceSelection;
    let action: ReturnType<typeof createCadMcpCompleteQuantityExport>;
    try {
        action = createCadMcpCompleteQuantityExport({
            client,
            source: { ...source, resourceType: 'upload-files', ...pins },
            requestKey: captured.requestKey,
            expectedFileName: captured.file.name,
            sourceCopyEvidence: () => sourceCopySelection,
            signal,
            isCurrentScope: () => {
                try {
                    check();
                    return true;
                }
                catch {
                    return false;
                }
            },
            onTask: task => emit('observed', task),
            publish: file => {
                verified = file;
            }
        });
    }
    catch (error) {
        if (ownsClient)
            await client.dispose();
        throw new CadDrawingCompleteSourceEvidenceError(error instanceof Error ? error.message : String(error), last, error);
    }
    const rootSelections: CadRootMetadataSelection[] = [];
    async function roots() {
        let rootSourceIdentity: string | undefined;
        const result = new Map<string, string>(), seenIds = new Set<string>(), handles = [...new Set([...captured.requests, ...captured.planarRequests].map(request => request.rootInsertHandle))];
        for (let start = 0; start < handles.length; start += 20) {
            const batch = handles.slice(start, start + 20);
            check();
            const response = object(await client.call('platform.cad.query.v1', {
                ...pins, fileId: b.fileId, sourceSha256: b.sourceSha256, table: 'entities', fields: ROOT_FIELDS, filters: {
                    handle: batch, containerType: 'layout', containerName: 'Model'
                }, offset: 0, limit: 20
            }, { signal }));
            check();
            const validated=readCadModelRootMetadataPage(response,batch,captured.projectId,captured.file,b);
            const sourceIdentity=JSON.stringify(validated.source);
            if (rootSourceIdentity !== undefined && rootSourceIdentity !== sourceIdentity) fail('root metadata source context changed');
            rootSourceIdentity=sourceIdentity;
            for (const row of validated.records) {
                if (seenIds.has(row.entityId!)) fail('root INSERT identity is ambiguous');
                seenIds.add(row.entityId!);
                result.set(row.handle!,row.entityId!);
            }
            rootSelections.push({handles:batch,response});
        }
        return result;
    }
    async function cleanup() {
        if (!action.jobId) {
            emit('admission_unknown', undefined, 'Admission outcome is unknown. Inspect this request key before another export.');
            return false;
        }
        const cleanupController = new AbortController(), timer = setTimeout(() => cleanupController.abort(), 30000);
        try {
            let task = await action.cancelKnownTask(cleanupController.signal);
            while (task.engineStopConfirmed !== true || !['completed', 'failed', 'interrupted', 'canceled'].includes(task.status)) {
                await new Promise<void>(resolve => setTimeout(resolve, 250));
                cleanupController.signal.throwIfAborted();
                task = await action.cancelKnownTask(cleanupController.signal);
            }
            emit('settled', task);
            return true;
        }
        catch (error) {
            emit('cleanup_pending', action.task, error instanceof Error ? error.message : String(error));
            return false;
        }
        finally {
            clearTimeout(timer);
        }
    }
    try {
        emit('intent');
        check();
        const rootIds = await roots();
        sourceCopySelection = {
            handles: captured.handles,
            members: [...captured.requests, ...captured.planarRequests].flatMap(request => {
                const root = rootIds.get(request.rootInsertHandle);
                return root ? [[root, request.definitionHandle] as const] : [];
            }),
        };
        check();
        let outcome;
        try {
            outcome = await action.start();
        }
        catch (error) {
            if (error instanceof CadCompleteQuantityJobFailure) {
                check();
                let task = await action.refreshTask(signal);
                check();
                if ((task.status === 'failed' || task.status === 'interrupted') && task.engineStopConfirmed !== true) {
                    const stopped = await cleanup();
                    check();
                    if (stopped)
                        task = await action.refreshTask(signal);
                    check();
                }
                if ((task.status === 'failed' || task.status === 'interrupted') && task.engineStopConfirmed === true) {
                    emit('bounded_fallback', task, task.failureCode ?? 'Native quantity export failed before artifact delivery.');
                    return { kind: 'bounded_fallback', receipt: last };
                }
            }
            throw error;
        }
        if (outcome.status === 'admission_unknown') {
            emit('admission_unknown');
            throw new CadDrawingCompleteSourceEvidenceError('Quantity export admission is uncertain.', last);
        }
        if (!verified || verified.size !== outcome.artifact.sizeBytes || action.task?.engineStopConfirmed !== true)
            fail('complete native artifact lacks its stop confirmation');
        const direct = new Map<string, DirectEvidence>();
        const block = new Map<string, CadDrawingSourceBlockPolylineEvidence>();
        const directUnsupported = new Map<string, CadDrawingSourceEvidenceUnsupported>();
        const directSplineHandles = new Set<string>();
        const blockUnsupported = new Map<string, CadDrawingBlockSourceEvidenceUnsupported>();
        const directHandles = new Set(captured.handles);
        const requests = selection;
        const byRootId = new Map<string, Map<string, Array<[
            string,
            CadDrawingBlockSourceRequest
        ]>>>();
        for (const [key, request] of requests) {
            const rootId = rootIds.get(request.rootInsertHandle);
            if (!rootId)
                fail('source root identity is missing');
            let members = byRootId.get(rootId);
            if (!members) {
                members = new Map();
                byRootId.set(rootId, members);
            }
            const matches = members.get(request.definitionHandle) ?? [];
            matches.push([key, request]);
            members.set(request.definitionHandle, matches);
        }
        type PlanarGroup = {
            requests: Map<string,CadMcpEntityGeometryRequest>;
            records: Map<string,CadMcpEntityGeometryRecord>;
            quantityIds: Map<string,string[]>;
            fallback: boolean;
            definitionId?: string;
            geometryJson?: string;
            geometry?: CadDrawingPlanarSourceGeometry;
        };
        const planarGroups = new Map<string,PlanarGroup>();
        const planarByRoot = new Map<string,Map<string,Array<[string,CadMcpEntityGeometryRequest,PlanarGroup]>>>();
        for (const [key,request] of planarSelection) {
            const rootId = rootIds.get(request.rootInsertHandle);
            if (!rootId) fail('planar source root identity is missing');
            const groupKey = JSON.stringify([request.definitionBlockName,request.definitionHandle]);
            let group = planarGroups.get(groupKey);
            if (!group) {
                group = {requests:new Map(),records:new Map(),quantityIds:new Map(),fallback:false};
                planarGroups.set(groupKey,group);
            }
            group.requests.set(key,request);
            let rootMembers = planarByRoot.get(rootId);
            if (!rootMembers) {rootMembers=new Map();planarByRoot.set(rootId,rootMembers);}
            const members = rootMembers.get(request.definitionHandle) ?? [];
            members.push([key,request,group]);
            rootMembers.set(request.definitionHandle,members);
        }
        const planarDefinitionIdentities = new Map<string,string>();
        function readPlanarRow(row:Record<string,string>) {
            const matches = planarByRoot.get(row.sourceInstanceEntityId ?? '')?.get(row.handle ?? '');
            if (!matches) return;
            for (const [key,request,group] of matches) {
                if (row.entityType !== (request.entityType ?? 'HATCH')) fail('planar source entity kind changed');
                const identity = cadReadDrawingBlockSourceIdentity(row,request,b,true);
                if ('reason' in identity) {group.fallback=true;continue;}
                if (identity.rootEntityId !== rootIds.get(request.rootInsertHandle)) fail('planar source root identity changed');
                if (group.definitionId !== undefined && group.definitionId !== identity.definitionEntityId)
                    fail('planar definition identity changed across quantities or roots');
                if (identity.geometryJson !== undefined && group.geometryJson !== undefined && group.geometryJson !== identity.geometryJson)
                    fail('planar original geometry changed across quantities or roots');
                const definitionKey=JSON.stringify([request.definitionBlockName,request.definitionHandle]);
                const knownDefinition=planarDefinitionIdentities.get(identity.definitionEntityId);
                if (knownDefinition!==undefined && knownDefinition!==definitionKey) fail('planar definition identity is ambiguous');
                planarDefinitionIdentities.set(identity.definitionEntityId,definitionKey);
                group.definitionId=identity.definitionEntityId;
                if (identity.geometryJson===undefined) {group.fallback=true;continue;}
                group.geometryJson=identity.geometryJson;
                const record:CadMcpEntityGeometryRecord={...request,rootEntityId:identity.rootEntityId,definitionEntityId:identity.definitionEntityId,geometryJson:identity.geometryJson};
                group.records.set(key,record);
                const quantityIds=group.quantityIds.get(key)??[];
                quantityIds.push(row.quantityId!);group.quantityIds.set(key,quantityIds);
                if (new TextEncoder().encode(row.evidenceJson!).byteLength > ENTRY_BYTES) group.fallback=true;
                group.geometry ??= cadReadDrawingPlanarBlockGeometry(record);
            }
        }
        let selectedBytes = 0, directBytes = 0, blockBytes = 0, points = 0;
        const charge = (row: Record<string, string>, family: 'direct' | 'block') => {
            const bytes = new TextEncoder().encode(row.evidenceJson!).byteLength;
            if (bytes > ENTRY_BYTES)
                fail('selected original evidence entry exceeds 16 MiB');
            selectedBytes += bytes;
            if (family === 'direct')
                directBytes += bytes;
            else
                blockBytes += bytes;
            if (selectedBytes > SELECTED_BYTES)
                fail('selected original evidence exceeds 32 MiB');
        };
        await cadReadCompleteSourceQuantityRows(verified, row => {
            readPlanarRow(row);
            if (directHandles.has(row.handle!) && row.sourceInstanceEntityId === '') {
                charge(row, 'direct');
                const entry = cadReadDrawingSourceEntityEvidence(row, b);
                if (entry === undefined)
                    return;
                if ('reason' in entry) {
                    if (direct.has(row.handle!) || directUnsupported.has(row.handle!) && directUnsupported.get(row.handle!)!.reason !== entry.reason)
                        fail('conflicting direct source eligibility');
                    directUnsupported.set(row.handle!, entry);
                    if(row.entityType==='SPLINE')directSplineHandles.add(row.handle!);
                    return;
                }
                if (directUnsupported.has(row.handle!))
                    fail('conflicting direct source geometry');
                if (merge(direct, row.handle!, entry)) {
                    points += 'sourceSpline' in entry ? entry.sourceSpline.controlPoints.length : 'sourceFitSpline' in entry ? entry.sourceFitSpline.fitPoints.length : 'points' in entry ? entry.points.length : 'loops' in entry ? entry.loops.reduce((count, loop) => count + loop.points.length, 0) : 0;
                    if (points > cadDrawingLimits.vertices)
                        fail('source vertex allowance exceeded');
                }
            }
            const members = byRootId.get(row.sourceInstanceEntityId ?? ''), matches = members?.get(row.handle ?? '');
            if (!matches)
                return;
            charge(row, 'block');
            for (const [key, request] of matches) {
                if (row.sourceInstanceEntityId !== rootIds.get(request.rootInsertHandle))
                    fail('source row belongs to another Model INSERT');
                const entry = cadReadDrawingBlockSourceEntry(row, request, b);
                if ('reason' in entry) {
                    if (block.has(key) || blockUnsupported.has(key) && blockUnsupported.get(key)!.reason !== entry.reason)
                        fail('conflicting block member eligibility');
                    blockUnsupported.set(key, entry);
                    continue;
                }
                if (blockUnsupported.has(key))
                    fail('conflicting block member geometry');
                if (merge(block, key, entry)) {
                    points += entry.points.length;
                    if (points > cadDrawingLimits.vertices)
                        fail('source vertex allowance exceeded');
                }
            }
        }, check);
        check();
        const task = await action.refreshTask(signal);
        check();
        if (task.status !== 'completed' || task.engineStopConfirmed !== true)
            fail('complete source task changed before publication');
        for (const handle of directHandles)
            if (!direct.has(handle) && !directUnsupported.has(handle))
                directUnsupported.set(handle, Object.freeze({ reason: 'missing-evidence', message: 'No exact direct source evidence occurs in the complete source export.' }));
        for (const [key] of requests)
            if (!block.has(key) && !blockUnsupported.has(key))
                blockUnsupported.set(key, Object.freeze({ reason: 'missing-evidence', message: 'No exact member evidence occurs for the bound Model INSERT identity.' }));
        const fastPlanar = new Map<string,ReturnType<typeof cadDrawingPlanarBlockSourceEntry> | CadDrawingSourceEvidenceUnsupported>();
        const remainingPlanar = new Set(planarSelection.keys());
        let planarBytes = 0;
        for (const group of planarGroups.values()) {
            check();
            if (group.fallback || group.records.size !== group.requests.size || !group.geometry || group.geometryJson === undefined) continue;
            const bytes = new TextEncoder().encode(group.geometryJson).byteLength;
            if (bytes > ENTRY_BYTES || selectedBytes + bytes > SELECTED_BYTES) continue;
            selectedBytes += bytes;
            planarBytes += bytes;
            for (const [key,record] of group.records) {
                if ('reason' in group.geometry) fastPlanar.set(key,group.geometry);
                else {
                    const geometry=group.geometry;
                    if ('sourceSpline' in geometry) points += geometry.sourceSpline.controlPoints.length;
                    if ('sourceFitSpline' in geometry) points += geometry.sourceFitSpline.fitPoints.length;
                    if ('loops' in geometry) points += geometry.loops.reduce((sum,loop)=>sum+loop.points.length,0);
                    if (points > cadDrawingLimits.vertices) fail('source vertex allowance exceeded');
                    const entry=cadDrawingPlanarBlockSourceEntry(record,geometry,b);
                    fastPlanar.set(key,'sourceFitSpline' in geometry
                        ? Object.freeze({...entry,quantityIds:Object.freeze([...(group.quantityIds.get(key)??[])])}) : entry);
                }
                remainingPlanar.delete(key);
            }
        }
        const planarHatches = new Map<string,import('./cadDrawingPlanarBlockSourceEvidence').CadDrawingSourceBlockHatchEvidence>();
        const planarRegions = new Map<string,import('./cadDrawingPlanarBlockSourceEvidence').CadDrawingSourceBlockRegionEvidence>();
        const planarSplines = new Map<string,import('./cadDrawingPlanarBlockSourceEvidence').CadDrawingSourceBlockSplineEvidence>();
        const splineUnsupported = new Map<string,CadDrawingSourceEvidenceUnsupported>();
        const planarEllipses = new Map<string,import('./cadDrawingPlanarBlockSourceEvidence').CadDrawingSourceBlockEllipseEvidence>();
        const hatchUnsupported = new Map<string,CadDrawingSourceEvidenceUnsupported>();
        const regionUnsupported = new Map<string,CadDrawingSourceEvidenceUnsupported>();
        const ellipseUnsupported = new Map<string,CadDrawingSourceEvidenceUnsupported>();
        for (const [key,request] of planarSelection) {
            const entry=fastPlanar.get(key);
            if (!entry) continue;
            if ('reason' in entry) {
                const target=request.entityType==='SPLINE'?splineUnsupported:request.entityType==='REGION'?regionUnsupported:request.entityType==='ELLIPSE'?ellipseUnsupported:hatchUnsupported;
                target.set(key,entry);
            } else if ('sourceSpline' in entry || 'sourceFitSpline' in entry) planarSplines.set(key,entry);
            else if ('sourceEllipse' in entry) planarEllipses.set(key,entry);
            else if ('sourceDxf' in entry) planarRegions.set(key,entry);
            else planarHatches.set(key,entry);
        }
        const orderedDirect = new Map<string, CadDrawingSourcePolylineEvidence>();
        const orderedHatches = new Map<string, import('./cadDrawingSourceHatchEvidence').CadDrawingSourceHatchEvidence>();
        const orderedRegions = new Map<string, import('./cadDrawingSourceRegionEvidence').CadDrawingSourceRegionEvidence>();
        const orderedSplines = new Map<string, import('./cadDrawingSourceSplineEvidence').CadDrawingSourceSplineEvidence>();
        const orderedSplinesUnsupported = new Map<string, CadDrawingSourceEvidenceUnsupported>();
        const orderedEllipses = new Map<string, import('./cadDrawingSourceEllipseEligibility').CadDrawingSourceEllipseEvidence>();
        const orderedDirectUnsupported = new Map<string, CadDrawingSourceEvidenceUnsupported>();
        for (const handle of directHandles) {
            const entry = direct.get(handle);
            const reason = directUnsupported.get(handle);
            if (entry) {
                if ('sourceSpline' in entry || 'sourceFitSpline' in entry) orderedSplines.set(handle, entry);
                else if ('sourceEllipse' in entry) orderedEllipses.set(handle, entry);
                else if ('loops' in entry) {
                    if ('sourceDxf' in entry) orderedRegions.set(handle, entry);
                    else orderedHatches.set(handle, entry);
                } else orderedDirect.set(handle, entry);
            }
            if (reason) {orderedDirectUnsupported.set(handle, reason);if(directSplineHandles.has(handle))orderedSplinesUnsupported.set(handle,reason);}
        }
        const orderedBlock = new Map<string, CadDrawingSourceBlockPolylineEvidence>();
        const orderedBlockUnsupported = new Map<string, CadDrawingBlockSourceEvidenceUnsupported>();
        for (const key of requests.keys()) {
            const entry = block.get(key);
            const reason = blockUnsupported.get(key);
            if (entry) orderedBlock.set(key, entry);
            if (reason) orderedBlockUnsupported.set(key, reason);
        }
        emit('settled', task);
        verified = undefined;
        return {
            kind: 'complete',
            rootMetadata: createCadRootMetadataReferences(captured.projectId,captured.file,b,rootSelections),
            planar: {
                evidenceBytes:planarBytes,
                ...(planarSplines.size?{splines:cadDrawingSourceEvidenceMap(planarSplines)}:{}),
                ...(splineUnsupported.size?{splineUnsupported:cadDrawingSourceEvidenceMap(splineUnsupported)}:{}),
                hatches:cadDrawingSourceEvidenceMap(planarHatches),regions:cadDrawingSourceEvidenceMap(planarRegions),ellipses:cadDrawingSourceEvidenceMap(planarEllipses),
                hatchUnsupported:cadDrawingSourceEvidenceMap(hatchUnsupported),regionUnsupported:cadDrawingSourceEvidenceMap(regionUnsupported),ellipseUnsupported:cadDrawingSourceEvidenceMap(ellipseUnsupported),
            },
            remainingPlanarRequests:Object.freeze([...planarSelection].filter(([key])=>remainingPlanar.has(key)).map(([,request])=>Object.freeze(request))),
            direct: {
                evidenceBytes: directBytes,
                polylines: cadDrawingSourceEvidenceMap(orderedDirect),
                ...(orderedSplines.size ? {splines:cadDrawingSourceEvidenceMap(orderedSplines)} : {}),
                ...(orderedSplinesUnsupported.size ? {splinesUnsupported:cadDrawingSourceEvidenceMap(orderedSplinesUnsupported)} : {}),
                hatches: cadDrawingSourceEvidenceMap(orderedHatches),
                ...(orderedRegions.size ? { regions: cadDrawingSourceEvidenceMap(orderedRegions) } : {}),
                ...(orderedEllipses.size ? { ellipses: cadDrawingSourceEvidenceMap(orderedEllipses) } : {}),
                unsupported: cadDrawingSourceEvidenceMap(orderedDirectUnsupported),
            },
            block: {
                evidenceBytes: blockBytes,
                polylines: cadDrawingSourceEvidenceMap(orderedBlock),
                unsupported: cadDrawingSourceEvidenceMap(orderedBlockUnsupported),
            },
            receipt: last,
            artifactBytes: outcome.artifact.sizeBytes,
        };
    }
    catch (error) {
        if (error instanceof CadDrawingCompleteSourceEvidenceError && last.phase === 'admission_unknown')
            throw error;
        if (action.admissionAttempted)
            await cleanup();
        throw new CadDrawingCompleteSourceEvidenceError(error instanceof Error ? error.message : String(error), last, error);
    }
    finally {
        verified = undefined;
        if (ownsClient) {
            try {
                await client.dispose();
            }
            catch (error) {
                throw new CadDrawingCompleteSourceEvidenceError('Closing the source export client failed.', last, error);
            }
        }
    }
}
