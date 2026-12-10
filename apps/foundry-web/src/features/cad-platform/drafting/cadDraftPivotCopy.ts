export function cadDraftPivotCopy(locale:string){
 const zh=locale.startsWith('zh'),traditional=locale==='zh-HK'||locale==='zh-TW';
 if(zh)return {
  snapMenu:traditional?'吸附選單':'吸附菜单',cursorSelection:traditional?'游標至所選中心':'光标至所选中心',cursorActive:traditional?'游標至活動元素':'光标至活动元素',cursorOrigin:traditional?'游標至世界原點':'光标至世界原点',selectionCursor:traditional?'所選至游標（保持相對位置）':'所选至光标（保持相对位置）',
  cursorLabel:traditional?'二維游標':'二维光标',pivotLabel:traditional?'變換基點':'变换基点',geometry:traditional?'幾何中心均值':'几何中心均值',bounds:traditional?'包圍框中心':'包围框中心',active:traditional?'活動元素':'活动元素',cursor:traditional?'二維游標':'二维光标',
  apply:traditional?'套用游標座標':'应用光标坐标',invalid:traditional?'輸入 -100000 至 100000 的有限座標。':'输入 -100000 至 100000 的有限坐标。',hint:traditional?'Shift + 右鍵定位；Shift S 吸附。單位：m。':'Shift + 右键定位；Shift S 吸附。单位：m。',geometryHint:traditional?'每個物體幾何框中心的均值；編輯輪廓時為所選頂點均值。':'每个物体几何框中心的均值；编辑轮廓时为所选顶点均值。'
 };
 return {snapMenu:'Snap menu',cursorSelection:'Cursor to selection centre',cursorActive:'Cursor to active element',cursorOrigin:'Cursor to world origin',selectionCursor:'Selection to cursor (keep offsets)',cursorLabel:'2D cursor',pivotLabel:'Transform pivot',geometry:'Geometry centre mean',bounds:'Bounding box centre',active:'Active element',cursor:'2D cursor',apply:'Apply cursor coordinates',invalid:'Enter finite coordinates from -100000 to 100000.',hint:'Shift + right-click to place; Shift S to snap. Units: m.',geometryHint:'Mean of object geometry box centres; selected vertex mean when editing a profile.'};
}
