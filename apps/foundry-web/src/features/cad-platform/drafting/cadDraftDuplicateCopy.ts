export function cadDraftDuplicateCopy(locale:string){
 if(locale==='zh-HK')return {title:'複製並移動',confirm:'確認複製',keep:'保留原位副本',hint:'X / Y 約束方向；Enter / 左鍵確認；Esc / 右鍵保留原位副本；Ctrl Z 取消複製。',unavailable:'請在物體模式選擇可編輯的二維物體，並確認場景未超過 100 個物體。',rejected:'複製未獲接受，原場景未改變；可修改數值後重試。'};
 if(locale.startsWith('zh'))return {title:'复制并移动',confirm:'确认复制',keep:'保留原位副本',hint:'X / Y 约束方向；Enter / 左键确认；Esc / 右键保留原位副本；Ctrl Z 取消复制。',unavailable:'请在物体模式选择可编辑的二维物体，并确认场景未超过 100 个物体。',rejected:'复制未获接受，原场景未改变；可修改数值后重试。'};
 return {title:'Duplicate and move',confirm:'Confirm duplicate',keep:'Keep copies in place',hint:'X / Y constrains movement; Enter / LMB confirms; Esc / RMB keeps copies in place; Ctrl Z cancels duplication.',unavailable:'Select editable 2D objects in Object Mode and keep the scene within 100 objects.',rejected:'Duplication was rejected; the original scene is unchanged. Edit the value to retry.'};
}
