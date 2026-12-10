import type { CadModelComponent } from "../modeling/cadModelingContracts";

const en = {
  dimensionsMesh: "Dimensions (mesh)",
  dimensionsMeshHint: "Uses the generated mesh along the object's axes. Editing adjusts this object's scale. Curved surfaces depend on mesh sampling.",
  dimensionsMeshReadonly: "Generated mesh dimensions along the object's axes. Curved surfaces depend on mesh sampling.",
  dimensionsMeshUnavailable: "Generate geometry to obtain component mesh dimensions. Shape changes require regeneration.",
  dimensionsMeshRejected: "The dimension could not be applied. Check the current geometry and value, then try again.",
  numericMultiHint: "{count} objects. Alt+Enter applies the change. Alt-click a value to enter copy mode, then confirm or leave the field.",
  numericMultiRejected: "The batch edit could not be applied. Check the selection and values, then try again.",
  numericLengthHint: "Enter m, cm, mm or arithmetic, such as 250mm or 2m+30cm.",
  numericAngleHint: "Enter a degree value, °, deg, rad or arithmetic, such as 90/2.",
  numericScaleHint: "Enter a scale factor or arithmetic, such as 1/2.",
  add: "Add", object: "Object", scene: "Scene Collection", cube: "Cube", sphere: "UV Sphere", cylinder: "Cylinder", cone: "Cone", torus: "Torus",
  transform: "Transform", location: "Location", rotation: "Rotation", scale: "Scale", dimensions: "Dimensions", radius: "Radius", topRadius: "Top radius", minorRadius: "Tube radius", size: "Size", depth: "Depth",
  move: "Move", rotate: "Rotate", resize: "Scale", duplicate: "Duplicate objects", rename: "Rename object", name: "Object name", delete: "Delete objects", deleteTitle: "Delete selected object?", deleteHint: "This changes the current model. Undo is available.",
  save: "Save model file", open: "Open model file", newScene: "New scene", saved: "Model file downloaded", imported: "Model file loaded; generating geometry…", importFailed: "Could not load this model file.",
  generate: "Generate geometry", pending: "Parameters changed · regenerate to update the visible geometry", generating: "Generating native geometry…", canceled: "Canceled", confirm: "Confirm", cancel: "Cancel", empty: "Add an object to begin", select: "Select", deselect: "Deselect all", maximize: "Maximize viewport", sourceLocked: "Source-linked geometry keeps its original coordinates. Object transforms and duplication are unavailable.",
  undo: "Undo", redo: "Redo", rebuildFailed: "Native regeneration failed. The previous accepted geometry is still shown.", details: "Object properties", advanced: "Advanced shape parameters", fileHint: "CEDGE model files contain parameters and names; they are not Blender .blend files.",
  shortcuts: "G / R / S · transform   X / Y / Z · constrain   Enter · confirm   Esc · cancel   Shift D · duplicate   F2 · rename   Shift A · add   X / Delete · delete   Ctrl S · save   Ctrl O · open   Ctrl Space · maximize"
};
type Copy = typeof en;
const zh: Copy = {
  dimensionsMesh: "尺寸（网格）",
  dimensionsMeshHint: "按物体坐标轴读取已生成网格，编辑会调整当前物体的缩放。曲面数值受网格采样影响。",
  dimensionsMeshReadonly: "按物体坐标轴读取已生成网格尺寸，曲面数值受网格采样影响。",
  dimensionsMeshUnavailable: "生成几何体后可读取组件网格尺寸，形状参数修改后需重新生成。",
  dimensionsMeshRejected: "本次尺寸修改无法提交，请核对当前几何体和数值后重试。",
  numericMultiHint: "可应用至 {count} 个物体。Alt+Enter 同步变化量。按住 Alt 单击数值进入统一值模式，再确认或离开输入框。",
  numericMultiRejected: "本次批量修改无法提交，请核对选集和数值后重试。",
  numericLengthHint: "输入 m、cm、mm 或算式，如 250mm、2m+30cm。",
  numericAngleHint: "输入角度值、°、deg、rad 或算式，如 90/2。",
  numericScaleHint: "输入缩放比例或算式，如 1/2。",
  add: "添加", object: "物体", scene: "场景集合", cube: "立方体", sphere: "UV 球体", cylinder: "圆柱体", cone: "圆锥体", torus: "圆环",
  transform: "变换", location: "位置", rotation: "旋转", scale: "缩放", dimensions: "尺寸", radius: "半径", topRadius: "顶部半径", minorRadius: "管半径", size: "大小", depth: "深度",
  move: "移动", rotate: "旋转", resize: "缩放", duplicate: "复制物体", rename: "重命名物体", name: "物体名称", delete: "删除物体", deleteTitle: "删除所选物体？", deleteHint: "此操作修改当前模型，可以撤销。",
  save: "保存模型文件", open: "打开模型文件", newScene: "新建场景", saved: "模型文件已下载", imported: "模型文件已载入，正在生成几何体…", importFailed: "无法打开此模型文件。",
  generate: "生成几何体", pending: "参数已修改 · 重新生成后更新视口几何体", generating: "正在生成原生几何体…", canceled: "已取消", confirm: "确认", cancel: "取消", empty: "添加物体，开始建模", select: "选择", deselect: "取消全部选择", maximize: "最大化视口", sourceLocked: "来源绑定的几何体保留原图坐标，不支持普通物体变换或复制。",
  undo: "撤销", redo: "重做", rebuildFailed: "原生重建失败，视口仍显示上一次已接受的几何体。", details: "物体属性", advanced: "高级形状参数", fileHint: "CEDGE 模型文件保存参数和名称，不是 Blender 的 .blend 文件。",
  shortcuts: "G / R / S：变换   X / Y / Z：轴约束   Enter：确认   Esc：取消   Shift D：复制   F2：重命名   Shift A：添加   X / Delete：删除   Ctrl S：保存   Ctrl O：打开   Ctrl Space：最大化"
};
const hk: Copy = { ...zh,
  dimensionsMesh: "尺寸（網格）",
  dimensionsMeshHint: "按物件座標軸讀取已生成網格，編輯會調整目前物件的縮放。曲面數值受網格取樣影響。",
  dimensionsMeshReadonly: "按物件座標軸讀取已生成網格尺寸，曲面數值受網格取樣影響。",
  dimensionsMeshUnavailable: "生成幾何體後可讀取元件網格尺寸，形狀參數修改後需重新生成。",
  dimensionsMeshRejected: "本次尺寸修改無法提交，請核對目前幾何體和數值後重試。",
  numericMultiHint: "可套用至 {count} 個物件。Alt+Enter 同步變化量。按住 Alt 按一下數值進入統一值模式，再確認或離開輸入框。",
  numericMultiRejected: "本次批次修改無法提交，請核對選取範圍及數值後重試。",
  numericLengthHint: "輸入 m、cm、mm 或算式，例如 250mm、2m+30cm。",
  numericAngleHint: "輸入角度值、°、deg、rad 或算式，例如 90/2。",
  numericScaleHint: "輸入縮放比例或算式，例如 1/2。", add: "新增", object: "物件", scene: "場景集合", cube: "立方體", sphere: "UV 球體", cylinder: "圓柱體", cone: "圓錐體", torus: "圓環", transform: "變換", location: "位置", rotation: "旋轉", scale: "縮放", dimensions: "尺寸", radius: "半徑", topRadius: "頂部半徑", minorRadius: "管半徑", duplicate: "複製物件", rename: "重新命名物件", name: "物件名稱", delete: "刪除物件", deleteTitle: "刪除所選物件？", save: "儲存模型檔案", open: "開啟模型檔案", newScene: "新增場景", generate: "生成幾何體", confirm: "確認", cancel: "取消", details: "物件屬性", undo: "復原", redo: "重做" };
export function cadEditorCopy(locale: string): Copy { return locale === "zh-CN" ? zh : locale === "zh-HK" ? hk : en; }
export function cadEditorObjectName(component: CadModelComponent, locale: string) {
  const copy = cadEditorCopy(locale);
  return component.kind === "primitive" ? copy[component.primitive] : component.kind === "wall" ? (locale.startsWith("zh") ? "墙体" : "Wall") : component.kind === "slab" ? (locale.startsWith("zh") ? "楼板" : "Slab") : (locale.startsWith("zh") ? "轮廓拉伸" : "Profile extrusion");
}
export function cadDisplayObjectName(names: Record<string,string>, component: CadModelComponent, locale: string) {
  return Object.hasOwn(names,component.id) && typeof names[component.id] === "string" ? names[component.id] : cadEditorObjectName(component,locale);
}
