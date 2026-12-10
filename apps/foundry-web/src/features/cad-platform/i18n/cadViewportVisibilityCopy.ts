const keys=['hideSelected','hideUnselected','showHidden','userHidden','hideObject','showObject','exitLocal'] as const;
export type CadViewportVisibilityCopy=Record<typeof keys[number],string>;
const rows:Record<string,string[]>={
 'en-US':['Hide selected','Hide unselected','Reveal hidden objects','Hidden in this view','Hide object','Show object','Exit Local View'],
 'zh-CN':['隐藏所选','隐藏未选中对象','恢复隐藏对象','当前视图隐藏','隐藏对象','显示对象','退出局部视图'],
 'zh-HK':['隱藏所選','隱藏未選取物件','恢復隱藏物件','目前視圖隱藏','隱藏物件','顯示物件','退出局部視圖'],
 'ja-JP':['選択を非表示','非選択を非表示','非表示を再表示','このビューで非表示','オブジェクトを非表示','オブジェクトを表示','ローカルビューを終了'],
 'de-DE':['Auswahl ausblenden','Nicht ausgewählte ausblenden','Ausgeblendete Objekte einblenden','In dieser Ansicht ausgeblendet','Objekt ausblenden','Objekt einblenden','Lokale Ansicht verlassen'],
 'fr-FR':['Masquer la sélection','Masquer les objets non sélectionnés','Réafficher les objets masqués','Masqués dans cette vue',"Masquer l’objet","Afficher l’objet","Quitter la vue locale"],
 'es-ES':['Ocultar selección','Ocultar objetos no seleccionados','Mostrar objetos ocultos','Ocultos en esta vista','Ocultar objeto','Mostrar objeto','Salir de vista local'],
};
export function cadViewportVisibilityCopy(locale:string):CadViewportVisibilityCopy {
 const values=rows[locale]??rows['en-US'];return Object.fromEntries(keys.map((key,index)=>[key,values[index]])) as CadViewportVisibilityCopy;
}
