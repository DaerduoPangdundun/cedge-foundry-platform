const en={boundary:"Manual anchor fit. This does not verify survey accuracy or calibrate drawing measurements.",residual:"Anchor residual",maximum:"Maximum",anchors:"Anchors",opacity:"Drawing opacity",changed:"The drawing, access or publication changed. Register the page again.",loading:"Loading map"};
type MapCopy=typeof en;
const copies:Record<string,MapCopy>={
  "en-US":en,
  "zh-CN":{boundary:"人工锚点拟合，未验证测量精度，也不会校准图纸量测。",residual:"锚点残差",maximum:"最大值",anchors:"锚点",opacity:"图纸透明度",changed:"图纸、访问权限或发布版本已变化，请重新配准该页。",loading:"正在加载地图"},
  "zh-HK":{boundary:"人手錨點擬合，未驗證測量精度，亦不會校準圖紙量測。",residual:"錨點殘差",maximum:"最大值",anchors:"錨點",opacity:"圖紙透明度",changed:"圖紙、存取權限或發佈版本已更改，請重新配準該頁。",loading:"正在載入地圖"},
  "de-DE":{boundary:"Manuelle Passpunktanpassung. Sie bestätigt weder die Vermessungsgenauigkeit noch kalibriert sie Zeichnungsmessungen.",residual:"Passpunktabweichung",maximum:"Maximum",anchors:"Passpunkte",opacity:"Deckkraft der Zeichnung",changed:"Zeichnung, Zugriffsrechte oder Veröffentlichung haben sich geändert. Registrieren Sie die Seite erneut.",loading:"Karte wird geladen"},
  "fr-FR":{boundary:"Ajustement manuel des points de référence. Il ne vérifie pas la précision topographique et ne calibre pas les mesures du dessin.",residual:"Résidu des points",maximum:"Maximum",anchors:"Points de référence",opacity:"Opacité du dessin",changed:"Le dessin, les droits d’accès ou la publication ont changé. Recalez cette page.",loading:"Chargement de la carte"},
  "es-ES":{boundary:"Ajuste manual de puntos de referencia. No verifica la precisión topográfica ni calibra las mediciones del plano.",residual:"Residuo de los puntos",maximum:"Máximo",anchors:"Puntos de referencia",opacity:"Opacidad del plano",changed:"Han cambiado el plano, el acceso o la publicación. Vuelva a registrar esta página.",loading:"Cargando mapa"}
};
export const freeApplicationMapCopy=(locale:string):MapCopy=>copies[locale]??en;
