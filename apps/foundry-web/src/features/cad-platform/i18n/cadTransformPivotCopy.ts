import type {CadObjectGroupPivotMode} from '../modeling/cadObjectGroupTransform';

export type CadTransformPivotCopy=Record<CadObjectGroupPivotMode|'label',string>;
const rows:Record<string,CadTransformPivotCopy>={
 "en-US":{"label": "Transform pivot", "median": "Median of object origins", "active": "Active object origin", "bounds": "Bounds center of object origins", "individual": "Individual origins", "cursor": "3D Cursor"},
 "zh-CN":{"label": "变换枢轴", "median": "物体原点中点", "active": "活动物体原点", "bounds": "物体原点包围盒中心", "individual": "各自原点", "cursor": "3D 游标"},
 "zh-HK":{"label": "變換樞軸", "median": "物件原點中點", "active": "作用中物件原點", "bounds": "物件原點包圍盒中心", "individual": "各自原點", "cursor": "3D 游標"},
 "ja-JP":{"label": "トランスフォームピボット", "median": "オブジェクト原点の中央値", "active": "アクティブオブジェクトの原点", "bounds": "オブジェクト原点の境界ボックス中心", "individual": "それぞれの原点", "cursor": "3Dカーソル"},
 "de-DE":{"label": "Transformationsdrehpunkt", "median": "Mittelpunkt der Objektursprünge", "active": "Ursprung des aktiven Objekts", "bounds": "Begrenzungsmitte der Objektursprünge", "individual": "Individuelle Ursprünge", "cursor": "3D-Cursor"},
 "fr-FR":{"label": "Point de pivot", "median": "Moyenne des origines des objets", "active": "Origine de l’objet actif", "bounds": "Centre des limites des origines", "individual": "Origines individuelles", "cursor": "Curseur 3D"},
 "es-ES":{"label": "Punto de pivote", "median": "Media de los orígenes de objetos", "active": "Origen del objeto activo", "bounds": "Centro de los límites de los orígenes", "individual": "Orígenes individuales", "cursor": "Cursor 3D"},
};
export function cadTransformPivotCopy(locale:string):CadTransformPivotCopy {
 return rows[locale]??rows['en-US']!;
}
