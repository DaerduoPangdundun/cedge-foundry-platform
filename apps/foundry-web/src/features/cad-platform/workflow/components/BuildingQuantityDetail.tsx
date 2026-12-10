import {CadButton} from "../../native/NativeCadControls";
import {BuildingSegmentAnnotations} from './BuildingSegmentAnnotations';
import {record} from '../domain/value';
import {buildingSourceAuthoredName,buildingSourceSymbol,buildingOpeningEvidence,buildingAreaAssemblyBudget,type BuildingItem,type BuildingPage,type BuildingAreaAssemblyReview} from '../domain/buildingQuantities';
import {buildingSiteBoundaryCopy,buildingSiteBoundaryLabel,buildingQuantityCopy,buildingQuantityPresentationCopy,buildingGeometryReviewCopy,buildingFrameScopeCopy,buildingWallCandidateCopy,buildingSourceInstanceCopy,buildingConicAreaCopy,buildingOpeningCandidateCopy,buildingSourceUnitCopy,buildingSourceSpecificationCopy,buildingSpecificationKindLabel,buildingAreaCoverageCopy,buildingAreaAssemblyCopy} from '../i18n/buildingQuantities';

export function BuildingAreaAssemblyInfo({review,locale}:{review?:BuildingAreaAssemblyReview;locale:string}){
  const copy=buildingAreaAssemblyCopy(locale),state=review?.status==='available'?(review.outlineInventoryCompleteWithinDeclaredPolicy===true?'complete':'partial'):'unavailable',scopes=review?.nativeCoverage?.scopes??[];
  const reason=(code:string)=>Object.hasOwn(copy.reasons,code)?copy.reasons[code as keyof typeof copy.reasons]:copy.otherReason;
  const flag=(value:unknown)=>value===true?copy.yes:value===false?copy.no:copy.unknown;
  return <section data-building-area-assembly={state} role="status"><strong>{copy.title}: {copy.states[state]}</strong><small>{copy.scope}</small>
    {review?.reasonCodes.length?<p data-building-area-assembly-reasons>{review.reasonCodes.map(reason).join(' · ')}</p>:null}
    {scopes.map((scope,index)=>{const budget=buildingAreaAssemblyBudget(scope);return <details key={index} open={scopes.length===1||undefined} data-building-area-assembly-scope><summary>{scope.containerName} · Z {scope.planeElevationRaw}</summary><dl>
      <div><dt>{copy.sourceSegments}</dt><dd data-building-area-assembly-segments>{String(scope.sourceSegmentsUsed)} / {String(scope.sourceSegmentsAvailable)} · {copy.limit} {String(scope.sourceSegmentLimit)}</dd></div>
      <div><dt>{copy.work}</dt><dd data-building-area-assembly-work>{budget.assemblyWorkChecks??copy.unknown} / {budget.assemblyWorkLimit??copy.unknown}</dd></div>
      {budget.boundaryValidationWorkLimit!==null?<div><dt>{copy.boundaryWork}</dt><dd data-building-area-boundary-validation-work>{budget.boundaryValidationWorkChecks} / {budget.boundaryValidationWorkLimit}</dd></div>:null}
      <div><dt>{copy.sourceComplete}</dt><dd>{flag(scope.sourceInputComplete)}</dd></div><div><dt>{copy.traversal}</dt><dd data-building-area-assembly-traversal>{flag(scope.faceTraversalComplete)}</dd></div>
      <div><dt>{copy.outlines}</dt><dd>{String(scope.assembledOutlineCount)}</dd></div>
    </dl></details>;})}
    {review?<details data-building-area-assembly-evidence><summary>{copy.evidence}</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(review,null,2)}</pre></details>:null}
  </section>;
}

export function BuildingQuantityDetail({item,page,locale,busy,onLocate,onLocateAnnotation}:{item:BuildingItem;page:BuildingPage;locale:string;busy:boolean;onLocate:()=>void;onLocateAnnotation?:(handle:string)=>void}){
  const geometry=buildingGeometryReviewCopy(locale),network=item.networkReview,area=item.areaReview,w=buildingWallCandidateCopy(locale),wall=item.sourceTable==='walls'?record(item.raw.wallReview):null;
  const areaCopy=buildingAreaCoverageCopy(locale),areaIncomplete=area?.sourceGraphComplete===false||area?.faceTraversalComplete===false;
  const completeness=(value:unknown)=>value===true?areaCopy.complete:value===false?areaCopy.incomplete:areaCopy.unknown;
  const frameCopy=buildingFrameScopeCopy(locale),frameScope=item.scopeReview;
  const instance=item.sourceTable==='inserts'?item.sourceInstanceReview:undefined,instanceCopy=buildingSourceInstanceCopy(locale),reference=item.referencedDefinition;
  const symbol=instance?buildingSourceSymbol(instance):undefined;
  const opening=item.openingReview,openingCopy=buildingOpeningCandidateCopy(locale),openingOriginal=record(opening?.originalNativeRow),openingEvidence=opening?buildingOpeningEvidence(item):{};
  const openingDimensions=([['widthNormalizedM',openingCopy.widthM],['heightNormalizedM',openingCopy.heightM],['widthRaw',openingCopy.widthRaw],['heightRaw',openingCopy.heightRaw]] as const).filter(([key])=>item.raw[key]!==null&&item.raw[key]!==undefined&&item.raw[key]!=='');
  const specification=item.sourceSpecificationReview,annotationCopy=buildingSourceSpecificationCopy(locale);
  const c=buildingQuantityCopy(locale),p=buildingQuantityPresentationCopy(locale),unit=(value:string)=>value==='m2'?'m²':value==='m3'?'m³':value;
  const native=item.nativeInterval,review=item.intervalReview,target=page.intervalReview?.targets.find(target=>target.targetEntityId===item.targetEntityId);
  const fieldLabels:Record<string,string>=locale==='zh-CN'?{pathLength:'有明确单位的路径长度',centerlineLength:'中心线长度',width:'宽度',height:'高度',outerDiameter:'实际外径',insulationThickness:'保温厚度',netArea:'有明确单位的净面积',grossArea:'毛面积',openingAreas:'洞口面积',thickness:'厚度',rise:'竖向高度',crossSectionArea:'截面面积',uniqueCount:'独立身份数量'}:{};
  return <div className="cad-quantity-detail">
    {page.sourceUnitReview?<section data-building-source-unit-review><strong>{buildingSourceUnitCopy(locale).title}</strong><p>{specification?annotationCopy.unitIndependent:page.sourceUnitReview.scaleToMeters===null?buildingSourceUnitCopy(locale).unknown:page.sourceUnitReview.unitSource==='insunits'&&page.sourceUnitReview.nativeInsUnits==='1'?buildingSourceUnitCopy(locale).inches:buildingSourceUnitCopy(locale).unverified}</p><dl><div><dt>{buildingSourceUnitCopy(locale).code}</dt><dd>{page.sourceUnitReview.nativeInsUnits??c.notSet}</dd></div><div><dt>{buildingSourceUnitCopy(locale).factor}</dt><dd>{page.sourceUnitReview.scaleToMeters??c.notSet}</dd></div><div><dt>{buildingSourceUnitCopy(locale).source}</dt><dd>{page.sourceUnitReview.unitSource}</dd></div></dl></section>:null}
    {frameScope?<details data-building-scope-review><summary>{frameCopy.detail}</summary>
      <p>{frameCopy[String(frameScope.status) as 'unique_inside'|'multiple_inside'|'not_proven_inside'|'unresolved_geometry']}</p>
      {item.sourceFrameId?<p data-building-source-frame>{item.sourceFrameId}</p>:null}<small>{frameCopy.boundary}</small>
    </details>:null}
    {!item.rule?(item.handles[0]?<CadButton type="button" className="cad-button secondary small" disabled={busy||Boolean(specification)} title={specification?annotationCopy.noQuantity:undefined} onClick={onLocate}>{c.locate}</CadButton>:<p>{c.noHandle}</p>):null}
    {specification?<section data-building-source-specification-detail><strong>{annotationCopy.details}</strong><p>{annotationCopy.association}</p><dl>
      <div><dt>{annotationCopy.originalText}</dt><dd>{specification.originalNativeRow.rawText}</dd></div><div><dt>{annotationCopy.kind}</dt><dd data-building-specification-kind-display>{buildingSpecificationKindLabel(specification.originalNativeRow.specKind!,locale)}</dd></div>
      <div><dt>{annotationCopy.primary}</dt><dd>{specification.originalNativeRow.valuePrimary||c.notSet}</dd></div><div><dt>{annotationCopy.secondary}</dt><dd>{specification.originalNativeRow.valueSecondary||c.notSet}</dd></div><div><dt>{annotationCopy.parsedUnit}</dt><dd>{specification.unitEvidence.parsedUnit??c.notSet}</dd></div><div><dt>{annotationCopy.scope}</dt><dd>{specification.originalNativeRow.containerName}</dd></div>
    </dl><p data-building-specification-unit-declaration={String(specification.unitEvidence.sourceDeclarationVerified)}>{specification.unitEvidence.sourceDeclarationVerified?annotationCopy.unitDeclared:annotationCopy.unitUnverified}</p><small>{annotationCopy.noQuantity}</small></section>:null}
    {instance?<section data-building-insert-detail><strong>{instanceCopy.details}</strong><dl>
      <div><dt>{instanceCopy.sourceName}</dt><dd>{String(instance.sourceName)||instanceCopy.unnamed}</dd></div>
      {buildingSourceAuthoredName(item)?<div data-building-authored-name><dt>{instanceCopy.authoredName}</dt><dd>{buildingSourceAuthoredName(item)}</dd></div>:null}
      <div><dt>{c.review}</dt><dd>{instance.nameStatus==='source_named'?instanceCopy.named:instance.nameStatus==='anonymous_unresolved'?instanceCopy.anonymous:instanceCopy.unnamed}</dd></div>
      <div><dt>{instanceCopy.referenceCount}</dt><dd>{String(item.raw.sourceReferenceCount)}</dd></div><div><dt>{instanceCopy.arrayCount}</dt><dd>{String(item.raw.declaredArrayCount)}</dd></div>
      {symbol?<><div><dt>{instanceCopy.symbolFamily}</dt><dd>{instanceCopy.symbolFamilyName(symbol.drawingFamily)}</dd></div>
        <div><dt>{instanceCopy.symbolQuantity}</dt><dd>{symbol.count} {instanceCopy.symbolUnit}</dd></div></>:null}
      <div><dt>{instanceCopy.scope}</dt><dd>{String(item.scope.containerName)} · {String(item.scope.containerType)}</dd></div>
    </dl>{reference?<section data-building-definition-reference-detail><strong>{instanceCopy.referenceRelation}</strong>
      <p>{reference.parent.blockName} → {reference.member.blockName}</p><dl>
        <div><dt>{instanceCopy.referenceMember}</dt><dd>{reference.member.handle}</dd></div>
        <div><dt>{instanceCopy.referenceMemberId}</dt><dd style={{overflowWrap:'anywhere'}}>{reference.member.entityId}</dd></div>
        <div><dt>{instanceCopy.referenceMemberScope}</dt><dd>{reference.member.containerType} · {reference.member.containerName}</dd></div>
        <div><dt>{instanceCopy.referenceMemberLayer}</dt><dd>{reference.member.layer}</dd></div>
      </dl><small>{instanceCopy.referenceBoundary}</small></section>:null}<p>{instanceCopy.partial}</p>
      <details><summary>{instanceCopy.attributes}</summary>{Object.keys(record(instance.attributes)).length?<dl>{Object.entries(record(instance.attributes)).map(([key,value])=><div key={key}><dt>{key}</dt><dd style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{String(value)}</dd></div>)}</dl>:<p>{instanceCopy.noAttributes}</p>}
        <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(instance.attributeEvidence)}</pre>
      </details><details><summary>{instanceCopy.placement}</summary><dl>{Object.entries(record(instance.rawTransform)).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{String(value)}</dd></div>)}</dl></details>
      <small>{instanceCopy.boundary}</small>
    </section>:null}
    {opening?<section data-building-opening-detail><strong>{openingCopy.details}</strong><dl>
      <div><dt>{openingCopy.method}</dt><dd>{openingEvidence.candidateKind==='source_three_line_glazing_graphic'?openingCopy.glazing:
        openingEvidence.rectangularLeaf?openingCopy.rectangularArc:
        openingOriginal.methodVersion==='source-arc-radial-leaf-opening-candidate-v1'?openingCopy.arc:openingCopy.insert}</dd></div>
      <div><dt>{openingCopy.candidateCount}</dt><dd>{String(item.raw.sourceCandidateCount)}</dd></div>
      <div><dt>{openingCopy.placementCount}</dt><dd>{String(item.raw.sourcePlacementCount)}</dd></div>
      <div><dt>{openingCopy.members}</dt><dd data-building-opening-members style={{overflowWrap:'anywhere'}}>{item.handles.join(' · ')}</dd></div>
       {openingDimensions.map(([key,label])=><div key={key}><dt>{label}</dt><dd data-building-opening-dimension={key}>{String(item.raw[key])}</dd></div>)}
     </dl>{!openingDimensions.length?<p data-building-opening-dimensions-unavailable>{openingCopy.sizeUnknown}</p>:null}<p>{openingCopy.dimensionMeaning}</p><small>{openingCopy.boundary}</small>
      <details data-building-opening-member-evidence><summary>{openingCopy.memberEvidence}</summary>
        <dl>{(openingEvidence.rectangularLeaf?[openingEvidence.rectangularLeaf]:Array.isArray(openingEvidence.lineMembers)?openingEvidence.lineMembers:[]).map((value,index)=>{const member=record(value);return <div key={String(member.entityId??index)}><dt>{String(member.handle??'')}</dt><dd style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(member)}</dd></div>;})}</dl>
        <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{String(openingOriginal.evidenceJson)}</pre>
      </details><details><summary>{openingCopy.originalSource}</summary><dl>{Object.entries(openingOriginal).filter(([key])=>key!=='evidenceJson').map(([key,value])=><div key={key}><dt>{key}</dt><dd style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{String(value)}</dd></div>)}</dl></details>
    </section>:null}
    {wall?<details data-building-wall-detail><summary>{w.source}</summary><dl>
      <div><dt>{w.length}</dt><dd>{String(item.raw.lengthM??c.notSet)} {item.raw.lengthM?'m':''}</dd></div>
      <div><dt>{w.spacing}</dt><dd>{String(item.raw.spacingM??c.notSet)} {item.raw.spacingM?'m':''}</dd></div>
      <div><dt>{w.rawSpacing}</dt><dd>{String(item.raw.thickness??c.notSet)}</dd></div>
      <div><dt>{w.plane}</dt><dd>{String(record(wall.sourceScope).primaryPlaneZ)} / {String(record(wall.sourceScope).secondaryPlaneZ)}</dd></div>
      <div><dt>{p.handles}</dt><dd>{String(wall.primaryHandle)} · {String(wall.secondaryHandle)}</dd></div>
      {wall.nativeDecimalDifference===true?<div><dt>{p.nativeDecimalDifferences}</dt><dd>{String(wall.lengthNativeMinusExactM??'—')} / {String(wall.spacingNativeMinusExactM??'—')}</dd></div>:null}
    </dl><small>{w.boundary}</small></details>:null}
    {review?<details className="cad-quantity-native-review"><summary>{p.intervalDetails}</summary>
      <p className={'cad-quantity-interval-badge '+(review.status==='native_decimal_difference'||review.status==='selection_only'?'is-neutral':'is-review')}>{p.intervalStatuses[review.status]}</p>
      <dl><div><dt>{p.targetEntity}</dt><dd>{item.targetEntityId||c.notSet}</dd></div><div><dt>{p.targetHandle}</dt><dd>{item.targetHandle||c.noHandle}</dd></div>
        <div><dt>{p.nativeScope}</dt><dd>{item.nativeScope?.containerName?`${item.nativeScope.containerName}${item.nativeScope.containerType?` · ${item.nativeScope.containerType}`:''}`:p.nativeScopeMissing}</dd></div>
        {native?<><div><dt>{p.intervalRange}</dt><dd>{native.startStationRaw??c.notSet} → {native.endStationRaw??c.notSet}</dd></div><div><dt>{p.nativeTargetLength}</dt><dd>{native.targetLengthRaw}</dd></div><div><dt>{p.nativeRun}</dt><dd>{native.runIndex??c.notSet} / {native.runCount??c.notSet}</dd></div><div><dt>{p.nativeDisposition}</dt><dd>{native.rowKind} · {native.disposition}</dd></div></>:null}
        {review.nativeDecimalDifference?<div className="cad-quantity-native-decimal"><dt>{p.nativeDelta}</dt><dd data-building-native-delta>{review.nativeMinusEndpointRaw??c.notSet}</dd></div>:null}
        <div><dt>{p.targetRunsComplete}</dt><dd>{review.targetRunSelectionComplete?p.yes:p.no}</dd></div><div><dt>{p.targetCoverageComplete}</dt><dd>{review.targetIntervalCoverageComplete?p.yes:p.no}</dd></div>
      </dl>
      {target?<details><summary>{p.rawCoverage}</summary><dl>{(Object.keys(target.rawLengths) as Array<keyof typeof target.rawLengths>).map(key=><div key={key}><dt>{p[key]}</dt><dd>{target.rawLengths[key]??c.notSet}</dd></div>)}</dl></details>:null}
      <small>{p.intervalBoundary}</small>
    </details>:null}
    <BuildingSegmentAnnotations item={item} locale={locale} busy={busy} onLocate={onLocateAnnotation}/>
    {network?<details><summary>{geometry.networkDetails}</summary><dl>
      <div><dt>{geometry.members}</dt><dd>{String(network.nativeMemberCount)}</dd></div>
      <div><dt>{geometry.endpoints}</dt><dd>{String(network.openEndpointCount)}</dd></div>
      <div><dt>{geometry.junctions}</dt><dd>{String(network.branchNodeCount)}</dd></div>
    </dl>{network.memberIdsTruncated?<p>{geometry.truncated}</p>:null}<small>{geometry.networkScope}</small></details>:null}
    {area?<section data-building-area-coverage><strong>{buildingSiteBoundaryLabel(buildingSiteBoundaryCopy(locale),record(area.siteBoundaryReview).role)??areaCopy.title}</strong>
      <p data-building-area-boundary={String(area.boundaryStatus??'unknown')}>{Object.hasOwn(areaCopy.boundaries,String(area.boundaryStatus))?areaCopy.boundaries[String(area.boundaryStatus) as keyof typeof areaCopy.boundaries]:areaCopy.unknownBoundary}</p>
      {areaIncomplete?<p data-building-area-incomplete role="status">{areaCopy.partial}</p>:null}
      <dl><div><dt>{areaCopy.sourceGraph}</dt><dd data-building-area-source-graph={typeof area.sourceGraphComplete==='boolean'?String(area.sourceGraphComplete):'unknown'}>{completeness(area.sourceGraphComplete)}</dd></div>
        <div><dt>{areaCopy.traversal}</dt><dd data-building-area-traversal={typeof area.faceTraversalComplete==='boolean'?String(area.faceTraversalComplete):'unknown'}>{completeness(area.faceTraversalComplete)}</dd></div>
        {typeof area.syntheticClosureCount==='number'&&area.syntheticClosureCount>0?<div><dt>{areaCopy.inferredEdges}</dt><dd data-building-area-inferred-edges>{area.syntheticClosureCount}</dd></div>:null}
      </dl><small>{areaCopy.scope}</small>
      <details><summary>{geometry.areaDetails}</summary>
        {area.sourceHolesAlreadyDeducted===true?<p>{geometry.holes}: {String(area.holeCount)}</p>:null}
        <small data-building-area-method={typeof area.areaMethod==='string'?area.areaMethod:'legacy'}>{['analytic_full_conic_area_sampled_containment_v1','analytic_source_circle_v1'].includes(String(area.areaMethod))?buildingConicAreaCopy(locale):geometry.areaScope}</small>
      </details>
    </section>:null}
    {area?<BuildingAreaAssemblyInfo review={page.areaAssemblyReview} locale={locale}/>:null}
    {item.calculations.some(calc=>calc.issues.some(issue=>issue.code==='nonzero_result_below_reporting_precision'))?<p data-building-precision-review>{p.precisionReview}</p>:null}
    <details><summary>{p.details}</summary>
      {item.rule?<><p>{c.rulesVersion}: {item.rule.version}</p><p>{c.formula}: {item.rule.formula} · {unit(item.rule.unit)}</p><strong>{c.fields}</strong><ul>{item.rule.fields.map(field=><li key={String(field.id)}>{String(field.label)}<small>{String(field.basis)}</small></li>)}</ul></>:<>
        <p>{review?p.calculationScope:c.scope}: {String(item.scope.containerName==='not_established'?c.notSet:item.scope.containerName??c.notSet)}</p>
        {item.sourceTable==='spaces'&&item.label?<p>{p.nearbyText}: {item.label}</p>:null}
        {(item.raw.pathLength!==null&&item.raw.pathLength!==undefined||item.raw.area!==null&&item.raw.area!==undefined)?<p>{c.raw}: <span data-building-raw-value>{String(item.raw.pathLength??item.raw.area)}</span> · {c.sourceUnit}: {item.unitUnknown?c.notSet:String(item.raw.unitSource??c.notSet)}</p>:null}
        {item.specification?.primary?<p>{p.rawSpecification}: {item.specification.primary}{item.specification.secondary?` × ${item.specification.secondary}`:''} {item.specification.unit}</p>:null}
        {item.calculations.map(calc=><section key={calc.ruleId}><strong>{calc.label}</strong><p>{c.formula}: {calc.formula}</p><b>{calc.candidateQuantity===null?calc.status==='needs_review'?c.review:c.unknown:`${calc.candidateQuantity} ${unit(calc.unit)}`}</b>
          {calc.missingFields.length?<p>{c.missing}: {calc.missingFields.map(field=>fieldLabels[field]??field).join('、')}</p>:null}
          {Object.keys(calc.inputs).length?<details><summary>{c.inputs}</summary><dl>{Object.entries(calc.inputs).map(([key,value])=>{const fact=record(value),witness=record(fact.witness);return <div key={key}><dt>{fieldLabels[key]??key}</dt><dd>{String(fact.value??'')} {unit(String(fact.unit??''))}<small>{String(witness.rowId??'')} · {String(witness.field??'')}</small></dd></div>;})}</dl></details>:null}
        </section>)}
      </>}
    </details>
    <details><summary>{c.source}</summary><dl>
      {specification?<div><dt>{annotationCopy.kind} · {c.raw}</dt><dd data-building-specification-kind-raw>{specification.originalNativeRow.specKind}</dd></div>:null}
      <div><dt>{p.sourceId}</dt><dd>{item.sourceRowId}</dd></div><div><dt>{p.objectId}</dt><dd>{item.id}</dd></div>
      <div><dt>{p.handles}</dt><dd>{item.handles.length?item.handles.join(' · '):c.noHandle}</dd></div>
      <div><dt>{p.sourceSnapshot}</dt><dd>{item.sourceSnapshotId}</dd></div><div><dt>{p.pageSnapshot}</dt><dd>{page.snapshot}</dd></div>
      <div><dt>SHA-256</dt><dd>{item.sourceSha256}</dd></div><div><dt>{p.resultId}</dt><dd>{page.resultId}</dd></div>{page.resultSha256?<div><dt>{p.resultSeal}</dt><dd>{page.resultSha256}</dd></div>:null}
    </dl></details>
  </div>;
}
