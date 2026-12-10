import {useEffect, useRef, useState, type MutableRefObject, type RefObject, type ReactNode} from "react";
import {createPortal} from "react-dom";
import {CAD_REVIEW_LIMITS, cadReviewMeasurement, cadReviewMeasurements, cadReviewPointFromScreen, parseCadReviewDocument,
  type CadReviewDocument, type CadReviewSnapshot, type CadReviewMark, type CadReviewKind, type CadReviewPoint} from "#shared/applications";
import "./CadReviewEditor.css";
import {cadReviewWorkbook,cadReviewWorkbookRows,cadReviewCsv,cadReviewDownload} from "./CadReviewExport";
import type {CadNativeReviewCandidate} from "./CadAnnotationGeometry";

type View = {x: number; y: number; scale: number};
type Tool = "pan" | "select" | "multi" | CadReviewKind | "rectangle" | "scale";
type Props = {document: CadReviewDocument; onChange: (document: CadReviewDocument) => void; locale: string;
  view: View; viewRef: MutableRefObject<View>; transformRef: RefObject<SVGGElement>; onZoom: (factor: number, x: number, y: number) => void;
  exportPdf?: () => Promise<Uint8Array<ArrayBuffer>>; toolbarTarget?: HTMLElement | null; nativeMeasurements?:CadNativeReviewCandidate[];focusMarkId?:string;readOnly?:boolean;editingRequest?:number;applicationTools?:{label:string;onOpen:()=>void}};
function ReviewToolbar({target,children}:{target?:HTMLElement|null;children:ReactNode}) {return target ? createPortal(children,target) : children;}
const copyEn = {edit: "Edit results", save: "Save version", cancel: "Cancel", pan: "Pan", select: "Select / move", multi: "Multi-select",
  length: "Length", area: "Area", count: "Count", note: "Text", rectangle: "Rectangle", scale: "Calibrate", undo: "Undo", redo: "Redo",
  categories: "Categories", versions: "Versions", original: "Original analysis", newCategory: "New category", rename: "Rename", name: "Category name",
  remove: "Delete", selected: "Selected", text: "Text / comment", tags: "Tags (comma separated)", distance: "Known distance (m)", confirm: "Apply",
  uncalibrated: "Calibrate before measuring lengths or areas", calibrated: "User-calibrated measurements", draft: "Editing — changes retained with this task",
  hint: "Click vertices; double-click or Enter to finish. Esc steps back. Pan exits drawing.", scaleHint: "Pick two points, then enter their real-world distance.",
  reviewOnly: "Manual review measurements", addNode: "Add vertex", deleteNode: "Delete vertex", export: "Export measurements (CSV)",
  version: "Review version", restore: "Restore", failed: "Cannot save this edit. Reduce the number of shapes or vertices.", exportFailed: "Export failed. Wait for the drawing to finish rendering and try again.", color: "Category color", show: "Show / hide",
  finish: "Finish drawing", scope: "This drawing", empty: "Draw a measurement or add a comment.", deleteCategory: "Delete category and its shapes"};
const copyCn: typeof copyEn = {edit: "编辑结果", save: "保存版本", cancel: "取消", pan: "平移", select: "选择／移动", multi: "框选",
  length: "长度", area: "面积", count: "计数", note: "文字", rectangle: "矩形", scale: "校准比例", undo: "撤销", redo: "重做",
  categories: "分类", versions: "版本", original: "原始解析结果", newCategory: "新建分类", rename: "重命名", name: "分类名称",
  remove: "删除", selected: "已选择", text: "文字／备注", tags: "标签（逗号分隔）", distance: "已知距离（米）", confirm: "应用",
  uncalibrated: "先校准比例，再查看长度和面积", calibrated: "按人工校准比例测量", draft: "编辑中 · 改动随当前任务保存",
  hint: "点击添加节点，双击或 Enter 完成；Esc 退回一步；点平移结束绘图。", scaleHint: "选取两点，然后填写它们之间的真实距离。",
  reviewOnly: "人工复核测量", addNode: "添加节点", deleteNode: "删除节点", export: "导出测量表（CSV）",
  version: "复核版本", restore: "恢复", failed: "无法保存此次编辑，请减少图形或节点数量。", exportFailed: "导出失败，请等图纸渲染完成后重试。", color: "分类颜色", show: "显示／隐藏",
  finish: "完成绘图", scope: "当前图纸", empty: "画出测量图形，或添加文字备注。", deleteCategory: "删除分类及其图形"};
const copyHk: typeof copyEn = {...copyCn, edit: "編輯結果", save: "儲存版本", cancel: "取消", pan: "平移", select: "選取／移動", multi: "框選",
  length: "長度", area: "面積", count: "數量", note: "文字", rectangle: "矩形", scale: "校準比例", undo: "復原", redo: "重做", categories: "分類", versions: "版本",
  original: "原始解析結果", newCategory: "新增分類", rename: "重新命名", name: "分類名稱", remove: "刪除", selected: "已選取", text: "文字／備註",
  tags: "標籤（以逗號分隔）", distance: "已知距離（米）", confirm: "套用", uncalibrated: "先校準比例，再查看長度及面積", calibrated: "按人工校準比例測量",
  draft: "編輯中 · 改動隨目前任務儲存", hint: "點擊新增節點，按兩下或 Enter 完成；Esc 退回一步；點選平移結束繪圖。",
  scaleHint: "選取兩點，然後輸入它們之間的實際距離。", reviewOnly: "人工覆核測量", addNode: "新增節點", deleteNode: "刪除節點", export: "匯出測量表（CSV）",
  version: "覆核版本", restore: "還原", failed: "無法儲存此次編輯，請減少圖形或節點數量。", exportFailed: "匯出失敗，請待圖則完成顯示後重試。", color: "分類顏色", show: "顯示／隱藏", finish: "完成繪圖",
  scope: "目前圖則", empty: "繪製測量圖形，或新增文字備註。", deleteCategory: "刪除分類及其圖形"};
const copyDe: typeof copyEn = {edit:"Ergebnisse bearbeiten",save:"Version speichern",cancel:"Abbrechen",pan:"Verschieben",select:"Auswählen / bewegen",multi:"Mehrfachauswahl",
  length:"Länge",area:"Fläche",count:"Anzahl",note:"Text",rectangle:"Rechteck",scale:"Maßstab kalibrieren",undo:"Rückgängig",redo:"Wiederholen",categories:"Kategorien",versions:"Versionen",
  original:"Originalanalyse",newCategory:"Neue Kategorie",rename:"Umbenennen",name:"Kategoriename",remove:"Löschen",selected:"Ausgewählt",text:"Text / Kommentar",tags:"Tags (durch Kommas getrennt)",distance:"Bekannte Entfernung (m)",confirm:"Anwenden",
  uncalibrated:"Vor Längen- und Flächenmessungen kalibrieren",calibrated:"Manuell kalibrierte Messungen",draft:"Bearbeitung · Änderungen werden mit dieser Aufgabe gespeichert",
  hint:"Eckpunkte anklicken; mit Doppelklick oder Enter abschließen. Esc geht einen Schritt zurück. Verschieben beendet das Zeichnen.",scaleHint:"Zwei Punkte wählen und ihre tatsächliche Entfernung eingeben.",
  reviewOnly:"Manuelle Prüfmessungen",addNode:"Eckpunkt hinzufügen",deleteNode:"Eckpunkt löschen",export:"Messungen exportieren (CSV)",version:"Prüfversion",restore:"Wiederherstellen",failed:"Änderung konnte nicht gespeichert werden. Weniger Formen oder Eckpunkte verwenden.",exportFailed:"Export fehlgeschlagen. Nach Abschluss der Darstellung erneut versuchen.",color:"Kategoriefarbe",show:"Ein- / ausblenden",
  finish:"Zeichnung abschließen",scope:"Diese Zeichnung",empty:"Eine Messung zeichnen oder einen Kommentar hinzufügen.",deleteCategory:"Kategorie und zugehörige Formen löschen"};
const copyFr: typeof copyEn = {edit:"Modifier les résultats",save:"Enregistrer la version",cancel:"Annuler",pan:"Déplacer la vue",select:"Sélectionner / déplacer",multi:"Sélection multiple",
  length:"Longueur",area:"Surface",count:"Nombre",note:"Texte",rectangle:"Rectangle",scale:"Étalonner l’échelle",undo:"Annuler la modification",redo:"Rétablir",categories:"Catégories",versions:"Versions",
  original:"Analyse d’origine",newCategory:"Nouvelle catégorie",rename:"Renommer",name:"Nom de la catégorie",remove:"Supprimer",selected:"Sélection",text:"Texte / commentaire",tags:"Étiquettes (séparées par des virgules)",distance:"Distance connue (m)",confirm:"Appliquer",
  uncalibrated:"Étalonner avant de mesurer les longueurs et surfaces",calibrated:"Mesures étalonnées manuellement",draft:"Modification · les changements sont enregistrés avec cette tâche",
  hint:"Cliquer sur les sommets ; terminer par un double-clic ou Entrée. Échap revient en arrière. Déplacer la vue termine le dessin.",scaleHint:"Choisir deux points, puis saisir leur distance réelle.",
  reviewOnly:"Mesures de vérification manuelles",addNode:"Ajouter un sommet",deleteNode:"Supprimer un sommet",export:"Exporter les mesures (CSV)",version:"Version de vérification",restore:"Restaurer",failed:"Impossible d’enregistrer cette modification. Réduire le nombre de formes ou de sommets.",exportFailed:"Échec de l’export. Réessayer une fois le dessin affiché.",color:"Couleur de la catégorie",show:"Afficher / masquer",
  finish:"Terminer le dessin",scope:"Ce dessin",empty:"Dessiner une mesure ou ajouter un commentaire.",deleteCategory:"Supprimer la catégorie et ses formes"};
const copyEs: typeof copyEn = {edit:"Editar resultados",save:"Guardar versión",cancel:"Cancelar",pan:"Desplazar",select:"Seleccionar / mover",multi:"Selección múltiple",
  length:"Longitud",area:"Área",count:"Cantidad",note:"Texto",rectangle:"Rectángulo",scale:"Calibrar escala",undo:"Deshacer",redo:"Rehacer",categories:"Categorías",versions:"Versiones",
  original:"Análisis original",newCategory:"Nueva categoría",rename:"Cambiar nombre",name:"Nombre de categoría",remove:"Eliminar",selected:"Selección",text:"Texto / comentario",tags:"Etiquetas (separadas por comas)",distance:"Distancia conocida (m)",confirm:"Aplicar",
  uncalibrated:"Calibrar antes de medir longitudes y áreas",calibrated:"Mediciones calibradas manualmente",draft:"Edición · los cambios se guardan con esta tarea",
  hint:"Hacer clic en los vértices; terminar con doble clic o Intro. Esc retrocede un paso. Desplazar termina el dibujo.",scaleHint:"Elegir dos puntos e introducir su distancia real.",
  reviewOnly:"Mediciones de revisión manual",addNode:"Añadir vértice",deleteNode:"Eliminar vértice",export:"Exportar mediciones (CSV)",version:"Versión de revisión",restore:"Restaurar",failed:"No se pudo guardar esta edición. Reducir la cantidad de formas o vértices.",exportFailed:"La exportación falló. Esperar a que termine de mostrarse el dibujo e intentarlo de nuevo.",color:"Color de categoría",show:"Mostrar / ocultar",
  finish:"Terminar dibujo",scope:"Este dibujo",empty:"Dibujar una medición o añadir un comentario.",deleteCategory:"Eliminar categoría y sus formas"};
const clone = <T,>(value: T): T => structuredClone(value);
const distance = (a: CadReviewPoint, b: CadReviewPoint) => Math.hypot(a[0]-b[0], a[1]-b[1]);
function segmentDistance(p: CadReviewPoint, a: CadReviewPoint, b: CadReviewPoint): number {
  const dx=b[0]-a[0], dy=b[1]-a[1], divisor=dx*dx+dy*dy, t=divisor ? Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/divisor)) : 0;
  return distance(p,[a[0]+t*dx,a[1]+t*dy]);
}
function contains(p: CadReviewPoint, points: CadReviewPoint[]): boolean {
  let inside=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++) {const a=points[i]!, b=points[j]!;
    if((a[1]>p[1])!==(b[1]>p[1]) && p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) inside=!inside;}
  return inside;
}
function hit(mark: CadReviewMark, p: CadReviewPoint, tolerance: number): boolean {
  if(mark.points.some(point=>distance(point,p)<tolerance))return true;
  if(mark.kind==="area" && contains(p,mark.points))return true;
  return mark.points.some((a,i)=> {const b=mark.points[i+1] ?? (mark.kind==="area" ? mark.points[0] : undefined); return b && segmentDistance(p,a,b)<tolerance;});
}
const path = (points: CadReviewPoint[], close=false) => points.map((p,i)=>`${i ? "L" : "M"}${p[0]} ${p[1]}`).join(" ")+(close ? " Z" : "");
const advancedCopy={
  en:{sources:"Source measurements",copy:"Create editable review copy",sealed:"Original parser quantity",review:"Review quantity",compare:"Compare",current:"Current review",bulk:"Move selected to category",invalid:"Invalid geometry",native:"Source-bound review copy",manual:"Manual measurement",noSources:"No supported single-source straight measurements are available to copy.",versionName:"Version name",comparison:"Comparison only; saved results stay unchanged."},
  zh:{sources:"来源测量",copy:"建立可编辑复核副本",sealed:"原解析数量",review:"复核数量",compare:"对比",current:"当前复核",bulk:"批量移动到分类",invalid:"图形无效",native:"来源绑定的复核副本",manual:"人工测量",noSources:"没有可转换的单来源直线测量；曲线、含孔或仅供显示的边界保留原结果。",versionName:"版本名称",comparison:"仅查看对比，保存的结果未改变。"},
  hk:{sources:"來源測量",copy:"建立可編輯覆核副本",sealed:"原解析數量",review:"覆核數量",compare:"比較",current:"目前覆核",bulk:"批量移至分類",invalid:"圖形無效",native:"綁定來源的覆核副本",manual:"人工測量",noSources:"未有可轉換的單一來源直線測量；曲線、有孔或僅供顯示的邊界保留原結果。",versionName:"版本名稱",comparison:"僅查看比較，已儲存的結果維持不變。"},
  de:{sources:"Quellmessungen",copy:"Bearbeitbare Prüfkopie anlegen",sealed:"Originalmenge des Parsers",review:"Prüfmenge",compare:"Vergleichen",current:"Aktuelle Prüfung",bulk:"Auswahl in Kategorie verschieben",invalid:"Ungültige Geometrie",native:"Quellgebundene Prüfkopie",manual:"Manuelle Messung",noSources:"Keine eindeutige geradlinige Quellmessung zum Kopieren verfügbar.",versionName:"Versionsname",comparison:"Nur Vergleich; gespeicherte Ergebnisse bleiben unverändert."},
  fr:{sources:"Mesures sources",copy:"Créer une copie de vérification modifiable",sealed:"Quantité d’origine du parseur",review:"Quantité vérifiée",compare:"Comparer",current:"Vérification actuelle",bulk:"Déplacer la sélection vers une catégorie",invalid:"Géométrie invalide",native:"Copie de vérification liée à la source",manual:"Mesure manuelle",noSources:"Aucune mesure droite issue d’une source unique disponible à copier.",versionName:"Nom de la version",comparison:"Comparaison seulement ; les résultats enregistrés restent inchangés."},
  es:{sources:"Mediciones de origen",copy:"Crear copia de revisión editable",sealed:"Cantidad original del analizador",review:"Cantidad revisada",compare:"Comparar",current:"Revisión actual",bulk:"Mover selección a categoría",invalid:"Geometría no válida",native:"Copia de revisión vinculada al origen",manual:"Medición manual",noSources:"No hay mediciones rectas de un único origen disponibles para copiar.",versionName:"Nombre de versión",comparison:"Solo comparación; los resultados guardados permanecen intactos."}
};
export function CadReviewEditor({document: provided,onChange,locale,view: renderedView,viewRef,transformRef,onZoom,exportPdf,toolbarTarget,nativeMeasurements=[],focusMarkId,readOnly=false,editingRequest,applicationTools}: Props) {
  const view=viewRef.current ?? renderedView;
  const c=locale==="zh-HK" ? copyHk : locale.startsWith("zh") ? copyCn : locale.startsWith("de") ? copyDe : locale.startsWith("fr") ? copyFr : locale.startsWith("es") ? copyEs : copyEn;
  const a=locale==="zh-HK" ? advancedCopy.hk : locale.startsWith("zh") ? advancedCopy.zh : locale.startsWith("de") ? advancedCopy.de : locale.startsWith("fr") ? advancedCopy.fr : locale.startsWith("es") ? advancedCopy.es : advancedCopy.en;
  const [doc,setDoc]=useState(provided), docRef=useRef(provided), [editing,setEditing]=useState(false), baseline=useRef(provided);
  const editingRef=useRef(editing),lastEditingRequest=useRef<string|null>(null);editingRef.current=editing;
  const [tool,setTool]=useState<Tool>("pan"), [draft,setDraft]=useState<CadReviewPoint[]>([]), [cursor,setCursor]=useState<CadReviewPoint|null>(null);
  const [selected,setSelected]=useState<string[]>([]), [panel,setPanel]=useState<"categories"|"versions"|"sources"|null>(null);
  const [comparison,setComparison]=useState<string|null>(null),[versionName,setVersionName]=useState("");
  const [categoryId,setCategoryId]=useState(provided.current.categories[0]?.id ?? ""), [categoryName,setCategoryName]=useState(""), [categoryKind,setCategoryKind]=useState<CadReviewKind>("length");
  const [undo,setUndo]=useState<CadReviewSnapshot[]>([]), [redo,setRedo]=useState<CadReviewSnapshot[]>([]), [failure,setFailure]=useState<"edit"|"export"|null>(null);
  const [scalePoints,setScalePoints]=useState<[CadReviewPoint,CadReviewPoint]|null>(null), [scaleDistance,setScaleDistance]=useState("");
  const [menu,setMenu]=useState<{id:string;node:number;edge:number;p:CadReviewPoint;x:number;y:number}|null>(null);
  const [tagDraft,setTagDraft]=useState("");
  useEffect(()=>{if(focusMarkId&&provided.current.marks.some(mark=>mark.id===focusMarkId)){setSelected([focusMarkId]);setComparison(null);}},[focusMarkId,provided.sourceSha256]);
  const [exporting,setExporting]=useState(false),[download,setDownload]=useState<{url:string;fileName:string}|null>(null),downloadRef=useRef<string|null>(null);
  useEffect(()=>()=>{if(downloadRef.current)URL.revokeObjectURL(downloadRef.current);},[]);
  function downloadBytes(bytes:Uint8Array<ArrayBuffer>,name:string,mime:string){if(downloadRef.current)URL.revokeObjectURL(downloadRef.current);const value=cadReviewDownload(bytes,name,mime);downloadRef.current=value.url;setDownload(value);}
  const drag=useRef<{pointerId:number;start:CadReviewPoint;before:CadReviewSnapshot;ids:string[];node:number;multi:boolean;moved:boolean}|null>(null);
  const [box,setBox]=useState<[CadReviewPoint,CadReviewPoint]|null>(null);
  useEffect(()=>{if(readOnly){drag.current=null;docRef.current=provided;setDoc(provided);editingRef.current=false;setEditing(false);setTool("pan");setPanel(null);setComparison(null);setDraft([]);setMenu(null);setBox(null);setScalePoints(null);}},[readOnly,provided]);
  useEffect(()=> {if(editingRef.current&&!readOnly&&provided.sourceSha256===docRef.current.sourceSha256&&JSON.stringify(provided.coordinateFrame)===JSON.stringify(docRef.current.coordinateFrame))return;
    if(JSON.stringify(provided)!==JSON.stringify(docRef.current)){docRef.current=provided;setDoc(provided);setSelected([]);setDraft([]);editingRef.current=false;setEditing(false);setTool("pan");setUndo([]);setRedo([]);setComparison(null);}},[provided]);
  function beginEditing(){if(readOnly||editingRef.current)return;baseline.current=clone(docRef.current);editingRef.current=true;setEditing(true);setComparison(null);setUndo([]);setRedo([]);changeTool('select');}
  useEffect(()=>{
    if(readOnly||!Number.isSafeInteger(editingRequest)||Number(editingRequest)<1)return;
    const identity=provided.sourceSha256+':'+editingRequest;if(lastEditingRequest.current===identity)return;
    lastEditingRequest.current=identity;beginEditing();
  },[editingRequest,provided.sourceSha256,readOnly]);
  function publish(next: CadReviewDocument) {
    if(readOnly)return false;
    try {const validated=parseCadReviewDocument(next,provided.sourceSha256); onChange(validated);docRef.current=validated;setDoc(validated);setFailure(null);return true;}
    catch {setFailure("edit");return false;}
  }
  function commit(current:CadReviewSnapshot,before=docRef.current.current) {
    if(publish({...docRef.current,current})){setUndo(values=>[...values.slice(-31),clone(before)]);setRedo([]);}
  }
  function changeTool(next:Tool){setTool(next);setDraft([]);setCursor(null);setMenu(null);setBox(null);}
  function undoEdit(){const snapshot=undo.at(-1);if(!snapshot)return;setRedo(values=>[...values,clone(docRef.current.current)]);setUndo(values=>values.slice(0,-1));publish({...docRef.current,current:snapshot});}
  function redoEdit(){const snapshot=redo.at(-1);if(!snapshot)return;setUndo(values=>[...values,clone(docRef.current.current)]);setRedo(values=>values.slice(0,-1));publish({...docRef.current,current:snapshot});}
  function removeMarks(ids=selected){commit({...docRef.current.current,marks:docRef.current.current.marks.filter(mark=>!ids.includes(mark.id))});setSelected([]);setMenu(null);}
  function addMark(kind:CadReviewKind,points:CadReviewPoint[]) {
    const current=docRef.current.current;let category=current.categories.find(category=>category.id===categoryId && category.kind===kind) ?? current.categories.find(category=>category.kind===kind);
    if(!category){category={id:crypto.randomUUID(),name:c[kind],kind,color:({length:"#0f62fe",area:"#24a148",count:"#8a3ffc",note:"#da1e28"})[kind]};}
    const mark:CadReviewMark={id:crypto.randomUUID(),categoryId:category.id,kind,points,text:kind==="note" ? c.text : "",tags:[]};
    const categories=current.categories.some(item=>item.id===category!.id) ? current.categories : [...current.categories,category];
    commit({...current,categories,marks:[...current.marks,mark]});setCategoryId(category.id);setSelected([mark.id]);if(kind==="note"){changeTool("select");setPanel("categories");}
  }
  function finish(){const minimum=tool==="area" ? 3 : 2;if((tool==="area"||tool==="length") && draft.length>=minimum){addMark(tool,draft);setDraft([]);setCursor(null);}}
  function addNative(candidate:CadNativeReviewCandidate){
    const current=docRef.current.current;
    if(current.marks.some(mark=>mark.source?.resultId===candidate.source.resultId&&mark.source.rowId===candidate.source.rowId&&mark.source.handle===candidate.source.handle))return;
    const category=current.categories.find(category=>category.name===candidate.label&&category.kind===candidate.kind)
      ?? {id:crypto.randomUUID(),name:candidate.label.slice(0,120)||c[candidate.kind],kind:candidate.kind,color:candidate.color};
    const mark:CadReviewMark={id:crypto.randomUUID(),categoryId:category.id,kind:candidate.kind,points:clone(candidate.points),text:"",tags:[],source:clone(candidate.source)};
    commit({...current,categories:current.categories.some(item=>item.id===category.id) ? current.categories : [...current.categories,category],marks:[...current.marks,mark]});
    setCategoryId(category.id);setSelected([mark.id]);setComparison(null);changeTool("select");
  }
  const keyRef=useRef({editing:editing&&!readOnly,tool,draft,selected,undo,redo,finish,changeTool,undoEdit,redoEdit,removeMarks});keyRef.current={editing:editing&&!readOnly,tool,draft,selected,undo,redo,finish,changeTool,undoEdit,redoEdit,removeMarks};
  useEffect(()=> {const key=(event:KeyboardEvent)=> {const state=keyRef.current;if(!state.editing || event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable=true]"))return;
    if(event.key==="Escape"){event.preventDefault();setMenu(null);if(state.draft.length)setDraft(values=>values.slice(0,-1));else state.changeTool("pan");}
    if(event.key==="Enter" && state.draft.length){event.preventDefault();state.finish();}
    if((event.key==="Delete"||event.key==="Backspace") && state.selected.length){event.preventDefault();state.removeMarks();}
    if((event.ctrlKey||event.metaKey) && event.key.toLowerCase()==="z"){event.preventDefault();event.shiftKey ? state.redoEdit() : state.undoEdit();}
    if((event.ctrlKey||event.metaKey) && event.key.toLowerCase()==="y"){event.preventDefault();state.redoEdit();}};
    window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[]);
  const current=doc.current, hidden=current.categories.filter(category=>category.hidden).map(category=>category.id),visible=comparison==="original" ? [] : current.marks.filter(mark=>!hidden.includes(mark.categoryId)), one=selected.length===1 ? current.marks.find(mark=>mark.id===selected[0]) : undefined;
  const compared=comparison&&comparison!=="original" ? doc.versions.find(version=>version.id===comparison) : undefined;
  const measuredRows=cadReviewMeasurements(doc);
  useEffect(()=>setTagDraft(one?.tags.join(", ")??""),[selected.join("|"),one?.id]);
  const pFrom=(event:{clientX:number;clientY:number;currentTarget:EventTarget & Element})=> {const rect=event.currentTarget.getBoundingClientRect();return cadReviewPointFromScreen(event.clientX-rect.left,event.clientY-rect.top,viewRef.current);};
  const format=(value:number|null)=>value===null ? "—" : new Intl.NumberFormat(locale,{maximumFractionDigits:3}).format(value);
  function exportCsv(){downloadBytes(new TextEncoder().encode(cadReviewCsv(doc)),"cad-review-measurements.csv","text/csv;charset=utf-8");}
  return <>
    <svg className="cad-review-overlay" aria-hidden="true"><g ref={transformRef} transform={`translate(${view.x} ${view.y}) scale(${view.scale} ${-view.scale})`}>
      {compared ? <g data-review-comparison={compared.id}>{compared.snapshot.marks.filter(mark=>!compared.snapshot.categories.find(category=>category.id===mark.categoryId)?.hidden).map(mark=>mark.kind==="count" ? <circle key={mark.id} cx={mark.points[0]![0]} cy={mark.points[0]![1]} r={9/view.scale} fill="none" stroke="#525252" strokeWidth={2} strokeDasharray="4 3" vectorEffect="non-scaling-stroke"/> : mark.kind==="note" ? null : <path key={mark.id} d={path(mark.points,mark.kind==="area")} fill="none" stroke="#525252" strokeWidth={2} strokeDasharray="5 4" vectorEffect="non-scaling-stroke"/>)}</g> : null}
      {visible.map(mark=> {const category=current.categories.find(category=>category.id===mark.categoryId)!, p=mark.points[0]!, chosen=selected.includes(mark.id), measurement=cadReviewMeasurement(mark,current.calibration);
        return <g key={mark.id} data-review-mark={mark.id} data-review-kind={mark.kind} data-review-basis={mark.source ? "native_review_copy" : "manual"}>
          {mark.kind==="count" ? <circle cx={p[0]} cy={p[1]} r={7/view.scale} fill={category.color} stroke="#fff" strokeWidth={2} vectorEffect="non-scaling-stroke" /> : mark.kind!=="note" ? <path d={path(mark.points,mark.kind==="area")} fill={mark.kind==="area" ? category.color : "none"} fillOpacity={.18} stroke={category.color} strokeWidth={chosen ? 4 : 2.5} vectorEffect="non-scaling-stroke" /> : null}
          {(mark.kind==="note"||chosen) ? <g transform={`translate(${p[0]} ${p[1]}) scale(1 -1)`}><text x={10/view.scale} y={-10/view.scale} fontSize={14/view.scale} fill={category.color} paintOrder="stroke" stroke="#fff" strokeWidth={3/view.scale}>
            {mark.kind==="note" ? mark.text : `${category.name} · ${format(measurement.quantity)} ${measurement.unit}`}</text></g> : null}
          {editing && !readOnly && chosen && (mark.kind==="length"||mark.kind==="area") ? mark.points.map((point,i)=><circle key={i} cx={point[0]} cy={point[1]} r={5/view.scale} fill="#fff" stroke={category.color} strokeWidth={2} vectorEffect="non-scaling-stroke" data-review-node={i} data-review-transient="true" />) : null}
        </g>;})}
      {draft.length ? <path data-review-transient="true" d={path(cursor ? [...draft,cursor] : draft,tool==="area")} fill={tool==="area" ? "#0f62fe" : "none"} fillOpacity={.12} stroke="#0f62fe" strokeWidth={2} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" /> : null}
      {box ? <rect data-review-transient="true" x={Math.min(box[0][0],box[1][0])} y={Math.min(box[0][1],box[1][1])} width={Math.abs(box[1][0]-box[0][0])} height={Math.abs(box[1][1]-box[0][1])} fill="#0f62fe" fillOpacity={.1} stroke="#0f62fe" strokeWidth={1} vectorEffect="non-scaling-stroke" /> : null}
    </g></svg>
    {editing && !readOnly && tool!=="pan" ? <div className="cad-review-interaction" aria-label={c[tool]} onWheel={event=>{event.preventDefault();const rect=event.currentTarget.getBoundingClientRect();onZoom(event.deltaY>0 ? 1/1.15 : 1.15,event.clientX-rect.left,event.clientY-rect.top);}}
      onPointerDown={event=>{if(event.button!==0 || drag.current)return;event.preventDefault();setMenu(null);const p=pFrom(event);
        if(tool==="count"||tool==="note"){addMark(tool,[p]);return;}
        if(tool==="scale"){if(!draft.length)setDraft([p]);else if(distance(draft[0]!,p)>1e-12){setScalePoints([draft[0]!,p]);setScaleDistance("");setDraft([]);changeTool("pan");}return;}
        if(tool==="length"||tool==="area"){setDraft(values=>values.length<CAD_REVIEW_LIMITS.pointsPerMark && (!values.length || distance(values.at(-1)!,p)>1e-12) ? [...values,p] : values);return;}
        const found=visible.slice().reverse().find(mark=>hit(mark,p,9/viewRef.current.scale));
        const multi=tool==="multi"&&!found;let ids=found ? event.shiftKey ? [...new Set([...selected,found.id])] : selected.includes(found.id) ? selected : [found.id] : [];
        setSelected(ids);const node=found && selected.includes(found.id) ? found.points.findIndex(point=>distance(point,p)<8/viewRef.current.scale) : -1;
        event.currentTarget.setPointerCapture(event.pointerId);drag.current={pointerId:event.pointerId,start:p,before:clone(docRef.current.current),ids,node,multi,moved:false};
        if(multi||tool==="rectangle")setBox([p,p]);}}
      onPointerMove={event=>{const p=pFrom(event);setCursor(p);const movement=drag.current;if(!movement||movement.pointerId!==event.pointerId)return;
        movement.moved ||= distance(p,movement.start)*viewRef.current.scale>3;
        if(movement.multi||tool==="rectangle"){setBox([movement.start,p]);return;}
        if(!movement.moved||!movement.ids.length)return;const dx=p[0]-movement.start[0],dy=p[1]-movement.start[1];
        const marks=movement.before.marks.map(mark=>!movement.ids.includes(mark.id) ? mark : {...mark,points:mark.points.map((point,index)=>movement.node>=0 && movement.ids.length===1 && index!==movement.node ? point : [point[0]+dx,point[1]+dy] as CadReviewPoint)});
        const next={...docRef.current,current:{...movement.before,marks}};docRef.current=next;setDoc(next);}}
      onPointerUp={event=>{const movement=drag.current;if(!movement||movement.pointerId!==event.pointerId)return;const p=pFrom(event);drag.current=null;setBox(null);event.currentTarget.releasePointerCapture?.(event.pointerId);
        if(tool==="rectangle"){if(movement.moved && Math.abs(p[0]-movement.start[0])*viewRef.current.scale>3 && Math.abs(p[1]-movement.start[1])*viewRef.current.scale>3)addMark("area",[movement.start,[p[0],movement.start[1]],p,[movement.start[0],p[1]]]);return;}
        if(movement.multi){setSelected(visible.filter(mark=>mark.points.every(point=>point[0]>=Math.min(p[0],movement.start[0])&&point[0]<=Math.max(p[0],movement.start[0])&&point[1]>=Math.min(p[1],movement.start[1])&&point[1]<=Math.max(p[1],movement.start[1]))).map(mark=>mark.id));return;}
        if(movement.moved && movement.ids.length)commit(docRef.current.current,movement.before);}}
      onPointerCancel={()=>{const movement=drag.current;drag.current=null;setBox(null);if(movement){const next={...docRef.current,current:movement.before};docRef.current=next;setDoc(next);}}}
      onDoubleClick={finish} onContextMenu={event=>{event.preventDefault();if(tool!=="select"&&tool!=="multi")return;const p=pFrom(event), found=visible.slice().reverse().find(mark=>hit(mark,p,9/viewRef.current.scale));if(!found)return;
        setSelected([found.id]);const node=found.points.findIndex(point=>distance(point,p)<8/viewRef.current.scale);let edge=-1,best=Infinity;
        found.points.forEach((a,i)=>{const b=found.points[i+1] ?? (found.kind==="area" ? found.points[0] : undefined);if(b){const d=segmentDistance(p,a,b);if(d<best){best=d;edge=i;}}});
        const rect=event.currentTarget.getBoundingClientRect();setMenu({id:found.id,node,edge,p,x:Math.min(event.clientX-rect.left,rect.width-170),y:Math.min(event.clientY-rect.top,rect.height-130)});}} /> : null}
    {!readOnly ? <ReviewToolbar target={toolbarTarget}><div className="cad-review-controls" role="toolbar" aria-label={c.edit}>
      {!editing ? <button className="primary" onClick={beginEditing}>{c.edit}</button> : <>
        {(["pan","select","multi","length","area","rectangle","count","note","scale"] as Tool[]).map(value=><button key={value} aria-pressed={tool===value} title={c[value]} onClick={()=>changeTool(value)}>{c[value]}</button>)}
        <button disabled={!undo.length} onClick={undoEdit} title="Ctrl+Z">{c.undo}</button><button disabled={!redo.length} onClick={redoEdit} title="Ctrl+Shift+Z">{c.redo}</button>
        <input className="cad-review-version-name" aria-label={a.versionName} placeholder={a.versionName} maxLength={120} value={versionName} onChange={event=>setVersionName(event.target.value)}/>
        <button className="primary" onClick={()=>{const next={...docRef.current,versions:[...docRef.current.versions,{id:crypto.randomUUID(),name:versionName.trim()||`${c.version} ${docRef.current.versions.length+1}`,createdAt:new Date().toISOString(),snapshot:clone(docRef.current.current)}].slice(-CAD_REVIEW_LIMITS.versions)};
          if(publish(next)){setEditing(false);changeTool("pan");setPanel(null);}}}>{c.save}</button><button onClick={()=>{if(publish(baseline.current)){setEditing(false);changeTool("pan");setPanel(null);setSelected([]);}}}>{c.cancel}</button>
      </>}
      {editing||current.categories.length>0?<button aria-expanded={panel==="categories"} onClick={()=>setPanel(panel==="categories" ? null : "categories")}>{c.categories}{current.categories.length>0?<span>{current.categories.length}</span>:null}</button>:null}
      {doc.versions.length>0?<button aria-expanded={panel==="versions"} onClick={()=>setPanel(panel==="versions" ? null : "versions")}>{c.versions}</button>:null}
      {editing&&nativeMeasurements.length>0?<button aria-expanded={panel==="sources"} onClick={()=>setPanel(panel==="sources" ? null : "sources")}>{a.sources}<span>{nativeMeasurements.length}</span></button>:null}
      {comparison ? <button onClick={()=>setComparison(null)}>{a.current}</button> : null}
      {exportPdf ? <button disabled={exporting} title={locale.startsWith("zh") ? "导出当前视图及标注 PDF；适合全图后可导出整图。" : "Export current viewport with annotations; fit the drawing to export the full overview."} onClick={()=>{setExporting(true);setFailure(null);void exportPdf().then(bytes=>downloadBytes(bytes,"cad-annotated-review.pdf","application/pdf")).catch(()=>setFailure("export")).finally(()=>setExporting(false));}}>PDF</button> : null}
      {applicationTools?<button type="button" className="cad-review-application-tools" onClick={applicationTools.onOpen}>{applicationTools.label}</button>:null}
      {download ? <a className="cad-review-download" href={download.url} download={download.fileName}>{download.fileName}</a> : null}
    </div></ReviewToolbar> : null}
    {comparison ? <div className="cad-review-comparison-status" role="status">{a.comparison} {compared?.name??c.original}</div> : null}
    {editing && (draft.length||tool==="scale") ? <div className="cad-review-instruction" role="status">{tool==="scale" ? c.scaleHint : c.hint}
      {(tool==="length"&&draft.length>=2||tool==="area"&&draft.length>=3) ? <button onClick={finish}>{c.finish}</button> : null}</div> : null}
    {failure ? <div className="cad-review-error" role="alert">{failure==="export" ? c.exportFailed : c.failed}</div> : null}
    {menu ? <div className="cad-review-context" style={{left:Math.max(0,menu.x),top:Math.max(0,menu.y)}}>
      {menu.edge>=0 ? <button onClick={()=>{const marks=current.marks.map(mark=>{if(mark.id!==menu.id)return mark;const points=[...mark.points];points.splice(menu.edge+1,0,menu.p);return {...mark,points};});commit({...current,marks});setMenu(null);}}>{c.addNode}</button> : null}
      {menu.node>=0 ? <button disabled={(current.marks.find(mark=>mark.id===menu.id)?.points.length??0)<=(current.marks.find(mark=>mark.id===menu.id)?.kind==="area" ? 3 : 2)} onClick={()=>{commit({...current,marks:current.marks.map(mark=>mark.id!==menu.id ? mark : {...mark,points:mark.points.filter((_,i)=>i!==menu.node)})});setMenu(null);}}>{c.deleteNode}</button> : null}
      <button onClick={()=>removeMarks([menu.id])}>{c.remove}</button></div> : null}
    {scalePoints ? <div className="cad-review-calibration" role="dialog" aria-modal="true" aria-label={c.scale}>
      <label>{c.distance}<input autoFocus type="number" min="0.000000001" step="any" value={scaleDistance} onChange={event=>setScaleDistance(event.target.value)} /></label>
      <button disabled={!Number.isFinite(Number(scaleDistance))||Number(scaleDistance)<=0} onClick={()=>{commit({...current,calibration:{points:scalePoints,distanceMeters:Number(scaleDistance)}});setScalePoints(null);}}>{c.confirm}</button>
      <button onClick={()=>setScalePoints(null)}>{c.cancel}</button></div> : null}
    {panel && !readOnly ? <aside className="cad-review-panel" aria-label={panel==="sources" ? a.sources : c[panel]}><header><strong>{panel==="sources" ? a.sources : c[panel]}</strong><button aria-label={c.cancel} onClick={()=>setPanel(null)}>×</button></header>
      {panel==="versions" ? <>
        <button disabled={editing} aria-pressed={comparison==="original"} onClick={()=>{setComparison(comparison==="original" ? null : "original");setSelected([]);changeTool("pan");}}>{c.original}</button>
        {doc.versions.slice().reverse().map(version=><article key={version.id}><strong>{version.name}</strong><small>{new Date(version.createdAt).toLocaleString(locale)}</small><span>{version.snapshot.marks.length} / {current.marks.length}</span><button disabled={editing} aria-pressed={comparison===version.id} onClick={()=>setComparison(comparison===version.id ? null : version.id)}>{a.compare}</button><button disabled={editing} onClick={()=>{commit(clone(version.snapshot));setComparison(null);setSelected([]);changeTool("pan");}}>{c.restore}</button></article>)}
      </> : panel==="sources" ? <>
        <p className="cad-review-boundary">{a.sealed} · {a.native}</p>{!nativeMeasurements.length ? <p>{a.noSources}</p> : null}
        {nativeMeasurements.map(candidate=><article key={candidate.id}><strong>{candidate.label}</strong><small>{candidate.source.handle} · {candidate.kind}</small><code>{candidate.source.nativeQuantity??"—"} {candidate.source.nativeUnit}</code>
          <button disabled={!editing||current.marks.length>=CAD_REVIEW_LIMITS.marks||current.marks.some(mark=>mark.source?.resultId===candidate.source.resultId&&mark.source.rowId===candidate.source.rowId&&mark.source.handle===candidate.source.handle)} onClick={()=>addNative(candidate)}>{a.copy}</button></article>)}
      </> : <>
        <p className="cad-review-boundary">{c.reviewOnly} · {current.calibration ? c.calibrated : c.uncalibrated}</p>
        {current.categories.map(category=>{const marks=current.marks.filter(mark=>mark.categoryId===category.id), quantities=marks.map(mark=>cadReviewMeasurement(mark,current.calibration).quantity),total=quantities.length ? quantities.some(value=>value===null) ? null : quantities.reduce<number>((sum,value)=>sum+value!,0) : 0;
          return <article key={category.id}><div className="cad-review-category"><input aria-label={`${c.show} ${category.name}`} type="checkbox" checked={!category.hidden} onChange={event=>commit({...current,categories:current.categories.map(item=>item.id===category.id ? {...item,hidden:!event.target.checked} : item)})}/>
            <button className={categoryId===category.id ? "active" : ""} onClick={()=>{setCategoryId(category.id);setCategoryName(category.name);setCategoryKind(category.kind);if(editing)changeTool(category.kind);}}><i style={{background:category.color}}/>{category.name}</button><b>{format(total)} {category.kind==="area" ? "m²" : category.kind==="length" ? "m" : category.kind==="count" ? c.count : ""}</b></div>
            {editing ? <div className="cad-review-category-actions"><input type="color" aria-label={`${c.color} ${category.name}`} value={category.color} onChange={event=>commit({...current,categories:current.categories.map(item=>item.id===category.id ? {...item,color:event.target.value} : item)})}/><button onClick={()=>{setCategoryId(category.id);setCategoryName(category.name);setCategoryKind(category.kind);}}>{c.rename}</button><button aria-label={`${c.deleteCategory} ${category.name}`} onClick={()=>{commit({...current,categories:current.categories.filter(item=>item.id!==category.id),marks:current.marks.filter(mark=>mark.categoryId!==category.id)});setSelected([]);}}>{c.remove}</button></div> : null}</article>;
        })}
        {!current.marks.length ? <p>{c.empty}</p> : null}
        {editing ? <><label>{c.name}<input maxLength={120} value={categoryName} onChange={event=>setCategoryName(event.target.value)}/></label><label>{c.categories}<select value={categoryKind} onChange={event=>setCategoryKind(event.target.value as CadReviewKind)}>{(["length","area","count","note"] as CadReviewKind[]).map(kind=><option key={kind} value={kind}>{c[kind]}</option>)}</select></label>
          <div className="cad-review-category-actions"><button disabled={!categoryName.trim()||current.categories.length>=CAD_REVIEW_LIMITS.categories} onClick={()=>{const id=crypto.randomUUID();commit({...current,categories:[...current.categories,{id,name:categoryName.trim(),kind:categoryKind,color:({length:"#0f62fe",area:"#24a148",count:"#8a3ffc",note:"#da1e28"})[categoryKind]}]});setCategoryId(id);changeTool(categoryKind);}}>{c.newCategory}</button>
            <button disabled={!categoryName.trim()||!current.categories.some(category=>category.id===categoryId)} onClick={()=>commit({...current,categories:current.categories.map(category=>category.id===categoryId ? {...category,name:categoryName.trim()} : category)})}>{c.rename}</button></div>
          {selected.length ? <section><strong>{c.selected} · {selected.length}</strong>{one ? <label>{c.text}<textarea maxLength={1000} value={one.text} onChange={event=>commit({...current,marks:current.marks.map(mark=>mark.id===one.id ? {...mark,text:event.target.value} : mark)})}/></label> : null}
            <label>{a.bulk}<select aria-label={a.bulk} value="" onChange={event=>{const category=current.categories.find(category=>category.id===event.target.value);if(category)commit({...current,marks:current.marks.map(mark=>selected.includes(mark.id)&&mark.kind===category.kind ? {...mark,categoryId:category.id} : mark)});}}><option value="">—</option>{current.categories.filter(category=>selected.every(id=>current.marks.find(mark=>mark.id===id)?.kind===category.kind)).map(category=><option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <label>{c.tags}<input maxLength={640} value={tagDraft} onChange={event=>setTagDraft(event.target.value)}/></label><button onClick={()=>{const tags=tagDraft.split(/[,，]/u).map(tag=>tag.trim()).filter(Boolean).slice(0,8);if(tags.some(tag=>tag.length>80))return;commit({...current,marks:current.marks.map(mark=>selected.includes(mark.id) ? {...mark,tags} : mark)});}}>{c.confirm}</button><button onClick={()=>removeMarks()}>{c.remove}</button></section> : null}
        </> : null}
        <div className="cad-review-measurement-list">{measuredRows.map(row=><article key={row.markId}><strong>{row.categoryName}</strong><small>{row.basis==="manual" ? a.manual : a.native}</small><span>{a.review}: {row.quantity??"—"} {row.unit}</span>{row.source ? <code>{a.sealed}: {row.source.nativeQuantity??"—"} {row.source.nativeUnit} · {row.source.handle}</code> : null}{row.quantityBasis==="invalid_geometry" ? <small role="status">{a.invalid}</small> : null}</article>)}</div>
        <button onClick={exportCsv} disabled={!current.marks.length}>{c.export}</button>
        <button disabled={!current.marks.length} onClick={()=>downloadBytes(cadReviewWorkbook([{name:"Review measurements",rows:cadReviewWorkbookRows(doc)},{name:"Source and calibration",rows:[["source_sha256",doc.sourceSha256],["basis","user_authored_review_not_parser_quantity"],["distance_m",current.calibration?.distanceMeters??null],["calibration_points",current.calibration ? JSON.stringify(current.calibration.points) : "uncalibrated"]]}]),"cad-review-measurements.xlsx","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}>Excel</button>
      </>}
    </aside> : null}
  </>;
}
