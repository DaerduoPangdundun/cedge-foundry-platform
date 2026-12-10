export function cadDraftModalInputCopy(locale:string,allowSignedScale=false){
 const signed=locale==='zh-HK'?'縮放係數無單位。S → X → 0 或 S → Y → 0 對齊所選頂點；基點由目前變換基點決定。負值可鏡像所選頂點，閉合輪廓須保持有效。':locale.startsWith('zh')?'缩放系数无单位。S → X → 0 或 S → Y → 0 对齐所选顶点；基点由当前变换基点决定。负值可镜像所选顶点，闭合轮廓须保持有效。':'Use a dimensionless scale factor. S → X → 0 or S → Y → 0 aligns selected vertices at the current transform pivot. A negative value mirrors the selection; keep the contour valid.';
 if(locale==='zh-HK')return {label:'精確數值',help:'數值輸入說明',apply:'套用精確數值',length:'長度可用 m、cm、mm 或科學記數法；省略單位時為米。',angle:'角度可用 deg、°、rad；省略單位時為度。',scale:allowSignedScale?signed:'縮放比例必須是大於零的無單位數值。',confirm:'Enter 確認，Esc 取消。無效或未完成的輸入不會提交。'};
 if(locale.startsWith('zh'))return {label:'精确数值',help:'数值输入说明',apply:'应用精确数值',length:'长度可用 m、cm、mm 或科学计数法；省略单位时为米。',angle:'角度可用 deg、°、rad；省略单位时为度。',scale:allowSignedScale?signed:'缩放比例必须是大于零的无单位数值。',confirm:'Enter 确认，Esc 取消。无效或未完成的输入不会提交。'};
 return {label:'Exact value',help:'Numeric input help',apply:'Apply exact value',length:'Use m, cm, mm or scientific notation. Bare lengths mean metres.',angle:'Use deg, ° or rad. Bare angles mean degrees.',scale:allowSignedScale?signed:'Use a positive dimensionless scale factor.',confirm:'Enter confirms; Esc cancels. Invalid or incomplete input cannot be submitted.'};
}

