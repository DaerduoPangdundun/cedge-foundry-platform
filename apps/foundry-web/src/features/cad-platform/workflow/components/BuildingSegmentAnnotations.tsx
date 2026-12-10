import {CadButton} from '../../native/NativeCadControls';
import type {BuildingItem} from '../domain/buildingQuantities';
import {record} from '../domain/value';

const labels:Record<string,{title:string;station:string;direction:string;more:string;locate:string}> = {
  'zh-CN':{locate:'定位标注',title:'原始关联标注',station:'投影位置（原图单位）',direction:'标注与路径夹角差',more:'还有标注未在此展开，请核对原图。'},
  'zh-HK':{locate:'定位標註',title:'原始關聯標註',station:'投影位置（原圖單位）',direction:'標註與路徑夾角差',more:'尚有標註未在此展開，請核對原圖。'},
  'en-US':{locate:'Locate annotation',title:'Source annotations',station:'Projected station in source units',direction:'Annotation/path angle difference',more:'More annotations are available in the source drawing.'},
  'de-DE':{locate:'Beschriftung finden',title:'Quellbeschriftungen',station:'Projizierte Position in Quelleinheiten',direction:'Winkeldifferenz zwischen Beschriftung und Pfad',more:'Weitere Beschriftungen sind in der Quellzeichnung vorhanden.'},
  'fr-FR':{locate:'Localiser l’annotation',title:'Annotations sources',station:'Position projetée en unités sources',direction:'Différence angulaire entre annotation et trajet',more:'D’autres annotations figurent dans le dessin source.'},
  'es-ES':{locate:'Localizar anotación',title:'Anotaciones de origen',station:'Posición proyectada en unidades de origen',direction:'Diferencia angular entre anotación y trayecto',more:'Hay más anotaciones en el dibujo de origen.'},
};
export function BuildingSegmentAnnotations({item,locale,busy=false,onLocate}:{item:BuildingItem;locale:string;busy?:boolean;onLocate?:(handle:string)=>void}){
  const review=record(item.raw.annotationReview);
  if(item.sourceTable!=='spec_segments'||review.schemaVersion!=='cad-segment-source-annotation-review.v1'
    ||review.sourceSha256!==item.sourceSha256||review.sourceRowId!==item.sourceRowId
    ||review.sourceSnapshotId!==item.sourceSnapshotId||review.targetEntityId!==item.targetEntityId
    ||review.annotationAssignmentApproved!==false||review.quantityEligible!==false||!Array.isArray(review.annotations))return null;
  const copy=labels[locale]??labels['en-US']!;
  return <details data-building-segment-annotations>
    <summary>{copy.title} · {review.annotations.length} / {String(review.totalAnnotations)}</summary>
    <dl>{review.annotations.map(record).map((annotation,index)=><div key={String(annotation.entityId??index)}>
      <dt>{onLocate&&typeof annotation.handle==='string'&&/^[a-f0-9]{1,16}$/iu.test(annotation.handle)
        ?<CadButton type="button" className="cad-button secondary small" disabled={busy}
          aria-label={`${copy.locate} ${annotation.handle}`} title={copy.locate}
          onClick={()=>onLocate(String(annotation.handle).toUpperCase())}>{annotation.handle}</CadButton>
        :String(annotation.handle??annotation.entityId??'')}</dt>
      <dd><span style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{String(annotation.text??'')}{annotation.textTruncated===true?'…':''}</span>
        {typeof annotation.projectedStationRaw==='number'?<small>{copy.station} · {annotation.projectedStationRaw}</small>:null}
        {typeof annotation.directionDeltaDegrees==='number'?<small>{copy.direction} · {annotation.directionDeltaDegrees}°</small>:null}
        <small style={{overflowWrap:'anywhere'}}>{String(annotation.entityId??'')}</small>
      </dd>
    </div>)}</dl>
    {review.truncated===true?<p>{copy.more}</p>:null}
  </details>;
}
