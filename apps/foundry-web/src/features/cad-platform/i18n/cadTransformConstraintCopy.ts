type Copy = {shortcuts: string; axis: string; plane: string};

const rows: Record<string, Copy> = {
  "en-US": {
    "shortcuts": "MMB chooses an axis · Shift+MMB chooses a plane",
    "axis": "Move the pointer to choose an axis. Release MMB to lock it.",
    "plane": "Move the pointer to choose a plane. Release MMB to lock it."
  },
  "zh-CN": {
    "shortcuts": "中键选择轴 · Shift+中键选择平面",
    "axis": "移动鼠标选择约束轴，松开中键锁定。",
    "plane": "移动鼠标选择约束平面，松开中键锁定。"
  },
  "zh-HK": {
    "shortcuts": "中鍵選擇軸 · Shift+中鍵選擇平面",
    "axis": "移動滑鼠選擇約束軸，放開中鍵鎖定。",
    "plane": "移動滑鼠選擇約束平面，放開中鍵鎖定。"
  },
  "ja-JP": {
    "shortcuts": "中ボタンで軸を選択 · Shift＋中ボタンで平面を選択",
    "axis": "ポインターを動かして軸を選択し、中ボタンを離すと固定します。",
    "plane": "ポインターを動かして平面を選択し、中ボタンを離すと固定します。"
  },
  "de-DE": {
    "shortcuts": "MMT wählt eine Achse · Umschalt+MMT wählt eine Ebene",
    "axis": "Maus bewegen, um eine Achse zu wählen. MMT zum Fixieren loslassen.",
    "plane": "Maus bewegen, um eine Ebene zu wählen. MMT zum Fixieren loslassen."
  },
  "fr-FR": {
    "shortcuts": "Bouton central pour choisir un axe · Maj+bouton central pour choisir un plan",
    "axis": "Déplacez la souris pour choisir un axe. Relâchez le bouton central pour le verrouiller.",
    "plane": "Déplacez la souris pour choisir un plan. Relâchez le bouton central pour le verrouiller."
  },
  "es-ES": {
    "shortcuts": "Botón central para elegir eje · Mayús+botón central para elegir plano",
    "axis": "Mueve el puntero para elegir un eje. Suelta el botón central para fijarlo.",
    "plane": "Mueve el puntero para elegir un plano. Suelta el botón central para fijarlo."
  }
};

export function cadTransformConstraintCopy(locale: string): Copy {
  return rows[locale] ?? rows['en-US']!;
}
