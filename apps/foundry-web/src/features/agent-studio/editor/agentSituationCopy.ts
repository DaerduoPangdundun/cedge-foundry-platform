import type {Locale} from "../../../i18n/core";
import type {AgentCadReviewCheck,AgentSituationCaseStatus} from "#shared/agents";
const keys=["title","monitors","emptyMonitors","cases","emptyCases","refresh","more","selectCase","restricted","coverage","observation","assessment","investigation","response","verification","evidence","working","ended","stale","attention","proposalReady","verified","help"] as const;
const states:AgentSituationCaseStatus[]=["observed","assessing","needs_human","stopping","stopped","dismissed","resolved"];
const coverage=["pending","complete","partial","unavailable"] as const;
type Copy=Record<typeof keys[number],string>&{states:Record<AgentSituationCaseStatus,string>;coverageStates:Record<typeof coverage[number],string>};
const copy=(labels:string[],status:string[],source:string[]):Copy=>({...Object.fromEntries(keys.map((key,i)=>[key,labels[i]])),states:Object.fromEntries(states.map((key,i)=>[key,status[i]])),coverageStates:Object.fromEntries(coverage.map((key,i)=>[key,source[i]]))}) as Copy;
export const situationCopy:Record<Locale,Copy>={
 "zh-CN":copy(["事态感知","持续监测","暂无持续监测","事态 Case","暂无事态记录","刷新","更多","查看证据与处置","当前无权查看此对象","观测覆盖","最近观测","主脑研判","调查任务","处置提案","独立核验","观测证据","进行中","本次工作已结束","来源已更新，需重新核对","需要人工跟进","提案已准备","已独立核验","持续监测与单次任务分别运行；任务结束不会自动关闭监测。"],["已观察","研判中","需要人工判断","停止中","已停止","已忽略","业务目标已验证"],["等待观测","完整覆盖","部分覆盖","来源不可用"]),
 "zh-HK":copy(["事態感知","持續監測","暫無持續監測","事態 Case","暫無事態紀錄","重新整理","更多","查看證據與處置","目前無權查看此物件","觀測覆蓋","最近觀測","主腦研判","調查任務","處置提案","獨立核驗","觀測證據","進行中","本次工作已結束","來源已更新，需重新核對","需要人工跟進","提案已準備","已獨立核驗","持續監測與單次任務分別運行；任務結束不會自動關閉監測。"],["已觀察","研判中","需要人工判斷","停止中","已停止","已忽略","業務目標已驗證"],["等待觀測","完整覆蓋","部分覆蓋","來源不可用"]),
 "en-US":copy(["Situation awareness","Continuous monitors","No continuous monitors","Situation cases","No cases recorded","Refresh","More","View evidence and response","Current object access is required","Observation coverage","Last observed","Director assessment","Investigation","Response proposal","Independent verification","Observation evidence","In progress","This work has ended","Source changed; recheck required","Human follow-up required","Proposal prepared","Independently verified","Continuous observation and individual tasks have separate lifecycles. Ending a task does not stop its monitor."],["Observed","Assessing","Human judgement needed","Stopping","Stopped","Dismissed","Business outcome verified"],["Awaiting observation","Complete coverage","Partial coverage","Source unavailable"]),
 "ja-JP":copy(["状況認識","継続監視","継続監視はありません","状況ケース","ケースはありません","更新","さらに表示","根拠と対応を確認","この対象へのアクセス権が必要です","観測範囲","最終観測","統括による評価","調査タスク","対応提案","独立した検証","観測の根拠","進行中","今回の作業は終了","情報源が更新されました。再確認が必要です","人による対応が必要","提案準備完了","独立検証済み","継続監視と個別タスクは別々に動作します。タスクの終了では監視は停止しません。"],["観測済み","評価中","人の判断が必要","停止処理中","停止済み","対象外","業務目標を検証済み"],["観測待ち","全範囲を観測","一部を観測","情報源を利用不可"]),
 "de-DE":copy(["Lagebewusstsein","Fortlaufende Beobachtung","Keine laufende Beobachtung","Lagefälle","Keine Fälle erfasst","Aktualisieren","Mehr","Belege und Reaktion ansehen","Aktueller Objektzugriff erforderlich","Beobachtungsabdeckung","Zuletzt beobachtet","Bewertung der Koordination","Untersuchung","Reaktionsvorschlag","Unabhängige Verifikation","Beobachtungsbelege","In Bearbeitung","Diese Arbeit ist beendet","Quelle geändert; erneute Prüfung nötig","Menschliche Nachbearbeitung nötig","Vorschlag vorbereitet","Unabhängig verifiziert","Beobachtung und einzelne Aufgaben haben eigene Lebenszyklen. Ein Aufgabenende stoppt die Beobachtung nicht."],["Beobachtet","In Bewertung","Menschliche Entscheidung nötig","Wird gestoppt","Gestoppt","Verworfen","Geschäftsergebnis verifiziert"],["Beobachtung ausstehend","Vollständige Abdeckung","Teilweise Abdeckung","Quelle nicht verfügbar"]),
 "fr-FR":copy(["Connaissance de la situation","Surveillance continue","Aucune surveillance continue","Dossiers de situation","Aucun dossier enregistré","Actualiser","Plus","Voir les preuves et la réponse","Accès actuel à l’objet requis","Couverture d’observation","Dernière observation","Évaluation de coordination","Investigation","Proposition de réponse","Vérification indépendante","Preuves d’observation","En cours","Ce travail est terminé","Source modifiée ; nouvelle vérification requise","Suivi humain requis","Proposition préparée","Vérifié indépendamment","La surveillance et les tâches ont des cycles distincts. Terminer une tâche n’arrête pas sa surveillance."],["Observé","En évaluation","Décision humaine requise","Arrêt en cours","Arrêté","Écarté","Résultat métier vérifié"],["Observation en attente","Couverture complète","Couverture partielle","Source indisponible"]),
 "es-ES":copy(["Conciencia de la situación","Supervisión continua","Sin supervisión continua","Casos de situación","Sin casos registrados","Actualizar","Más","Ver evidencia y respuesta","Se requiere acceso actual al objeto","Cobertura de observación","Última observación","Evaluación de coordinación","Investigación","Propuesta de respuesta","Verificación independiente","Evidencia de observación","En curso","Este trabajo ha terminado","La fuente cambió; se requiere revisión","Se requiere seguimiento humano","Propuesta preparada","Verificado de forma independiente","La supervisión y las tareas tienen ciclos distintos. Terminar una tarea no detiene la supervisión."],["Observado","En evaluación","Se requiere criterio humano","Deteniéndose","Detenido","Descartado","Resultado empresarial verificado"],["Esperando observación","Cobertura completa","Cobertura parcial","Fuente no disponible"])
};

export const cadReviewCopy:Record<Locale,{title:string;failures:string;snapshot:string;drawingHash:string;openDrawing:string}>={
  "zh-CN":{title:"CAD 填充边界复核",failures:"异常数",snapshot:"解析快照",drawingHash:"原图 SHA-256",openDrawing:"在二维工作台复核"},
  "zh-HK":{title:"CAD 填充邊界覆核",failures:"異常數",snapshot:"解析快照",drawingHash:"原圖 SHA-256",openDrawing:"在二維工作台覆核"},
  "en-US":{title:"CAD hatch boundary review",failures:"Boundary failures",snapshot:"Parser snapshot",drawingHash:"Drawing SHA-256",openDrawing:"Review in 2D workspace"},
  "ja-JP":{title:"CAD ハッチング境界の確認",failures:"境界エラー数",snapshot:"解析スナップショット",drawingHash:"元図面の SHA-256",openDrawing:"2D ワークスペースで確認"},
  "de-DE":{title:"CAD-Schraffurgrenzen prüfen",failures:"Grenzfehler",snapshot:"Analyse-Snapshot",drawingHash:"SHA-256 der Zeichnung",openDrawing:"Im 2D-Arbeitsbereich prüfen"},
  "fr-FR":{title:"Vérification des contours de hachures CAO",failures:"Erreurs de contour",snapshot:"Instantané d’analyse",drawingHash:"SHA-256 du dessin",openDrawing:"Vérifier dans l’espace 2D"},
  "es-ES":{title:"Revisión de contornos de sombreado CAD",failures:"Errores de contorno",snapshot:"Instantánea del análisis",drawingHash:"SHA-256 del plano",openDrawing:"Revisar en el espacio 2D"}
};

export const cadWallOverlapSampleCopy:Record<Locale,string>={
  'zh-CN':'重叠墙线定位示例',
  'zh-HK':'重疊牆線定位示例',
  'en-US':'Locate example overlaps',
  'ja-JP':'重複例を図面で確認',
  'de-DE':'Beispielüberlappungen lokalisieren',
  'fr-FR':'Localiser des exemples de chevauchement',
  'es-ES':'Localizar ejemplos de solapamiento',
};
export const cadWallOverlapSegmentCopy:Record<Locale,string>={
  'zh-CN':'有重叠的原图共用边',
  'zh-HK':'有重疊的原圖共用邊',
  'en-US':'Shared source edges with overlap',
  'ja-JP':'重複がある元図面の共有エッジ',
  'de-DE':'Gemeinsame Zeichnungskanten mit Überlappung',
  'fr-FR':'Arêtes communes du dessin avec chevauchement',
  'es-ES':'Aristas compartidas del dibujo con solapamiento',
};
export const cadWallEdgeSampleCopy:Record<Locale,readonly [string,string,string,string]>={
  'zh-CN':['优先复核共用边','线段序号','同一区间最多重叠','定位重叠最多处'],
  'zh-HK':['優先覆核共用邊','線段序號','同一區間最多重疊','定位重疊最多處'],
  'en-US':['Shared edges to review first','Segment number','Peak overlapping candidates','Locate peak overlap'],
  'ja-JP':['優先確認する共有エッジ','線分番号','同一区間の重複候補の最大数','重複が最も多い箇所を表示'],
  'de-DE':['Gemeinsame Kanten zuerst prüfen','Segmentnummer','Maximal gleichzeitig überlappende Kandidaten','Stärkste Überlappung anzeigen'],
  'fr-FR':['Arêtes communes à vérifier en priorité','Numéro de segment','Maximum de candidats sur le même intervalle','Localiser le chevauchement maximal'],
  'es-ES':['Aristas compartidas para revisar primero','Número de segmento','Máximo de candidatos en el mismo intervalo','Localizar el máximo solapamiento'],
};
export const cadWallInventoryCoverageCopy:Record<Locale,readonly [string,string,string]>={
  'zh-CN':['墙线候选已按引擎策略扫完','墙线候选覆盖不完整','墙线候选覆盖尚未核实'],
  'zh-HK':['牆線候選已按引擎策略掃完','牆線候選覆蓋不完整','牆線候選覆蓋尚未核實'],
  'en-US':['Wall candidates scanned within engine policy','Partial wall candidate coverage','Wall candidate coverage unverified'],
  'ja-JP':['エンジンの方針内で壁線候補を走査済み','壁線候補の範囲は一部のみ','壁線候補の範囲は未確認'],
  'de-DE':['Wandlinienkandidaten nach Parserregeln geprüft','Teilweise Abdeckung der Wandlinienkandidaten','Abdeckung der Wandlinienkandidaten ungeprüft'],
  'fr-FR':['Candidats de murs analysés selon les règles du moteur','Couverture partielle des candidats de murs','Couverture des candidats de murs non vérifiée'],
  'es-ES':['Candidatos de muro examinados según las reglas del motor','Cobertura parcial de candidatos de muro','Cobertura de candidatos de muro sin verificar'],
};
export const cadWallInventoryReasonCopy:Record<Locale,readonly [string,string,string,string,string]>={
  'zh-CN':['图纸单位未确认','达到原图线段上限','达到候选配对上限','达到候选条目上限','缺少引擎覆盖证据'],
  'zh-HK':['圖紙單位未確認','達到原圖線段上限','達到候選配對上限','達到候選條目上限','缺少引擎覆蓋證據'],
  'en-US':['Drawing units are unresolved','Source segment limit reached','Candidate pairing limit reached','Candidate row limit reached','Engine coverage evidence is missing'],
  'ja-JP':['図面の単位が未確認です','元図面の線分数が上限に達しました','候補ペア数が上限に達しました','候補件数が上限に達しました','エンジンの範囲の根拠がありません'],
  'de-DE':['Zeichnungseinheiten ungeklärt','Grenze für Quellsegmente erreicht','Grenze für Kandidatenpaare erreicht','Grenze für Kandidatenzeilen erreicht','Nachweis der Parserabdeckung fehlt'],
  'fr-FR':['Unités du dessin non confirmées','Limite des segments source atteinte','Limite des paires candidates atteinte','Limite des lignes candidates atteinte','Justificatif de couverture du moteur manquant'],
  'es-ES':['Unidades del dibujo sin confirmar','Límite de segmentos de origen alcanzado','Límite de pares candidatos alcanzado','Límite de filas candidatas alcanzado','Falta evidencia de cobertura del motor'],
};
export const cadWallUnitReviewCopy:Record<Locale,string>={
  'zh-CN':'核对图纸单位',
  'zh-HK':'核對圖紙單位',
  'en-US':'Review drawing units',
  'ja-JP':'図面の単位を確認',
  'de-DE':'Zeichnungseinheiten prüfen',
  'fr-FR':'Vérifier les unités du dessin',
  'es-ES':'Revisar las unidades del dibujo',
};
export const cadWallSnapshotLookupCopy:Record<Locale,readonly [string,string,string]>={
  'zh-CN':['按引用查找快照','墙线复核快照引用','请输入当前项目的墙线复核快照引用。'],
  'zh-HK':['按引用尋找快照','牆線複核快照引用','請輸入目前專案的牆線複核快照引用。'],
  'en-US':['Find snapshot by reference','Wall review snapshot reference','Enter a wall review snapshot reference from this project.'],
  'ja-JP':['参照からスナップショットを検索','壁線レビューのスナップショット参照','このプロジェクトの壁線レビュー参照を入力してください。'],
  'de-DE':['Snapshot per Referenz suchen','Referenz des Wandlinien-Snapshots','Geben Sie eine Wandlinien-Snapshot-Referenz aus diesem Projekt ein.'],
  'fr-FR':['Rechercher un instantané par référence','Référence de l’instantané des murs','Saisissez une référence d’instantané des murs de ce projet.'],
  'es-ES':['Buscar instantánea por referencia','Referencia de la instantánea de muros','Introduce una referencia de instantánea de muros de este proyecto.'],
};
export const cadWallReviewCopy:Record<Locale,readonly [string,string,string,string]>={
  "zh-CN":["CAD 墙线重叠复核","候选","区间重叠","共用线段，尚未确认重叠"],
  "zh-HK":["CAD 牆線重疊覆核","候選","區間重疊","共用線段，尚未確認重疊"],
  "en-US":["CAD wall-line overlap review","Candidates","Overlapping spans","Shared edges without confirmed overlap"],
  "ja-JP":["CAD 壁線の重複確認","候補","重複区間","重複未確認の共有線分"],
  "de-DE":["CAD-Wandlinien prüfen","Kandidaten","Überlappende Abschnitte","Gemeinsame Kanten ohne bestätigte Überlappung"],
  "fr-FR":["Contrôle du chevauchement des lignes de mur CAO","Candidats","Intervalles superposés","Arêtes communes sans chevauchement confirmé"],
  "es-ES":["Revisión de solapamientos en líneas de muro CAD","Candidatos","Tramos solapados","Aristas compartidas sin solapamiento confirmado"],
};

export const cadWallOpeningReviewCopy:Record<Locale,readonly [string,string,string,string,string,string]>={
  'zh-CN':['洞口与候选墙线','几何关系待复核','铰点距墙线重叠段','图纸单位','洞口样本','比较墙线'],
  'zh-HK':['洞口與候選牆線','幾何關係待覆核','鉸點距牆線重疊段','圖則單位','洞口樣本','比較牆線'],
  'en-US':['Opening and wall candidates','Geometry to verify','Hinge to overlapping wall span','drawing units','Openings sampled','Walls compared'],
  'ja-JP':['開口部と壁線の候補','幾何関係を要確認','ヒンジから壁線の重複区間まで','図面単位','開口部サンプル','比較した壁線'],
  'de-DE':['Öffnungs- und Wandkandidaten','Geometrie prüfen','Vom Drehpunkt zum überlappenden Wandabschnitt','Zeichnungseinheiten','Stichprobe der Öffnungen','Verglichene Wandkandidaten'],
  'fr-FR':['Ouvertures et murs candidats','Géométrie à vérifier','Du pivot au tronçon de mur superposé','unités du plan','Ouvertures échantillonnées','Murs comparés'],
  'es-ES':['Huecos y muros candidatos','Geometría por verificar','De la bisagra al tramo de muro solapado','unidades del plano','Huecos muestreados','Muros comparados'],
};
export const cadWallOpeningProjectionCopy:Record<Locale,readonly [string,string,string,string,string]>={
  'zh-CN':['垂直偏距','沿墙线超出','投影在重叠段内','投影在重叠段端部','投影在重叠段外'],
  'zh-HK':['垂直偏距','沿牆線超出','投影在重疊段內','投影在重疊段端部','投影在重疊段外'],
  'en-US':['Perpendicular offset','Distance past endpoint','Projection within span','Projection at endpoint','Projection beyond span'],
  'ja-JP':['垂直距離','端点からの超過距離','投影は重複区間内','投影は重複区間の端点','投影は重複区間外'],
  'de-DE':['Senkrechter Abstand','Abstand hinter dem Endpunkt','Projektion im Abschnitt','Projektion am Endpunkt','Projektion außerhalb des Abschnitts'],
  'fr-FR':['Écart perpendiculaire','Distance au-delà du tronçon','Projection dans le tronçon','Projection à son extrémité','Projection hors du tronçon'],
  'es-ES':['Distancia perpendicular','Distancia más allá del extremo','Proyección dentro del tramo','Proyección en el extremo','Proyección fuera del tramo'],
};

const cadChecks:AgentCadReviewCheck[]=["inspect_open_boundary","inspect_boundary_intersections","inspect_degenerate_paths",
  "inspect_complex_boundary","inspect_boundary_geometry","inspect_source_diagnostics"];
const checkCopy=(title:string,samples:string,labels:string[])=>({title,samples,
  labels:Object.fromEntries(cadChecks.map((check,index)=>[check,labels[index]])) as Record<AgentCadReviewCheck,string>});
export const cadReviewCheckCopy:Record<Locale,ReturnType<typeof checkCopy>>={
  "zh-CN":checkCopy("人工复核项","诊断样本",["检查未闭合边界","检查边界交叉或接触","检查退化或无法解析的路径","检查复杂边界","检查边界几何","查看原图诊断"]),
  "zh-HK":checkCopy("人工覆核項目","診斷樣本",["檢查未閉合邊界","檢查邊界交叉或接觸","檢查退化或無法解析的路徑","檢查複雜邊界","檢查邊界幾何","查看原圖診斷"]),
  "en-US":checkCopy("Manual checks","Diagnostic samples",["Check open boundaries","Check intersecting or touching boundaries","Check degenerate or unresolved paths","Check complex boundaries","Check boundary geometry","Inspect drawing diagnostics"]),
  "ja-JP":checkCopy("手動確認項目","診断サンプル",["開いた境界を確認","交差または接触する境界を確認","退化または解析できないパスを確認","複雑な境界を確認","境界の形状を確認","図面の診断を確認"]),
  "de-DE":checkCopy("Manuelle Prüfungen","Diagnosebeispiele",["Offene Grenzen prüfen","Sich kreuzende oder berührende Grenzen prüfen","Degenerierte oder nicht auflösbare Pfade prüfen","Komplexe Grenzen prüfen","Grenzgeometrie prüfen","Zeichnungsdiagnose prüfen"]),
  "fr-FR":checkCopy("Vérifications manuelles","Échantillons de diagnostic",["Vérifier les contours ouverts","Vérifier les contours sécants ou en contact","Vérifier les tracés dégénérés ou non résolus","Vérifier les contours complexes","Vérifier la géométrie des contours","Consulter le diagnostic du dessin"]),
  "es-ES":checkCopy("Comprobaciones manuales","Muestras de diagnóstico",["Revisar los contornos abiertos","Revisar los contornos que se cruzan o se tocan","Revisar los trazados degenerados o sin resolver","Revisar los contornos complejos","Revisar la geometría de los contornos","Consultar el diagnóstico del plano"])
};
