const rows: Record<string, string> = {
  'en-US': 'During a transform · Alt+MMB orbit · Alt+Shift+MMB pan · Alt+Ctrl+MMB drag zoom · Alt+Wheel zoom',
  'zh-CN': '变换中 · Alt+中键环绕 · Alt+Shift+中键平移 · Alt+Ctrl+中键拖拽缩放 · Alt+滚轮缩放',
  'zh-HK': '變換中 · Alt+中鍵環繞 · Alt+Shift+中鍵平移 · Alt+Ctrl+中鍵拖曳縮放 · Alt+滾輪縮放',
  'ja-JP': '変形中 · Alt＋中ボタンで回転 · Alt＋Shift＋中ボタンでパン · Alt＋Ctrl＋中ボタンでドラッグズーム · Alt＋ホイールでズーム',
  'de-DE': 'Während einer Transformation · Alt+MMT drehen · Alt+Umschalt+MMT schwenken · Alt+Strg+MMT Ziehzoom · Alt+Mausrad zoomen',
  'fr-FR': 'Pendant la transformation · Alt+bouton central pour orbiter · Alt+Maj+bouton central pour déplacer la vue · Alt+Ctrl+bouton central pour zoomer en glissant · Alt+molette pour zoomer',
  'es-ES': 'Durante la transformación · Alt+botón central para orbitar · Alt+Mayús+botón central para desplazar la vista · Alt+Ctrl+botón central para zoom al arrastrar · Alt+rueda para zoom',
};

export function cadTransformNavigationCopy(locale: string): string {
  return rows[locale] ?? rows['en-US']!;
}
