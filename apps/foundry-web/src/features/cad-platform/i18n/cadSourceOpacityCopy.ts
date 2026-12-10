const rows:Record<string,readonly [string,string]>={
 'en-US':['Source transparency is preserved; colours use a neutral preview.','Source appearance could not be verified, so this 3D preview was not displayed.'],
 'zh-CN':['已保留来源透明度，颜色使用中性预览。','无法验证来源外观，因此未显示此三维预览。'],
 'zh-HK':['已保留來源透明度，顏色使用中性預覽。','無法驗證來源外觀，因此未顯示此三維預覽。'],
 'ja-JP':['元データの透明度を保持し、色はニュートラルに表示します。','元データの外観を検証できないため、この3Dプレビューは表示されませんでした。'],
 'de-DE':['Die Quelltransparenz bleibt erhalten; die Farben werden neutral dargestellt.','Das Erscheinungsbild der Quelle konnte nicht geprüft werden. Die 3D-Vorschau wurde nicht angezeigt.'],
 'fr-FR':['La transparence source est préservée ; les couleurs restent neutres.','L’apparence source n’a pas pu être vérifiée. Cet aperçu 3D n’a pas été affiché.'],
 'es-ES':['Se conserva la transparencia de origen; los colores se muestran de forma neutra.','No se pudo verificar la apariencia de origen, por lo que no se mostró esta vista previa 3D.'],
};
export function cadSourceOpacityCopy(locale:string){const [notice,unavailable]=rows[locale]??rows['en-US'];return {notice,unavailable};}
