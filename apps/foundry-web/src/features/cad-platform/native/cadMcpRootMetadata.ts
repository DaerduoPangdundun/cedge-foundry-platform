import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadSourceDisplayBinding} from '../source/cadSourceDisplayContracts';
import {readCadQuantityPins} from './cadMcpQuantities';
import {assertCadSourceEvidenceSource,type CadSourceEvidencePage} from './cadMcpSourceEvidence';

export const CAD_ROOT_METADATA_FIELDS = ['entityId','handle','containerType','containerName','entityType','layer'];
export type CadRootMetadataSelection = Readonly<{handles: readonly string[]; response: Record<string,unknown>}>;
/** Local source identities from complete native pages, never an authority or a stored result. */
export type CadRootMetadataReferences = Readonly<{
    projectId: string;
    file: CadProjectDrawing;
    binding: CadSourceDisplayBinding;
    selections: readonly CadRootMetadataSelection[];
}>;
const entityId = /^cad-entity:[a-f0-9]{32}$/u;
function fail(message:string):never { throw Error(`Invalid source root metadata: ${message}`); }
function object(value:unknown):Record<string,unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('expected an object');
    return value as Record<string,unknown>;
}
function pins(binding:CadSourceDisplayBinding) {
    return {expectedCatalogSha256:binding.catalogSha256,expectedUnitPolicySha256:binding.unitPolicySha256,expectedEngineRevision:binding.engineRevision};
}
function flatIdentity(value:unknown):string {
    return JSON.stringify(Object.fromEntries(Object.entries(object(value)).sort(([left],[right])=>left.localeCompare(right))));
}
/** Preserve the complete handle selection, including every entity type sharing a handle. */
export function readCadModelRootMetadataPage(response:unknown,handles:readonly string[],projectId:string,file:CadProjectDrawing,binding:CadSourceDisplayBinding):CadSourceEvidencePage {
    if (!Array.isArray(handles) || !handles.length || handles.length > 20 || new Set(handles).size !== handles.length
        || handles.some(handle=>typeof handle !== 'string' || !/^[A-F0-9]{1,16}$/u.test(handle))) return fail('root handle selection changed');
    const outer=object(response),expected=pins(binding),body=object(outer.value),page=object(body.page);
    if (flatIdentity(readCadQuantityPins(outer)) !== flatIdentity(expected)) return fail('root metadata authority changed');
    assertCadSourceEvidenceSource(body.source,projectId,file,expected);
    if (body.table !== 'entities' || body.candidateOnly !== true || body.quantityEligible !== false) return fail('root metadata table contract changed');
    if (!Array.isArray(body.fields) || body.fields.length !== CAD_ROOT_METADATA_FIELDS.length) return fail('root metadata fields changed');
    const names=body.fields.map(field=>object(field).name);
    if (new Set(names).size !== CAD_ROOT_METADATA_FIELDS.length || names.some(name=>typeof name !== 'string' || !CAD_ROOT_METADATA_FIELDS.includes(name))) return fail('root metadata fields changed');
    if (page.offset !== 0 || page.returnedRows !== handles.length || page.totalRows !== handles.length || page.nextOffset !== null
        || page.sourceSha256 !== file.sha256 || typeof page.snapshotId !== 'string' || !page.snapshotId || page.snapshotId.length > 512
        || !Array.isArray(body.records) || body.records.length !== handles.length) return fail('root metadata selection is incomplete');
    const seen=new Set<string>(),ids=new Set<string>();
    for (const value of body.records) {
        const row=object(value);
        if (Object.keys(row).length !== CAD_ROOT_METADATA_FIELDS.length || CAD_ROOT_METADATA_FIELDS.some(field=>typeof row[field] !== 'string')
            || !handles.includes(String(row.handle)) || seen.has(String(row.handle)) || ids.has(String(row.entityId)) || !entityId.test(String(row.entityId))
            || row.entityType !== 'INSERT' || row.containerType !== 'layout' || row.containerName !== 'Model') return fail('root INSERT identity is ambiguous');
        seen.add(String(row.handle));ids.add(String(row.entityId));
    }
    return {table:'entities',fields:body.fields as {name:string}[],records:body.records as Record<string,string>[],
        page:page as CadSourceEvidencePage['page'],source:object(body.source),coverage:body.coverage===undefined?{}:object(body.coverage)};
}
export function readCadRootMetadataReferences(refs:CadRootMetadataReferences,projectId:string,file:CadProjectDrawing,binding:CadSourceDisplayBinding) {
    if (!refs || refs.projectId !== projectId || flatIdentity(refs.file) !== flatIdentity(file) || flatIdentity(refs.binding) !== flatIdentity(binding)
        || !Array.isArray(refs.selections)) return fail('root metadata scope changed');
    const records=new Map<string,Record<string,string>>(),ids=new Set<string>();
    let source:Record<string,unknown>|undefined;
    for (const selection of refs.selections) {
        const page=readCadModelRootMetadataPage(selection.response,selection.handles,projectId,file,binding);
        if (source && JSON.stringify(source) !== JSON.stringify(page.source)) return fail('root metadata source context changed');
        source=page.source;
        for (const row of page.records) {
            if (records.has(row.handle!) || ids.has(row.entityId!)) return fail('root INSERT identity is ambiguous');
            records.set(row.handle!,row);ids.add(row.entityId!);
        }
    }
    return {records,source};
}
function freezeReferences(value:unknown):void {
    if (!value || typeof value !== 'object') return;
    for (const child of Object.values(value)) freezeReferences(child);
    Object.freeze(value);
}
export function createCadRootMetadataReferences(projectId:string,file:CadProjectDrawing,binding:CadSourceDisplayBinding,selections:readonly CadRootMetadataSelection[]):CadRootMetadataReferences {
    const refs=structuredClone({projectId,file,binding,selections});
    readCadRootMetadataReferences(refs,projectId,file,binding);
    freezeReferences(refs);
    return refs;
}
