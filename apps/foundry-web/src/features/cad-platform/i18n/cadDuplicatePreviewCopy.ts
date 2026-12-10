const rows: Record<string, readonly [string, string, string]> = {
  'en-US': ['Enter / Space / LMB: duplicate here · Esc / RMB: duplicate in place · C: clear constraint', 'Preview only; blur or Undo discards without creating copies.', "Expression entry · Space inserts whitespace · Enter / LMB duplicates here · Ctrl = returns to shortcuts · Esc / RMB duplicates in place"],
  'zh-CN': ['Enter / Space / 左键：在预览位置复制 · Esc / 右键：在原位置复制 · C：清除约束', '仅为预览；失去焦点或撤销将丢弃预览，不创建副本。', "表达式输入 · Space 输入空格 · Enter / 左键在预览位置复制 · Ctrl = 返回快捷键操作 · Esc / 右键在原位置复制"],
  'zh-HK': ['Enter / Space / 左鍵：在預覽位置複製 · Esc / 右鍵：在原位置複製 · C：清除約束', '僅為預覽；失去焦點或復原將捨棄預覽，不建立副本。', "表達式輸入 · Space 輸入空格 · Enter / 左鍵在預覽位置複製 · Ctrl = 返回快捷鍵操作 · Esc / 右鍵在原位置複製"],
  'ja-JP': ['Enter / Space / 左クリック: この位置に複製 · Esc / 右クリック: 元の位置に複製 · C: 制限を解除', 'プレビューのみ。フォーカス移動または元に戻すで複製せず破棄します。', "式の入力 · Space で空白を入力 · Enter / 左クリックでこの位置に複製 · Ctrl = でショートカットに戻る · Esc / 右クリックで元の位置に複製"],
  'de-DE': ['Enter / Space / Linksklick: hier duplizieren · Esc / Rechtsklick: am Ursprung duplizieren · C: Achsenbeschränkung aufheben', 'Nur Vorschau; Fokusverlust oder Rückgängig verwirft sie ohne Kopien.', "Formeleingabe · Space fügt Leerzeichen ein · Enter / Linksklick dupliziert hier · Strg = zurück zu Tastenkürzeln · Esc / Rechtsklick dupliziert am Ursprung"],
  'fr-FR': ['Entrée / Space / clic gauche : dupliquer ici · Échap / clic droit : à la position initiale · C : supprimer la contrainte', 'Aperçu uniquement ; perdre le focus ou annuler abandonne sans créer de copies.', "Saisie d’expression · Space insère une espace · Entrée / clic gauche duplique ici · Ctrl = revient aux raccourcis · Échap / clic droit duplique à la position initiale"],
  'es-ES': ['Intro / Space / clic izquierdo: duplicar aquí · Esc / clic derecho: en la posición original · C: quitar restricción', 'Solo vista previa; perder el foco o deshacer descarta sin crear copias.', "Entrada de expresiones · Space inserta espacios · Intro / clic izquierdo duplica aquí · Ctrl = vuelve a los atajos · Esc / clic derecho duplica en la posición original"],
};
export function cadDuplicatePreviewCopy(locale: string) {
  const row = rows[locale] ?? rows['en-US'];
  return { settle: row[0], preview: row[1], fullSettle: row[2] };
}
