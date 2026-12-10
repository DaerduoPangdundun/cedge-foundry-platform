import type {CadTransformOrientation} from '../modeling/cadTransformOrientation';
export type CadTransformOrientationCopy=Record<CadTransformOrientation|'label',string>;
const rows:Record<string,CadTransformOrientationCopy>={
  "en-US": {
    "label": "Transform orientation",
    "global": "Global",
    "local": "Local",
    "cursor": "3D Cursor"
  },
  "zh-CN": {
    "label": "变换方向",
    "global": "全局",
    "local": "局部",
    "cursor": "3D 游标"
  },
  "zh-HK": {
    "label": "變換方向",
    "global": "全域",
    "local": "局部",
    "cursor": "3D 游標"
  },
  "ja-JP": {
    "label": "トランスフォーム座標系",
    "global": "グローバル",
    "local": "ローカル",
    "cursor": "3Dカーソル"
  },
  "de-DE": {
    "label": "Transformationsausrichtung",
    "global": "Global",
    "local": "Lokal",
    "cursor": "3D-Cursor"
  },
  "fr-FR": {
    "label": "Orientation de transformation",
    "global": "Global",
    "local": "Local",
    "cursor": "Curseur 3D"
  },
  "es-ES": {
    "label": "Orientación de transformación",
    "global": "Global",
    "local": "Local",
    "cursor": "Cursor 3D"
  }
};
export function cadTransformOrientationCopy(locale:string):CadTransformOrientationCopy{return rows[locale]??rows['en-US']!;}
