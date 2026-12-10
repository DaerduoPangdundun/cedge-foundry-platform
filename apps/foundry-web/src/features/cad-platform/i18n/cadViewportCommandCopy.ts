type CommandCopy = {selectAll:string;deselectAll:string;invertSelection:string;toggleWireframe:string};
const rows: Record<string,CommandCopy> = {
  'en-US': {selectAll:'Select all',deselectAll:'Deselect all',invertSelection:'Invert selection',toggleWireframe:'Toggle wireframe'},
  'zh-CN': {selectAll:'全选',deselectAll:'取消全部选择',invertSelection:'反选',toggleWireframe:'切换线框显示'},
  'zh-HK': {selectAll:'全選',deselectAll:'取消全部選取',invertSelection:'反選',toggleWireframe:'切換線框顯示'},
  'ja-JP': {selectAll:'すべて選択',deselectAll:'選択をすべて解除',invertSelection:'選択を反転',toggleWireframe:'ワイヤーフレーム切替'},
  'de-DE': {selectAll:'Alles auswählen',deselectAll:'Auswahl aufheben',invertSelection:'Auswahl umkehren',toggleWireframe:'Drahtgitter umschalten'},
  'fr-FR': {selectAll:'Tout sélectionner',deselectAll:'Tout désélectionner',invertSelection:'Inverser la sélection',toggleWireframe:'Basculer le fil de fer'},
  'es-ES': {selectAll:'Seleccionar todo',deselectAll:'Deseleccionar todo',invertSelection:'Invertir selección',toggleWireframe:'Alternar alambre'},
};
export const cadViewportCommandCopy = (locale:string):CommandCopy => rows[locale]??rows['en-US']!;
