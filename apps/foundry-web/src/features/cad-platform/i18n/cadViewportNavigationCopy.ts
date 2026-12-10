const rows = {
  'en-US': ['Navigation preferences', 'Orbit style', 'Turntable', 'Trackball', 'Alt MMB drag', 'Relative axes', 'Absolute axes', 'Auto perspective', 'Orbit Around Selection', 'Zoom to Mouse Position'],
  'zh-CN': ['导航偏好', '旋转方式', '转盘式', '轨迹球', 'Alt 中键拖动', '相对轴向', '绝对轴向', '自动透视', '围绕选中物体旋转', '缩放到鼠标位置'],
  'zh-HK': ['導航偏好', '旋轉方式', '轉盤式', '軌跡球', 'Alt 中鍵拖曳', '相對軸向', '絕對軸向', '自動透視', '圍繞選取物件旋轉', '縮放至滑鼠位置'],
  'ja-JP': ['ナビゲーション設定', '回転方式', 'ターンテーブル', 'トラックボール', 'Alt 中ボタンドラッグ', '相対軸', '絶対軸', '自動透視', '選択物を中心に回転', 'マウス位置にズーム'],
  'de-DE': ['Navigationseinstellungen', 'Drehmodus', 'Drehteller', 'Trackball', 'Alt MMT ziehen', 'Relative Achsen', 'Absolute Achsen', 'Automatische Perspektive', 'Um Auswahl drehen', 'Zur Mausposition zoomen'],
  'fr-FR': ['Préférences de navigation', 'Mode d’orbite', 'Table tournante', 'Boule de commande', 'Alt Milieu glisser', 'Axes relatifs', 'Axes absolus', 'Perspective automatique', 'Orbite autour de la sélection', 'Zoomer vers la souris'],
  'es-ES': ['Preferencias de navegación', 'Modo de órbita', 'Plataforma giratoria', 'Bola de seguimiento', 'Alt Central arrastrar', 'Ejes relativos', 'Ejes absolutos', 'Perspectiva automática', 'Orbitar alrededor de la selección', 'Zoom a la posición del ratón'],
} satisfies Record<string, readonly string[]>;

export function cadViewportNavigationCopy(locale: string) {
  const [title, orbitStyle, turntable, trackball, initialAxisMode, relative, absolute, autoPerspective, orbitAroundSelection, zoomToMousePosition] =
    rows[locale as keyof typeof rows] ?? rows['en-US'];
  return {title, orbitStyle, turntable, trackball, initialAxisMode, relative, absolute, autoPerspective, orbitAroundSelection, zoomToMousePosition};
}
