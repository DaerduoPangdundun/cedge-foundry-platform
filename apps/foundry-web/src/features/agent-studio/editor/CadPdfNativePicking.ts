import type { DrawItem } from "./CadViewerScene";
import type { CadEvidencePreview, CadNativePdfSelection } from "./CadAnnotationGeometry";
import { drawingDocumentNativeSelectionPointer, pickDrawingDocumentNativeSelection, type DrawingDocumentNativeSelectionResult } from "../../free-application/documents/freeApplicationDrawingDocumentSelection";
import type { DrawingDocumentIndexSourceRef } from "../../free-application/documents/freeApplicationDrawingDocumentIndex";
type View = { scale: number; x: number; y: number };

export type CadPdfNativePick = {
  reason?: "unavailable" | "changed" | "mapping";
  result?: DrawingDocumentNativeSelectionResult;
  candidates: DrawItem[][];
};
export function samePdfFrame(a: CadEvidencePreview["documentPage"], b: CadEvidencePreview["documentPage"]) {
  return Boolean(a && b && a.coordinateSystem === b.coordinateSystem && a.pageNumber === b.pageNumber && a.pageFingerprint === b.pageFingerprint
    && a.width === b.width && a.height === b.height && a.rotation === b.rotation && a.cropBox.every((n, i) => n === b.cropBox[i]));
}
export function sameNativeBinding(a: CadNativePdfSelection["binding"], b: CadNativePdfSelection["binding"]) {
  return Object.keys(a).every(key => a[key as keyof typeof a] === b[key as keyof typeof b]);
}
function currentNativeRef(ref: DrawingDocumentIndexSourceRef, native: CadNativePdfSelection) {
  const binding=native.binding;
  return ref.sourceSha256===binding.sourceSha256 && ref.pageNumber===binding.pageNumber && ref.pageFingerprint===native.viewFrame.pageFingerprint
    && ref.indexResultId===binding.indexResultId && ref.indexResultSha256===binding.indexResultSha256 && ref.indexManifestSha256===binding.indexManifestSha256
    && ref.quantityEligible===false && ref.recordId===ref.nativeRecord.id && ref.nativeRecord.kind==="vector" && ref.nativeRecord.quantityEligible===false
    && ref.pathId===ref.nativeRecord.pathId;
}
function itemMatchesNativeRef(item: DrawItem, ref: DrawingDocumentIndexSourceRef, expected: CadNativePdfSelection["scene"]["model"][number] | undefined) {
  if (item.entity[0]!==ref.recordId || item.entity[1]!=="PDF_VECTOR" || item.ancestorHandles.length || item.matrix.some((n,i)=>n!==[1,0,0,1,0,0][i])
    || ref.nativeRecord.kind!=="vector" || !ref.displayed) return false;
  return Boolean(expected && expected[0]===ref.recordId && expected[1]==="PDF_VECTOR" && item.entity[2]===expected[2]
    && JSON.stringify(item.entity[4])===JSON.stringify(expected[4]));
}
/** Maps certified native hits to exact sealed source records in the shared scene. A path index alone is never source authority. */
export function cadPdfNativePickAtPoint(options: {
  native?: CadNativePdfSelection;
  sourceSha256?: string;
  coordinateFrame?: CadEvidencePreview["documentPage"];
  drawItems: readonly DrawItem[];
  hidden: ReadonlySet<number>;
  view: View;
  screenPoint: [number,number];
}): CadPdfNativePick {
  const native=options.native;
  if(!native)return {reason:"unavailable",candidates:[]};
  if(!sameNativeBinding(native.binding,native.model.binding) || options.sourceSha256!==native.binding.sourceSha256
    || native.model.coordinateFrame.pageFingerprint!==native.binding.pageFingerprint || native.model.coordinateFrame.pageNumber!==native.binding.pageNumber
    || !samePdfFrame(options.coordinateFrame,native.viewFrame)
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(native.queryResultId)
    || !/^[a-f0-9]{64}$/u.test(native.queryResultSha256))return {reason:"changed",candidates:[]};
  try{
    const pointer=drawingDocumentNativeSelectionPointer({screenPoint:options.screenPoint,view:options.view,coordinateFrame:native.model.coordinateFrame,
      viewFrame:native.viewFrame,extraRotation:native.extraRotation,pixelTolerance:5});
    const result=pickDrawingDocumentNativeSelection(native.model,{binding:native.binding,point:pointer.point,tolerance:pointer.tolerance});
    const candidates:DrawItem[][]=[],byId=new Map(options.drawItems.map(item=>[item.entity[0],item])),projectionById=new Map(native.scene.model.map(entity=>[entity[0],entity]));
    let mappingUnproved=false;
    for(const hit of result.hits){
      const primary=native.sourceRefs.find(ref=>ref.recordId===hit.recordId && currentNativeRef(ref,native)
        && ref.nativeRecord.ordinal===hit.ordinal && ref.pathId===hit.pathId);
      const primaryItem=primary?byId.get(primary.recordId):undefined;
      if(!primary || !primaryItem || !itemMatchesNativeRef(primaryItem,primary,projectionById.get(primary.recordId))){mappingUnproved=true;continue;}
      if(options.hidden.has(primaryItem.entity[2]) || primaryItem.ancestorLayers.some(layer=>options.hidden.has(layer)))continue;
      if(hit.mode==="stroke"){candidates.push([primaryItem]);continue;}
      const members:DrawItem[]=[];
      for(const ref of native.sourceRefs){
        if(ref.pathId!==hit.pathId || !currentNativeRef(ref,native))continue;
        const item=byId.get(ref.recordId);
        if(!item || !itemMatchesNativeRef(item,ref,projectionById.get(ref.recordId))){mappingUnproved=true;continue;}
        if(!options.hidden.has(item.entity[2]) && !item.ancestorLayers.some(layer=>options.hidden.has(layer)))members.push(item);
      }
      if(members.length)candidates.push(members);
    }
    return {result,candidates,...(mappingUnproved?{reason:"mapping" as const}:{})};
  }catch{return {reason:"unavailable",candidates:[]};}
}

export const PDF_NATIVE_PICK_COPY={
  "en-US":{revisionOnly:"Native revision record bounds are shown; thin bounds may be widened for display. Native shape selection is not enabled.",textOnly:"Verified text match bounds are shown; native shape selection is not enabled.",title:"Native shape selection",loaded:"Loaded",partial:"Only loaded, verifiable shapes can be selected.",unavailable:"Native selection data is unavailable. Load the native index and its source records.",changed:"The source or page changed. Reload native selection data.",mapping:"Some source shapes have no verified displayed outline.",limits:"Some endpoints, styles or clips cannot yet be verified.",budget:"Selection reached its processing limit. Narrow the scope and retry.",ambiguous:"Multiple native candidates occur here. Verify the selected source.",raster:"The original page remains visible; selection does not prove final pixel visibility."},
  "zh-HK":{revisionOnly:"現正顯示原生差異記錄的包圍範圍，幼線範圍可能加闊顯示；原生圖形點選尚未啟用。",textOnly:"現正顯示已核驗的文字匹配範圍；原生圖形點選尚未啟用。",title:"原生圖形點選",loaded:"已載入",partial:"目前只可選取已讀取及可核對的圖形。",unavailable:"未有原生選取資料，請先載入原生索引及來源記錄。",changed:"來源或圖頁已變更，請重新載入原生選取資料。",mapping:"部分來源圖形未有可核對的顯示輪廓。",limits:"部分端點、樣式或裁切仍未能核對。",budget:"點選已達處理上限，請縮小範圍後再試。",ambiguous:"此處有多個原生候選，請核對已選來源。",raster:"原圖維持顯示；點選不代表已證明最終像素可見性。"},
  "zh-CN":{revisionOnly:"当前显示原生差异记录的包围范围，细线范围可能加宽显示；原生图形点选尚未启用。",textOnly:"当前显示已核验文字匹配范围；原生图形点选尚未启用。",title:"原生图形点选",loaded:"已加载",partial:"目前只能选择已读取且可核对的图形。",unavailable:"缺少原生选择数据，请先加载原生索引和来源记录。",changed:"来源或图页已改变，请重新加载原生选择数据。",mapping:"部分来源图形缺少可核对的显示轮廓。",limits:"部分端点、样式或裁切仍无法核对。",budget:"点选已达处理上限，请缩小范围后重试。",ambiguous:"此处有多个原生候选，请核对已选来源。",raster:"原图保持显示；点选不代表已证明最终像素可见性。"},
  "ja-JP":{revisionOnly:"ネイティブ差分レコードの境界を表示しています。細い境界は表示用に広げられる場合があります。図形の選択は有効ではありません。",textOnly:"検証済みの文字一致範囲を表示しています。ネイティブ図形の選択は有効になっていません。",title:"ネイティブ図形の選択",loaded:"読み込み済み",partial:"読み込み済みで検証できる図形のみ選択できます。",unavailable:"ネイティブ選択データがありません。索引と元のレコードを読み込んでください。",changed:"元のデータまたはページが変更されました。選択データを再読み込みしてください。",mapping:"一部の元の図形には検証済みの表示輪郭がありません。",limits:"一部の端点、スタイル、クリップは未検証です。",budget:"選択の処理上限に達しました。範囲を絞って再試行してください。",ambiguous:"この位置には複数の候補があります。選択した元データを確認してください。",raster:"元のページは表示されたままです。選択は最終的な画素の可視性を証明しません。"},
  "de-DE":{revisionOnly:"Grenzen nativer Änderungsdatensätze werden angezeigt. Schmale Grenzen können zur Anzeige verbreitert werden. Die native Formauswahl ist nicht aktiviert.",textOnly:"Geprüfte Texttrefferbereiche werden angezeigt; die native Formauswahl ist noch nicht aktiviert.",title:"Native Formauswahl",loaded:"Geladen",partial:"Nur geladene, überprüfbare Formen sind auswählbar.",unavailable:"Native Auswahldaten fehlen. Laden Sie den Index und die Quelldatensätze.",changed:"Quelle oder Seite geändert. Laden Sie die Auswahldaten erneut.",mapping:"Einige Quellformen haben keine überprüfte sichtbare Kontur.",limits:"Einige Endpunkte, Stile oder Beschneidungen sind noch nicht überprüfbar.",budget:"Verarbeitungslimit erreicht. Grenzen Sie den Bereich ein und versuchen Sie es erneut.",ambiguous:"Hier liegen mehrere native Kandidaten. Prüfen Sie die ausgewählte Quelle.",raster:"Die Originalseite bleibt sichtbar; die Auswahl beweist keine endgültige Pixelsichtbarkeit."},
  "fr-FR":{revisionOnly:"Les limites des enregistrements natifs comparés sont affichées. Les limites fines peuvent être élargies à l’écran. La sélection native n’est pas activée.",textOnly:"Les limites du texte correspondant ont été vérifiées et sont affichées ; la sélection des formes natives n’est pas activée.",title:"Sélection des formes natives",loaded:"Chargés",partial:"Seules les formes chargées et vérifiables sont sélectionnables.",unavailable:"Données natives indisponibles. Chargez l’index et les enregistrements source.",changed:"La source ou la page a changé. Rechargez les données de sélection.",mapping:"Certaines formes source n’ont pas de contour affiché vérifié.",limits:"Certains points, styles ou découpages restent à vérifier.",budget:"Limite de traitement atteinte. Réduisez la zone puis réessayez.",ambiguous:"Plusieurs candidats natifs sont présents. Vérifiez la source sélectionnée.",raster:"La page originale reste visible ; la sélection ne prouve pas la visibilité finale des pixels."},
  "es-ES":{revisionOnly:"Se muestran los límites de los registros nativos comparados. Los límites finos pueden ampliarse para mostrarlos. La selección nativa no está habilitada.",textOnly:"Se muestran los límites verificados de la coincidencia de texto; la selección de formas nativas aún no está habilitada.",title:"Selección de formas nativas",loaded:"Cargados",partial:"Solo se pueden seleccionar formas cargadas y verificables.",unavailable:"Faltan datos nativos. Cargue el índice y los registros de origen.",changed:"Cambió el origen o la página. Vuelva a cargar los datos de selección.",mapping:"Algunas formas de origen no tienen un contorno mostrado verificado.",limits:"Aún no se pueden verificar algunos extremos, estilos o recortes.",budget:"Se alcanzó el límite de procesamiento. Reduzca el área e inténtelo de nuevo.",ambiguous:"Hay varios candidatos nativos aquí. Verifique el origen seleccionado.",raster:"La página original permanece visible; la selección no demuestra la visibilidad final de los píxeles."}
} as const;
export const PDF_NATIVE_LAYER_COPY={"en-US":"Native overlay layers (record filter only)","zh-HK":"原生輪廓圖層（只篩選記錄）","zh-CN":"原生轮廓图层（仅筛选记录）",
  "ja-JP":"ネイティブ輪郭レイヤー（レコードのみ絞り込み）","de-DE":"Native Konturebenen (nur Datensatzfilter)","fr-FR":"Calques des contours natifs (filtre des enregistrements)","es-ES":"Capas de contornos nativos (solo filtro de registros)"} as const;

