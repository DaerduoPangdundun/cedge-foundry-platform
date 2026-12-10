const en = {
  label: 'Trackball rotation', right: 'Screen right', up: 'Screen up', result: 'Angles',
  shortcuts: 'R switches rotation mode · Tab / Ctrl Tab changes angle · Shift gives precision · Ctrl snaps · Enter / LMB confirms · Esc / RMB cancels',
  rotationHint: 'R switches rotation mode · Shift Tab toggles snap for this operation',
  numericHint: '= enters units and arithmetic · Ctrl = returns to shortcuts',
  fullHint: 'Expression entry · Space inserts whitespace · Enter / LMB confirms · Ctrl = returns to shortcuts · Esc / RMB cancels',
  snapOn: 'Snap on for this operation', snapOff: 'Snap off for this operation',
};
type Copy = typeof en;
const rows: Record<string, Copy> = {
  'en-US': en,
  'zh-CN': {
    label: '轨迹球旋转', right: '屏幕横轴', up: '屏幕纵轴', result: '角度',
    shortcuts: 'R 切换旋转模式 · Tab / Ctrl Tab 切换角度 · Shift 精调 · Ctrl 吸附 · Enter / 左键确认 · Esc / 右键取消',
    rotationHint: 'R 切换旋转模式 · Shift Tab 切换本次操作的吸附',
    numericHint: '= 输入单位与算式 · Ctrl = 返回快捷键操作',
    fullHint: '表达式输入 · Space 输入空格 · Enter / 左键确认 · Ctrl = 返回快捷键操作 · Esc / 右键取消',
    snapOn: '本次操作吸附已开启', snapOff: '本次操作吸附已关闭',
  },
  'zh-HK': {
    label: '軌跡球旋轉', right: '螢幕橫軸', up: '螢幕縱軸', result: '角度',
    shortcuts: 'R 切換旋轉模式 · Tab / Ctrl Tab 切換角度 · Shift 精調 · Ctrl 吸附 · Enter / 左鍵確認 · Esc / 右鍵取消',
    rotationHint: 'R 切換旋轉模式 · Shift Tab 切換本次操作的吸附',
    numericHint: '= 輸入單位與算式 · Ctrl = 返回快捷鍵操作',
    fullHint: '表達式輸入 · Space 輸入空格 · Enter / 左鍵確認 · Ctrl = 返回快捷鍵操作 · Esc / 右鍵取消',
    snapOn: '本次操作吸附已開啟', snapOff: '本次操作吸附已關閉',
  },
  'ja-JP': {
    label: 'トラックボール回転', right: '画面の右軸', up: '画面の上軸', result: '角度',
    shortcuts: 'R 回転モード · Tab / Ctrl Tab 角度切替 · Shift 精密 · Ctrl スナップ · Enter / 左クリック確定 · Esc / 右クリック取消',
    rotationHint: 'R 回転モード切替 · Shift Tab 今回のスナップ切替',
    numericHint: '= 単位と計算式 · Ctrl = ショートカットに戻る',
    fullHint: '式入力 · Space 空白 · Enter / 左クリック確定 · Ctrl = ショートカット · Esc / 右クリック取消',
    snapOn: '今回のスナップ有効', snapOff: '今回のスナップ無効',
  },
  'de-DE': {
    label: 'Trackball-Rotation', right: 'Bildschirm rechts', up: 'Bildschirm oben', result: 'Winkel',
    shortcuts: 'R wechselt Modus · Tab / Strg Tab wechselt Winkel · Umschalt präzisiert · Strg rastet ein · Enter / LMT bestätigt · Esc / RMT bricht ab',
    rotationHint: 'R wechselt Modus · Umschalt Tab schaltet Einrasten für diesen Vorgang',
    numericHint: '= für Einheiten und Formeln · Strg = zurück zu Tastenkürzeln',
    fullHint: 'Formeleingabe · Leertaste für Leerzeichen · Enter / LMT bestätigt · Strg = Tastenkürzel · Esc / RMT bricht ab',
    snapOn: 'Einrasten für diesen Vorgang aktiv', snapOff: 'Einrasten für diesen Vorgang inaktiv',
  },
  'fr-FR': {
    label: 'Rotation trackball', right: 'Droite de l’écran', up: 'Haut de l’écran', result: 'Angles',
    shortcuts: 'R change de mode · Tab / Ctrl Tab change d’angle · Maj précise · Ctrl aligne · Entrée / clic gauche confirme · Échap / clic droit annule',
    rotationHint: 'R change de mode · Maj Tab bascule l’alignement pour cette opération',
    numericHint: '= saisit unités et calculs · Ctrl = revient aux raccourcis',
    fullHint: 'Saisie de calcul · Espace insère un espace · Entrée / clic gauche confirme · Ctrl = raccourcis · Échap / clic droit annule',
    snapOn: 'Alignement activé pour cette opération', snapOff: 'Alignement désactivé pour cette opération',
  },
  'es-ES': {
    label: 'Rotación trackball', right: 'Derecha de pantalla', up: 'Arriba de pantalla', result: 'Ángulos',
    shortcuts: 'R cambia modo · Tab / Ctrl Tab cambia ángulo · Mayús precisa · Ctrl ajusta · Intro / clic izquierdo confirma · Esc / clic derecho cancela',
    rotationHint: 'R cambia modo · Mayús Tab alterna el ajuste de esta operación',
    numericHint: '= introduce unidades y cálculos · Ctrl = vuelve a los atajos',
    fullHint: 'Entrada de cálculo · Espacio inserta un espacio · Intro / clic izquierdo confirma · Ctrl = atajos · Esc / clic derecho cancela',
    snapOn: 'Ajuste activado para esta operación', snapOff: 'Ajuste desactivado para esta operación',
  },
};
export function cadTrackballCopy(locale: string): Copy { return rows[locale] ?? en; }
