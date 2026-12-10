// Public language API; locale tables are independent modules.
const taskWizardMessages={
 'en-US':{
  steps:['Select drawing','Configure analysis','Review and submit'],substeps:['Choose the source file','Choose the task and scope','Check the details and start'],
  intro:'Create an analysis task in three steps. You can go back to change your choices before submitting.',step:'Step',of:'of',
  hints:['Select an existing CAD drawing, or upload a DWG file. Check the file name before continuing.','Choose what you want to find, then set the analysis scope. Optional filters can narrow the results.','Check the source and settings below, name the result, then submit the task.'],
  source:'Source drawing',selected:'Selected drawing',missing:'Select a drawing to continue.',ready:'Drawing selected. Continue to choose the analysis.',
  task:'What would you like to do?',scope:'Analysis scope',optional:'Optional filters',filterHint:'Leave blank to include all layers. Use the exact layer name to narrow the analysis.',
  descriptions:['Extract supported quantity candidates and review them against the drawing.','Measure length, area or counts in the selected geometry.','Find drawing text, dimensions, annotations and source records.'],
  outputs:['Quantity candidates with source references; review them before using them in a bill of quantities.','Measurement results with drawing units and source geometry.','Matching source records that you can locate on the drawing.'],
  expected:'What you will get',review:'Task summary',nameHint:'Use a clear name, for example “Level 1 · Pipe lengths”. Up to 120 characters.',note:'Review notes (optional)',template:'Save as a reusable template (optional)',
  after:'After submission, follow the task in “Analysis results”, then open it to review the drawing and results.',submit:'Create analysis task',nextTask:'Next: configure analysis',nextReview:'Next: review task',
  invalid:'Check the analysis scope and field lengths before continuing.',nameRequired:'Enter a result name to create the task.',allLayers:'All layers',stepReady:'Ready to continue',submission:'Check the settings before submitting.',pdf:'For PDF pages, choose the PDF from the drawing directory. For two-version PDF comparison, use Drawing comparison.'
 },
 'zh-CN':{
  steps:['选择图纸','设置分析任务','确认并提交'],substeps:['确定本次分析的来源文件','选择要分析的内容和范围','核对设置，创建分析任务'],
  intro:'按左侧三个步骤创建分析任务。提交前，随时可以返回修改。',step:'第',of:'步，共 3 步',
  hints:['选择已有 CAD 图纸，或上传 DWG 文件。确认文件名称后，继续设置分析内容。','先选要做什么，再确定分析范围。不确定图层名称时，可以先保留默认设置。','核对本次任务的图纸、分析内容和范围，给结果起一个便于查找的名称，然后提交。'],
  source:'来源图纸',selected:'已选择图纸',missing:'请先选择一张图纸，再继续下一步。',ready:'图纸已选好，下一步设置分析内容。',
  task:'你希望完成什么？',scope:'分析范围',optional:'筛选条件（选填）',filterHint:'留空表示不限图层。如需缩小范围，请填写准确的图层名称。',
  descriptions:['提取图纸支持的工程量候选，逐项对照原图复核。','按所选范围计算几何长度、面积或数量。','查找图纸中的文字、尺寸、标注和来源记录。'],
  outputs:['带来源依据的工程量候选，复核后再用于工程量清单。','带图纸单位和几何来源的测量结果。','符合条件的来源记录，可回到图纸定位查看。'],
  expected:'你将得到什么',review:'本次任务',nameHint:'建议用“楼层＋分析内容”命名，例如“一层·管线长度”，最多 120 个字符。',note:'复核备注（选填）',template:'保存为可复用模板（可选）',
  after:'提交后，在首页“分析任务结果”查看处理状态；完成后点击“复核结果”，对照原图检查。',submit:'创建分析任务',nextTask:'下一步：设置分析任务',nextReview:'下一步：确认任务',
  invalid:'请检查分析范围及输入内容的长度，再继续。',nameRequired:'请填写结果名称，再创建任务。',allLayers:'全部图层',stepReady:'设置已完成，可以继续',submission:'确认以下设置后，创建分析任务。',pdf:'分析 PDF 页面，请从图纸目录选择 PDF；比较两版 PDF，请使用“图纸对比”。'
 },
 'zh-HK':{
  steps:['選擇圖則','設定分析任務','確認並提交'],substeps:['確定本次分析的來源檔案','選擇分析內容及範圍','核對設定，建立分析任務'],
  intro:'按左側三個步驟建立分析任務。提交前可隨時返回修改。',step:'第',of:'步，共 3 步',
  hints:['選擇現有 CAD 圖則，或上載 DWG 檔案。核對檔案名稱後繼續。','先選分析內容，再設定範圍。不確定圖層名稱時，可保留預設設定。','核對圖則、分析內容及範圍，為結果命名後提交。'],
  source:'來源圖則',selected:'已選擇圖則',missing:'請先選擇一張圖則，再繼續。',ready:'已選好圖則，下一步設定分析內容。',
  task:'你希望完成甚麼？',scope:'分析範圍',optional:'篩選條件（選填）',filterHint:'留空表示不限圖層。如需收窄範圍，請填寫準確圖層名稱。',
  descriptions:['擷取圖則支援的工程量候選，逐項對照原圖覆核。','按所選範圍計算幾何長度、面積或數量。','查找圖則中的文字、尺寸、標註及來源記錄。'],
  outputs:['附來源依據的工程量候選，覆核後再用於工程量清單。','附圖則單位及幾何來源的測量結果。','符合條件的來源記錄，可返回圖則定位查看。'],
  expected:'你將取得甚麼',review:'本次任務',nameHint:'建議以「樓層＋分析內容」命名，例如「一樓·管線長度」，最多 120 個字元。',note:'覆核備註（選填）',template:'儲存為可重用範本（可選）',
  after:'提交後，在首頁「分析任務結果」查看狀態；完成後開啟結果，對照原圖覆核。',submit:'建立分析任務',nextTask:'下一步：設定分析任務',nextReview:'下一步：確認任務',
  invalid:'請檢查分析範圍及輸入長度後再繼續。',nameRequired:'請填寫結果名稱，再建立任務。',allLayers:'全部圖層',stepReady:'設定完成，可以繼續',submission:'確認以下設定後，建立分析任務。',pdf:'分析 PDF 頁面，請從圖則目錄選擇 PDF；比較兩版 PDF，請使用「圖則比較」。'
 }
} as const;
const currentDrawingHints:Record<string,string>={
 'en-US':'Upload the DWG for this task. The selected drawing stays only on this page.',
 'zh-CN':'上传本次使用的 DWG 图纸。当前选择只在本页保留。',
 'zh-HK':'上載本次使用的 DWG 圖則。目前選擇只保留於本頁。',
 'de-DE':'Laden Sie die DWG für diese Aufgabe hoch. Die Auswahl bleibt nur auf dieser Seite.',
 'fr-FR':'Importez le DWG de cette tâche. La sélection reste uniquement sur cette page.',
 'es-ES':'Suba el DWG de esta tarea. La selección solo se conserva en esta página.'};
export const taskWizardCopy=(locale:string)=>{const copy=taskWizardMessages[locale as keyof typeof taskWizardMessages]??taskWizardMessages['en-US'];
 const clearSelection:Record<string,string>={"en-US":"Clear selection","zh-CN":"取消选择","zh-HK":"取消選擇","de-DE":"Auswahl aufheben","fr-FR":"Annuler la sélection","es-ES":"Quitar selección"};
 return {...copy,clearSelection:clearSelection[locale]??clearSelection["en-US"]!,hints:[currentDrawingHints[locale]??currentDrawingHints['en-US']!,...copy.hints.slice(1)]};};
export * from './i18n/types';
export * from './i18n/messages';
export { workbenchMessages } from './i18n/workbench';
export * from './i18n/formatters';

const comparisonMessages={
 'en-US':['Drawing comparison','Review changes between two PDF revisions.','Compare drawings','Original A','Revision B','Page','Select a PDF','Open comparison','Cancel','Check drawing number and floor, then confirm alignment before calculating differences.','Unable to open these pages. Check the selection and try again.','Select two valid PDF pages.','Choose a different revision or page.'],
 'zh-CN':['图纸对比','选择两版 PDF，查看图线与标注差异。','开始对比','原版 A','修订版 B','页码','选择 PDF','打开对比','取消','先核对图号和楼层，进入工作台后确认对齐，再计算差异。','图纸页面未能打开，请检查文件和页码后重试。','请选择两份 PDF 和有效页码。','请选择不同版本或不同页码。'],
 'zh-HK':['圖紙比對','選擇兩版 PDF，檢視圖線及標註差異。','開始比對','原版 A','修訂版 B','頁碼','選擇 PDF','開啟比對','取消','先核對圖號及樓層，進入工作台後確認對齊，再計算差異。','未能開啟圖紙頁面，請檢查檔案及頁碼後重試。','請選擇兩份 PDF 及有效頁碼。','請選擇不同版本或不同頁碼。'],
 'de-DE':['Zeichnungsvergleich','Änderungen zwischen zwei PDF-Versionen prüfen.','Zeichnungen vergleichen','Original A','Revision B','Seite','PDF auswählen','Vergleich öffnen','Abbrechen','Zeichnungsnummer und Geschoss prüfen und vor dem Vergleich die Ausrichtung bestätigen.','Seiten konnten nicht geöffnet werden. Bitte Auswahl prüfen.','Zwei gültige PDF-Seiten auswählen.','Eine andere Version oder Seite auswählen.'],
 'fr-FR':['Comparaison de plans','Examiner les différences entre deux versions PDF.','Comparer les plans','Original A','Révision B','Page','Choisir un PDF','Ouvrir la comparaison','Annuler','Vérifiez le numéro du plan et le niveau, puis confirmez l’alignement avant le calcul.','Impossible d’ouvrir ces pages. Vérifiez la sélection.','Sélectionnez deux pages PDF valides.','Choisissez une autre version ou page.'],
 'es-ES':['Comparación de planos','Revisar cambios entre dos versiones PDF.','Comparar planos','Original A','Revisión B','Página','Seleccionar PDF','Abrir comparación','Cancelar','Compruebe el número y la planta, y confirme la alineación antes del cálculo.','No se pudieron abrir las páginas. Revise la selección.','Seleccione dos páginas PDF válidas.','Seleccione otra versión o página.']
} as const;
export function comparisonLauncherCopy(locale:string){const [title,description,start,original,revision,page,select,open,cancel,hint,error,choose,same]=comparisonMessages[locale as keyof typeof comparisonMessages]??comparisonMessages['en-US'];return {title,description,start,original,revision,page,select,open,cancel,hint,error,choose,same};}

// Source-authored electrical parts lists share the existing locale API.
const electricalBomMessages = {
  'en-US': {
    referenceFound:"The drawing refers to a parts list on another sheet. Read that source to create a separate BOM task.",readReference:"Read parts list",referenceUnavailable:"The referenced drawing is unavailable or ambiguous.",
    title:'Electrical BOM',description:'Read a supported parts list from a DWG, then review the source rows.',
    boundary:'Draft from the drawing’s parts list. Source quantities require review; installation quantities and a procurement BOM are not confirmed.',
    empty:'The current drawing format did not yield a supported parts list. This does not mean there are zero devices.',
    blocked:'Some source rows could not be read reliably. Review the drawing before using the list.',
    deviceTag:'Device tag',sourceItemReference:'Source item reference',unconfirmed:'To confirm',quantityUnit:'Quantity unit',descriptionLabel:'Part description',sourceQuantity:'Source quantity',catalogNumber:"Source part number",
    status:'Status',pending:'Pending confirmation',missing:'Not provided',evidence:'Source details',manufacturer:'Manufacturer',
    catalogReview:'Part numbers are copied from source text and still need verification.',quantityBoundary:'Source list counts are not approved installation quantities.',
    loadedRows:'Source rows',sourceRow:'Source row',localReviewed:'Viewed',reviewNote:'Review note',exportName:'electrical-bom-draft'
  },
  'zh-CN': {
    referenceFound:"图纸注明材料表位于另一张图。读取后会创建独立的材料表任务。",readReference:"读取材料表",referenceUnavailable:"未找到可唯一确认的引用图纸。",
    title:'电气 BOM',description:'读取 DWG 中已支持的物料表，逐项核对来源。',
    boundary:'根据图纸源物料表整理的草稿。源表数量待核对，尚未确认安装数量或采购清单。',
    empty:'当前图纸格式未识别到受支持的物料表，不能据此判断设备数量为零。',
    blocked:'部分源表行无法可靠读取，请对照原图核查后使用。',
    deviceTag:'位号',sourceItemReference:'源表编号',unconfirmed:'待确认项',quantityUnit:'数量单位',descriptionLabel:'物料描述',sourceQuantity:'源表数量',catalogNumber:"原文料号",status:'状态',pending:'待确认',
    missing:'未提供',evidence:'来源依据',manufacturer:'制造商',catalogReview:'料号来自图纸原文，仍需核实。',
    quantityBoundary:'源表数量不等于已批准的安装数量。',loadedRows:'源表行',sourceRow:'源表行',localReviewed:'已查看',reviewNote:'核对备注',exportName:'电气BOM草稿'
  },
  'zh-HK': {
    referenceFound:"圖紙註明材料表位於另一張圖。讀取後會建立獨立的材料表工作。",readReference:"讀取材料表",referenceUnavailable:"未找到可唯一確認的引用圖紙。",
    title:'電氣 BOM',description:'讀取 DWG 中已支援的物料表，逐項核對來源。',
    boundary:'按圖則原有物料表整理的草稿。原表數量待核對，尚未確認安裝數量或採購清單。',
    empty:'目前圖則格式未能識別出受支援的物料表，不能據此判斷設備數量為零。',
    blocked:'部分原表記錄未能可靠讀取，請對照原圖核查後使用。',
    deviceTag:'位號',sourceItemReference:'原表編號',unconfirmed:'待確認項目',quantityUnit:'數量單位',descriptionLabel:'物料描述',sourceQuantity:'原表數量',catalogNumber:"原文料號",status:'狀態',pending:'待確認',
    missing:'未提供',evidence:'來源依據',manufacturer:'製造商',catalogReview:'料號來自圖則原文，仍需核實。',
    quantityBoundary:'原表數量並非已批准的安裝數量。',loadedRows:'原表記錄',sourceRow:'原表記錄',localReviewed:'已查看',reviewNote:'核對備註',exportName:'電氣BOM草稿'
  },
  'de-DE': {
    referenceFound:"Die Zeichnung verweist auf eine Stückliste auf einem anderen Blatt. Das Lesen erstellt eine separate Aufgabe.",readReference:"Stückliste lesen",referenceUnavailable:"Die referenzierte Zeichnung fehlt oder ist nicht eindeutig.",
    title:'Elektrische Stückliste',description:'Eine unterstützte Stückliste aus einer DWG lesen und die Quellzeilen prüfen.',
    boundary:'Entwurf aus der Stückliste der Zeichnung. Quellmengen müssen geprüft werden; Einbaumengen und Beschaffung sind nicht bestätigt.',
    empty:'Im aktuellen Zeichnungsformat wurde keine unterstützte Stückliste erkannt. Daraus folgt nicht, dass keine Geräte vorhanden sind.',
    blocked:'Einige Quellzeilen konnten nicht zuverlässig gelesen werden. Bitte die Zeichnung prüfen.',
    deviceTag:'Kennzeichen',sourceItemReference:'Quellpositionsnummer',unconfirmed:'Zu bestätigen',quantityUnit:'Mengeneinheit',descriptionLabel:'Teilebeschreibung',sourceQuantity:'Quellmenge',catalogNumber:"Artikelnummer laut Quelle",status:'Status',pending:'Bestätigung ausstehend',
    missing:'Nicht angegeben',evidence:'Quellnachweise',manufacturer:'Hersteller',catalogReview:'Artikelnummern stammen aus dem Quelltext und müssen geprüft werden.',
    quantityBoundary:'Quellmengen sind keine freigegebenen Einbaumengen.',loadedRows:'Quellzeilen',sourceRow:'Quellzeile',localReviewed:'Angesehen',reviewNote:'Prüfnotiz',exportName:'elektrische-stueckliste-entwurf'
  },
  'fr-FR': {
    referenceFound:"Le plan renvoie à une liste sur une autre feuille. Sa lecture crée une tâche distincte.",readReference:"Lire la liste",referenceUnavailable:"Le plan référencé est introuvable ou ambigu.",
    title:'Nomenclature électrique',description:'Lire une liste de pièces DWG prise en charge et vérifier les lignes sources.',
    boundary:'Brouillon issu de la liste de pièces du plan. Les quantités sources restent à vérifier ; les quantités installées et les achats ne sont pas confirmés.',
    empty:'Aucune liste de pièces prise en charge n’a été reconnue dans ce format. Cela ne signifie pas que le nombre d’appareils est nul.',
    blocked:'Certaines lignes n’ont pas pu être lues de façon fiable. Vérifiez le plan avant utilisation.',
    deviceTag:'Repère',sourceItemReference:'Numéro dans la liste source',unconfirmed:'À vérifier',quantityUnit:'Unité de quantité',descriptionLabel:'Description de la pièce',sourceQuantity:'Quantité source',catalogNumber:"Référence source",status:'État',pending:'À confirmer',
    missing:'Non renseigné',evidence:'Détails de la source',manufacturer:'Fabricant',catalogReview:'Les références proviennent du texte source et restent à vérifier.',
    quantityBoundary:'Les quantités sources ne sont pas des quantités installées approuvées.',loadedRows:'Lignes sources',sourceRow:'Ligne source',localReviewed:'Consulté',reviewNote:'Note de vérification',exportName:'nomenclature-electrique-brouillon'
  },
  'es-ES': {
    referenceFound:"El plano remite a una lista en otra hoja. Su lectura crea una tarea independiente.",readReference:"Leer lista",referenceUnavailable:"El plano referenciado no está disponible o es ambiguo.",
    title:'BOM eléctrica',description:'Leer una lista de materiales DWG compatible y revisar las filas de origen.',
    boundary:'Borrador de la lista del plano. Las cantidades de origen requieren revisión; la instalación y las compras no están confirmadas.',
    empty:'Este formato no permitió reconocer una lista de materiales compatible. No significa que no haya equipos.',
    blocked:'Algunas filas no se pudieron leer con fiabilidad. Revise el plano antes de usar la lista.',
    deviceTag:'Referencia',sourceItemReference:'Número en la lista original',unconfirmed:'Por confirmar',quantityUnit:'Unidad de cantidad',descriptionLabel:'Descripción de la pieza',sourceQuantity:'Cantidad de origen',catalogNumber:"Referencia original",status:'Estado',pending:'Pendiente de confirmar',
    missing:'Sin datos',evidence:'Detalles del origen',manufacturer:'Fabricante',catalogReview:'Las referencias proceden del texto original y requieren verificación.',
    quantityBoundary:'Las cantidades de origen no son cantidades instaladas aprobadas.',loadedRows:'Filas de origen',sourceRow:'Fila de origen',localReviewed:'Visto',reviewNote:'Nota de revisión',exportName:'bom-electrica-borrador'
  }
};
export function electricalBomCopy(locale:string) {return electricalBomMessages[locale as keyof typeof electricalBomMessages] ?? electricalBomMessages['en-US'];}

const bomExportLabels={
  "en-US": [
    "Download BOM Excel",
    "BOM",
    "Source records"
  ],
  "zh-CN": [
    "下载 BOM Excel",
    "物料清单",
    "来源记录"
  ],
  "zh-HK": [
    "下載 BOM Excel",
    "物料清單",
    "來源記錄"
  ],
  "ja-JP": [
    "BOM Excel をダウンロード",
    "部品表",
    "出典記録"
  ],
  "de-DE": [
    "BOM als Excel herunterladen",
    "Stückliste",
    "Quellnachweise"
  ],
  "fr-FR": [
    "Télécharger la nomenclature Excel",
    "Nomenclature",
    "Sources"
  ],
  "es-ES": [
    "Descargar BOM en Excel",
    "Lista de materiales",
    "Fuentes"
  ]
} as const;
export function bomExportCopy(locale:string){const values=bomExportLabels[locale as keyof typeof bomExportLabels]??bomExportLabels["en-US"];return {downloadExcel:values[0],bomSheet:values[1],sourceSheet:values[2]};}

export function schematicCopy(locale:string){
 const en={schematicScope:"From schematic",partsScope:"Read parts list",taskTitle:"Electrical BOM extraction",title:"Electrical drawing results",boundary:"Device labels, functions and terminals from the schematic. Unconfirmed models and purchase quantities remain blank.",download:"Export results to Excel",tag:"Drawing label",function:"Function / interfaces",terminals:"Terminals / pins",missing:"Missing information",partNumber:"Order number",model:"Model / technical text",manufacturer:"Manufacturer",references:"Drawing references",quantity:"Purchase quantity",unknown:"To confirm",evidence:"Source evidence",blocked:"Symbols without confirmed device labels",referenceNote:"Reference occurrences are not device quantities.",source:"Source handle",note:"Review note"};
 const cn={schematicScope:"从原理图生成",partsScope:"读取材料表",taskTitle:"电气 BOM 提取",title:"电气图纸解析结果",boundary:"从原理图整理器件位号、功能和端子。缺失的型号及采购数量留空。",download:"导出解析结果 Excel",tag:"图中标注",function:"图示功能与接口",terminals:"端子 / 插针",missing:"待补信息",partNumber:"订货型号",model:"型号 / 技术标注",manufacturer:"制造商",references:"原图引用",quantity:"采购数量",unknown:"待确认",evidence:"原图依据",blocked:"未能确认器件标注的符号",referenceNote:"引用次数不等于设备数量。",source:"原图对象",note:"复核备注"};
 const hk={schematicScope:"從原理圖產生",partsScope:"讀取材料表",taskTitle:"電氣 BOM 提取",title:"電氣圖紙解析結果",boundary:"從原理圖整理器件位號、功能及端子。未確認的型號及採購數量留空。",download:"匯出解析結果 Excel",tag:"圖中標註",function:"圖示功能及介面",terminals:"端子 / 插針",missing:"待補資料",partNumber:"訂貨型號",model:"型號 / 技術標註",manufacturer:"製造商",references:"原圖引用",quantity:"採購數量",unknown:"待確認",evidence:"原圖依據",blocked:"未能確認器件標註的符號",referenceNote:"引用次數不等於設備數量。",source:"原圖物件",note:"覆核備註"};
 return locale==='zh-HK'?hk:locale.startsWith('zh')?cn:en;
}

const historyRecordMessages:Record<string,readonly string[]>={
 'en-US':['Record actions','Delete record','Delete this record?','This removes the record from your history. You can restore it below. Drawing files and sealed evidence are retained.','Cancel','Deleted records','Restore','Unable to save this change. Reload and try again.','Analysis complete','No deleted records.'],
 'zh-CN':['记录操作','删除记录','删除这条历史记录？','将从你的历史列表移除，可在下方恢复。原图文件和解析证据继续保留。','取消','已删除记录','恢复','保存失败，请刷新后重试。','分析已完成','没有已删除记录。'],
 'zh-HK':['記錄操作','刪除記錄','刪除這項歷史記錄？','將從你的歷史清單移除，可在下方還原。原圖檔案和解析依據繼續保留。','取消','已刪除記錄','還原','儲存失敗，請重新載入後再試。','分析已完成','沒有已刪除記錄。'],
 'de-DE':['Aktionen','Eintrag löschen','Diesen Eintrag löschen?','Der Eintrag wird aus Ihrem Verlauf entfernt und kann unten wiederhergestellt werden. Zeichnungen und versiegelte Nachweise bleiben erhalten.','Abbrechen','Gelöschte Einträge','Wiederherstellen','Speichern fehlgeschlagen. Neu laden und erneut versuchen.','Analyse abgeschlossen','Keine gelöschten Einträge.'],
 'fr-FR':['Actions','Supprimer l’entrée','Supprimer cette entrée ?','L’entrée sera retirée de votre historique et pourra être restaurée ci-dessous. Les plans et les preuves sont conservés.','Annuler','Entrées supprimées','Restaurer','Échec de l’enregistrement. Rechargez et réessayez.','Analyse terminée','Aucune entrée supprimée.'],
 'es-ES':['Acciones','Eliminar registro','¿Eliminar este registro?','Se quitará de su historial y podrá restaurarlo abajo. Se conservan los planos y las pruebas.','Cancelar','Registros eliminados','Restaurar','No se pudo guardar. Recargue e inténtelo de nuevo.','Análisis completado','No hay registros eliminados.']};
export function historyRecordCopy(locale:string){const a=historyRecordMessages[locale]??historyRecordMessages['en-US']!;return{actions:a[0]!,remove:a[1]!,confirm:a[2]!,boundary:a[3]!,cancel:a[4]!,removed:a[5]!,restore:a[6]!,failed:a[7]!,completed:a[8]!,empty:a[9]!};}

export function applicationSharingCopy(locale:string){return ({"en-US":"Share application","zh-CN":"分享应用","zh-HK":"分享應用","de-DE":"Anwendung teilen","fr-FR":"Partager l’application","es-ES":"Compartir aplicación"} as Record<string,string>)[locale]??"Share application";}
