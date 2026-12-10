import type {CadPreparedDrawingSourceCopy} from './cadDrawingSourceCopy';
import {CAD_DRAWING_SOURCE_SKIP_EXAMPLE_LIMIT,type CadDrawingSourceSkipReason} from './cadDrawingSourceCopyDiagnostics';

const reasons:readonly CadDrawingSourceSkipReason[]=['hidden','unsupported','annotation','non_coplanar','non_uniform_curve','degenerate','missing_curve_evidence','unsupported_curve_evidence','topology_budget','numeric_range'];

/** Local conversion diagnostics, not source geometry or a parsing-completeness certificate. */
export function cadDrawingSourceCopyDiagnosticsJson(prepared:CadPreparedDrawingSourceCopy):string {
 const copy=prepared.document.sourceCopy,report=prepared.report,diagnostics=report.skippedDiagnostics;
 if(!copy||!diagnostics)throw Error('Source-copy diagnostics are unavailable.');
 const source=copy.source,limit=Math.min(diagnostics.exampleLimit,CAD_DRAWING_SOURCE_SKIP_EXAMPLE_LIMIT);
 const items=diagnostics.examples.slice(0,limit).map(example=>({
  reason:example.reason,handle:example.handle,entityType:example.entityType,sourceInstanceKey:example.sourceInstanceKey,
  primitivePath:[...example.primitivePath],ancestors:example.ancestors.map(ancestor=>({
   handle:ancestor.handle,entityType:ancestor.entityType,blockId:ancestor.blockId,
   ...(ancestor.definitionName!==undefined?{definitionName:ancestor.definitionName}:{}),
   arrayOrdinal:ancestor.arrayOrdinal,rows:ancestor.rows,columns:ancestor.columns,
  })),
 }));
 // Explicit whitelists keep private platform IDs, geometry and incidental fields out of the export.
 return JSON.stringify({
  kind:'cad-source-copy-diagnostics.v1',scope:'bounded_conversion_diagnostics',sourceParsingCompleteness:'not_assessed',
  source:{fileName:source.fileName,sourceSha256:source.sourceSha256,catalogSha256:source.catalogSha256,unitPolicySha256:source.unitPolicySha256,engineRevision:source.engineRevision,payloadSha256:source.payloadSha256},
  units:{unitsCode:copy.unitsCode,scaleToMetres:copy.scaleToMetres,unitSource:copy.unitSource},
  plane:{zMetres:report.planeZMetres,originMetres:[...report.originMetres]},
  counts:{sourceLeafCount:report.sourceLeafCount,convertedEntities:report.convertedEntities,skippedLeaves:report.skippedLeaves,
   skipReasons:Object.fromEntries(reasons.filter(reason=>report.skipReasons[reason]!==undefined).map(reason=>[reason,report.skipReasons[reason]])),
   ...(report.sourceModelEntityCount!==undefined?{sourceModelEntityCount:report.sourceModelEntityCount}:{}),
   ...(report.sourceReachableEntityCount!==undefined?{sourceReachableEntityCount:report.sourceReachableEntityCount}:{}),
  },
  examples:{limit,shown:items.length,omitted:diagnostics.omittedCount+diagnostics.examples.length-items.length,items},
 },null,2);
}
