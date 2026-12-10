import {CadButton,CadInput,CadTextArea} from "../../../native/NativeCadControls";
import {useEffect, useId, useRef, useState, type PointerEvent} from 'react';
import type {PdfCompareSide} from '../domain/pdfComparison';
import type {PdfOperatorSheetDraft} from '../domain/pdfOperatorSheetReview';

export type PdfOperatorRegionPreview = {url: string; width: number; height: number};
type Props = {
  sides: PdfCompareSide[];
  value: PdfOperatorSheetDraft[];
  onChange: (drafts: PdfOperatorSheetDraft[]) => void;
  busy: boolean;
  locale: string;
  onPreviewRegion?: (sideIndex: number, bounds: number[]) => Promise<PdfOperatorRegionPreview>;
};
type Point = [number, number];
const emptyDraft = (): PdfOperatorSheetDraft => ({bounds: null, drawingId: '', title: '', revision: ''});
const english = {
  heading: 'Manual title-block review', intro: 'Select each title block and transcribe the drawing number exactly as printed. Title and revision are optional. Leave unreadable text blank.',
  enable: 'Start manual title-block review', clearAll: 'Clear both manual records', original: 'Original', revised: 'Revised', page: 'Page',
  provenance: 'Operator review records (operator_review). These entries are manual observations; they do not become native text or OCR results and do not confirm the sheet pair.',
  exact: 'Keep every character and suffix: 1601 and 1601A remain different drawing numbers.', picker: 'Title-block area selection', corners: 'Select two corners', drag: 'Drag a rectangle',
  chooseFirst: 'Select the first corner, then the opposite corner. You can also enter the four coordinates below.', chooseSecond: 'Select the opposite corner to finish the title-block area.', dragHint: 'Drag across the title block. The selected area is bounded by this page.',
  zoomIn: 'Zoom in', zoomOut: 'Zoom out', full: 'Full page', fit: 'Zoom to selected area', pan: 'Pan preview', clearArea: 'Clear area',
  coordinates: 'Area coordinates in PDF page points (Y increases upwards)', applyCoordinates: 'Apply coordinates', coordinatesPending: 'Coordinate edits have not been applied. Apply a valid area to retain it.',
  invalidArea: 'Enter two different corners within this page: X min < X max and Y min < Y max.', drawingId: 'Drawing number (required)', title: 'Title (optional)', revision: 'Revision text (optional)',
  preview: 'Read high-resolution source area', previewLoading: 'Reading source area…', previewFailed: 'The source area could not be opened. Retry after checking the page; the manual text is retained.',
  previewUnavailable: 'High-resolution source-area reading is not available in this view.', previewCaption: 'Source pixels for the selected area', closePreview: 'Close source-area preview',
  previewZoom: 'Source-area preview zoom', selected: 'Selected area', noArea: 'No title-block area selected', completed: 'of', records: 'areas and drawing numbers entered', cancelPick: 'Cancel corner selection'
};
type Copy = typeof english;
const copies: Record<string, Copy> = {
  'en': english,
  'zh-CN': {heading: '人工标题栏复核', intro: '在两版分别圈选标题栏，按原图逐字录入图号。标题和修订文字选填，无法辨读的内容留空。', enable: '开启人工标题栏复核', clearAll: '清除两侧人工记录', original: '原版', revised: '修订版', page: '页', provenance: '人工复核记录（operator_review）。录入内容属于人工观察，不会成为原生文字或 OCR 结果，也不会自动确认图纸配对。', exact: '保留每个字符和后缀：1601 与 1601A 仍是不同图号。', picker: '标题栏范围选择图', corners: '选择两个角', drag: '拖选矩形', chooseFirst: '先选标题栏一角，再选对角；也可在下方输入四个坐标。', chooseSecond: '请选择对角，完成标题栏范围。', dragHint: '按住拖过标题栏，范围限制在当前页内。', zoomIn: '放大', zoomOut: '缩小', full: '整页', fit: '放大已选区域', pan: '移动预览', clearArea: '清除范围', coordinates: '范围坐标：PDF 页点，Y 轴向上', applyCoordinates: '应用坐标', coordinatesPending: '坐标修改尚未应用，请应用有效范围后再留据。', invalidArea: '请输入页内两个不同的角：X 最小值小于最大值，Y 最小值小于最大值。', drawingId: '逐字图号（必填）', title: '逐字标题（选填）', revision: '逐字修订文字（选填）', preview: '读取区域高清原图', previewLoading: '正在读取区域原图…', previewFailed: '区域原图未能打开，请核对页面后重试；人工录入文字仍保留。', previewUnavailable: '当前视图尚未提供区域高清原图读取。', previewCaption: '已选范围的原图像素', closePreview: '关闭区域原图预览', previewZoom: '区域原图预览缩放', selected: '已选范围', noArea: '尚未选择标题栏范围', completed: '/', records: '侧已填写范围与图号', cancelPick: '取消选角'},
  'zh-HK': {heading: '人工標題欄覆核', intro: '在兩版分別圈選標題欄，按原圖逐字輸入圖號。標題及修訂文字選填，無法辨讀的內容留空。', enable: '開啟人工標題欄覆核', clearAll: '清除兩側人工記錄', original: '原版', revised: '修訂版', page: '頁', provenance: '人工覆核記錄（operator_review）。輸入內容屬人工觀察，不會成為原生文字或 OCR 結果，亦不會自動確認圖則配對。', exact: '保留每個字元及後綴：1601 與 1601A 仍是不同圖號。', picker: '標題欄範圍選取圖', corners: '選取兩個角', drag: '拖選矩形', chooseFirst: '先選標題欄一角，再選對角；亦可在下方輸入四個座標。', chooseSecond: '請選取對角，完成標題欄範圍。', dragHint: '按住拖過標題欄，範圍限制於目前頁內。', zoomIn: '放大', zoomOut: '縮小', full: '整頁', fit: '放大已選區域', pan: '移動預覽', clearArea: '清除範圍', coordinates: '範圍座標：PDF 頁點，Y 軸向上', applyCoordinates: '套用座標', coordinatesPending: '座標修改尚未套用，請套用有效範圍後再留據。', invalidArea: '請輸入頁內兩個不同的角：X 最小值小於最大值，Y 最小值小於最大值。', drawingId: '逐字圖號（必填）', title: '逐字標題（選填）', revision: '逐字修訂文字（選填）', preview: '讀取區域高清原圖', previewLoading: '正在讀取區域原圖…', previewFailed: '未能開啟區域原圖，請核對頁面後重試；人工輸入文字仍保留。', previewUnavailable: '目前視圖尚未提供區域高清原圖讀取。', previewCaption: '已選範圍的原圖像素', closePreview: '關閉區域原圖預覽', previewZoom: '區域原圖預覽縮放', selected: '已選範圍', noArea: '尚未選取標題欄範圍', completed: '/', records: '側已填寫範圍及圖號', cancelPick: '取消選角'},
  'de': {heading: 'Manuelle Schriftfeldprüfung', intro: 'Wählen Sie beide Schriftfelder aus und übertragen Sie die Zeichnungsnummer zeichengetreu. Titel und Revision sind optional. Unlesbaren Text leer lassen.', enable: 'Manuelle Schriftfeldprüfung starten', clearAll: 'Beide manuellen Einträge löschen', original: 'Original', revised: 'Revision', page: 'Seite', provenance: 'Manuelle Prüfbeobachtungen (operator_review). Die Eingaben werden weder zu nativem Text noch zu OCR-Ergebnissen und bestätigen das Blattpaar nicht.', exact: 'Alle Zeichen und Endungen beibehalten: 1601 und 1601A bleiben verschiedene Zeichnungsnummern.', picker: 'Schriftfeldbereich auswählen', corners: 'Zwei Ecken auswählen', drag: 'Rechteck ziehen', chooseFirst: 'Zuerst eine Ecke und dann die gegenüberliegende auswählen, oder unten vier Koordinaten eingeben.', chooseSecond: 'Die gegenüberliegende Ecke zum Abschließen auswählen.', dragHint: 'Ein Rechteck über dem Schriftfeld ziehen. Der Bereich bleibt innerhalb der Seite.', zoomIn: 'Vergrößern', zoomOut: 'Verkleinern', full: 'Ganze Seite', fit: 'Auswahl vergrößern', pan: 'Vorschau verschieben', clearArea: 'Bereich löschen', coordinates: 'PDF-Seitenpunkte; Y steigt nach oben', applyCoordinates: 'Koordinaten anwenden', coordinatesPending: 'Koordinatenänderungen noch nicht angewendet. Zuerst einen gültigen Bereich übernehmen.', invalidArea: 'Zwei verschiedene Ecken innerhalb der Seite eingeben: X min < X max und Y min < Y max.', drawingId: 'Zeichnungsnummer (erforderlich)', title: 'Titel (optional)', revision: 'Revisionstext (optional)', preview: 'Quellbereich hochauflösend lesen', previewLoading: 'Quellbereich wird gelesen…', previewFailed: 'Quellbereich konnte nicht geöffnet werden. Seite prüfen und erneut versuchen; der manuelle Text bleibt erhalten.', previewUnavailable: 'Hochauflösendes Lesen des Quellbereichs ist hier nicht verfügbar.', previewCaption: 'Quellpixel des gewählten Bereichs', closePreview: 'Bereichsvorschau schließen', previewZoom: 'Zoom der Bereichsvorschau', selected: 'Gewählter Bereich', noArea: 'Kein Schriftfeldbereich gewählt', completed: 'von', records: 'Bereiche und Zeichnungsnummern eingegeben', cancelPick: 'Eckauswahl abbrechen'},
  'fr': {heading: 'Vérification manuelle du cartouche', intro: 'Sélectionnez chaque cartouche et recopiez le numéro de plan caractère par caractère. Titre et révision sont facultatifs. Laissez vide tout texte illisible.', enable: 'Commencer la vérification manuelle', clearAll: 'Effacer les deux relevés manuels', original: 'Original', revised: 'Révision', page: 'Page', provenance: 'Observations manuelles (operator_review). Ces saisies ne deviennent ni texte natif ni résultat OCR et ne confirment pas la paire de plans.', exact: 'Conservez chaque caractère et suffixe : 1601 et 1601A restent des numéros différents.', picker: 'Sélection du cartouche', corners: 'Choisir deux coins', drag: 'Tracer un rectangle', chooseFirst: 'Choisissez un coin puis le coin opposé, ou saisissez les quatre coordonnées ci-dessous.', chooseSecond: 'Choisissez le coin opposé pour terminer la zone.', dragHint: 'Faites glisser un rectangle sur le cartouche. La zone reste dans la page.', zoomIn: 'Agrandir', zoomOut: 'Réduire', full: 'Page entière', fit: 'Agrandir la sélection', pan: 'Déplacer l’aperçu', clearArea: 'Effacer la zone', coordinates: 'Points de page PDF ; Y augmente vers le haut', applyCoordinates: 'Appliquer les coordonnées', coordinatesPending: 'Les coordonnées modifiées ne sont pas appliquées. Appliquez une zone valide avant de la conserver.', invalidArea: 'Saisissez deux coins différents dans la page : X min < X max et Y min < Y max.', drawingId: 'Numéro de plan (requis)', title: 'Titre (facultatif)', revision: 'Texte de révision (facultatif)', preview: 'Lire la zone source en haute résolution', previewLoading: 'Lecture de la zone source…', previewFailed: 'Impossible d’ouvrir la zone source. Vérifiez la page puis réessayez ; le texte manuel est conservé.', previewUnavailable: 'La lecture haute résolution de la zone source est indisponible ici.', previewCaption: 'Pixels sources de la zone choisie', closePreview: 'Fermer l’aperçu de la zone', previewZoom: 'Zoom de l’aperçu de la zone', selected: 'Zone choisie', noArea: 'Aucune zone de cartouche choisie', completed: 'sur', records: 'zones et numéros de plan saisis', cancelPick: 'Annuler le choix des coins'},
  'es': {heading: 'Revisión manual del cajetín', intro: 'Seleccione cada cajetín y transcriba el número de plano carácter por carácter. El título y la revisión son opcionales. Deje vacío el texto ilegible.', enable: 'Iniciar revisión manual del cajetín', clearAll: 'Borrar ambos registros manuales', original: 'Original', revised: 'Revisión', page: 'Página', provenance: 'Observaciones manuales (operator_review). Estas entradas no se convierten en texto nativo ni resultados OCR y no confirman la pareja de planos.', exact: 'Conserve cada carácter y sufijo: 1601 y 1601A siguen siendo números diferentes.', picker: 'Selección del cajetín', corners: 'Elegir dos esquinas', drag: 'Arrastrar un rectángulo', chooseFirst: 'Elija una esquina y después la opuesta, o introduzca las cuatro coordenadas abajo.', chooseSecond: 'Elija la esquina opuesta para terminar la zona.', dragHint: 'Arrastre sobre el cajetín. La zona queda dentro de la página.', zoomIn: 'Ampliar', zoomOut: 'Reducir', full: 'Página completa', fit: 'Ampliar la selección', pan: 'Mover vista previa', clearArea: 'Borrar zona', coordinates: 'Puntos de página PDF; Y aumenta hacia arriba', applyCoordinates: 'Aplicar coordenadas', coordinatesPending: 'Los cambios de coordenadas no están aplicados. Aplique una zona válida antes de conservarla.', invalidArea: 'Introduzca dos esquinas distintas dentro de la página: X mín < X máx e Y mín < Y máx.', drawingId: 'Número de plano (obligatorio)', title: 'Título (opcional)', revision: 'Texto de revisión (opcional)', preview: 'Leer zona de origen en alta resolución', previewLoading: 'Leyendo zona de origen…', previewFailed: 'No se pudo abrir la zona de origen. Revise la página e inténtelo de nuevo; se conserva el texto manual.', previewUnavailable: 'La lectura de la zona de origen en alta resolución no está disponible aquí.', previewCaption: 'Píxeles de origen de la zona seleccionada', closePreview: 'Cerrar vista previa de la zona', previewZoom: 'Zoom de la vista previa de la zona', selected: 'Zona seleccionada', noArea: 'Ninguna zona de cajetín seleccionada', completed: 'de', records: 'zonas y números de plano introducidos', cancelPick: 'Cancelar selección de esquinas'}
};
const copyFor = (locale: string): Copy => copies[locale] ?? copies[locale.split('-')[0]] ?? english;
function validBounds(value: number[] | null, side: PdfCompareSide): value is number[] {
  return Array.isArray(value) && value.length === 4 && value.every(Number.isFinite) && value[0] >= 0 && value[1] >= 0
    && value[2] <= side.frame.width && value[3] <= side.frame.height && value[2] - value[0] >= .1 && value[3] - value[1] >= .1;
}
function pointBounds(a: Point, b: Point): number[] {return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];}

export function PdfOperatorSheetReview({sides, value, onChange, busy, locale, onPreviewRegion}: Props) {
  const copy = copyFor(locale), enabled = value.length > 0, details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {if (enabled && details.current) details.current.open = true;}, [enabled]);
  const completed = sides.filter((side, index) => value[index]?.drawingId.trim() && validBounds(value[index].bounds, side)).length;
  function change(index: number, draft: PdfOperatorSheetDraft) {onChange(sides.map((_, sideIndex) => sideIndex === index ? draft : value[sideIndex] ?? emptyDraft()));}
  return <details className="cad-operator-sheet-review" ref={details} data-origin="operator_review">
    <summary>{copy.heading}{enabled ? <span>{completed} {copy.completed} {sides.length} · {copy.records}</span> : null}</summary>
    <p>{copy.intro}</p><p className="cad-operator-exact">{copy.exact}</p>
    <div className="cad-operator-actions">{!enabled ? <CadButton type="button" disabled={busy || sides.length !== 2} onClick={() => onChange(sides.map(emptyDraft))}>{copy.enable}</CadButton>
      : <CadButton type="button" disabled={busy} onClick={() => onChange([])}>{copy.clearAll}</CadButton>}</div>
    {enabled ? <div className="cad-operator-pages">{sides.map((side, index) => <OperatorSide key={JSON.stringify([index, side.file.resourceId, side.file.fileId, side.file.sha256, side.number, side.frame])} side={side} index={index} draft={value[index] ?? emptyDraft()} onChange={draft => change(index, draft)}
      busy={busy} copy={copy} onPreviewRegion={onPreviewRegion}/>)}</div> : null}
    <p className="cad-operator-provenance">{copy.provenance}</p>
  </details>;
}

function OperatorSide({side, index, draft, onChange, busy, copy, onPreviewRegion}: {side: PdfCompareSide; index: number; draft: PdfOperatorSheetDraft; onChange: (draft: PdfOperatorSheetDraft) => void; busy: boolean; copy: Copy; onPreviewRegion?: Props['onPreviewRegion']}) {
  const caption = index === 0 ? copy.original : copy.revised, hintId = useId();
  const [mode, setMode] = useState<'corners' | 'drag'>('corners'), [pending, setPending] = useState<{first: Point; last: Point} | null>(null);
  const selection = useRef<{first: Point; last: Point; pointerId?: number} | null>(null);
  const tap = useRef<{pointerId: number; x: number; y: number} | null>(null);
  const [view, setView] = useState({zoom: 1, x: side.frame.width / 2, y: side.frame.height / 2});
  const [coordinates, setCoordinates] = useState(() => draft.bounds?.map(String) ?? ['', '', '', '']), [coordinateEditing, setCoordinateEditing] = useState(false), [areaError, setAreaError] = useState(false);
  const [preview, setPreview] = useState<(PdfOperatorRegionPreview & {boundsKey: string}) | null>(null), [previewLoading, setPreviewLoading] = useState(false), [previewFailed, setPreviewFailed] = useState(false), [previewZoom, setPreviewZoom] = useState(1);
  const request = useRef(0), boundsKey = JSON.stringify(draft.bounds), bounds = validBounds(draft.bounds, side) ? draft.bounds : null;
  useEffect(() => {if (!coordinateEditing) setCoordinates(draft.bounds?.map(String) ?? ['', '', '', '']);}, [boundsKey, coordinateEditing]);
  useEffect(() => {request.current++; setPreview(null); setPreviewFailed(false); setPreviewLoading(false); setPreviewZoom(1);}, [boundsKey]);
  useEffect(() => () => {request.current++;}, []);
  const width = side.frame.width / view.zoom, height = side.frame.height / view.zoom;
  const box = {x: Math.max(0, Math.min(side.frame.width - width, view.x - width / 2)), y: Math.max(0, Math.min(side.frame.height - height, view.y - height / 2)), width, height};
  const entered = coordinates.map(item => item.trim() === '' ? NaN : Number(item)), validEntered = validBounds(entered, side);
  const displayedPreview = preview?.boundsKey === boundsKey ? preview : null;
  function cancelPick() {selection.current = null; tap.current = null; setPending(null);}
  function setBounds(next: number[] | null) {setCoordinateEditing(false); setCoordinates(next?.map(String) ?? ['', '', '', '']); setAreaError(false); onChange({...draft, bounds: next});}
  function complete(first: Point, last: Point) {cancelPick(); const next = pointBounds(first, last); if (validBounds(next, side)) setBounds(next); else setAreaError(true);}
  function pointAt(event: PointerEvent<SVGSVGElement>, clamp: boolean): Point | null {
    const svg = event.currentTarget, ctm = svg.getScreenCTM(); if (!ctm) return null;
    const point = svg.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
    const mapped = point.matrixTransform(ctm.inverse()), x = mapped.x, y = side.frame.height - mapped.y;
    if (![x, y].every(Number.isFinite) || !clamp && (x < 0 || y < 0 || x > side.frame.width || y > side.frame.height)) return null;
    return [Math.max(0, Math.min(side.frame.width, x)), Math.max(0, Math.min(side.frame.height, y))];
  }
  function start(event: PointerEvent<SVGSVGElement>) {
    if (busy || event.button !== 0) return; const point = pointAt(event, false); if (!point) return;
    if (mode === 'corners') {tap.current = {pointerId: event.pointerId, x: event.clientX, y: event.clientY}; return;}
    setBounds(null); selection.current = {first: point, last: point, pointerId: event.pointerId}; setPending({first: point, last: point});
    event.preventDefault(); try {event.currentTarget.setPointerCapture(event.pointerId);} catch {}
  }
  function move(event: PointerEvent<SVGSVGElement>) {
    if (mode === 'corners') {if (tap.current && Math.hypot(event.clientX - tap.current.x, event.clientY - tap.current.y) > 8) tap.current = null; return;}
    const current = selection.current; if (busy || mode !== 'drag' || !current || current.pointerId !== event.pointerId) return;
    const point = pointAt(event, true); if (point) {selection.current = {...current, last: point}; setPending({first: current.first, last: point});}
  }
  function finish(event: PointerEvent<SVGSVGElement>) {
    if (mode === 'corners') {
      const currentTap = tap.current; tap.current = null;
      if (busy || !currentTap || currentTap.pointerId !== event.pointerId || Math.hypot(event.clientX - currentTap.x, event.clientY - currentTap.y) > 8) return;
      const point = pointAt(event, false); if (!point) return;
      if (selection.current) complete(selection.current.first, point);
      else {setBounds(null); selection.current = {first: point, last: point}; setPending({first: point, last: point});}
      return;
    }
    const current = selection.current; if (busy || mode !== 'drag' || !current || current.pointerId !== event.pointerId) return;
    const point = pointAt(event, true); if (point) complete(current.first, point); else cancelPick();
    try {event.currentTarget.releasePointerCapture(event.pointerId);} catch {}
  }
  function zoom(factor: number) {setView(current => ({zoom: Math.max(1, Math.min(16, current.zoom * factor)), x: bounds ? (bounds[0] + bounds[2]) / 2 : current.x, y: bounds ? side.frame.height - (bounds[1] + bounds[3]) / 2 : current.y}));}
  function pan(dx: number, dy: number) {setView(current => ({...current, x: Math.max(box.width / 2, Math.min(side.frame.width - box.width / 2, box.x + box.width / 2 + dx * box.width / 3)), y: Math.max(box.height / 2, Math.min(side.frame.height - box.height / 2, box.y + box.height / 2 + dy * box.height / 3))}));}
  function editCoordinate(axis: number, text: string) {
    cancelPick(); setAreaError(false); setCoordinates(current => current.map((item, i) => i === axis ? text : item));
    if (!coordinateEditing) {setCoordinateEditing(true); onChange({...draft, bounds: null});}
  }
  async function readPreview() {
    if (busy || !bounds || !onPreviewRegion || previewLoading) return;
    const ticket = ++request.current, requestedBounds = [...bounds], requestedKey = boundsKey;
    setPreviewLoading(true); setPreviewFailed(false);
    try {
      const result = await onPreviewRegion(index, requestedBounds);
      if (ticket !== request.current) return;
      if (!result || typeof result.url !== 'string' || !result.url || ![result.width, result.height].every(n => Number.isSafeInteger(n) && n > 0 && n <= 16384)) throw new Error('Invalid source-area preview.');
      setPreview({...result, boundsKey: requestedKey}); setPreviewZoom(1);
    } catch {if (ticket === request.current) setPreviewFailed(true);}
    finally {if (ticket === request.current) setPreviewLoading(false);}
  }
  const selected = pending ? pointBounds(pending.first, pending.last) : bounds;
  const coordinateNames = ['X min', 'Y min', 'X max', 'Y max'];
  return <article className="cad-operator-side" data-side={index}>
    <h4>{caption} · {side.file.name}</h4><small>{copy.page} {side.number} · SHA {side.file.sha256.slice(0, 12)} · {side.frame.pageFingerprint.slice(0, 12)}</small>
    <div className="cad-operator-actions" role="group" aria-label={`${caption} ${copy.picker}`}>
      <CadButton type="button" disabled={busy} aria-pressed={mode === 'corners'} onClick={() => {cancelPick(); setMode('corners');}}>{copy.corners}</CadButton>
      <CadButton type="button" disabled={busy} aria-pressed={mode === 'drag'} onClick={() => {cancelPick(); setMode('drag');}}>{copy.drag}</CadButton>
    </div>
    <p id={hintId} className="cad-operator-hint" role="status">{mode === 'drag' ? copy.dragHint : pending ? copy.chooseSecond : copy.chooseFirst}</p>
    <div className="cad-operator-actions">
      <CadButton type="button" aria-label={`${caption} ${copy.zoomIn}`} disabled={busy || view.zoom >= 16} onClick={() => zoom(2)}>＋</CadButton>
      <CadButton type="button" aria-label={`${caption} ${copy.zoomOut}`} disabled={busy || view.zoom <= 1} onClick={() => zoom(.5)}>−</CadButton>
      <CadButton type="button" disabled={busy} onClick={() => setView({zoom: 1, x: side.frame.width / 2, y: side.frame.height / 2})}>{copy.full}</CadButton>
      <CadButton type="button" disabled={busy || !bounds} onClick={() => {if (bounds) setView({zoom: Math.max(1, Math.min(16, .85 * Math.min(side.frame.width / (bounds[2] - bounds[0]), side.frame.height / (bounds[3] - bounds[1])))), x: (bounds[0] + bounds[2]) / 2, y: side.frame.height - (bounds[1] + bounds[3]) / 2});}}>{copy.fit}</CadButton><small>{view.zoom.toFixed(1)}×</small>
    </div>
    <svg className={`cad-operator-page ${mode}`} role="img" aria-label={`${caption} ${copy.picker}`} aria-describedby={hintId} viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} style={{aspectRatio: `${side.frame.width}/${side.frame.height}`}}
      onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancelPick}>
      <image href={side.url} x="0" y="0" width={side.frame.width} height={side.frame.height} preserveAspectRatio="none"/>
      {selected ? <rect x={selected[0]} y={side.frame.height - selected[3]} width={selected[2] - selected[0]} height={selected[3] - selected[1]} fill="#0f62fe18" stroke="#0f62fe" strokeWidth={box.width / 400} strokeDasharray={pending ? `${box.width / 100} ${box.width / 180}` : undefined}/> : null}
      {pending ? <circle cx={pending.first[0]} cy={side.frame.height - pending.first[1]} r={box.width / 110} fill="#fff" stroke="#0f62fe" strokeWidth={box.width / 400}/> : null}
    </svg>
    <div className="cad-operator-actions">
      {view.zoom > 1 ? ([[-1, 0, '←'], [0, -1, '↑'], [0, 1, '↓'], [1, 0, '→']] as const).map(([dx, dy, label]) => <CadButton key={label} type="button" aria-label={`${caption} ${copy.pan} ${label}`} disabled={busy} onClick={() => pan(dx, dy)}>{label}</CadButton>) : null}
      {pending ? <CadButton type="button" disabled={busy} onClick={cancelPick}>{copy.cancelPick}</CadButton> : null}
      <CadButton type="button" disabled={busy || !bounds && !coordinateEditing && !pending} onClick={() => {cancelPick(); setBounds(null);}}>{copy.clearArea}</CadButton>
      <small>{bounds ? `${copy.selected}: [${bounds.map(number => Number(number.toFixed(3))).join(', ')}] pt` : copy.noArea}</small>
    </div>
    <fieldset className="cad-operator-coordinates" disabled={busy}><legend>{copy.coordinates}</legend>
      <div>{coordinateNames.map((name, axis) => <label key={name}>{name}<CadInput aria-label={`${caption} ${name}`} type="number" step="0.1" min="0" max={axis % 2 === 0 ? side.frame.width : side.frame.height} value={coordinates[axis]} onChange={event => editCoordinate(axis, event.target.value)}/></label>)}</div>
      <CadButton type="button" disabled={busy || !coordinateEditing || !validEntered} onClick={() => setBounds(entered)}>{copy.applyCoordinates}</CadButton>
      {coordinateEditing ? <p role="status">{validEntered ? copy.coordinatesPending : copy.invalidArea}</p> : null}
    </fieldset>
    {areaError ? <p role="alert" className="cad-operator-error">{copy.invalidArea}</p> : null}
    <div className="cad-operator-text">
      <label>{copy.drawingId}<CadInput type="text" aria-label={`${caption} ${copy.drawingId}`} required maxLength={160} value={draft.drawingId} disabled={busy} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={event => onChange({...draft, drawingId: event.target.value})}/></label>
      <label>{copy.title}<CadTextArea aria-label={`${caption} ${copy.title}`} rows={2} maxLength={300} value={draft.title} disabled={busy} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={event => onChange({...draft, title: event.target.value})}/></label>
      <label>{copy.revision}<CadInput type="text" aria-label={`${caption} ${copy.revision}`} maxLength={120} value={draft.revision} disabled={busy} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={event => onChange({...draft, revision: event.target.value})}/></label>
    </div>
    {onPreviewRegion ? <CadButton className="cad-operator-read-region" type="button" disabled={busy || !bounds || coordinateEditing || previewLoading} onClick={() => void readPreview()}>{previewLoading ? copy.previewLoading : copy.preview}</CadButton> : <small>{copy.previewUnavailable}</small>}
    {previewFailed ? <p className="cad-operator-error" role="alert">{copy.previewFailed}</p> : null}
    {displayedPreview ? <figure className="cad-operator-region"><figcaption>{copy.previewCaption} · {displayedPreview.width}×{displayedPreview.height} px</figcaption>
      <div className="cad-operator-actions" role="group" aria-label={`${caption} ${copy.previewZoom}`}>{[1, 2, 4].map(factor => <CadButton type="button" key={factor} disabled={busy} aria-pressed={previewZoom === factor} onClick={() => setPreviewZoom(factor)}>{factor}×</CadButton>)}
        <CadButton type="button" disabled={busy} onClick={() => {request.current++; setPreview(null);}}>{copy.closePreview}</CadButton></div>
      <div className="cad-operator-region-scroll"><img src={displayedPreview.url} alt={`${caption} ${copy.previewCaption}`} width={displayedPreview.width} height={displayedPreview.height} style={{width: `${previewZoom * 100}%`}}/></div>
    </figure> : null}
  </article>;
}
