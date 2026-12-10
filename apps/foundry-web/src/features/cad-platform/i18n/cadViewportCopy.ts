import {cadViewportCommandCopy} from './cadViewportCommandCopy';
import {cadViewportKeyboardCopy} from "./cadViewportKeyboardCopy";
import {cadViewportBoxCopy} from './cadViewportBoxCopy';
import {cadViewportVisibilityCopy,type CadViewportVisibilityCopy} from './cadViewportVisibilityCopy';
import {cadViewportMeshEdgeCopy} from './cadViewportMeshEdgeCopy';
const keys = ["views","iso","top","front","right","back","left","bottom","projection","perspective","orthographic","select","orbit","pan","zoomIn","zoomOut","fit","frameSelected","overlays","grid","axes","solid","wire","isolate","showAll","help","shortcuts","noSelection","bounds","vertices","triangles","selected","unit","gridUnit","toolbar","statistics"] as const;
export type CadViewportCopy = Record<typeof keys[number], string> & ReturnType<typeof cadViewportCommandCopy> & CadViewportVisibilityCopy & ReturnType<typeof cadViewportMeshEdgeCopy> & {boxSelect:string;accessUnavailable:string;modelId:string;userView:string;allModel:string;drawingTheme:string;cadTheme:string;day:string;night:string;activeObject:string;noActiveObject:string;selectedObjects:string};
const rows: Record<string,string> = {
  "en-US":"Views|Isometric|Top|Front|Right|Back|Left|Bottom|Projection|Perspective|Orthographic|Select|Orbit|Pan|Zoom in|Zoom out|Fit view|Frame selected|Overlays|Grid|Axes|Solid|Wireframe|Isolate selected|Show all|Navigation help|Numpad 1/3/7 · Ctrl: opposite · 5: projection · Home: fit · Decimal: selected · Z: wireframe · Esc: clear|No selection|Model bounds|Vertices|Triangles|Selected component|Metres|Automatic grid|Viewport tools|Model statistics",
  "zh-CN":"标准视图|轴测|俯视|前视|右视|后视|左视|仰视|投影|透视|正交|选择|旋转|平移|放大|缩小|适合窗口|聚焦选中|叠加显示|网格|坐标轴|实体|线框|隔离选中|显示全部|导航帮助|小键盘 1/3/7 · Ctrl：反面 · 5：投影 · Home：全部 · 小数点：选中 · Z：线框 · Esc：清选|未选择|模型范围|顶点|三角面|所选构件|米|自动网格|视口工具|模型统计",
  "zh-HK":"標準視圖|軸測|俯視|前視|右視|後視|左視|仰視|投影|透視|正交|選擇|旋轉|平移|放大|縮小|適合視窗|聚焦選取|疊加顯示|網格|座標軸|實體|線框|隔離選取|顯示全部|導覽說明|數字鍵 1/3/7 · Ctrl：反面 · 5：投影 · Home：全部 · 小數點：選取 · Z：線框 · Esc：清選|未選取|模型範圍|頂點|三角面|所選構件|米|自動網格|視口工具|模型統計",
  "ja-JP":"標準ビュー|アイソメ|上|前|右|後|左|下|投影|透視|平行|選択|回転|移動|拡大|縮小|全体表示|選択を表示|オーバーレイ|グリッド|軸|ソリッド|ワイヤー|選択を分離|すべて表示|操作ヘルプ|テンキー 1/3/7 · Ctrl：反対側 · 5：投影 · Home：全体 · 小数点：選択 · Z：ワイヤー · Esc：解除|選択なし|モデル範囲|頂点|三角形|選択部品|メートル|自動グリッド|ビューポートツール|モデル統計",
  "de-DE":"Ansichten|Isometrisch|Oben|Vorne|Rechts|Hinten|Links|Unten|Projektion|Perspektivisch|Orthografisch|Auswählen|Drehen|Verschieben|Vergrößern|Verkleinern|Alles einpassen|Auswahl einpassen|Überlagerungen|Raster|Achsen|Volumen|Drahtgitter|Auswahl isolieren|Alles zeigen|Navigationshilfe|Ziffernblock 1/3/7 · Strg: Gegenseite · 5: Projektion · Pos1: alles · Komma: Auswahl · Z: Drahtgitter · Esc: aufheben|Keine Auswahl|Modellgrenzen|Eckpunkte|Dreiecke|Gewähltes Bauteil|Meter|Automatisches Raster|Ansichtswerkzeuge|Modellstatistik",
  "fr-FR":"Vues|Isométrique|Dessus|Face|Droite|Arrière|Gauche|Dessous|Projection|Perspective|Orthographique|Sélectionner|Orbite|Déplacer|Agrandir|Réduire|Cadrer tout|Cadrer la sélection|Superpositions|Grille|Axes|Solide|Fil de fer|Isoler la sélection|Tout afficher|Aide à la navigation|Pavé 1/3/7 · Ctrl : opposé · 5 : projection · Début : tout · Décimal : sélection · Z : fil de fer · Échap : effacer|Aucune sélection|Limites du modèle|Sommets|Triangles|Composant sélectionné|Mètres|Grille automatique|Outils de vue|Statistiques du modèle",
  "es-ES":"Vistas|Isométrica|Superior|Frontal|Derecha|Posterior|Izquierda|Inferior|Proyección|Perspectiva|Ortográfica|Seleccionar|Orbitar|Desplazar|Acercar|Alejar|Encuadrar todo|Encuadrar selección|Superposiciones|Cuadrícula|Ejes|Sólido|Alambre|Aislar selección|Mostrar todo|Ayuda de navegación|Teclado 1/3/7 · Ctrl: opuesto · 5: proyección · Inicio: todo · Decimal: selección · Z: alambre · Esc: borrar|Sin selección|Límites del modelo|Vértices|Triángulos|Componente seleccionado|Metros|Cuadrícula automática|Herramientas de vista|Estadísticas del modelo",
};
export function cadViewportCopy(locale:string):CadViewportCopy {
  const values=(rows[locale]??rows["en-US"]).split("|");
  values[keys.indexOf("shortcuts")]=cadViewportKeyboardCopy(locale);
  const theme=drawingTheme[locale]??drawingTheme["en-US"];
  const selection=selectionLabels[locale]??selectionLabels['en-US'];
  return {...cadViewportCommandCopy(locale),...cadViewportVisibilityCopy(locale),...cadViewportMeshEdgeCopy(locale),boxSelect:cadViewportBoxCopy(locale).title,...Object.fromEntries(keys.map((key,index)=>[key,values[index]])),accessUnavailable:accessUnavailable[locale]??accessUnavailable["en-US"],modelId:modelId[locale]??modelId["en-US"],userView:userView[locale]??userView["en-US"],allModel:allModel[locale]??allModel["en-US"],drawingTheme:theme[0],cadTheme:cadTheme[locale]??cadTheme["en-US"],day:theme[1],night:theme[2],activeObject:selection[0],noActiveObject:selection[1],selectedObjects:selection[2]} as CadViewportCopy;
}
const selectionLabels:Record<string,readonly[string,string,string]>={
  'en-US':['Active object','No active object','Selected objects'],
  'zh-CN':['活动对象','无活动对象','选中对象'],
  'zh-HK':['作用中物件','無作用中物件','所選物件'],
  'ja-JP':['アクティブオブジェクト','アクティブオブジェクトなし','選択オブジェクト'],
  'de-DE':['Aktives Objekt','Kein aktives Objekt','Ausgewählte Objekte'],
  'fr-FR':['Objet actif','Aucun objet actif','Objets sélectionnés'],
  'es-ES':['Objeto activo','Ningún objeto activo','Objetos seleccionados'],
};
const accessUnavailable:Record<string,string>={"en-US":"Access unavailable","zh-CN":"访问不可用","zh-HK":"存取不可用","ja-JP":"アクセス不可","de-DE":"Zugriff nicht verfügbar","fr-FR":"Accès indisponible","es-ES":"Acceso no disponible"};
const modelId:Record<string,string>={"en-US":"Accepted model ID / digest","zh-CN":"已接受模型 ID / 摘要","zh-HK":"已接受模型 ID / 摘要","ja-JP":"承認済みモデル ID / ダイジェスト","de-DE":"Angenommene Modell-ID / Prüfsumme","fr-FR":"ID / empreinte du modèle accepté","es-ES":"ID / resumen del modelo aceptado"};
const userView:Record<string,string>={"en-US":"User view","zh-CN":"用户视图","zh-HK":"使用者視圖","ja-JP":"ユーザービュー","de-DE":"Benutzeransicht","fr-FR":"Vue utilisateur","es-ES":"Vista de usuario"};
const allModel:Record<string,string>={"en-US":"Full model","zh-CN":"全部模型","zh-HK":"全部模型","ja-JP":"モデル全体","de-DE":"Gesamtes Modell","fr-FR":"Modèle complet","es-ES":"Modelo completo"};
const drawingTheme:Record<string,[string,string,string]>={"en-US":["Drawing theme","Day","Night"],"zh-CN":["图纸主题","白天","夜间"],"zh-HK":["圖紙主題","日間","夜間"],"ja-JP":["図面テーマ","昼","夜"],"de-DE":["Zeichnungsdesign","Tag","Nacht"],"fr-FR":["Thème du plan","Jour","Nuit"],"es-ES":["Tema del plano","Día","Noche"]};
const cadTheme:Record<string,string>={"en-US":"CAD theme","zh-CN":"CAD 主题","zh-HK":"CAD 主題","ja-JP":"CAD テーマ","de-DE":"CAD-Design","fr-FR":"Thème CAD","es-ES":"Tema CAD"};

