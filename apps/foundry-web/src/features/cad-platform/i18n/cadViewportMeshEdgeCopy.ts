const rows:Record<string,readonly [string,string,string,string]>={
 'en-US':['Mesh edges in solid mode','Show solid mesh edges','Hide solid mesh edges','Wireframe always displays mesh edges. Switch to Solid to change this overlay.'],
 'zh-CN':['实体模式网格边线','显示实体网格边线','隐藏实体网格边线','线框模式始终显示网格边线。切换到实体模式后可调整此叠加显示。'],
 'zh-HK':['實體模式網格邊線','顯示實體網格邊線','隱藏實體網格邊線','線框模式始終顯示網格邊線。切換至實體模式後可調整此疊加顯示。'],
 'ja-JP':['ソリッドモードのメッシュ辺','ソリッドのメッシュ辺を表示','ソリッドのメッシュ辺を非表示','ワイヤーフレームでは常にメッシュ辺が表示されます。このオーバーレイを変更するにはソリッドに切り替えてください。'],
 'de-DE':['Mesh-Kanten im Volumenmodus','Mesh-Kanten im Volumenmodus zeigen','Mesh-Kanten im Volumenmodus ausblenden','Drahtgitter zeigt immer Mesh-Kanten. Zum Ändern dieser Überlagerung in den Volumenmodus wechseln.'],
 'fr-FR':['Arêtes du maillage en mode solide','Afficher les arêtes en mode solide','Masquer les arêtes en mode solide','Le mode fil de fer affiche toujours les arêtes. Passez en mode solide pour modifier cette superposition.'],
 'es-ES':['Aristas de malla en modo sólido','Mostrar aristas en modo sólido','Ocultar aristas en modo sólido','El modo alambre siempre muestra las aristas. Cambia a sólido para modificar esta superposición.'],
};
export function cadViewportMeshEdgeCopy(locale:string){
 const [meshEdges,showMeshEdges,hideMeshEdges,wireMeshEdgesHint]=rows[locale]??rows['en-US'];
 return {meshEdges,showMeshEdges,hideMeshEdges,wireMeshEdgesHint};
}
