const copy={
 'en-US':{loading:'Preparing 3D view…',cancel:'Cancel',cancelled:'3D view preparation cancelled.',retry:'Retry'},
 'zh-CN':{loading:'正在准备 3D 视图…',cancel:'取消',cancelled:'已取消准备 3D 视图。',retry:'重试'},
 'zh-HK':{loading:'正在準備 3D 視圖…',cancel:'取消',cancelled:'已取消準備 3D 視圖。',retry:'重試'},
 'ja-JP':{loading:'3D ビューを準備中…',cancel:'キャンセル',cancelled:'3D ビューの準備をキャンセルしました。',retry:'再試行'},
 'de-DE':{loading:'3D-Ansicht wird vorbereitet…',cancel:'Abbrechen',cancelled:'Vorbereitung der 3D-Ansicht abgebrochen.',retry:'Erneut versuchen'},
 'fr-FR':{loading:'Préparation de la vue 3D…',cancel:'Annuler',cancelled:'Préparation de la vue 3D annulée.',retry:'Réessayer'},
 'es-ES':{loading:'Preparando la vista 3D…',cancel:'Cancelar',cancelled:'Preparación de la vista 3D cancelada.',retry:'Reintentar'},
};
export function cadViewportAdmissionCopy(locale:string){return copy[locale as keyof typeof copy]??copy['en-US'];}
